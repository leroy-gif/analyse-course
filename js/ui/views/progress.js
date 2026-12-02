/* =============================================================================
   VUE — Progression : efficacité aérobie, niveau, prédictions dans le temps,
   records, répartition de l'intensité, santé, effet de la chaleur
   ============================================================================= */
'use strict';
/* Courbe de puissance : record, 90 derniers jours, 90 jours d'avant ; puissance critique */
function powerProgressCard(now) {
  const all = C.bestPowerCurve(runs, 0, now + 1); if (!Object.keys(all).length) return '';
  const r90 = C.bestPowerCurve(runs, now - 90 * C.DAY, now + 1), p90 = C.bestPowerCurve(runs, now - 180 * C.DAY, now - 90 * C.DAY);
  const cp = currentCP(), kg = P.poids;
  const ds = C.POWER_DURS.filter(D => all[D]);
  return `<div class="card tight"><h2 class="pad">Courbe de puissance</h2>
    ${cp ? `<p class="pad">Puissance critique estimée : <b>${Math.round(cp.cp)} W</b>${kg ? ` (${fNum(cp.cp / kg, 2)} W/kg)` : ''} · réserve anaérobie W′ ${fNum(cp.wPrime / 1000, 1)} kJ. <span class="muted small">CP ≈ la puissance tenable environ 30 à 50 min ; sert de base aux zones de puissance.</span></p>` : '<p class="pad muted small">Puissance critique : il faut des efforts de 3 à 20 min dans les 90 derniers jours.</p>'}
    <table><tr><th>Durée</th><th class="r">Record</th><th class="r">90 derniers jours</th><th class="r">90 jours d’avant</th></tr>
    ${ds.map(D => `<tr class="click" onclick="location.hash='#/sortie/${all[D].a.id}'"><td>${C.powerDurLabel(D)}</td><td class="r"><b>${Math.round(all[D].p)} W</b></td><td class="r">${r90[D] ? Math.round(r90[D].p) + ' W' : '–'}</td><td class="r">${p90[D] ? Math.round(p90[D].p) + ' W' : '–'}</td></tr>`).join('')}
    </table></div>`;
}
/* Seuil (allure et FC) semaine après semaine */
function thresholdProgressCard(now) {
  const h = C.thresholdHistory(runs, PV, 16, now);
  if (!h.some(x => x.pace)) return '';
  const xs = h.map(x => x.day), tip = x => 'Semaine du ' + fShort(x - 6 * C.DAY);
  return `<div class="card"><h2>Seuil : allure et FC, semaine après semaine</h2>
    <h3>Allure au seuil</h3>${Charts.lineChart({ xs, series: [{ ys: h.map(x => x.pace ?? NaN), color: 'var(--s1)', label: 'Allure au seuil', fmt: v => fPace(v) + ' /km' }], invert: true, yFmt: fPace, xFmt: fShort, tipX: tip, dots: true, h: 160 })}
    ${h.some(x => x.lthr) ? `<h3>FC au seuil</h3>${Charts.lineChart({ xs, series: [{ ys: h.map(x => x.lthr ?? NaN), color: 'var(--s2)', label: 'FC au seuil', fmt: v => Math.round(v) + ' bpm' }], xFmt: fShort, tipX: tip, dots: true, h: 150 })}` : ''}
    <p class="muted small note">Une allure au seuil qui s’accélère = progrès. La FC au seuil, elle, varie peu : elle sert surtout à garder des zones justes (méthode réglable dans Profil).</p></div>`;
}
function viewProgress() {
  if (!runs.length) return emptyState();
  const now = Date.now(), NW = 26;
  const eff = C.efficiencyTrend(runs, PV, NW, now);
  const goalD = P.goal ? P.goal.d : 21097.5;
  const goalLabel = P.goal ? `${fKm(goalD, goalD % 1000 ? 1 : 0)} km` : 'semi-marathon';
  const ph = C.predictionHistory(runs, goalD, NW, now, P.window);
  const weeks = C.weeklyStats(runs, NW, now);
  const curves = [C.bestCurve(runs, 0, now + 1), C.bestCurve(runs, now - 90 * C.DAY, now + 1), C.bestCurve(runs, now - 180 * C.DAY, now - 90 * C.DAY)];
  const heat = C.heatEffect(runs, PV);
  const effPts = eff.points.filter(p => p.pace);
  const effChange = effPts.length >= 2 ? effPts[effPts.length - 1].pace - effPts[0].pace : null;
  const hdays = Object.values(HEALTH).filter(h => h.date >= isoDate(now - 120 * C.DAY)).sort((a, b) => a.date < b.date ? -1 : 1);
  const hx = hdays.map(h => Date.parse(h.date + 'T12:00:00'));
  const tipW = x => 'Semaine du ' + fDate(x, { day: 'numeric', month: 'long' });
  const delta = (a, b) => a && b ? `<span class="${a < b ? 'ok' : a > b ? 'bad' : 'muted'}">${fSigned(a - b, 0)} s</span>` : '';

  return `<h1>Progression</h1><p class="sub">Ce qui montre vraiment si tu progresses, même sans faire de course.</p>
  ${trainingChartsCard()}
  <h2 style="margin-top:26px">Indicateurs de progression</h2>
  <div class="card"><h2>Efficacité aérobie : allure à ${eff.ref} bpm</h2>
    ${Charts.lineChart({ xs: eff.points.map(p => p.week), series: [{ ys: eff.points.map(p => p.pace ?? NaN), color: 'var(--s1)', label: 'Allure à ' + eff.ref + ' bpm', fmt: v => fPace(v) + ' /km' }],
      invert: true, yFmt: fPace, xFmt: fShort, tipX: tipW, dots: true })}
    <p class="small note">${effChange != null ? `Sur la période : <b class="${effChange < 0 ? 'ok' : 'bad'}">${fSigned(effChange, 0)} s/km</b> à fréquence cardiaque égale (${effChange < 0 ? 'tu vas plus vite pour le même effort : ton endurance progresse' : 'pas de progrès visible pour l’instant'}).` : ''}
    <span class="muted">Calcul : relation allure ajustée à la pente ↔ FC sur les portions régulières des 6 semaines précédant chaque point (hors 10 premières minutes). Référence ${eff.ref} bpm = 70 % de ta FC de réserve.</span></p></div>
  <div class="card"><h2>Temps prédit sur ${goalLabel}, semaine après semaine</h2>
    ${Charts.lineChart({ xs: ph.map(p => p.day), series: [{ ys: ph.map(p => p.time ?? NaN), color: 'var(--s1)', label: 'Temps prédit', fmt: fDur }],
      refs: P.goal ? [{ y: P.goal.t, label: 'objectif ' + fDur(P.goal.t) }] : [], invert: true, yFmt: fDur, xFmt: fShort, tipX: x => fDate(x), dots: true })}
    <p class="muted small note">Prédiction synthèse (efforts + cardio, ou dernière course cochée) recalculée à chaque date avec les données disponibles à ce moment-là.</p></div>
  <div class="card"><h2>Répartition de l’intensité par semaine</h2>
    ${Charts.stackedBars({ labels: weeks.map(w => fShort(w.s)), parts: [
      { values: weeks.map(w => w.easy), color: 'var(--z2)', label: 'Facile (Z1-Z2)' },
      { values: weeks.map(w => w.mid), color: 'var(--s4)', label: 'Zone grise (Z3)' },
      { values: weeks.map(w => w.hard), color: 'var(--s2)', label: 'Intense (Z4-Z5)' }],
      tips: weeks.map(w => { const t = w.easy + w.mid + w.hard; return `<b>Semaine du ${fShort(w.s)}</b><br>${t ? `Facile ${Math.round(w.easy / t * 100)} % · Z3 ${Math.round(w.mid / t * 100)} % · intense ${Math.round(w.hard / t * 100)} %` : 'pas de FC'}<br>${fNum(w.km, 1)} km`; }) })}
    <p class="muted small note">Repère : environ 80 % facile, 20 % intense, et peu de zone grise.</p></div>
  <div class="card tight"><h2 class="pad">Courbe des meilleurs passages</h2>
    <table><tr><th>Distance</th><th class="r">Record</th><th class="r">Allure</th><th class="r">90 derniers jours</th><th class="r">90 jours d’avant</th><th class="r">Évolution</th></tr>
    ${curves[0].map((r, k) => r.dur ? `<tr class="click" onclick="location.hash='#/sortie/${r.a.id}'"><td>${r.l}</td><td class="r"><b>${fDur(r.dur)}</b></td><td class="r">${fPace(r.pace)}</td>
      <td class="r">${fDur(curves[1][k].dur)}</td><td class="r">${fDur(curves[2][k].dur)}</td><td class="r">${delta(curves[1][k].dur, curves[2][k].dur)}</td></tr>` : '').join('')}
    </table><p class="muted small pad">Évolution = 90 derniers jours comparés aux 90 jours d’avant (négatif = plus rapide). Ce sont des passages à l’intérieur des sorties, entraînements compris.</p></div>
  ${thresholdProgressCard(now)}
  ${powerProgressCard(now)}
  ${hdays.length >= 7 ? `<div class="card"><h2>Santé (Garmin)</h2>
    <h3>FC au repos (bpm)</h3>${Charts.lineChart({ xs: hx, series: [{ ys: hdays.map(h => h.rhr ?? NaN), color: 'var(--s2)', label: 'FC au repos', fmt: v => Math.round(v) + ' bpm' }], xFmt: fShort, tipX: x => fDate(x), h: 150 })}
    <h3>VFC de la nuit (ms)</h3>${Charts.lineChart({ xs: hx, series: [{ ys: hdays.map(h => h.hrv ?? NaN), color: 'var(--s1)', label: 'VFC', fmt: v => Math.round(v) + ' ms' }], xFmt: fShort, tipX: x => fDate(x), h: 150 })}
    <h3>Sommeil (heures)</h3>${Charts.lineChart({ xs: hx, series: [{ ys: hdays.map(h => h.sleepSec ? h.sleepSec / 3600 : NaN), color: 'var(--s3)', label: 'Sommeil', fmt: v => fNum(v, 1) + ' h' }], xFmt: fShort, tipX: x => fDate(x), h: 150 })}
    <p class="muted small note">FC au repos qui monte ou VFC qui baisse plusieurs jours de suite = fatigue, stress ou maladie qui couve.</p></div>`
    : isApp() ? '<div class="card"><h2>Santé (Garmin)</h2><p class="muted">Pas encore de données de santé : elles arrivent avec la synchro Garmin (FC au repos, VFC, sommeil).</p></div>' : ''}
  ${heat.slope != null ? `<div class="card"><h2>Effet de la chaleur</h2>
    ${Charts.scatterChart({ pts: heat.pts.map(p => ({ x: p.temp, y: p.pace, tip: `<b>${fDate(p.a.start)}</b><br>${fNum(p.temp, 0)} °C · ${fPace(p.pace)} /km à ${eff.ref} bpm` })),
      trend: heat.reg, invert: true, xFmt: v => Math.round(v) + ' °C', yFmt: fPace, xLabel: 'Température', yLabel: `Allure à ${eff.ref} bpm` })}
    <p class="small note">À fréquence cardiaque égale, tu perds environ <b>${fNum(heat.slope * 5, 0)} s/km par tranche de 5 °C</b> (${heat.pts.length} sorties).</p></div>`
    : P.weather ? `<div class="card"><h2>Effet de la chaleur</h2><p class="muted">Il faut au moins 8 sorties avec météo et fréquence cardiaque (${heat.pts.length} pour l’instant).</p></div>` : ''}`;
}
