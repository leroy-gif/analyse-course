/* =============================================================================
   VUE — Cartes d'analyse avancée (utilisées par Progression, Accueil, Plan…)
   Calculs : js/core/projection.js, insights.js, plantools.js
   -----------------------------------------------------------------------------
   Objectif : projection vers l'objectif · probabilité dans le temps · niveau
   projeté · forme prévue le jour J · année vs année précédente
   Analyses : profil vitesse/endurance · par type de séance · sorties longues ·
   paliers et bonds · coût de la pente · répartition des allures · deux périodes
   Charge et santé : charge de la semaine · risque · zone normale FC/VFC ·
   sommeil · douleurs
   ============================================================================= */
'use strict';
/* calculs lourds gardés jusqu'au prochain recalcul des sorties */
const MEMO = {};
const memo = (key, fn) => { if (!MEMO[key] || MEMO[key].gen !== recomputeGen) MEMO[key] = { gen: recomputeGen, v: fn() }; return MEMO[key].v; };
const goalHist = () => P.goal ? memo('ph:' + P.goal.d, () => C.predictionHistory(runs, P.goal.d, 16, Date.now(), P.window)) : null;
const needGoal = () => emptyBox(Icons.i('target'), 'Pas encore d’objectif', 'Fixe ta course visée (distance, temps, date) dans Prédictions : l’appli projette ta progression jusqu’au jour J.', '<a class="m-btn" style="display:inline-block;padding:8px 16px" href="#/predictions">Fixer mon objectif</a>');
const dayFmt = x => fDate(x, { day: 'numeric', month: 'short' });

/* ------------------------------------------------------------- 1 + 9. projection vers l'objectif */
function goalProjectionCard() {
  if (!P.goal || !P.goal.date) return needGoal();
  const now = Date.now(), g = P.goal, hist = goalHist(), gp = C.goalProjection(hist, g, now);
  if (!gp) return `<div class="card"><h2>Projection vers ton objectif</h2><p class="muted">Il faut au moins 4 semaines avec des sorties pour projeter ta progression.</p></div>`;
  const past = hist.filter(h => h.time), fut = gp.series;
  const xs = [...past.map(h => h.day), ...fut.slice(1).map(p => p.t)];
  const n = past.length, pad = a => [...a, ...new Array(xs.length - a.length).fill(NaN)];
  const proj = [...new Array(n - 1).fill(NaN), ...fut.map(p => p.v)];
  const z = 1.28;                                                    // bande à 80 %
  const lo = [...new Array(n - 1).fill(NaN), ...fut.map(p => p.v - z * p.sd)], hi = [...new Array(n - 1).fill(NaN), ...fut.map(p => p.v + z * p.sd)];
  const pc = Math.round(gp.probGoal * 100);
  return `<div class="card"><h2>Projection vers ton objectif : ${fKm(g.d, g.d % 1000 ? 1 : 0)} km en ${fDur(g.t)} le ${fDate(g.date, { day: 'numeric', month: 'long' })}</h2>
    <div class="tiles">
      ${tile('Prédit aujourd’hui', fDur(past[past.length - 1].time), `${gp.slopeMonth < 0 ? '−' : '+'}${fDur(Math.abs(gp.slopeMonth))} par mois en ce moment`)}
      ${tile('Projeté le jour J', fDur(gp.atGoal), `entre ${fDur(gp.atGoal - z * gp.sigma(g.date))} et ${fDur(gp.atGoal + z * gp.sigma(g.date))}`)}
      ${tile('Chances d’y arriver', pc + ' %', PROB_TXT(gp.probGoal))}
      ${gp.reach && gp.reach < now + 7 * C.DAY ? tile('Objectif', 'déjà à ta portée', 'ton niveau actuel suffit') : tile('Objectif atteint vers', gp.reach ?fDate(gp.reach, { day: 'numeric', month: 'long', year: 'numeric' }) : 'pas à ce rythme', gp.reach && gp.reach <= g.date ? 'avant le jour J' : 'après le jour J')}
    </div>
    ${Charts.lineChart({ xs, invert: true, yFmt: fDur, xFmt: dayFmt, tipX: x => fDate(x), h: 220, refs: [{ y: g.t, label: 'objectif ' + fDur(g.t) }], series: [
      { ys: pad(past.map(h => h.time)), color: 'var(--s1)', label: 'Temps prédit (passé)', fmt: fDur },
      { ys: proj, color: 'var(--accent)', label: 'Projection', fmt: fDur, dash: true },
      { ys: lo, color: 'var(--muted)', label: 'Fourchette basse (80 %)', fmt: fDur, dash: true },
      { ys: hi, color: 'var(--muted)', label: 'Fourchette haute (80 %)', fmt: fDur, dash: true }] })}
    ${gp.history.length >= 3 ? `<h3>Tes chances, semaine après semaine</h3>${Charts.lineChart({ xs: gp.history.map(h => h.t), xFmt: dayFmt, tipX: x => fDate(x), h: 120, yMin: 0, yMax: 100, yFmt: v => v + ' %',
      series: [{ ys: gp.history.map(h => Math.round(h.prob * 100)), color: 'var(--s3)', label: 'Probabilité', fmt: v => v + ' %', area: true }] })}` : ''}
    <p class="muted small note">Projection : la tendance de tes 16 dernières semaines, qui s’essouffle avec le temps (on progresse vite au début, puis moins). La fourchette s’élargit plus la date est lointaine. Chaque semaine du 2ᵉ graphique est calculée avec les seules données connues à ce moment-là.</p></div>`;
}

