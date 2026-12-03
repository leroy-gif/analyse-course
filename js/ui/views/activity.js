/* =============================================================================
   VUE — Détail d'une sortie (mise en page façon Strava)
   -----------------------------------------------------------------------------
   En-tête : titre + chiffres clés, carte pleine largeur, profil d'altitude.
   Puis des ONGLETS (un seul affiché, mémorisé par sortie) :
     Aperçu       coach IA · séance prévue · fractionné · course · ressenti
     Analyse      courbes allure / FC · zones FC et dérive · zones d'allure · puissance · foulée
     Tours et km  kilomètres en barres (« splits ») · tours de la montre · meilleurs passages (médailles)
     Segments · Comparer (comparables, superposition, contrôle des chiffres) · Corriger / exporter
   ============================================================================= */
'use strict';

/* ---------- carte de la sortie : tracé coloré, bornes, survol lié aux courbes
   P.trackColor : 'uni' | 'allure' | 'fc' | 'pente' ; P.trackKm : bornes km + répétitions */
const TRACK_MODES = [['uni', 'Uni'], ['allure', 'Allure'], ['fc', 'FC'], ['pente', 'Pente']];
const GRADE_BINS = [[-0.06, '#2f7d5b', 'descente > 6 %'], [-0.02, '#66b38f', 'descente'], [0.02, '#a3a7ad', 'plat'], [0.06, '#f08c3a', 'montée'], [Infinity, '#d03b3b', 'montée > 6 %']];
const gradeColor = g => GRADE_BINS.find(b => g < b[0])[1];
const PACE_STEPS = 8;                                   // lent (bleu) → rapide (rouge)
const paceColor = f => `hsl(${Math.round(215 - Math.round(f * PACE_STEPS) * 215 / PACE_STEPS)},75%,46%)`;
/* Bornes de vitesse pour l'échelle de couleur : 5e et 95e centiles en mouvement */
function speedRange(m) {
  const v = []; for (let i = 0; i < m.vs.length; i += 5) if (m.mv[i] && m.vs[i] > 1.2) v.push(m.vs[i]);
  v.sort((x, y) => x - y);
  return v.length ? [v[Math.floor(v.length * 0.05)], v[Math.floor(v.length * 0.95)]] : [2, 4];
}
function actTrack(a, mode) {
  const m = a.m, n = a.lat.length, step = Math.max(1, Math.floor(n / 1500)), lat = [], lon = [], idx = [], col = mode === 'uni' ? null : [];
  const [lo, hi] = speedRange(m);
  for (let i = 0; i < n; i += step) {
    if (Number.isNaN(a.lat[i])) continue;
    lat.push(a.lat[i]); lon.push(a.lon[i]); idx.push(i);
    if (mode === 'allure') col.push(m.mv[i] && m.vs[i] > 1.2 ? paceColor(C.clamp((m.vs[i] - lo) / ((hi - lo) || 1), 0, 1)) : '#a3a7ad');
    else if (mode === 'fc') col.push(a.hr[i] ? ZCOL[C.zoneIdx(a.hr[i], PV.zb)] : '#a3a7ad');
    else if (mode === 'pente') col.push(gradeColor(m.grade[i]));
  }
  return { lat, lon, idx, col };
}
function trackMarks(a) {
  if (P.trackKm === false) return [];
  const m = a.m, out = [], km = Math.floor(m.dist / 1000), every = km > 30 ? 5 : km > 15 ? 2 : 1;
  const at = i => { while (i < a.lat.length && Number.isNaN(a.lat[i])) i++; return i < a.lat.length ? i : null; };
  let k = 1;
  for (let i = 0; i < a.d.length && k <= km; i++) if (a.d[i] - a.d[0] >= k * 1000) {
    const j = at(i); if (j != null && k % every === 0) out.push({ lat: a.lat[j], lon: a.lon[j], label: String(k), kind: 'km' });
    k++;
  }
  m.intervals.reps.forEach((r, q) => { const j = at(r.i0); if (j != null) out.push({ lat: a.lat[j], lon: a.lon[j], label: 'R' + (q + 1), kind: 'rep' }); });
  return out;
}
function trackLegend(a, mode) {
  if (mode === 'allure') { const [lo, hi] = speedRange(a.m); return `<span class="tl-grad"></span><span>${fPace(1000 / lo)} → ${fPace(1000 / hi)} /km</span>`; }
  if (mode === 'fc') return ZCOL.map((c, k) => `<span class="swb" style="background:${c}" data-tip="${ZNAME[k]} : ${zoneBpm(k)} bpm"></span>`).join('') + '<span>zones FC</span>';
  if (mode === 'pente') return GRADE_BINS.map(b => `<span class="swb" style="background:${b[1]}" data-tip="${b[2]}"></span>`).join('') + '<span>pente</span>';
  return '';
}
/* Info-bulle d'un point de la sortie (carte et courbes liées) */
function pointTip(a, p) {
  const m = a.m, sp = m.mv[p] && m.vs[p] > 1.2 ? m.vs[p] : null;
  return `<b>${fNum((a.d[p] - a.d[0]) / 1000, 2)} km</b> · ${fDur(m.tm[p])}`
    + (sp ? `<br>Allure : <b>${fPace(1000 / sp)} /km</b>` : '')
    + (a.hr[p] ? `<br>FC : <b>${a.hr[p]} bpm</b>` : '')
    + (m.hasAlt && m.altS ? `<br>Altitude : <b>${Math.round(m.altS[p])} m</b> · pente ${fSigned(m.grade[p] * 100, 0)} %` : '');
}
function actMap(a) {
  const mode = TRACK_MODES.some(x => x[0] === P.trackColor) ? P.trackColor : 'allure';
  const bar = `<div class="trackbar">${TRACK_MODES.filter(([k]) => k !== 'fc' || a.m.hasHR).filter(([k]) => k !== 'pente' || a.m.hasAlt)
      .map(([k, l]) => `<button class="${k === mode ? 'on' : ''}" onclick="P.trackColor='${k}';saveP();route()">${l}</button>`).join('')}
    <button class="${P.trackKm !== false ? 'on' : ''}" title="Bornes kilométriques et répétitions" onclick="P.trackKm=${P.trackKm === false};saveP();route()">Km</button>
    <span class="tl">${Replay.controls(a.id)}</span>
    ${mode !== 'uni' ? `<span class="tl">${trackLegend(a, mode)}</span>` : ''}</div>`;
  return `<div class="act-map">${Maps.view({ tracks: [actTrack(a, mode)], h: 380, marks: trackMarks(a), link: { key: a.id, tip: p => pointTip(a, p) } })}${bar}</div>`;
}
/* Profil d'altitude coloré par la pente (sous l'en-tête), lié à la carte */
function elevProfile(a, xs, idx) {
  const m = a.m; if (!m.hasAlt || !m.altS) return '';
  const ys = idx.map(i => m.altS[i]), fills = idx.map(i => gradeColor(m.grade[i]));
  return `<div class="card tight elev"><div class="flex pad" style="padding-bottom:0"><h2 style="margin:0">Profil d’altitude</h2><span class="right"></span>
      <span class="legend small">${GRADE_BINS.map(b => `<span><span class="swb" style="background:${b[1]}"></span>${b[2]}</span>`).join('')}</span></div>
    ${Charts.lineChart({ xs, series: [{ ys, color: 'var(--ink2)', label: 'Altitude', fmt: v => Math.round(v) + ' m', fills }], xFmt: v => v + ' km', tipX: (x, i) => `${fNum(x, 2)} km · pente ${fSigned(m.grade[idx[i]] * 100, 0)} %`, h: 130, yPad: 0.15, yFmt: v => Math.round(v), link: { key: a.id, idx } })}</div>`;
}

