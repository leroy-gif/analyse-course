/* =============================================================================
   INTERFACE — Plan d'entraînement : séances prévues, montre, prévu / réalisé
   -----------------------------------------------------------------------------
   1. Stockage   : localStorage « ac-plan » = [{ id, date 'AAAA-MM-JJ', w (séance,
                   modèle de js/core/workout.js), file?, garmin? { workoutId, date } }]
                   (préfixe « ac- » : sauvegardé et envoyé à l'appli iPhone).
   2. Import     : séances .fit (Garmin, plans générés…) + calendriers .fit
                   (ZZ_CALENDRIER) ; date = calendrier, sinon date dans le nom du
                   fichier, sinon aujourd'hui.
   3. Prévu / réalisé : chaque séance ↔ sortie du même jour (C.matchPlans), puis
                   étape par étape (C.compareWorkout).
   4. Vers la montre : a) calendrier Garmin Connect (la montre la reçoit à la
                   synchro) ; b) USB : GARMIN\NewFiles ; c) fichier .fit.
   5. Éditeur    : créer / modifier une séance (étapes, répétitions, cibles).
   ============================================================================= */
'use strict';
const Plan = (() => {
  const KEY = 'ac-plan';

  /* ------------------------------------------------------------ 1. stockage */
  const all = () => Store.kv.get(KEY, []);
  const save = list => { Store.kv.set(KEY, list.sort((x, y) => x.date.localeCompare(y.date))); cache = null; };
  const get = id => all().find(p => p.id === id);
  const newId = () => 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  function upsert(item) { const list = all().filter(p => p.id !== item.id); list.push(item); save(list); }
  function remove(id) {
    const p = get(id); if (!p) return;
    if (!confirm(`Supprimer la séance « ${p.w.name} » du ${fDate(Date.parse(p.date + 'T12:00'))} ?`)) return;
    save(all().filter(x => x.id !== id));
    if (p.garmin && p.garmin.workoutId && isApp()) G.api.garmin_delete_workout(p.garmin.workoutId);   // retirée aussi du calendrier Garmin
    route();
  }

  /* options d'estimation : allure facile = médiane des footings récents (sinon 5:45 /km) */
  function opts() {
    const recent = runs.filter(a => a.m.kind && a.m.kind.key === 'footing' && a.start > Date.now() - 90 * C.DAY).map(a => a.m.dist / a.m.moving);
    return { easy: C.median(recent) || 2.9, fcmax: P.fcmax || null };
  }

  /* ------------------------------------------------------------ 3. prévu / réalisé (mémorisé) */
  let cache = null;
  function matches() {
    const key = runs.length + ':' + (runs[0] ? runs[0].id : '') + ':' + all().length;
    if (cache && cache.key === key) return cache;
    const list = all(), o = opts(), m = C.matchPlans(list, runs, o), cmp = new Map();
    for (const p of list) { const a = m.get(p.id); if (a) cmp.set(p.id, C.compareWorkout(p.w, a, o)); }
    return (cache = { key, act: m, cmp, o });
  }
  const today = () => C.isoDate(Date.now());
  function stateOf(p) { const c = matches().cmp.get(p.id); return C.planState(p.date, c || null, today()); }
  /* séance prévue réalisée par cette sortie (page de la sortie) */
  function forAct(a) { const m = matches(); for (const p of all()) if (m.act.get(p.id) === a) return p; return null; }
  /* Sorties importées avant que l'appli garde le numéro d'étape des tours : sur le PC,
     leurs tours sont relus une fois chez Garmin (fichier original), pour le détail étape par étape. */
  let refreshing = false;
  async function refreshLaps() {
    if (refreshing || !isApp() || !(G.status && G.status.connected)) return;
    const todo = [...matches().act.values()].filter(a => a.garminId && !a.lapsV2 && !a.edited && a.laps.length > 1 && !a.laps.some(l => l.step != null)).slice(0, 12);
    if (!todo.length) return;
    refreshing = true; let n = 0;
    try {
      for (const a of todo) {
        const d = await G.api.garmin_download(a.garminId);
        if (d.error && /Internet|connect|temporairement/i.test(d.error)) break;    // réseau : on réessaiera plus tard
        if (!d.error) for (const part of await expand(`g_${a.garminId}.zip`, b64ToBuf(d.data))) {
          if (!/\.fit$/i.test(part.name)) continue;
          const raw = C.fitToRaw(C.parseFIT(part.buf));
          a.laps = raw.laps.map(l => ({ start: l.start * 1000 - a.start, dur: l.dur, dist: l.dist, hr: l.hr, ...(l.step != null ? { step: l.step } : {}) }));
        }
        a.lapsV2 = true; await saveAct(a); n++;                     // (ne plus redemander, même sans numéros)
      }
    } catch (e) { console.warn('tours', e); }
    finally { refreshing = false; }
    if (n) { cache = null; recompute(); if (location.hash === '#/plan' || location.hash.startsWith('#/sortie/')) route(); }
  }

  /* ------------------------------------------------------------ 2. import */
  async function importFiles(fileList) {
    const files = [...fileList].filter(f => /\.fit$/i.test(f.name));
    if (!files.length) return toast('<h3>Plan</h3><p>Aucun fichier .fit de séance.</p>', 5000);
    const workouts = [], sched = [], errs = [];
    for (const f of files) {
      try {
        const out = C.parseFIT(await f.arrayBuffer());
        if (out.fileType === 7) sched.push(...C.scheduleFromFIT(out));
        else workouts.push({ w: C.workoutFromFIT(out, f.name), file: f.name });
      } catch (e) { errs.push(`${f.name} : ${e.message}`); }
    }
    const list = all(); let added = 0, updated = 0;
    for (const { w, file } of workouts) {
      const s = sched.find(x => w.serial != null && x.serial === w.serial);
      const date = (s && s.date) || C.dateInName(file) || today();
      const same = list.find(p => p.date === date && (p.file === file || p.w.name === w.name));
      if (same) {
        const changed = JSON.stringify(same.w.steps) !== JSON.stringify(w.steps);
        Object.assign(same, { w, file, ...(changed && same.garmin ? { garmin: { ...same.garmin, stale: true } } : {}) }); updated++;
      } else { list.push({ id: newId(), date, w, file }); added++; }
    }
    save(list); route();
    toast(`<h3>Plan importé</h3><p>${added} séance(s) ajoutée(s)${updated ? `, ${updated} mise(s) à jour` : ''}${sched.length ? ' (dates prises dans les calendriers)' : ''}.</p>
      ${errs.length ? `<ul class="small">${errs.slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, errs.length ? 0 : 6000);
  }

  /* ------------------------------------------------------------ 4. vers la montre */
  const fitTime = () => Math.floor(Date.now() / 1000) - C.FIT_EPOCH;
  const serialOf = id => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) % 4e9 + 1; };
  const fileName = p => `${p.date}_${C.asciiName(p.w.name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Seance'}.fit`;
  function download(id) {
    const p = get(id); if (!p) return;
    saveBlob(fileName(p), new Blob([C.workoutToFIT(p.w, { serial: serialOf(p.id), created: fitTime() })]));
  }
  /* a) Garmin Connect : séance + place au calendrier (renvoyée si elle a changé) */
  async function sendGarmin(ids) {
    if (!(G.status && G.status.connected)) return toast('<h3>Garmin</h3><p>Connecte d’abord Garmin (bouton en haut de l’appli).</p>', 6000);
    const list = all(), o = opts(), todo = ids.map(id => list.find(p => p.id === id)).filter(Boolean);
    let ok = 0; const errs = [];
    for (let i = 0; i < todo.length; i++) {
      const p = todo[i];
      toast(`<h3>Envoi à Garmin</h3><p>${i + 1} / ${todo.length} — ${esc(p.w.name)}</p>`, 0);
      const r = await G.api.garmin_send_workout(C.workoutToGarmin(p.w, o), p.date, p.garmin && p.garmin.workoutId || null);
      if (r.error) { errs.push(`${p.w.name} : ${r.error}`); if (/connect|Internet/i.test(r.error)) break; continue; }
      p.garmin = { workoutId: r.workoutId, scheduleId: r.scheduleId, date: p.date, sent: Date.now() }; ok++;
    }
    save(list); route();
    toast(`<h3>Garmin</h3><p>${ok} séance(s) placée(s) dans ton calendrier Garmin Connect : la montre les recevra à sa prochaine synchronisation.</p>
      ${errs.length ? `<ul class="small bad">${errs.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, errs.length ? 0 : 7000);
  }
  /* b) USB : séances + calendrier dans GARMIN\NewFiles (importés au débranchement) */
  async function sendUsb(ids) {
    const todo = ids.map(get).filter(Boolean); if (!todo.length) return;
    toast('<h3>Montre USB</h3><p>Recherche de la montre et copie…</p>', 0);
    const created = fitTime(), entries = [], files = [];
    for (const p of todo) {
      const serial = serialOf(p.id);
      files.push({ name: fileName(p), data: await blobToB64(new Blob([C.workoutToFIT(p.w, { serial, created })])) });
      entries.push({ serial, created, date: p.date });
    }
    files.push({ name: `ZZ_CALENDRIER_${todo[0].date}.fit`, data: await blobToB64(new Blob([C.scheduleToFIT(entries, { serial: serialOf('cal' + todo[0].date), created })])) });
    const r = await G.api.usb_push(files);
    if (r.error) return toast(`<h3>Montre USB</h3><p class="bad">${esc(r.error)}</p>`, 0);
    toast(`<h3>Montre USB ✓</h3><p>${todo.length} séance(s) + calendrier copiés sur ${esc(r.devices.join(', '))}. Éjecte la montre : elle les importe au débranchement (Entraînement → Séances).</p>`, 9000);
  }

  /* ------------------------------------------------------------ 5. éditeur */
  let ed = null;                                           // copie de travail { id, date, w }
  const clone = o => JSON.parse(JSON.stringify(o));
  const blankStep = type => ({ type, end: { by: 'time', v: type === 'run' ? 1200 : 600 }, target: null });
  function edit(id) {
    const p = id ? get(id) : null;
    ed = p ? clone(p) : { id: newId(), date: today(), w: { name: 'Nouvelle séance', steps: [blankStep('warmup'), blankStep('run'), blankStep('cooldown')] } };
    renderEditor();
  }
  /* chemin « 2 » ou « 2.1 » (étape 1 de la répétition 2) → { list, i } */
  function at(path) {
    const k = String(path).split('.').map(Number);
    return k.length === 1 ? { list: ed.w.steps, i: k[0] } : { list: ed.w.steps[k[0]].steps, i: k[1] };
  }
  const paceTxt = v => v ? fPace(1000 / v) : '';
  const paceVal = s => { const t = parseTime(s); return t ? 1000 / t : null; };
  function stepRow(s, path, inner) {
    const e = s.end || { by: 'open' }, t = s.target || { by: 'none' };
    const ev = e.by === 'time' ? fDur(e.v) : e.by === 'dist' ? fNum(e.v / 1000, 2) : '';
    return `<div class="ed-step${inner ? ' inner' : ''}">
      <select onchange="Plan.edType('${path}',this.value)">${Object.entries(C.STEP_LABELS).filter(([k]) => k !== 'repeat').map(([k, l]) => `<option value="${k}" ${s.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select onchange="Plan.edEnd('${path}',this.value)">${[['time', 'Durée'], ['dist', 'Distance'], ['open', 'Jusqu’au bouton Lap']].map(([k, l]) => `<option value="${k}" ${e.by === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${e.by !== 'open' ? `<input class="ed-n" value="${ev}" placeholder="${e.by === 'time' ? '10:00' : 'km'}" onchange="Plan.edEndV('${path}',this.value)"><span class="muted small">${e.by === 'time' ? 'min:s' : 'km'}</span>` : ''}
      <select onchange="Plan.edTarget('${path}',this.value)">${[['none', 'Sans cible'], ['pace', 'Allure'], ['hr', 'FC']].map(([k, l]) => `<option value="${k}" ${(t.by === k || (k === 'hr' && /^hr/.test(t.by))) ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${t.by === 'pace' ? `<input class="ed-n" value="${paceTxt(t.slow)}" placeholder="5:40" onchange="Plan.edTV('${path}','slow',this.value)">–<input class="ed-n" value="${paceTxt(t.fast)}" placeholder="5:10" onchange="Plan.edTV('${path}','fast',this.value)"><span class="muted small">/km</span>` : ''}
      ${t.by === 'hr' ? `<input class="ed-n" value="${t.lo || ''}" placeholder="140" onchange="Plan.edTV('${path}','lo',this.value)">–<input class="ed-n" value="${t.hi || ''}" placeholder="155" onchange="Plan.edTV('${path}','hi',this.value)"><span class="muted small">bpm</span>` : ''}
      ${/^hr(zone|pct)|speedzone/.test(t.by) ? `<span class="muted small">${t.by === 'hrpct' ? `${t.lo}-${t.hi} % FC max` : `zone ${t.zone}`}</span>` : ''}
      <span class="right"></span><button class="link" title="Monter" onclick="Plan.edMove('${path}',-1)">↑</button><button class="link" title="Descendre" onclick="Plan.edMove('${path}',1)">↓</button><button class="link" title="Supprimer" onclick="Plan.edDel('${path}')">✕</button></div>`;
  }
  function renderEditor() {
    const rows = ed.w.steps.map((s, i) => s.type === 'repeat'
      ? `<div class="ed-rep"><div class="flex">Répéter <input class="ed-n" value="${s.times}" onchange="Plan.edTimes(${i},this.value)"> fois<span class="right"></span><button class="link" onclick="Plan.edAdd('${i}')">+ étape</button><button class="link" title="Supprimer la répétition" onclick="Plan.edDel('${i}')">✕</button></div>
          ${s.steps.map((c, j) => stepRow(c, `${i}.${j}`, true)).join('')}</div>`
      : stepRow(s, String(i), false)).join('');
    const sum = C.workoutSummary(ed.w, opts());
    modal(`<h2>${get(ed.id) ? 'Modifier la séance' : 'Nouvelle séance'}</h2>
      <div class="form"><label>Nom<input id="edName" value="${esc(ed.w.name)}" onchange="Plan.edName(this.value)"></label>
        <label>Date<input id="edDate" type="date" value="${ed.date}" onchange="Plan.edDate(this.value)"></label></div>
      <div class="ed-steps">${rows}</div>
      <p class="flex"><button onclick="Plan.edAdd()">+ Étape</button><button onclick="Plan.edAddRep()">+ Répétition</button><span class="right"></span>
        <span class="muted small">≈ ${fDurHM(sum.dur)} · ${fNum(sum.dist / 1000, 1)} km</span></p>
      <p class="muted small">Allure : de la plus lente à la plus rapide (ex. 5:40 – 5:10). Les noms et accents sont simplifiés sur la montre.</p>
      <div class="flex end"><button onclick="closeModal()">Annuler</button><button class="primary" onclick="Plan.edSave()">Enregistrer</button></div>`);
  }
  const E = {
    edName: v => { ed.w.name = v.trim() || 'Séance'; },
    edDate: v => { if (/^\d{4}-\d\d-\d\d$/.test(v)) ed.date = v; },
    edType: (path, v) => { const { list, i } = at(path); list[i].type = v; renderEditor(); },
    edEnd: (path, v) => { const { list, i } = at(path); list[i].end = { by: v, v: v === 'time' ? 600 : v === 'dist' ? 1000 : 0 }; renderEditor(); },
    edEndV: (path, v) => {
      const { list, i } = at(path), e = list[i].end;
      if (e.by === 'time') { const s = parseTime(v); if (s) e.v = s; }
      else { const km = parseFloat(String(v).replace(',', '.')); if (km > 0) e.v = Math.round(km * 1000); }
      renderEditor();
    },
    edTarget: (path, v) => {
      const { list, i } = at(path);
      list[i].target = v === 'pace' ? { by: 'pace', slow: 1000 / 340, fast: 1000 / 320 } : v === 'hr' ? { by: 'hr', lo: 140, hi: 155 } : null;
      renderEditor();
    },
    edTV: (path, k, v) => {
      const { list, i } = at(path), t = list[i].target; if (!t) return;
      if (t.by === 'pace') { const s = paceVal(v); if (s) t[k] = s; if (t.slow > t.fast) [t.slow, t.fast] = [t.fast, t.slow]; }
      else { const n = parseInt(v, 10); if (n > 40 && n < 230) t[k] = n; if (t.lo > t.hi) [t.lo, t.hi] = [t.hi, t.lo]; }
      renderEditor();
    },
    edTimes: (i, v) => { const n = parseInt(v, 10); if (n >= 1 && n <= 99) ed.w.steps[i].times = n; renderEditor(); },
    edMove: (path, d) => { const { list, i } = at(path), j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; renderEditor(); },
    edDel: path => { const { list, i } = at(path); list.splice(i, 1); ed.w.steps = ed.w.steps.filter(s => s.type !== 'repeat' || s.steps.length); renderEditor(); },
    edAdd: rep => { (rep != null ? ed.w.steps[+rep].steps : ed.w.steps).push(blankStep(rep != null ? 'recovery' : 'run')); renderEditor(); },
    edAddRep: () => { ed.w.steps.push({ type: 'repeat', times: 6, steps: [{ type: 'run', end: { by: 'dist', v: 400 }, target: null }, { type: 'recovery', end: { by: 'time', v: 90 }, target: null }] }); renderEditor(); },
    edSave: () => {
      if (!ed.w.steps.length) return alert('Ajoute au moins une étape.');
      const old = get(ed.id);
      if (old && old.garmin && JSON.stringify(old.w) !== JSON.stringify(ed.w)) ed.garmin = { ...old.garmin, stale: true };
      upsert(ed); ed = null; closeModal(); route();
    },
  };

  /* ------------------------------------------------------------ affichage d'une séance */
  const tgtTxt = (t, fcmax) => !t ? '' : t.by === 'pace' ? `${fPace(1000 / t.slow)}–${fPace(1000 / t.fast)} /km`
    : t.by === 'hr' ? `${t.lo}–${t.hi} bpm` : t.by === 'hrpct' ? `${t.lo}–${t.hi} % FC max${fcmax ? ` (${Math.round(t.lo / 100 * fcmax)}–${Math.round(t.hi / 100 * fcmax)} bpm)` : ''}`
    : `zone ${t.zone}`;
  const endTxt = e => !e || e.by === 'open' ? 'jusqu’au Lap' : e.by === 'time' ? fDur(e.v) : e.v < 1000 ? `${Math.round(e.v)} m` : `${fNum(e.v / 1000, 2)} km`;
  function stepsHtml(w) {
    const one = s => `<li><b>${C.STEP_LABELS[s.type] || s.type}</b> ${endTxt(s.end)}${s.target ? ` · <span class="muted">${tgtTxt(s.target, P.fcmax)}</span>` : ''}${s.name ? ` <span class="muted small">(${esc(s.name)})</span>` : ''}</li>`;
    return `<ol class="small wk-steps">${w.steps.map(s => s.type === 'repeat' ? `<li><b>${s.times} ×</b><ol>${s.steps.map(one).join('')}</ol></li>` : one(s)).join('')}</ol>`;
  }
  const VERDICT = { ok: ['✓', 'ok'], vite: ['trop vite', 'warn'], lent: ['trop lent', 'warn'], haut: ['FC trop haute', 'warn'], bas: ['FC trop basse', 'warn'] };
  /* Tableau prévu / réalisé (étape par étape si possible) */
  function compareHtml(p, cmp) {
    const head = `<p>Respect de la séance : <b class="${cmp.score >= 80 ? 'ok' : cmp.score >= 50 ? 'warn' : 'bad'}">${cmp.score ?? '–'} %</b>
      · prévu ≈ ${fDurHM(cmp.plan.dur)} / ${fNum(cmp.plan.dist / 1000, 1)} km · fait ${fDurHM(cmp.done.dur)} / ${fNum(cmp.done.dist / 1000, 1)} km</p>`;
    if (!cmp.steps) return head + '<p class="muted small">Détail étape par étape indisponible : les tours de la montre ne correspondent pas aux étapes (séance non lancée depuis la montre ?). Comparaison globale seulement.</p>';
    return head + `<table class="small"><tr><th>Étape</th><th>Prévu</th><th class="r">Fait</th><th class="r">Allure</th><th class="r">FC</th><th>Cible</th></tr>
      ${cmp.steps.map(x => {
        const s = x.step, l = x.lap, v = VERDICT[x.verdict];
        return `<tr${l ? '' : ' class="muted"'}><td>${C.STEP_LABELS[s.type]}${x.of ? ` <span class="muted">${x.rep}/${x.of}</span>` : ''}</td>
          <td>${endTxt(s.end)}${s.target ? `<br><span class="muted">${tgtTxt(s.target, P.fcmax)}</span>` : ''}</td>
          <td class="r">${l ? `${fDur(l.dur)}<br><span class="muted">${fKm(l.dist)} km</span>` : 'non faite'}</td>
          <td class="r">${l ? fPace(paceOf(l.dist, l.dur)) : ''}</td><td class="r">${l && l.hr ? Math.round(l.hr) : ''}</td>
          <td>${v ? `<span class="${v[1]}">${v[0]}</span>` : ''}${l && x.completion < 0.9 ? ` <span class="warn">écourtée (${Math.round(x.completion * 100)} %)</span>` : ''}</td></tr>`;
      }).join('')}</table>`;
  }
  /* Carte « Séance prévue » sur la page d'une sortie */
  function activityCard(a) {
    const p = forAct(a); if (!p) return '';
    const cmp = matches().cmp.get(p.id);
    return `<div class="card"><h2>Séance prévue : ${esc(p.w.name)}</h2>${compareHtml(p, cmp)}
      <details><summary class="small">Séance prévue en détail</summary>${stepsHtml(p.w)}</details>
      <p class="small"><a href="#/plan">Voir le plan ›</a></p></div>`;
  }

  return { all, get, save, upsert, newId, opts, matches, stateOf, forAct, refreshLaps, importFiles, download, sendGarmin, sendUsb, edit, remove,
    stepsHtml, compareHtml, activityCard, endTxt, tgtTxt, ...E };
})();