/* ------------------------------------------------------------- 2. niveau projeté */
function levelProjectionCard() {
  const hist = memo('ph-vdot', () => C.predictionHistory(runs, 10000, 16, Date.now(), P.window));
  const now = Date.now(), pr = C.projectSeries(hist.map(h => ({ t: h.day, v: h.vdot })), now, now + 182 * C.DAY, { tau: 120, maxMonthPct: 0.02 });
  if (!pr) return '';
  const b = pr.slopeMonth / 30, plateau = Math.abs(b) * 30 > 0.1 ? now + 120 * Math.log(Math.abs(b) * 30 / 0.1) * C.DAY : null;
  const vma = v => fNum(C.speedForVO2(v) * 3.6, 1);
  return `<div class="card"><h2>Ton niveau dans le temps</h2><div class="tiles">
    ${tile('Aujourd’hui', 'VDOT ' + fNum(pr.v0, 1), `VMA ≈ ${vma(pr.v0)} km/h`)}
    ${tile('Dans 3 mois', 'VDOT ' + fNum(pr.at(now + 91 * C.DAY), 1), `± ${fNum(1.28 * pr.sigma(now + 91 * C.DAY), 1)}`)}
    ${tile('Dans 6 mois', 'VDOT ' + fNum(pr.at(now + 182 * C.DAY), 1), `± ${fNum(1.28 * pr.sigma(now + 182 * C.DAY), 1)}`)}
    ${tile('Plafond probable', plateau && b > 0 ? fDate(plateau, { month: 'long', year: 'numeric' }) : '–', plateau && b > 0 ? `vers VDOT ${fNum(pr.at(plateau), 1)} au rythme actuel` : 'pas de progression nette en ce moment')}</div>
    <p class="muted small note">VDOT : ton niveau selon les tables de Daniels (≈ ton VO2max « de coureur »). VMA = vitesse correspondant à 100 % de ce niveau. Le plafond est la date où la progression tombe sous 0,1 point par mois si rien ne change dans ton entraînement.</p></div>`;
}