/* ---------- ressenti (noté par le coureur) + chaussures */
function noteCard(a) {
  const n = a.note || {}, shoes = Gear.all().filter(s => !s.retired || s.id === a.shoe);
  return `<div class="card"><div class="flex"><h2 style="margin:0">Ressenti</h2><span class="right"></span>
      ${shoes.length ? `<label class="inline">${Icons.shoe()} <select style="width:auto" onchange="setShoe('${a.id}',this.value)"><option value="">— aucune paire —</option>${shoes.map(s => `<option value="${s.id}" ${a.shoe === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>` : ''}</div>
    <div class="form">
      <label title="1 = très facile, 10 = effort maximal">Effort ressenti (1 à 10)<input type="range" min="1" max="10" value="${n.rpe || 5}" oninput="this.nextElementSibling.textContent=this.value" id="nRpe"><b>${n.rpe || '–'}</b></label>
      <label>Douleur<select id="nPain"><option value="non">Aucune</option><option value="legere" ${n.pain === 'legere' ? 'selected' : ''}>Légère</option><option value="forte" ${n.pain === 'forte' ? 'selected' : ''}>Forte</option></select></label>
      <label>Où ?<input id="nWhere" value="${esc(n.painWhere || '')}" placeholder="ex. genou droit"></label>
    </div>
    <label style="margin-top:10px">Commentaire<input id="nCom" value="${esc(n.comment || '')}" placeholder="sensations, conditions, sommeil…"></label>
    <div class="flex end"><span class="muted small">${n.rpe ? `Charge ressentie : ${Math.round(a.m.srpe)} (effort × minutes)` : 'Le coach IA tient compte de ton ressenti.'}</span><button onclick="saveNote('${a.id}')">Enregistrer</button></div></div>`;
}
async function saveNote(id) {
  const a = findAct(id);
  a.note = { rpe: +$('#nRpe').value, pain: $('#nPain').value, painWhere: $('#nWhere').value.trim(), comment: $('#nCom').value.trim() };
  await saveAct(a); recompute(); route(); toast('<h3>Ressenti enregistré</h3>', 2500);
}

/* ---------- fractionné */
function intervalsCard(m) {
  const iv = m.intervals; if (!iv.reps.length) return '';
  const drops = iv.recs.map(r => r.hrDrop60);
  return `<div class="card tight"><h2 class="pad">Fractionné : ${iv.reps.length} répétitions <span class="muted small">(détectées ${iv.source === 'tours' ? 'grâce aux tours de la montre' : 'à partir de la vitesse'})</span></h2>
    <div class="tiles pad">
      ${tile('Allure moyenne', fPace(iv.paceMean), `/km · écart-type ${Math.round(iv.paceSd)} s`)}
      ${tile('Évolution', fSigned(iv.fadePct, 1) + ' %', iv.fadePct > 3 ? 'les dernières plus lentes' : iv.fadePct < -3 ? 'les dernières plus rapides' : 'allure tenue', 'Allure du dernier tiers des répétitions comparée au premier tiers.')}
      ${iv.hrEndFirst ? tile('FC en fin de répétition', `${iv.hrEndFirst} → ${iv.hrEndLast}`, 'bpm, 1re → dernière') : ''}
      ${iv.hrr60 != null ? tile('Récupération cardiaque', `−${Math.round(iv.hrr60)} bpm`, 'en 60 s après chaque répétition', 'Plus la FC redescend vite, meilleure est la condition. Au-dessus de 25-30 bpm en 1 min : bonne récupération.') : ''}
    </div>
    <table><tr><th>#</th><th class="r">Durée</th><th class="r">Distance</th><th class="r">Allure</th><th class="r">Allure ajustée</th><th class="r">FC moy</th><th class="r">FC fin</th><th class="r">Récup.</th><th class="r">FC −60 s</th></tr>
    ${iv.reps.map((r, k) => `<tr><td>${k + 1}</td><td class="r">${fDur(r.dur)}</td><td class="r">${fKm(r.dist)} km</td><td class="r"><b>${fPace(r.pace)}</b></td><td class="r">${fPace(r.gap)}</td>
      <td class="r">${r.hr ? Math.round(r.hr) : '–'}</td><td class="r">${r.hrEnd || '–'}</td>
      <td class="r">${iv.recs[k] ? `${fDur(iv.recs[k].dur)} à ${fPace(iv.recs[k].pace)}` : ''}</td><td class="r">${drops[k] != null ? '−' + drops[k] : ''}</td></tr>`).join('')}
    </table></div>`;
}
/* ---------- course : gestion de l'allure */
function raceCard(a) {
  const r = a.m.race; if (!r) return '';
  const F = C.fitnessAt(runs.filter(x => x !== a), a.start - 1, P.window);
  const pred = F.synth ? C.timeForVdot(r.D, F.synth) : null;
  const verdict = r.splitPct < -1 ? 'négative (2e moitié plus rapide) : course bien gérée' : r.splitPct <= 2 ? 'régulière : très bonne gestion' : r.splitPct <= 5 ? 'légèrement positive : petit coup de mou en fin de course' : 'positive : départ probablement trop rapide';
  return `<div class="card"><h2>Analyse de course : ${r.label} en ${fDur(r.dur)}</h2>
    <div class="tiles">
      ${tile('Allure moyenne', fPace(r.avgPace), '/km')}
      ${tile('1re / 2e moitié', `${fDur(r.halves[0])} / ${fDur(r.halves[1])}`, `écart ${fSigned(r.splitPct, 1)} %`)}
      ${r.startPct != null ? tile('1er km', fSigned(r.startPct, 1) + ' %', r.startPct < -3 ? 'parti trop vite' : 'par rapport à la moyenne') : ''}
      ${r.lastPct != null ? tile('Dernier km', fSigned(r.lastPct, 1) + ' %', r.lastPct < 0 ? 'bon finish' : 'par rapport à la moyenne') : ''}
      ${pred ? tile('Prédit avant la course', fDur(pred), `réalisé ${fSigned(r.dur - pred, 0)} s`) : ''}
    </div>
    <p>Allure <b>${verdict}</b>.</p>
    ${r.kms.length >= 3 ? Charts.lineChart({ xs: r.kms.map((_, k) => k + 1), series: [{ ys: r.kms, color: 'var(--s1)', label: 'Allure du km', fmt: v => fPace(v) + ' /km' }],
      refs: [{ y: r.avgPace, label: 'moyenne ' + fPace(r.avgPace) }], invert: true, yFmt: fPace, xFmt: v => 'km ' + v, tipX: x => 'km ' + x, dots: true, h: 170 }) : ''}
  </div>`;
}
/* ---------- foulée */
function strideCard(m) {
  const y = m.dyn; if (!y.cad) return '';
  const bins = Object.entries(m.cadBins).filter(([, v]) => v.n >= 3).map(([p, v]) => ({ pace: +p, cad: v.cad })).sort((a, b) => b.pace - a.pace);
  return `<div class="card"><h2>Foulée</h2><div class="tiles">
    ${tile('Cadence', Math.round(y.cad), 'pas/min')}
    ${y.step ? tile('Longueur de pas', fNum(y.step, 2) + ' m', y.fromWatch ? 'mesurée par la montre' : 'calculée (vitesse ÷ cadence)') : ''}
    ${y.gct ? tile('Contact au sol', Math.round(y.gct) + ' ms', 'plus court = plus réactif') : ''}
    ${y.vo ? tile('Oscillation verticale', fNum(y.vo / 10, 1) + ' cm') : ''}
    ${y.vratio ? tile('Ratio vertical', fNum(y.vratio, 1) + ' %', 'oscillation ÷ longueur de pas, plus bas = plus économique') : ''}
  </div>
  ${bins.length >= 3 ? `<p class="small muted">Cadence selon l’allure (tu accélères surtout en allongeant le pas si la cadence varie peu) :</p>
    <table class="small"><tr><th>Allure</th>${bins.map(b => `<th class="r">${fPace(b.pace)}</th>`).join('')}</tr><tr><td>Cadence</td>${bins.map(b => `<td class="r">${Math.round(b.cad)}</td>`).join('')}</tr></table>` : ''}
  </div>`;
}
/* ---------- sorties comparables */
function comparablesCard(a) {
  const c = C.comparables(a, runs); if (!c.route.length && !c.session.length) return '';
  const isInt = a.m.kind && a.m.kind.key === 'fractionne';
  const row = b => { const m = b.m; return `<tr class="click${b === a ? ' sel' : ''}" onclick="location.hash='#/sortie/${b.id}'"><td>${fDate(b.start)}</td><td>${fKm(m.dist, 1)} km</td>
    <td class="r">${fPace(paceOf(m.dist, m.moving))}</td><td class="r">${fPace(1000 / m.gapSpeed)}</td><td class="r">${m.avgHr ? Math.round(m.avgHr) : '–'}</td>
    ${isInt ? `<td class="r">${m.intervals.reps.length ? fPace(m.intervals.paceMean) : '–'}</td><td class="r">${m.intervals.hrr60 != null ? '−' + Math.round(m.intervals.hrr60) : '–'}</td>` : `<td class="r">${m.decoupling != null ? fNum(m.decoupling, 1) + ' %' : '–'}</td>`}</tr>`; };
  const table = (title, list) => list.length ? `<h3>${title}</h3><table><tr><th>Date</th><th>Distance</th><th class="r">Allure</th><th class="r">Ajustée</th><th class="r">FC</th>${isInt ? '<th class="r">Allure répét.</th><th class="r">Récup. FC</th>' : '<th class="r">Dérive</th>'}</tr>
    ${[a, ...list].sort((x, y) => y.start - x.start).map(row).join('')}</table>` : '';
  return `<div class="card"><h2>Sorties comparables</h2>${table('Même parcours', c.route)}${table('Même type de séance (' + esc(a.m.kind.label) + ')', c.session)}
    <p class="muted small note">À FC égale, une allure plus rapide = progrès. La ligne surlignée est cette sortie.</p></div>`;
}

/* ---------- puissance */
function powerCard(a) {
  const p = a.m.power; if (!p) return '';
  const cp = currentCP(), z = cp ? C.powerZones(a, cp.cp) : null, kg = P.poids;
  const re = kg ? a.m.speed / (p.avg / kg) : null;
  return `<div class="card"><h2>Puissance</h2><div class="tiles">
    ${tile('Moyenne', Math.round(p.avg) + ' W', kg ? fNum(p.avg / kg, 2) + ' W/kg' : 'renseigne ton poids pour les W/kg')}
    ${tile('Normalisée (NP)', Math.round(p.np) + ' W', 'tient compte des variations', 'Puissance « équivalente » d’un effort irrégulier (moyenne glissante 30 s, à la puissance 4).')}
    ${tile('Maximum', Math.round(p.max) + ' W')}
    ${cp ? tile('Intensité', fNum(p.np / cp.cp * 100, 0) + ' %', `de ta puissance critique (${Math.round(cp.cp)} W)`) : ''}
    ${re ? tile('Efficacité', fNum(re, 2), 'vitesse ÷ (W/kg) — plus haut = plus économique', 'Running Effectiveness : autour de 0,98-1,05 chez la plupart des coureurs.') : ''}
  </div>
  <table class="small"><tr><th>Meilleure puissance sur</th>${Object.keys(p.curve).map(D => `<th class="r">${C.powerDurLabel(+D)}</th>`).join('')}</tr>
    <tr><td>Watts</td>${Object.values(p.curve).map(w => `<td class="r">${Math.round(w)}</td>`).join('')}</tr></table>
  ${z ? `<h3>Temps par zone de puissance</h3>${zoneBarGeneric(z, C.PZONES.map(x => x.l), ZCOL, k => `${Math.round(C.PZONES[k].lo * cp.cp)}${k < 4 ? '–' + Math.round(C.PZONES[k + 1].lo * cp.cp) : '+'} W`)}` : '<p class="muted small">Zones de puissance : il faut des efforts de 3 à 20 min dans les 90 derniers jours pour estimer ta puissance critique.</p>'}
  </div>`;
}
/* ---------- zones d'allure */
function paceZonesCard(a) {
  const vdot = currentVdot(); if (!vdot) return '';
  const z = C.paceZones(a, vdot), lim = C.paceZoneLimits(vdot);
  const range = k => k === 0 ? `plus lent que ${fPace(1000 / lim[1])} /km` : k === lim.length - 1 ? `plus rapide que ${fPace(1000 / lim[k])} /km` : `${fPace(1000 / lim[k + 1])} – ${fPace(1000 / lim[k])} /km`;
  return `<div class="card"><h2>Temps par zone d’allure <span class="muted small normal">(VDOT ${fNum(vdot, 1)}, allure ajustée à la pente)</span></h2>${zoneBarGeneric(z, C.PACE_ZONES.map(x => x.l), PCOL, range)}</div>`;
}
/* Zones d'allure en bandes de fond de la courbe (s/km) : de la plus lente à la plus rapide */
function paceBands() {
  const vdot = currentVdot(); if (!vdot) return [];
  const lim = C.paceZoneLimits(vdot), n = lim.length, pace = k => 1000 / lim[k];
  return C.PACE_ZONES.map((z, k) => ({ from: k === 0 ? 3600 : pace(k), to: k === n - 1 ? 60 : pace(k + 1), color: PCOL[k], label: z.l }));
}
/* ---------- segments de cette sortie */
function segmentsCard(a) {
  if (!a.lat.length) return '';
  const list = Segs.inActivity(a);
  return `<div class="card"><h2>Segments</h2>
    ${list.length ? `<table><tr><th>Segment</th><th class="r">Temps</th><th class="r">Allure</th><th class="r">FC</th><th class="r">Classement</th></tr>
      ${list.map(x => `<tr class="click" onclick="sessionStorage.setItem('ac-seg','${x.s.id}');location.hash='#/segments'"><td>${esc(x.s.name)}</td><td class="r"><b>${fDur(x.p.time)}</b></td><td class="r">${fPace(x.p.pace)}</td><td class="r">${x.p.hr ? Math.round(x.p.hr) : '–'}</td><td class="r">${x.pr ? Icons.i('trophy') + ' record' : `${x.rank} / ${x.total}`}</td></tr>`).join('')}</table>` : '<p class="muted small">Aucun de tes segments sur cette sortie.</p>'}
    <details><summary class="small">Créer un segment depuis cette sortie</summary><div class="form" style="margin-top:8px">
      <label>Du km<input id="sgA" type="number" step="0.01" min="0" value="0"></label>
      <label>Au km<input id="sgB" type="number" step="0.01" min="0" value="${fNum(Math.min(1, a.m.dist / 1000), 2).replace(',', '.')}"></label>
      <label>Nom<input id="sgN" placeholder="ex. Montée du parc"></label>
      <button onclick="createSegment('${a.id}')">Créer</button></div>
      <p class="muted small">Repère les kilomètres sur la courbe d’altitude ou d’allure ci-dessus.</p></details></div>`;
}
/* ---------- superposer une autre sortie */
function compareCard(a) {
  const others = runs.filter(b => b !== a);
  if (!others.length) return '';
  const cmp = C.comparables(a, runs), pref = [...cmp.route, ...cmp.session];
  const opts = [...pref, ...others.filter(b => !pref.includes(b)).slice(0, 60)];
  const selId = sessionStorage.getItem('ac-cmp-' + a.id), b = selId && findAct(selId);
  let charts = '';
  if (b) {
    const D = Math.min(a.m.dist, b.m.dist), xs = [], sA = [], sB = [], hA = [], hB = [];
    const at = (x, dist) => { let lo = 0, hi = x.d.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x.d[m] < dist) lo = m; else hi = m; } return hi; };
    for (let dist = 50; dist <= D; dist += 50) {
      const i = at(a, dist), j = at(b, dist);
      xs.push(dist / 1000);
      sA.push(a.m.vs[i] > 1.2 ? 1000 / a.m.vs[i] : NaN); sB.push(b.m.vs[j] > 1.2 ? 1000 / b.m.vs[j] : NaN);
      hA.push(a.hr[i] || NaN); hB.push(b.hr[j] || NaN);
    }
    const lbl = x => fShort(x.start);
    charts = `${Charts.lineChart({ xs, invert: true, yFmt: fPace, xFmt: v => v + ' km', tipX: v => fNum(v, 2) + ' km', h: 190, series: [
        { ys: sA, color: 'var(--s1)', label: 'Cette sortie (' + lbl(a) + ')', fmt: v => fPace(v) + ' /km' },
        { ys: sB, color: 'var(--s2)', label: 'Comparée (' + lbl(b) + ')', fmt: v => fPace(v) + ' /km' }] })}
      ${a.m.hasHR && b.m.hasHR ? Charts.lineChart({ xs, xFmt: v => v + ' km', tipX: v => fNum(v, 2) + ' km', h: 160, series: [
        { ys: hA, color: 'var(--s1)', label: 'FC cette sortie', fmt: v => Math.round(v) + ' bpm' },
        { ys: hB, color: 'var(--s2)', label: 'FC comparée', fmt: v => Math.round(v) + ' bpm' }] }) : ''}
      <p class="small">Sur ${fKm(D, 1)} km : ${fPace(paceOf(a.m.dist, a.m.moving))} /km${a.m.avgHr ? ` à ${Math.round(a.m.avgHr)} bpm` : ''} contre ${fPace(paceOf(b.m.dist, b.m.moving))} /km${b.m.avgHr ? ` à ${Math.round(b.m.avgHr)} bpm` : ''} (moyennes de chaque sortie entière).</p>`;
  }
  return `<div class="card"><div class="flex"><h2 style="margin:0">Superposer une autre sortie</h2><span class="right"></span>
    <select style="width:auto;max-width:420px" onchange="sessionStorage.setItem('ac-cmp-${a.id}',this.value);route()"><option value="">— choisir —</option>
    ${opts.map(x => `<option value="${x.id}" ${b === x ? 'selected' : ''}>${pref.includes(x) ? '★ ' : ''}${fDate(x.start)} · ${esc(x.name)} · ${fKm(x.m.dist, 1)} km</option>`).join('')}</select></div>
    ${b ? charts : '<p class="muted small">★ = même parcours ou même type de séance.</p>'}</div>`;
}
/* ---------- contrôle des chiffres : appli ↔ montre ↔ Garmin Connect (check.js) */
const CHECK_SRC = { montre: 'Montre (fichier)', garmin: 'Garmin Connect' };
function checkValue(key, v) {
  if (v == null || !Number.isFinite(v)) return '–';
  return key === 'dist' ? fKm(v, 2) + ' km' : key === 'time' ? fDur(v) : key === 'vo2' ? fNum(v, 1) : Math.round(v) + (key === 'ascent' ? ' m' : ' bpm');
}
function checkDiff(key, d) {
  if (d == null) return '';
  return key === 'dist' ? fSigned(d, 0) + ' m' : key === 'time' ? fSigned(d, 0) + ' s' : key === 'vo2' ? fSigned(d, 1) : fSigned(d, 0);
}
function checkCard(a) {
  if (a.edited && (a.watch || a.garmin)) return `<details class="card"><summary><b>Contrôle des chiffres</b></summary><p class="muted small">Sortie corrigée dans l’appli : elle ne se compare plus aux résumés d’origine.</p></details>`;
  const rows = C.checkActivity(a); if (!rows.length) return '';
  const srcs = Object.keys(CHECK_SRC).filter(s => rows.some(r => r.refs.some(x => x.src === s)));
  const bad = rows.filter(r => r.refs.some(x => x.ok === false));
  const cell = (r, s) => {
    const x = r.refs.find(y => y.src === s); if (!x) return '<td class="r muted">–</td>';
    const d = x.diff != null && !r.info ? ` <span class="${x.ok === false ? 'warn' : 'muted'}">${x.ok === false ? Icons.i('alert') + ' ' : ''}${checkDiff(r.key, x.diff)}</span>` : '';
    return `<td class="r">${checkValue(r.key, x.v)}${d}</td>`;
  };
  return `<details class="card"${bad.length ? ' open' : ''}><summary><b>Contrôle des chiffres</b> <span class="muted small">— ${bad.length ? `${bad.length} écart(s) à expliquer` : 'l’appli retrouve les chiffres de ta montre ✓'}</span></summary>
    <table class="small"><tr><th>Mesure</th><th class="r">Appli</th>${srcs.map(s => `<th class="r">${CHECK_SRC[s]}</th>`).join('')}</tr>
    ${rows.map(r => `<tr><td>${r.label}</td><td class="r"><b>${checkValue(r.key, r.app)}</b></td>${srcs.map(s => cell(r, s)).join('')}</tr>${r.why ? `<tr><td></td><td colspan="${srcs.length + 1}" class="muted">↳ ${esc(r.why)}</td></tr>` : ''}`).join('')}
    </table>
    <p class="muted small note">Entre parenthèses : écart de l’appli (appli − référence). Tolérances : distance 1 %, temps 3 %, FC ±3 bpm, dénivelé 15 %. Le VO2max est indiqué pour information (modèles différents).</p></details>`;
}
/* ---------- corriger / exporter */
function toolsCard(a, open = false) {
  return `<details class="card"${open ? ' open' : ''}><summary><b>Corriger ou exporter cette sortie</b></summary>
    <h3>Rogner (montre oubliée en marche, début raté…)</h3>
    <div class="form"><label>Garder du km<input id="crA" type="number" step="0.01" min="0" value="0"></label>
      <label>au km<input id="crB" type="number" step="0.01" min="0" value="${(a.m.dist / 1000).toFixed(2)}"></label><button onclick="editAct('${a.id}','crop')">Rogner</button></div>
    <h3>Corriger la distance (tapis mal étalonné…)</h3>
    <div class="form"><label>Vraie distance (km)<input id="crD" type="number" step="0.01" min="0.2" value="${(a.m.dist / 1000).toFixed(2)}"></label><button onclick="editAct('${a.id}','dist')">Corriger</button></div>
    <h3>Type d’activité</h3>
    <p><label class="check"><input type="checkbox" ${a.isRun ? 'checked' : ''} onchange="editAct('${a.id}','type',this.checked)"> C’est une sortie de course à pied (sinon : ignorée dans les analyses)</label></p>
    ${a.orig ? `<p><button onclick="editAct('${a.id}','undo')">Annuler toutes les corrections</button></p>` : ''}
    <h3>Exporter</h3>
    <p class="flex">${a.lat.length ? `<button onclick="exportAct('${a.id}','gpx')">GPX</button>` : ''}<button onclick="exportAct('${a.id}','tcx')">TCX</button><button onclick="exportAct('${a.id}','png')">Image récap (PNG)</button><button class="primary" onclick="exportAct('${a.id}','story')">Image story à partager</button>
      <span class="muted small">GPX/TCX : importables dans Strava, Garmin Connect, etc.</span></p></details>`;
}
async function editAct(id, op, v) {
  const a = findAct(id);
  try {
    if (op === 'crop') C.crop(a, parseFloat($('#crA').value) * 1000, parseFloat($('#crB').value) * 1000);
    if (op === 'dist') C.scaleDist(a, parseFloat($('#crD').value) * 1000);
    if (op === 'type') { a.isRun = v; a.sportLabel = v ? 'Course à pied' : 'Autre sport'; }
    if (op === 'undo') C.undoEdits(a);
  } catch (e) { return alert('Impossible : ' + e.message); }
  delete a._slim; await saveAct(a); recompute(); route();
  toast('<h3>Sortie corrigée</h3><p>Analyses recalculées.</p>', 3000);
}
async function exportAct(id, fmt) {
  const a = findAct(id), base = `${isoDate(a.start)} ${a.name}`.replace(/[\\/:*?"<>|]+/g, '-');
  try {
    if (fmt === 'gpx') await saveBlob(base + '.gpx', new Blob([C.toGPX(a)], { type: 'application/gpx+xml' }));
    if (fmt === 'tcx') await saveBlob(base + '.tcx', new Blob([C.toTCX(a)], { type: 'application/xml' }));
    if (fmt === 'png') await shareImage(base + '.png', await recapImage(a));
    if (fmt === 'story') await shareImage(base + ' (story).png', await storyImage(a));
  } catch (e) { alert('Export impossible : ' + e.message); }
}
/* Image récap 1080 × 1350 (tracé + chiffres clés), sans fond de carte */
function recapImage(a) {
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), m = a.m;
  const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, '#0d366b'); grd.addColorStop(1, '#0b0b0b');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f0efec'; g.font = '600 56px Segoe UI, system-ui, sans-serif'; g.fillText(a.name.slice(0, 32), 70, 120);
  g.font = '34px Segoe UI, system-ui, sans-serif'; g.fillStyle = '#c3c2b7'; g.fillText(fDateTime(a.start), 70, 175);
  if (a.lat.length) { // tracé
    const s = Maps.slim(a); let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    s.lat.forEach((la, i) => { y0 = Math.min(y0, la); y1 = Math.max(y1, la); x0 = Math.min(x0, s.lon[i]); x1 = Math.max(x1, s.lon[i]); });
    const k = Math.cos((y0 + y1) / 2 * Math.PI / 180), bw = (x1 - x0) * k || 1e-6, bh = (y1 - y0) || 1e-6, sc = Math.min(820 / bw, 620 / bh);
    const ox = (W - bw * sc) / 2, oy = 230 + (680 - bh * sc) / 2;
    g.beginPath(); s.lat.forEach((la, i) => { const x = ox + (s.lon[i] - x0) * k * sc, y = oy + (y1 - la) * sc; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = '#86b6ef'; g.lineWidth = 9; g.lineJoin = g.lineCap = 'round'; g.stroke();
  }
  const stats = [['Distance', fKm(m.dist) + ' km'], ['Temps', fDur(m.moving)], ['Allure', fPace(paceOf(m.dist, m.moving)) + ' /km'],
    ['Dénivelé', m.ascent != null ? '+' + Math.round(m.ascent) + ' m' : '–'], ['FC moyenne', m.avgHr ? Math.round(m.avgHr) + ' bpm' : '–'], ['Séance', m.kind ? m.kind.label : '']];
  stats.forEach(([k, v], i) => {
    const x = 70 + (i % 3) * 330, y = 1000 + Math.floor(i / 3) * 150;
    g.fillStyle = '#c3c2b7'; g.font = '30px Segoe UI, system-ui, sans-serif'; g.fillText(k, x, y);
    g.fillStyle = '#f0efec'; g.font = '600 50px Segoe UI, system-ui, sans-serif'; g.fillText(String(v).slice(0, 14), x, y + 60);
  });
  g.fillStyle = '#898781'; g.font = '26px Segoe UI, system-ui, sans-serif'; g.fillText('Analyse Course', 70, H - 50);
  return new Promise(res => cv.toBlob(res, 'image/png'));
}
/* Image « story » 1080 × 1920 (Instagram, WhatsApp) façon Strava : fond orange, tracé blanc, gros chiffres */
function storyImage(a) {
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), m = a.m, F = 'Segoe UI, system-ui, -apple-system, sans-serif';
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#f26a21'); grd.addColorStop(1, '#a3300a');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `600 40px ${F}`; g.globalAlpha = 0.85; g.fillText(fDate(a.start, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase(), 90, 170); g.globalAlpha = 1;
  g.font = `700 76px ${F}`; g.fillText(a.name.slice(0, 26), 90, 262);
  if (a.lat.length) {                                                  // tracé blanc, centré
    const s = Maps.slim(a); let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
    s.lat.forEach((la, i) => { y0 = Math.min(y0, la); y1 = Math.max(y1, la); x0 = Math.min(x0, s.lon[i]); x1 = Math.max(x1, s.lon[i]); });
    const k = Math.cos((y0 + y1) / 2 * Math.PI / 180), bw = (x1 - x0) * k || 1e-6, bh = (y1 - y0) || 1e-6, sc = Math.min(860 / bw, 760 / bh);
    const ox = (W - bw * sc) / 2, oy = 360 + (800 - bh * sc) / 2;
    g.beginPath(); s.lat.forEach((la, i) => { const x = ox + (s.lon[i] - x0) * k * sc, y = oy + (y1 - la) * sc; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 22; g.lineJoin = g.lineCap = 'round'; g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 12; g.stroke();
  }
  const stats = [['Distance', fKm(m.dist) + ' km'], ['Allure', fPace(paceOf(m.dist, m.moving)) + ' /km'], ['Temps', fDur(m.moving)]];
  if (m.ascent != null && m.ascent >= 20) stats.push(['Dénivelé', '+' + Math.round(m.ascent) + ' m']);
  stats.forEach(([k, v], i) => {
    const y = 1290 + i * 150;
    g.font = `500 36px ${F}`; g.globalAlpha = 0.8; g.fillText(k, 90, y); g.globalAlpha = 1;
    g.font = `600 92px Bahnschrift, "DIN Alternate", ${F}`; g.fillText(v, 90, y + 92);       // chiffres façon montre
  });
  g.font = `600 32px ${F}`; g.globalAlpha = 0.8; g.fillText('ANALYSE COURSE', 90, H - 80); g.globalAlpha = 1;
  return new Promise(res => cv.toBlob(res, 'image/png'));
}
/* Partager une image : menu de partage du téléphone (iPhone), sinon enregistrement du fichier */
async function shareImage(name, blob) {
  const file = new File([blob], name, { type: 'image/png' });
  if (typeof Mobile !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {   // appli iPhone seulement
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  await saveBlob(name, blob);
}

/* ---------- kilomètres façon « Splits » de Strava : une barre par km, longueur selon la vitesse */
function splitsCard(m) {
  const sp = m.splits.filter(s => s.dur > 0 && s.dist > 0);
  if (sp.length < 2) return '';
  const v = sp.map(s => s.dist / s.dur), lo = Math.min(...v) * 0.85, hi = Math.max(...v);
  const w = x => Math.round(30 + 70 * (x - lo) / ((hi - lo) || 1));
  return `<div class="card tight"><h2 class="pad">Kilomètres</h2><table class="splits">
    <tr><th>Km</th><th>Allure</th><th class="r">Ajustée</th><th class="r">Dénivelé</th><th class="r">FC</th></tr>
    ${sp.map((s, i) => `<tr><td>${s.dist === 1000 ? s.km : fNum(s.km, 2)}</td>
      <td class="sp-cell"><div class="sp-bar" style="width:${w(v[i])}%"><b>${fPace(paceOf(s.dist, s.dur))}</b></div></td>
      <td class="r muted">${fPace(s.gap)}</td><td class="r">${s.elev != null ? fSigned(s.elev, 0) + ' m' : '–'}</td><td class="r">${s.hr ? Math.round(s.hr) : '–'}</td></tr>`).join('')}
    </table></div>`;
}
/* ---------- meilleurs passages de la sortie, avec médailles (record, 2e, 3e meilleur temps) */
function effortsCard(a) {
  const m = a.m, medal = new Map((m.medals || []).map(x => [x.D, x.rank]));
  return `<div class="card tight"><h2 class="pad">Meilleurs passages dans cette sortie</h2>
    <table><tr><th>Distance</th><th class="r">Temps</th><th class="r">Allure</th><th class="r">VDOT</th></tr>
    ${m.efforts.map(e => { const r = medal.get(e.D); return `<tr><td>${r ? MEDAL[r][0] + ' ' : ''}${e.l}${r ? ` <span class="muted small">${MEDAL[r][1].toLowerCase()}</span>` : ''}</td>
      <td class="r"><b>${fDur(e.dur)}</b></td><td class="r">${fPace(paceOf(e.D, e.dur))}</td><td class="r">${e.D >= 3000 ? fNum(e.vdot, 1) : '–'}</td></tr>`; }).join('')}
    </table>
    ${a.isRun ? `<p class="pad"><label class="check"><input type="checkbox" ${a.isRace ? 'checked' : ''} onchange="setRace('${a.id}',this.checked)"> C’était une course ou un test à fond (référence pour les prédictions)</label></p>` : ''}</div>`;
}
/* ---------- tours enregistrés par la montre */
function lapsCard(a) {
  if (a.laps.length < 2) return '';
  return `<div class="card tight"><h2 class="pad">Tours (montre)</h2>
    <table><tr><th>Tour</th><th class="r">Distance</th><th class="r">Temps</th><th class="r">Allure</th><th class="r">FC</th></tr>
    ${a.laps.map((l, i) => `<tr><td>${i + 1}</td><td class="r">${fKm(l.dist)}</td><td class="r">${fDur(l.dur)}</td><td class="r">${fPace(paceOf(l.dist, l.dur))}</td><td class="r">${l.hr ? Math.round(l.hr) : '–'}</td></tr>`).join('')}
    </table></div>`;
}

/* ---------- faits marquants (façon « Highlights » de Strava) : records, séance du plan,
   segments, plus longue sortie depuis longtemps, course */
function highlights(a) {
  const m = a.m, out = [];
  for (const x of (m.medals || []).sort((p, q) => p.rank - q.rank || q.D - p.D).slice(0, 3))
    out.push([Icons.medal(x.rank), x.rank === 1 ? `Record sur ${x.l} : <b>${fDur(x.dur)}</b>` : `${x.rank}<sup>e</sup> meilleur temps sur ${x.l} : <b>${fDur(x.dur)}</b>`]);
  const p = a.isRun ? Plan.forAct(a) : null, c = p && Plan.matches().cmp.get(p.id);
  if (p && c && c.score != null) out.push([Icons.i('target'), `Séance du plan « ${esc(p.w.name)} » respectée à <b>${c.score} %</b>`]);
  if (a.isRun && a.lat.length) for (const s of Segs.inActivity(a).filter(x => x.pr).slice(0, 2)) out.push([Icons.i('trophy'), `Record sur le segment « ${esc(s.s.name)} » : <b>${fDur(s.p.time)}</b>`]);
  if (a.isRun && m.dist >= 5000) {
    const before = runs.filter(x => x.start < a.start), longer = before.find(x => x.m.dist >= m.dist);   // runs : du plus récent au plus ancien
    const weeks = longer ? Math.floor((a.start - longer.start) / (7 * C.DAY)) : null;
    if (!longer && before.length >= 5) out.push([Icons.kind('longue'), 'Ta plus longue sortie']);
    else if (weeks >= 4) out.push([Icons.kind('longue'), `Plus longue sortie depuis ${weeks} semaines`]);
  }
  if (m.race) out.push([Icons.i('flag'), `Course : ${m.race.label} en <b>${fDur(m.race.dur)}</b>`]);
  return out;
}
function highlightsHtml(a) {
  const h = highlights(a); if (!h.length) return '';
  return `<ul class="highlights">${h.slice(0, 5).map(([ic, t]) => `<li><span class="hl-ic">${ic}</span><span>${t}</span></li>`).join('')}</ul>`;
}
/* ---------- tous les chiffres de la sortie (onglet Analyse) */
function allNumbersCard(a) {
  const m = a.m, row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  return `<div class="card"><h2>Tous les chiffres</h2><div class="more-stats">
    ${row('Vitesse moyenne', fNum(m.speed * 3.6, 1) + ' km/h')}${m.hasAlt ? row('Allure ajustée à la pente', fPace(1000 / m.gapSpeed) + ' /km') : ''}
    ${row('Temps en mouvement', fDur(m.moving))}${row('Temps total', fDur(m.elapsed))}
    ${row('Dénivelé positif', m.ascent != null ? Math.round(m.ascent) + ' m' : '–')}${m.descent != null ? row('Descente', '−' + Math.round(m.descent) + ' m') : ''}
    ${row('FC moyenne', m.avgHr ? Math.round(m.avgHr) + ' bpm' : '–')}${row('FC max', m.maxHr ? m.maxHr + ' bpm' : '–')}
    ${m.dyn.cad ? row('Cadence', Math.round(m.dyn.cad) + ' pas/min') : ''}${m.power ? row('Puissance moyenne', Math.round(m.power.avg) + ' W') : ''}
    ${row('Charge', `${Math.round(m.load)} ${m.loadFromPace ? '(via allure)' : 'TRIMP'}`)}${row('VO2max estimé', fNum(m.vo2, 1))}
  </div></div>`;
}

/* ---------- onglets de la page (façon Strava) : un seul affiché à la fois, mémorisé par sortie */
const ACT_TABS = [['apercu', 'Aperçu'], ['analyse', 'Analyse'], ['tours', 'Tours et km'], ['segments', 'Segments'], ['comparer', 'Comparer'], ['outils', 'Corriger / exporter']];
function actTab(a) {
  const [id, t] = (sessionStorage.getItem('ac-acttab') || '').split('|');
  return id === a.id && ACT_TABS.some(x => x[0] === t) ? t : 'apercu';
}
function setActTab(id, t) { sessionStorage.setItem('ac-acttab', id + '|' + t); route(); }

/* opts.all : tous les onglets à la suite, sans barre d'onglets (pages figées : accès téléphone, carnet PDF — phone.js) */
function viewActivity(id, opts = {}) {
  const a = findAct(id); if (!a) return '<p>Sortie introuvable. <a href="#/sorties">Retour</a></p>';
  const m = a.m, n = a.t.length, step = Math.max(1, Math.floor(n / 900));
  const xs = [], pace = [], gap = [], hr = [], idx = [];   // idx : indice dans l'activité (survol lié à la carte)
  for (let i = 0; i < n; i += step) {
    xs.push(a.d[i] / 1000); idx.push(i);
    const ok = m.mv[i] && m.vs[i] > 1.2;
    pace.push(ok ? 1000 / m.vs[i] : NaN);
    gap.push(ok && m.hasAlt ? 1000 / (m.vs[i] * C.gradeFactor(m.grade[i])) : NaN);
    hr.push(a.hr[i] || NaN);
  }
  const lk = { key: a.id, idx };
  const pv = pace.filter(Number.isFinite).sort((x, y) => x - y);
  const lo = pv[Math.floor(pv.length * 0.02)], hi = pv[Math.floor(pv.length * 0.98)];
  const clip = arr => arr.map(p => Number.isFinite(p) ? C.clamp(p, lo, hi) : NaN);
  const tipKm = x => `${fNum(x, 2)} km`;
  const dec = m.decoupling, steady = m.paceCv != null && m.paceCv < 0.08;
  const decTxt = dec == null ? '' : dec < 5 ? 'stable : bonne endurance à cette allure' : dec < 10 ? 'dérive modérée' : 'forte dérive : allure trop élevée pour ta forme actuelle, chaleur ou fatigue';
  const w = a.weather;

  // ---- 1. en-tête (façon Strava) : titre, ton commentaire, 3 gros chiffres, une ligne secondaire,
  //         faits marquants ; puis la carte sur toute la largeur. Le reste des chiffres : onglet Analyse.
  const big = (k, v, u = '') => `<div class="bs"><b>${v}</b><span>${k}${u ? ` <i>${u}</i>` : ''}</span></div>`;
  const sec = [m.ascent != null ? `<b>+${Math.round(m.ascent)} m</b> D+` : '', m.avgHr ? `<b>${Math.round(m.avgHr)}</b> bpm moy.` : '',
    m.maxHr ? `<b>${m.maxHr}</b> bpm max` : '', m.dyn.cad ? `<b>${Math.round(m.dyn.cad)}</b> pas/min` : '',
    m.hasAlt ? `<b>${fPace(1000 / m.gapSpeed)}</b> /km ajustée` : '', `<b>${fDur(m.elapsed)}</b> temps total`].filter(Boolean);
  const note = a.note || {};
  const header = `<div class="act-info card">
      <div class="act-top"><div class="muted small">${fDateTime(a.start)}${a.place ? ` · ${esc(a.place)}` : ''}${w ? ` · ${fNum(w.temp, 0)} °C` : ''}</div>
        <span class="right"></span><button class="link" title="Renommer" onclick="renameAct('${a.id}')">${Icons.i('pencil')}</button>
        <button title="Image story à partager (Instagram, WhatsApp…)" onclick="exportAct('${a.id}','story')">${Icons.i('share')} Partager</button></div>
      <h1 class="act-title">${esc(a.name)}</h1>
      ${note.comment || note.rpe ? `<p class="act-desc">${note.comment ? esc(note.comment) : ''}${note.rpe ? `<span class="muted">${note.comment ? ' · ' : ''}effort ressenti ${note.rpe}/10</span>` : ''}</p>` : ''}
      <div class="act-tags"><span class="pill kind-pill" style="border-color:${kindColor(a)};color:${kindColor(a)}">${a.isRun ? Icons.kind(m.kind && m.kind.key) : Icons.other()}<span style="color:var(--ink)">${esc(a.isRun && m.kind ? m.kind.label : a.sportLabel)}</span></span>${a.isRace ? `<span class="pill">${Icons.i('flag')} course/test</span>` : ''}${a.shoe && Gear.get(a.shoe) ? `<span class="pill">${Icons.shoe()} ${esc(Gear.get(a.shoe).name)}</span>` : ''}</div>
      <div class="big-stats">${big('Distance', fKm(m.dist), 'km')}${big('Allure', fPace(paceOf(m.dist, m.moving)), '/km')}${big('Temps', fDur(m.moving))}</div>
      <div class="sec-stats">${sec.join('<i>·</i>')}</div>
      ${highlightsHtml(a)}
    </div>
    ${a.lat.length ? actMap(a) : ''}`;

  // ---- 2. contenu de chaque onglet
  const hrCard = m.hasHR ? `<div class="card"><h2>Temps par zone cardiaque</h2>${zoneBar(m.zones)}
      ${dec != null ? `<p style="margin:16px 0 0"><b>Dérive cardiaque : ${fNum(dec, 1)} %</b> — ${decTxt}.${steady ? '' : ' <span class="muted">(sortie à allure variable : indicateur peu fiable ici)</span>'}</p>
      <p class="muted small note">Compare le rapport allure ajustée / FC de la 1<sup>re</sup> et de la 2<sup>e</sup> moitié. Sous 5 % sur une sortie régulière, l’endurance à cette allure est acquise.</p>` : ''}</div>` : '';
  const bands = a.isRun ? paceBands() : [];
  const curves = `<div class="card"><h2>Allure (min/km)${bands.length ? ' <span class="muted small normal">— en fond : tes zones d’allure</span>' : ''}</h2>${Charts.lineChart({ xs, invert: true, yFmt: fPace, xFmt: v => v + ' km', tipX: tipKm, h: 220, link: lk, bands, series: [
      { ys: clip(pace), color: 'var(--s1)', label: 'Allure', fmt: v => fPace(v) + ' /km' },
      ...(m.hasAlt ? [{ ys: clip(gap), color: 'var(--s2)', label: 'Allure ajustée à la pente', fmt: v => fPace(v) + ' /km', dash: true }] : [])] })}</div>
    ${m.hasHR ? `<div class="card"><h2>Fréquence cardiaque (bpm)</h2>${Charts.lineChart({ xs, series: [{ ys: hr, color: 'var(--s2)', label: 'FC', fmt: v => Math.round(v) + ' bpm' }], xFmt: v => v + ' km', tipX: tipKm, h: 170, link: lk })}
      ${m.hrFix ? `<p class="muted small">FC nettoyée : ${m.hrFix.spikes ? `${m.hrFix.spikes} pic(s) du capteur corrigé(s)` : ''}${m.hrFix.spikes && m.hrFix.lockSec ? ', ' : ''}${m.hrFix.lockSec ? `${fDur(m.hrFix.lockSec)} en début de sortie ignorées (capteur accroché à la cadence)` : ''}. <a href="#/profil">Réglage</a></p>` : ''}</div>` : ''}`;
  const TAB = {
    apercu: () => `${a.isRun ? aiRunCard(a) : ''}${a.isRun ? Plan.activityCard(a) : ''}${Photos.card(a)}${intervalsCard(m)}${raceCard(a)}${a.isRun ? noteCard(a) : ''}`,
    analyse: () => `${allNumbersCard(a)}${curves}${hrCard}${a.isRun ? paceZonesCard(a) + paceDistCard([a], 'Temps passé à chaque allure') : ''}${powerCard(a)}${strideCard(m)}`,
    tours: () => `${splitsCard(m)}<div class="grid2">${lapsCard(a) || '<div></div>'}${effortsCard(a)}</div>`,
    segments: () => a.isRun && a.lat.length ? segmentsCard(a) : '<div class="card"><p class="muted">Pas de segment possible sans GPS.</p></div>',
    comparer: () => `${a.isRun ? comparablesCard(a) + compareCard(a) : ''}${checkCard(a)}`,
    outils: () => toolsCard(a, true),
  };
  if (opts.all) return `${header}${elevProfile(a, xs, idx)}${['apercu', 'analyse', 'tours', 'comparer'].map(k => TAB[k]()).join('')}`;
  const tab = actTab(a);
  const tabs = `<nav class="toc" aria-label="Onglets de la sortie">${ACT_TABS.map(([k, l]) => `<a href="javascript:void(0)" class="${k === tab ? 'on' : ''}" onclick="setActTab('${a.id}','${k}')">${l}</a>`).join('')}</nav>`;
  return `<p class="small"><a href="#/sorties">← Sorties</a></p>
  ${header}
  ${elevProfile(a, xs, idx)}
  ${tabs}
  <div class="act-tab">${TAB[tab]()}</div>`;
}
