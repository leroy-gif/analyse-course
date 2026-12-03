/* =============================================================================
   INTERFACE — Outils du plan (page Plan)
   -----------------------------------------------------------------------------
   1. Allures recalculées : le plan garde le niveau (VDOT) pour lequel ses allures
      ont été fixées (« ac-plan-vdot ») ; si ton niveau change d'au moins 0,5 point,
      les séances à venir peuvent être recalculées à la même intensité.
   2. Plan qui s'adapte : séance clé manquée → déplacée ; fatigue → footing.
      Rien n'est changé sans un clic sur « Appliquer ».
   3. Générateur : un plan complet vers l'objectif (phases, semaine allégée…).
   4. Bilan du plan en PDF : prévu / fait semaine par semaine, niveau, course.
   Calculs : js/core/plantools.js. Une séance modifiée déjà envoyée à Garmin est
   marquée « à renvoyer » (rien n'est écrit chez Garmin sans ton clic).
   ============================================================================= */
'use strict';
const PlanTools = (() => {
  const REF = 'ac-plan-vdot';
  const today = () => C.isoDate(Date.now());
  const stale = p => { if (p.garmin) p.garmin = { ...p.garmin, stale: true }; return p; };
  const future = () => Plan.all().filter(p => p.date >= today());
  const hasPace = w => C.workoutSequence(w).some(x => x.step.target && x.step.target.by === 'pace');

  /* ------------------------------------------------------------ 1. allures recalculées */
  function retuneHtml() {
    const cur = currentVdot(), ref = Store.kv.get(REF, null), n = future().filter(p => hasPace(p.w)).length;
    if (!cur || !n) return '';
    if (!ref) return `<p class="small">Allures du plan calculées pour un niveau (VDOT) de
      <input id="ptRef" type="number" step="0.5" min="25" max="85" value="${fNum(cur, 1).replace(',', '.')}" style="width:80px"> <button onclick="PlanTools.setRef()">Mémoriser</button>
      <span class="muted">— l’appli pourra ensuite les réajuster quand ton niveau change.</span></p>`;
    const d = cur - ref;
    if (Math.abs(d) < 0.5) return `<p class="small muted">Allures du plan à jour (niveau ${fNum(ref, 1)}, actuel ${fNum(cur, 1)}).</p>`;
    return `<div class="alert"><span class="${d > 0 ? 'ok' : 'warn'}">${Icons.i(d > 0 ? 'trophy' : 'info')}</span><div><b>Ton niveau a ${d > 0 ? 'progressé' : 'baissé'} : VDOT ${fNum(ref, 1)} → ${fNum(cur, 1)}</b><br>
      <span class="small">Les ${n} séance(s) à venir peuvent être recalculées à la même intensité (${d > 0 ? 'allures un peu plus rapides' : 'allures un peu plus lentes'}).</span>
      <br><button class="primary" style="margin-top:6px" onclick="PlanTools.retune()">Recalculer les allures</button> <button class="link" onclick="PlanTools.setRef(${cur})">Garder les allures actuelles</button></div></div>`;
  }
  function setRef(v) {
    v = v ?? parseFloat(($('#ptRef') || {}).value); if (!(v > 20 && v < 90)) return alert('Niveau entre 20 et 90.');
    Store.kv.set(REF, v); route();
  }
  function retune() {
    const cur = currentVdot(), ref = Store.kv.get(REF, null); if (!cur || !ref) return;
    const list = Plan.all(), t = today(); let n = 0;
    for (const p of list) if (p.date >= t && hasPace(p.w)) { p.w = C.retuneWorkout(p.w, ref, cur); stale(p); n++; }
    Plan.save(list); Store.kv.set(REF, cur); route();
    toast(`<h3>Allures recalculées</h3><p>${n} séance(s) mises à jour pour un niveau de ${fNum(cur, 1)}.${list.some(p => p.garmin && p.garmin.stale) ? ' Pense à les renvoyer à ta montre.' : ''}</p>`, 6000);
  }

  /* ------------------------------------------------------------ 2. plan qui s'adapte */
  const skipped = () => JSON.parse(sessionStorage.getItem('ac-adapt-skip') || '[]');
  function suggestions() {
    const now = Date.now(), M = Plan.matches(), ls = C.loadSeries(runs, 1, now)[0];
    return C.adaptSuggestions(Plan.all(), M.act, { todayIso: today(), tsb: ls ? ls.tsb : 0, readiness: C.readiness(runs, HEALTH, now).score, easySpeed: Plan.opts().easy })
      .filter(s => !skipped().includes(s.id + s.kind));
  }
  function adaptHtml() {
    const s = suggestions(); if (!s.length) return '';
    return s.map(x => `<div class="alert"><span class="warn">${Icons.i(x.kind === 'move' ? 'target' : 'alert')}</span><div><b>${x.kind === 'move' ? 'Séance clé manquée' : 'Fatigue détectée'}</b><br><span class="small">${esc(x.text).replace(/\d{4}-\d{2}-\d{2}/g, d => fDate(Date.parse(d + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'short' }))}</span>
      <br><button class="primary" style="margin-top:6px" onclick="PlanTools.apply('${x.id}','${x.kind}','${x.date || ''}')">Appliquer</button> <button class="link" onclick="PlanTools.skip('${x.id}${x.kind}')">Ignorer</button></div></div>`).join('');
  }
  function apply(id, kind, date) {
    const list = Plan.all(), p = list.find(x => x.id === id); if (!p) return;
    if (kind === 'move' && date) p.date = date;
    if (kind === 'ease') p.w = C.easyVersion(p.w, Plan.opts().easy);
    stale(p); Plan.save(list); route();
  }
  const skip = key => { sessionStorage.setItem('ac-adapt-skip', JSON.stringify([...skipped(), key])); route(); };

  /* ------------------------------------------------------------ carte « Coach du plan » (page Plan) */
  function card() {
    if (!isApp()) return '';                 // iPhone : le plan est une copie en lecture du PC
    const body = adaptHtml() + retuneHtml();
    return `<div class="card"><div class="flex"><h2 style="margin:0">Coach du plan</h2><span class="right"></span>
      <button onclick="PlanTools.generator()">${Icons.i('coach')} Générer un plan…</button>
      ${Plan.all().length ? `<button onclick="PlanTools.report()">${Icons.i('download')} Bilan du plan (PDF)</button>` : ''}</div>
      ${body || '<p class="small muted">Rien à ajuster : ton plan suit ta forme.</p>'}</div>`;
  }

  /* ------------------------------------------------------------ 3. générateur */
  const DISTS = [[5000, '5 km'], [10000, '10 km'], [21097.5, 'Semi-marathon'], [42195, 'Marathon']];
  function genOpts() {
    const g = P.goal || {}, wk = C.weeklyStats(runs, 4, Date.now());
    return {
      goalD: +($('#gnD') ? $('#gnD').value : g.d || 21097.5),
      goalT: $('#gnT') ? parseTime($('#gnT').value) : g.t || null,
      goalDate: $('#gnDate') ? Date.parse($('#gnDate').value + 'T09:00') : g.date || Date.now() + 16 * 7 * C.DAY,
      days: +($('#gnDays') ? $('#gnDays').value : 4),
      weekKm0: $('#gnKm') ? +$('#gnKm').value : Math.round(C.mean(wk.map(w => w.km)) || 20),
      startMs: Date.now(), vdot: currentVdot(),
    };
  }
  function generator() {
    if (!currentVdot()) return alert('Il faut quelques sorties pour connaître ton niveau.');
    const o = genOpts();
    modal(`<h2>Générer un plan d’entraînement</h2>
      <p class="small muted">Séances aux allures de ton niveau actuel (VDOT ${fNum(o.vdot, 1)}), en 4 phases : base, développement, spécifique, affûtage, avec une semaine allégée toutes les 4 semaines.</p>
      <div class="form">
        <label>Course<select id="gnD" onchange="PlanTools.genPreview()">${DISTS.map(([d, l]) => `<option value="${d}" ${Math.abs(d - o.goalD) < 1 ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Temps visé (facultatif)<input id="gnT" placeholder="1:45:00" value="${o.goalT ? fDur(o.goalT) : ''}" oninput="PlanTools.genPreview()"></label>
        <label>Date de la course<input id="gnDate" type="date" value="${C.isoDate(o.goalDate)}" onchange="PlanTools.genPreview()"></label>
        <label>Séances par semaine<select id="gnDays" onchange="PlanTools.genPreview()">${[3, 4, 5, 6].map(d => `<option ${d === o.days ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label>Km par semaine en ce moment<input id="gnKm" type="number" min="5" max="150" value="${o.weekKm0}" oninput="PlanTools.genPreview()"></label>
      </div>
      <label class="check"><input type="checkbox" id="gnRepl" ${future().length ? 'checked' : ''}> Remplacer les ${future().length} séance(s) à venir du plan actuel</label>
      <div id="gnPrev" class="small" style="margin-top:10px"></div>
      <p style="text-align:right;margin-top:14px"><button onclick="closeModal()">Annuler</button> <button class="primary" onclick="PlanTools.genCreate()">Créer le plan</button></p>`);
    genPreview();
  }
  function genPreview() {
    const o = genOpts(), el = $('#gnPrev'); if (!el) return;
    if (!(o.goalDate > Date.now() + 21 * C.DAY)) { el.innerHTML = '<span class="bad">La course doit être dans au moins 3 semaines.</span>'; return; }
    const pl = C.generatePlan(o), weeks = new Map();
    for (const x of pl) { if (!weeks.has(x.week)) weeks.set(x.week, { phase: x.phase, km: 0, n: 0 }); const w = weeks.get(x.week); w.km += C.workoutSummary(x.w, Plan.opts()).dist / 1000; w.n++; }
    const pred = C.timeForVdot(o.goalD, o.vdot);
    el.innerHTML = `<p><b>${pl.length} séances sur ${weeks.size} semaines.</b> Temps prédit aujourd’hui : ${fDur(pred)}${o.goalT ? ` · visé ${fDur(o.goalT)} (${o.goalT < pred * 0.95 ? '<span class="warn">très ambitieux</span>' : o.goalT < pred ? 'ambitieux' : '<span class="ok">réaliste</span>'})` : ''}.</p>
      <table><tr><th>Semaine</th><th>Phase</th><th class="r">Séances</th><th class="r">≈ km</th></tr>${[...weeks.entries()].map(([k, w]) => `<tr><td>S${k}</td><td>${w.phase}</td><td class="r">${w.n}</td><td class="r">${Math.round(w.km)}</td></tr>`).join('')}</table>`;
  }
  function genCreate() {
    const o = genOpts(); if (!(o.goalDate > Date.now() + 21 * C.DAY)) return;
    const pl = C.generatePlan(o); if (!pl.length) return;
    let list = Plan.all();
    if ($('#gnRepl') && $('#gnRepl').checked) {
      const old = list.filter(p => p.date >= today()), onGarmin = old.filter(p => p.garmin && p.garmin.workoutId);
      if (!confirm(`Remplacer ${old.length} séance(s) à venir par le nouveau plan ?${onGarmin.length && isApp() ? `\n${onGarmin.length} d’entre elles sont dans ton calendrier Garmin : elles y seront supprimées aussi.` : ''}`)) return;
      list = list.filter(p => p.date < today());
      if (isApp()) for (const p of onGarmin) G.api.garmin_delete_workout(p.garmin.workoutId);
    }
    for (const x of pl) list.push({ id: Plan.newId(), date: x.date, w: x.w, gen: { week: x.week, phase: x.phase } });
    Plan.save(list); Store.kv.set(REF, o.vdot);
    if (!P.goal || Math.abs(P.goal.date - o.goalDate) > C.DAY || P.goal.d !== o.goalD) { P.goal = { d: o.goalD, t: o.goalT || Math.round(C.timeForVdot(o.goalD, o.vdot)), date: o.goalDate }; saveP(); }
    closeModal(); sessionStorage.setItem('ac-plan-all', '0'); route();
    toast(`<h3>Plan créé</h3><p>${pl.length} séances jusqu’au ${fDate(o.goalDate, { day: 'numeric', month: 'long' })}. Tu peux les envoyer à ta montre semaine par semaine.</p>`, 6000);
  }

  /* ------------------------------------------------------------ 4. bilan du plan (PDF) */
  function buildReport() {
    const list = Plan.all(), M = Plan.matches(), o = M.o; if (!list.length) return null;
    const first = Date.parse(list[0].date + 'T00:00'), last = Date.parse(list[list.length - 1].date + 'T23:00'), end = Math.min(last, Date.now());
    const weeks = new Map();
    for (const p of list) {
      const w = C.startOfWeek(Date.parse(p.date + 'T12:00')); if (!weeks.has(w)) weeks.set(w, { plan: 0, done: 0, n: 0, ok: 0, past: 0 });
      const x = weeks.get(w), a = M.act.get(p.id), c = M.cmp.get(p.id);
      x.plan += C.workoutSummary(p.w, o).dist / 1000; x.n++;
      if (p.date < today()) x.past++;
      if (a) { x.done += a.m.dist / 1000; x.ok++; }
    }
    const past = list.filter(p => p.date < today()), done = past.filter(p => M.act.get(p.id));
    const scores = done.map(p => (M.cmp.get(p.id) || {}).score).filter(s => s != null);
    const F0 = C.fitnessAt(runs, first, P.window), F1 = C.fitnessAt(runs, end, P.window);
    const race = runs.find(a => a.m.kind && a.m.kind.key === 'course' && Math.abs(a.start - last) < 4 * C.DAY);
    const ws = [...weeks.entries()].sort((x, y) => x[0] - y[0]);
    Charts.reset();
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bilan du plan</title><style>${REPORT_CSS}</style></head><body>
      <h1>Bilan du plan d’entraînement</h1><p class="sub">Du ${fDate(first)} au ${fDate(last)} · généré le ${fDate(Date.now())} par Analyse Course</p>
      <div class="tiles">${tile('Séances faites', `${done.length} / ${past.length}`, past.length ? Math.round(done.length / past.length * 100) + ' % des séances passées' : '')}
        ${tile('Respect moyen', scores.length ? Math.round(C.mean(scores)) + ' %' : '–', 'cibles d’allure et durées')}
        ${tile('Km prévus / faits', `${Math.round(C.sum(ws.map(w => w[1].plan)))} / ${Math.round(C.sum(ws.map(w => w[1].done)))}`)}
        ${tile('Niveau (VDOT)', `${fNum(F0.synth, 1)} → ${fNum(F1.synth, 1)}`, F0.synth && F1.synth ? fSigned(F1.synth - F0.synth, 1) + ' point(s)' : '')}</div>
      ${race ? `<div class="block"><h2>La course</h2><p><b>${esc(race.name)}</b> le ${fDate(race.start)} : <b>${fDur(race.m.moving)}</b> sur ${fKm(race.m.dist, 2)} km (${fPace(paceOf(race.m.dist, race.m.moving))} /km)${P.goal && Math.abs(P.goal.date - race.start) < 4 * C.DAY ? ` · objectif ${fDur(P.goal.t)} ${race.m.moving <= P.goal.t * race.m.dist / P.goal.d ? '<span class="ok">✓ atteint</span>' : '<span class="bad">manqué</span>'}` : ''}.</p></div>` : ''}
      <div class="block"><h2>Kilomètres faits par semaine</h2>${Charts.barChart({ labels: ws.map(w => fShort(w[0])), values: ws.map(w => w[1].done), tips: ws.map(() => ''), h: 150 })}</div>
      <div class="block"><h2>Semaine par semaine</h2><table><tr><th>Semaine du</th><th class="r">Prévu</th><th class="r">Fait</th><th class="r">Séances</th></tr>
        ${ws.map(([w, x]) => `<tr><td>${fDate(w, { day: 'numeric', month: 'long' })}</td><td class="r">${fNum(x.plan, 1)} km</td><td class="r"><b>${fNum(x.done, 1)} km</b></td><td class="r">${x.ok} / ${x.n}</td></tr>`).join('')}</table></div>
      <div class="block"><h2>Séances</h2><table><tr><th>Date</th><th>Séance</th><th class="r">Respect</th></tr>
        ${list.filter(p => p.date < today()).map(p => { const c = M.cmp.get(p.id); return `<tr><td>${fDate(Date.parse(p.date + 'T12:00'), { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>${esc(p.w.name)}</td><td class="r">${M.act.get(p.id) ? (c && c.score != null ? c.score + ' %' : 'faite') : '<span class="bad">manquée</span>'}</td></tr>`; }).join('')}</table></div>
      <p class="foot">Calculs : Analyse Course. Données personnelles, ne quittent pas ton ordinateur.</p></body></html>`;
    Charts.reset();
    return html;
  }
  function report() { const h = buildReport(); if (h) exportPdf(h, `Bilan du plan ${today()}.pdf`); }

  return { card, setRef, retune, apply, skip, generator, genPreview, genCreate, report, buildReport };
})();