/* ------------------------------------------------------------- 3. forme prévue le jour J */
function plannedLoads(now) {
  const vdot = currentVdot(), rates = C.loadRates(runs, now), o = Plan.opts();
  const thr = vdot ? C.speedForVO2(vdot * 0.87) : null, today = isoDate(now);
  return Plan.all().filter(p => p.date > today).map(p => ({ date: p.date, load: C.workoutLoad(p.w, rates, thr, o.easy) }));
}
function raceFormCard() {
  const now = Date.now(), planned = plannedLoads(now);
  const raceMs = P.goal && P.goal.date > now ? P.goal.date : planned.length ? Date.parse(planned[planned.length - 1].date + 'T12:00') : null;
  if (!raceMs || !planned.length) return '';
  const pl = C.projectLoad(runs, planned, now, raceMs), s = pl.series; if (!s.length || !pl.race) return '';
  return `<div class="card"><h2>Ta forme prévue le jour J (d’après ton plan)</h2><div class="tiles">
    ${tile('Forme aujourd’hui', fNum(pl.ctlNow, 0), 'charge moyenne 42 j')}
    ${tile('Forme le jour J', fNum(pl.ctlRace, 0), `${fSigned(pl.ctlRace - pl.ctlNow, 0)} d’ici là`)}
    ${tile('Fraîcheur le jour J', fSigned(pl.race.tsb, 0), `<span class="${pl.verdict[0]}">${pl.verdict[1]}</span>`)}</div>
    ${Charts.lineChart({ xs: s.map(d => d.day), xFmt: dayFmt, tipX: x => fDate(x), h: 200, zero: true, series: [
      { ys: s.map(d => d.ctl), color: 'var(--s1)', label: 'Forme (42 j)', fmt: v => fNum(v, 0), area: true },
      { ys: s.map(d => d.atl), color: 'var(--s5)', label: 'Fatigue (7 j)', fmt: v => fNum(v, 0) },
      { ys: s.map(d => d.tsb), color: 'var(--s4)', label: 'Fraîcheur', fmt: v => fSigned(v, 0), dash: true }] })}
    <p class="muted small note">Chaque séance prévue reçoit une charge estimée d’après tes propres sorties (footings, séances au seuil) et l’intensité de ses cibles d’allure. Idéal le jour J : fraîcheur entre +5 et +25.</p></div>`;
}

/* ------------------------------------------------------------- 4. cette année contre l'an dernier */
function yearCompareCard() {
  const now = Date.now(), Y = new Date(now).getFullYear(), cur = C.yearCumulative(runs, Y, now), prev = C.yearCumulative(runs, Y - 1, now);
  if (!cur.cum[cur.today] && !prev.cum[prev.days - 1]) return '';
  const xs = Array.from({ length: 365 }, (_, i) => i + 1), goal = P.volGoals && P.volGoals.year;
  const curY = xs.map(i => i - 1 <= cur.today ? cur.cum[i - 1] : NaN);
  const proj = xs.map(i => i - 1 >= cur.today ? cur.cum[cur.today] + (cur.projEnd - cur.cum[cur.today]) * (i - 1 - cur.today) / Math.max(1, 364 - cur.today) : NaN);
  const same = prev.cum[Math.min(prev.days - 1, cur.today)] || 0;
  const doy = d => new Date(new Date(Y, 0, 1).getTime() + (d - 1) * C.DAY).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  return `<div class="card"><h2>${Y} contre ${Y - 1} (km cumulés)</h2><div class="tiles">
    ${tile(`${Y} à ce jour`, fNum(cur.cum[cur.today], 0) + ' km', same ? `${cur.cum[cur.today] >= same ? '+' : ''}${fNum(cur.cum[cur.today] - same, 0)} km vs ${Y - 1} à la même date` : '')}
    ${tile('Projection fin d’année', fNum(cur.projEnd, 0) + ' km', 'au rythme des 8 dernières semaines')}
    ${tile(`${Y - 1} au total`, fNum(prev.cum[prev.days - 1], 0) + ' km')}
    ${goal ? tile('Objectif annuel', goal + ' km', cur.projEnd >= goal ? '<span class="ok">en bonne voie</span>' : `<span class="warn">il manquerait ${fNum(goal - cur.projEnd, 0)} km</span>`) : ''}</div>
    ${Charts.lineChart({ xs, xFmt: doy, tipX: doy, h: 220, refs: goal ? [{ y: goal, label: 'objectif ' + goal + ' km' }] : [], series: [
      { ys: curY, color: 'var(--accent)', label: String(Y), fmt: v => fNum(v, 0) + ' km' },
      { ys: proj, color: 'var(--accent)', label: 'Projection', fmt: v => fNum(v, 0) + ' km', dash: true },
      { ys: xs.map(i => prev.cum[Math.min(prev.days - 1, i - 1)]), color: 'var(--muted)', label: String(Y - 1), fmt: v => fNum(v, 0) + ' km' }] })}</div>`;
}

/* ------------------------------------------------------------- 5. profil vitesse / endurance */
function speedProfileCard() {
  const sp = C.speedProfile(C.bestCurve(runs, Date.now() - 365 * C.DAY, Date.now() + 1)); if (!sp) return '';
  return `<div class="card tight"><h2 class="pad">Ton profil vitesse / endurance</h2>
    <p class="pad"><b>${esc(sp.verdict[0].toUpperCase() + sp.verdict.slice(1))}.</b></p>
    <table><tr><th>Distance</th><th class="r">Meilleur temps (12 mois)</th><th class="r">Niveau</th><th style="width:40%">Écart à ton niveau médian</th></tr>
    ${sp.pts.map(p => { const w = Math.min(50, Math.abs(p.diff) * 10); return `<tr class="click" onclick="location.hash='#/sortie/${p.a.id}'"><td>${p.l}</td><td class="r">${fDur(C.timeForVdot(p.D, p.vdot))}</td><td class="r"><b>${fNum(p.vdot, 1)}</b></td>
      <td><div class="diverge"><i style="${p.diff >= 0 ? `left:50%;width:${w}%;background:var(--s3)` : `left:${50 - w}%;width:${w}%;background:var(--s2)`}"></i></div></td></tr>`; }).join('')}</table>
    <p class="muted small note pad">Chaque distance est convertie en niveau (VDOT de Daniels). Une barre verte : tu es plus fort sur cette distance que ton niveau habituel ; rouge : c’est là que tu as de la marge. Basé sur tes meilleurs passages, entraînements compris.</p></div>`;
}

/* ------------------------------------------------------------- 6. progression par type de séance */
function kindProgressCard() {
  const kp = C.kindProgress(runs, 16, Date.now()), xs = kp.footing.map(w => w.week);
  const cols = { footing: 'var(--s1)', longue: 'var(--s3)', seuil: 'var(--s4)', fractionne: 'var(--s2)' };
  const series = C.KIND_KEYS.filter(k => kp[k].filter(w => w.pace).length >= 3).map(k => ({ ys: kp[k].map(w => w.pace ?? NaN), color: cols[k], label: KIND_LABEL[k], fmt: v => fPace(v) + ' /km' }));
  if (!series.length) return '';
  return `<div class="card"><h2>Allure par type de séance</h2>${Charts.lineChart({ xs, series, invert: true, yFmt: fPace, xFmt: dayFmt, tipX: x => 'Semaine du ' + fDate(x), dots: true, h: 220 })}
    <p class="muted small note">Moyenne de chaque semaine (fractionné : allure des répétitions). À comparer avec la FC : une allure plus rapide à FC égale = progrès.</p></div>`;
}

/* ------------------------------------------------------------- 7. endurance sur les sorties longues */
function durabilityCard() {
  const d = C.longRunDurability(runs).slice(-20); if (d.length < 3) return '';
  return `<div class="card"><h2>Endurance sur les sorties longues</h2>${Charts.lineChart({ xs: d.map(x => x.t), xFmt: dayFmt, tipX: x => fDate(x), h: 170, dots: true, zero: true,
      refs: [{ y: 5, label: 'bonne endurance (< 5 %)' }], series: [{ ys: d.map(x => x.dec), color: 'var(--s3)', label: 'Dérive cardiaque', fmt: v => fNum(v, 1) + ' %' }] })}
    <p class="muted small note">Dérive cardiaque de chaque sortie longue (≥ 15 km) : la FC qui grimpe en 2ᵉ moitié à allure égale. Plus elle baisse au fil des mois, mieux tu tiens la distance.</p></div>`;
}

/* ------------------------------------------------------------- 8. paliers et bonds */
function changesCard(eff) {
  const ev = C.changePoints(eff.points.map(p => ({ t: p.week, v: p.pace })), { lowerBetter: true, why: t => C.changeReasons(runs, t) });
  if (!ev.length) return '';
  const ic = { bond: [Icons.i('trophy'), 'ok', 'Bond de progression'], recul: [Icons.i('alert'), 'warn', 'Recul'], palier: [Icons.i('info'), 'muted', 'Palier'] };
  return `<div class="card"><h2>Paliers et bonds de progression</h2><ul class="highlights">${ev.slice(-6).reverse().map(e => `<li><span class="hl-ic ${ic[e.kind][1]}">${ic[e.kind][0]}</span>
    <span><b>${ic[e.kind][2]}</b> ${e.kind === 'palier' ? 'depuis' : 'vers'} le ${fDate(e.t, { day: 'numeric', month: 'long' })}${e.kind !== 'palier' ? ` (${fSigned(e.delta, 0)} s/km à FC égale)` : ''} — ${esc(e.why || '')}</span></li>`).join('')}</ul>
    <p class="muted small note">Détectés sur ton efficacité aérobie (allure à FC égale) : un écart net entre les 4 semaines avant et après. L’explication compare le volume et l’intensité des 4 semaines qui ont précédé.</p></div>`;
}

/* ------------------------------------------------------------- 21. ton coût de la pente */
const myGrade = () => memo('grade', () => C.personalGrade(runs));
function gradeCard() {
  const pg = myGrade(); if (!pg) return '';
  const b = pg.bins, xs = b.map(x => x.g * 100);
  return `<div class="card"><h2>Ton coût de la pente</h2>${Charts.lineChart({ xs, xFmt: v => fSigned(v, 0) + ' %', tipX: v => 'pente ' + fSigned(v, 0) + ' %', h: 190, dots: true,
      yFmt: v => '×' + fNum(v, 2), series: [{ ys: b.map(x => x.factor ?? NaN), color: 'var(--accent)', label: 'Toi (mesuré)', fmt: v => '×' + fNum(v, 2) },
      { ys: b.map(x => x.model), color: 'var(--muted)', label: 'Modèle (Minetti)', fmt: v => '×' + fNum(v, 2), dash: true }] })}
    <label class="check"><input type="checkbox" ${P.myGrade ? 'checked' : ''} onchange="P.myGrade=this.checked;saveP();route()"> Utiliser mon coût de la pente dans les prédictions sur parcours</label>
    <p class="muted small note">Effort relatif selon la pente : ×1,30 = 30 % plus coûteux que le plat. Mesuré sur tes sorties : ta vitesse rapportée à ta FC, par tranche de pente, comparée au plat de la même sortie.</p></div>`;
}

/* ------------------------------------------------------------- 22. répartition des allures */
function paceDistCard(list, title) {
  const d = C.paceDistribution(list); if (d.length < 3) return '';
  const tot = C.sum(d.map(x => x.sec));
  return `<div class="card"><h2>${title}</h2>${Charts.barChart({ labels: d.map(x => fPace(x.pace)), values: d.map(x => x.sec / 60), h: 160, color: 'var(--s1)',
    tips: d.map(x => `<b>${fPace(x.pace)} /km</b><br>${fDurHM(x.sec)} · ${Math.round(x.sec / tot * 100)} %`) })}</div>`;
}

/* ------------------------------------------------------------- 25. comparer deux périodes */
function comparePeriodsCard() {
  const n = +(sessionStorage.getItem('ac-cmp-w') || 4), mode = sessionStorage.getItem('ac-cmp-m') || 'avant', now = Date.now(), W = n * 7 * C.DAY;
  const A = [now - W, now], B = mode === 'an' ? [now - W - 365 * C.DAY, now - 365 * C.DAY] : [now - 2 * W, now - W];
  const r = C.comparePeriods(runs, A, B, PV), a = r.A, b = r.B;
  const row = (l, va, vb, fmt, better = 'up') => { const d = va != null && vb != null ? va - vb : null, good = d == null || d === 0 ? '' : (better === 'up' ? d > 0 : d < 0) ? 'ok' : 'warn';
    return `<tr><td>${l}</td><td class="r"><b>${va != null ? fmt(va) : '–'}</b></td><td class="r">${vb != null ? fmt(vb) : '–'}</td><td class="r ${good}">${d != null && better !== '' ? (d > 0 ? '+' : '−') + fmt(Math.abs(d)) : ''}</td></tr>`; };
  return `<div class="card tight"><div class="flex pad"><h2 style="margin:0">Comparer deux périodes</h2><span class="right"></span>
      <select style="width:auto" onchange="sessionStorage.setItem('ac-cmp-w',this.value);route()">${[4, 8, 12].map(k => `<option value="${k}" ${k === n ? 'selected' : ''}>${k} dernières semaines</option>`).join('')}</select>
      <select style="width:auto" onchange="sessionStorage.setItem('ac-cmp-m',this.value);route()"><option value="avant" ${mode === 'avant' ? 'selected' : ''}>contre les ${n} semaines d’avant</option><option value="an" ${mode === 'an' ? 'selected' : ''}>contre la même période l’an dernier</option></select></div>
    <table><tr><th></th><th class="r">Récent</th><th class="r">Comparé</th><th class="r">Écart</th></tr>
      ${row('Sorties', a.n, b.n, v => String(Math.round(v)))}${row('Km / semaine', a.kmWeek, b.kmWeek, v => fNum(v, 1))}${row('Plus longue sortie', a.longest / 1000, b.longest / 1000, v => fNum(v, 1) + ' km')}
      ${row('Temps en facile', a.easyPct, b.easyPct, v => Math.round(v) + ' %', '')}${row('Temps intense', a.hardPct, b.hardPct, v => Math.round(v) + ' %', '')}
      ${row(`Allure à ${r.ref} bpm`, a.effPace, b.effPace, fPace, 'down')}${row('Meilleur 5 km', a.b5, b.b5, fDur, 'down')}${row('Meilleur 10 km', a.b10, b.b10, fDur, 'down')}</table></div>`;
}

/* ------------------------------------------------------------- 10 + 11. charge de la semaine (Accueil) */
function weekLoadCard() {
  const wr = C.weekLoadRange(runs, Date.now()); if (!wr) return '';
  const max = wr.hi * 1.25, pos = v => Math.min(100, v / max * 100);
  const txt = wr.status === 'sous' ? `encore ${fNum(Math.max(0, (wr.lo - wr.done) / (wr.hi - wr.lo) * wr.roomKm), 0)}-${fNum(wr.roomKm, 0)} km faciles pour entrer dans ta zone` : wr.status === 'dans' ? `dans ta zone · encore ~${fNum(wr.roomKm, 0)} km faciles possibles` : 'au-dessus de ta zone : privilégie la récupération';
  return `<div class="card side"><h2>Effort de la semaine</h2>
    <div class="effort-bar"><i class="zone" style="left:${pos(wr.lo)}%;width:${pos(wr.hi) - pos(wr.lo)}%"></i><i class="done" style="width:${pos(wr.done)}%"></i></div>
    <p class="small" style="margin:8px 0 0"><b>${Math.round(wr.done)}</b> <span class="muted">/ zone ${Math.round(wr.lo)}-${Math.round(wr.hi)}</span> — <span class="${wr.status === 'au-dessus' ? 'warn' : wr.status === 'dans' ? 'ok' : ''}">${txt}</span></p>
    <p class="muted small note">Effort = charge cardio (TRIMP) de tes sorties. Ta zone : 80 à 130 % de la moyenne de tes 3 semaines précédentes, comme l’« effort relatif » de Strava. Au-delà, le risque de blessure augmente.</p></div>`;
}

/* ------------------------------------------------------------- 12. risque de blessure */
function riskCard() {
  const rs = C.riskSeries(runs, 120, Date.now()).filter(x => x.acwr != null); if (rs.length < 20) return '';
  const last = rs[rs.length - 1], peaks = rs.filter(x => x.acwr > 1.5).length;
  return `<div class="card"><h2>Risque de blessure : charge aiguë / chronique</h2>
    ${Charts.lineChart({ xs: rs.map(x => x.day), xFmt: dayFmt, tipX: x => fDate(x), h: 180, yMin: 0, yMax: Math.max(2, ...rs.map(x => x.acwr)) * 1.05,
      bands: [{ from: 0.8, to: 1.3, color: 'var(--goodfill)', label: 'zone sûre' }, { from: 1.5, to: 9, color: 'var(--crit)', label: 'risque' }],
      series: [{ ys: rs.map(x => x.acwr), color: 'var(--ink2)', label: 'Rapport aigu / chronique', fmt: v => fNum(v, 2) }] })}
    <p class="small">Aujourd’hui : <b>${fNum(last.acwr, 2)}</b> ${last.acwr > 1.5 ? '<span class="bad">(pic de charge)</span>' : last.acwr < 0.8 ? '<span class="muted">(en dessous de ton habitude)</span>' : '<span class="ok">(zone sûre)</span>'}
      · monotonie ${last.monotony != null ? fNum(last.monotony, 1) : '–'}${last.monotony > 2 ? ' <span class="warn">(semaines trop uniformes)</span>' : ''} · ${peaks} jour(s) de pic en 4 mois.</p>
    <p class="muted small note">Charge des 7 derniers jours rapportée à ta moyenne des 28 derniers jours. Zone sûre : 0,8 à 1,3 ; au-delà de 1,5, le risque de blessure augmente nettement. Monotonie (Foster) : charge moyenne ÷ variabilité sur 7 jours, au-dessus de 2 = pas assez de jours faciles.</p></div>`;
}

/* ------------------------------------------------------------- 13. zone normale FC repos / VFC */
function healthBandsCard() {
  const now = Date.now(), r = C.healthBands(HEALTH, 'rhr', 120, now), v = C.healthBands(HEALTH, 'hrv', 120, now);
  if (r.length < 14 && v.length < 14) return '';
  const chart = (b, label, unit, color) => b.length < 14 ? '' : `<h3>${label}</h3>${Charts.lineChart({ xs: b.map(x => Date.parse(x.date + 'T12:00')), xFmt: dayFmt, tipX: x => fDate(x), h: 150, series: [
    { ys: b.map(x => x.v), color, label, fmt: x => Math.round(x) + unit },
    { ys: b.map(x => x.lo ?? NaN), color: 'var(--muted)', label: 'zone normale (bas)', fmt: x => Math.round(x) + unit, dash: true },
    { ys: b.map(x => x.hi ?? NaN), color: 'var(--muted)', label: 'zone normale (haut)', fmt: x => Math.round(x) + unit, dash: true }] })}`;
  const outs = [...r.filter(x => x.out).map(x => `${fDate(Date.parse(x.date + 'T12:00'), { day: 'numeric', month: 'short' })} : FC repos ${x.v}`), ...v.filter(x => x.out).map(x => `${fDate(Date.parse(x.date + 'T12:00'), { day: 'numeric', month: 'short' })} : VFC ${x.v} ms`)].slice(-5);
  return `<div class="card"><h2>Ta zone normale (FC au repos, VFC)</h2>${chart(r, 'FC au repos', ' bpm', 'var(--s2)')}${chart(v, 'VFC de la nuit', ' ms', 'var(--s1)')}
    ${outs.length ? `<p class="small">Jours hors de ta zone : ${outs.map(esc).join(' · ')}</p>` : ''}
    <p class="muted small note">Zone normale = ta moyenne ± un écart-type sur les 60 jours précédents (comme HRV4Training). Un écart de plus de 1,5 écart-type est signalé : fatigue, stress ou maladie qui couve.</p></div>`;
}

/* ------------------------------------------------------------- 14. sommeil et performance */
function sleepCard() {
  const se = C.sleepEffect(runs, HEALTH, PV); if (!se.groups) return '';
  return `<div class="card tight"><h2 class="pad">Sommeil et performance</h2><table><tr><th>Nuit d’avant</th><th class="r">Sorties</th><th class="r">Allure à ${se.ref} bpm</th></tr>
    ${se.groups.map(g => `<tr><td>${g.l}</td><td class="r">${g.n}</td><td class="r">${g.diff == null ? '–' : `<b class="${g.diff > 3 ? 'warn' : g.diff < -3 ? 'ok' : ''}">${fSigned(g.diff, 0)} s/km</b>`}</td></tr>`).join('')}</table>
    <p class="muted small note pad">Pour chaque sortie : ton allure à fréquence cardiaque égale, comparée à ta moyenne, selon la durée de sommeil de la nuit d’avant (Garmin). Positif = plus lent.</p></div>`;
}

/* ------------------------------------------------------------- 15. journal des douleurs */
function painCard() {
  const list = runs.filter(a => a.note && a.note.pain && a.note.pain !== 'non').slice(0, 12); if (!list.length) return '';
  const risk = C.riskSeries(runs, 365, Date.now()), at = t => { const k = C.dayKey(t); const x = risk.find(r => r.day === k); return x ? x.acwr : null; };
  return `<div class="card tight"><h2 class="pad">Journal des douleurs</h2><table><tr><th>Date</th><th>Douleur</th><th>Où</th><th class="r">Charge aiguë / chronique</th></tr>
    ${list.map(a => { const r = at(a.start); return `<tr class="click" onclick="location.hash='#/sortie/${a.id}'"><td>${fDate(a.start)}</td><td class="${a.note.pain === 'forte' ? 'bad' : 'warn'}">${a.note.pain === 'forte' ? 'forte' : 'légère'}</td><td>${esc(a.note.painWhere || '–')}</td>
      <td class="r">${r != null ? `<b class="${r > 1.3 ? 'bad' : ''}">${fNum(r, 2)}</b>${r > 1.3 ? ' pic de charge avant' : ''}` : '–'}</td></tr>`; }).join('')}</table>
    <p class="muted small note pad">Douleurs notées dans le ressenti de tes sorties. Une douleur qui suit un pic de charge (rapport > 1,3) vient souvent d’une hausse trop rapide.</p></div>`;
}

/* ------------------------------------------------------------- 23. habitudes (jour × heure) */
function habitsCard() {
  const h = C.habits(runs), max = Math.max(1, ...h.grid.flat()); if (runs.length < 10) return '';
  const D = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  return `<div class="card"><h2>Tes habitudes : jour et heure de tes sorties</h2>
    <div class="habits"><span></span>${Array.from({ length: 24 }, (_, k) => `<span>${k % 6 ? '' : k + 'h'}</span>`).join('')}
    ${h.grid.map((row, d) => `<span>${D[d]}</span>${row.map((n, k) => `<i style="opacity:${n ? 0.15 + 0.85 * n / max : 0.05}" data-tip="<b>${D[d]} ${k} h</b><br>${n} sortie(s)"></i>`).join('')}`).join('')}</div>
    <p class="small" style="margin-top:8px">Ton créneau favori : <b>${D[h.best[0]].toLowerCase()} vers ${h.best[1]} h</b> (${h.best[2]} sorties).</p></div>`;
}

/* ------------------------------------------------------------- 24. FC sur un segment au fil du temps */
function segHrChart(byDate) {
  const pts = byDate.filter(e => e.hr); if (pts.length < 3) return '';
  return `<h3>FC moyenne sur le segment</h3>${Charts.lineChart({ xs: pts.map(e => e.a.start), xFmt: fShort, tipX: x => fDate(x), h: 130, dots: true,
    series: [{ ys: pts.map(e => e.hr), color: 'var(--s2)', label: 'FC moyenne', fmt: v => Math.round(v) + ' bpm' }] })}
    <p class="muted small">Même temps avec une FC plus basse = tu es plus en forme sur cette portion.</p>`;
}