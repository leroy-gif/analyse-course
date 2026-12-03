/* =============================================================================
   VUE — Forme et progrès, en 4 onglets :
     Objectif        projection vers la course visée, niveau projeté, forme le jour J
     Volume & forme  charge d'entraînement, année vs année, intensité, seuil, puissance
     Analyses        efficacité aérobie, profil, types de séance, sorties longues,
                     meilleurs passages, pente, chaleur, deux périodes
     Santé & risque  risque de blessure, zone normale FC/VFC, sommeil, douleurs
   Les cartes avancées sont dans js/ui/views/insights.js.
   ============================================================================= */
'use strict';
const PTABS = [['objectif', 'Objectif'], ['volume', 'Volume & forme'], ['analyses', 'Analyses'], ['sante', 'Santé & risque']];
const ptab = () => { const t = sessionStorage.getItem('ac-ptab'); return PTABS.some(x => x[0] === t) ? t : 'objectif'; };
const setPtab = t => { sessionStorage.setItem('ac-ptab', t); route(); };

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

/* ---------------------------------------------------------------- onglet Objectif */
function progressGoalTab(now) {
  const goalD = P.goal ? P.goal.d : 21097.5, goalLabel = P.goal ? `${fKm(goalD, goalD % 1000 ? 1 : 0)} km` : 'semi-marathon';
  const ph = C.predictionHistory(runs, goalD, 26, now, P.window);
  return `${goalProjectionCard()}${raceFormCard()}${levelProjectionCard()}
  <div class="card"><h2>Temps prédit sur ${goalLabel}, semaine après semaine</h2>
    ${Charts.lineChart({ xs: ph.map(p => p.day), series: [{ ys: ph.map(p => p.time ?? NaN), color: 'var(--s1)', label: 'Temps prédit', fmt: fDur }],
      refs: P.goal ? [{ y: P.goal.t, label: 'objectif ' + fDur(P.goal.t) }] : [], invert: true, yFmt: fDur, xFmt: fShort, tipX: x => fDate(x), dots: true })}
    <p class="muted small note">Prédiction synthèse (efforts + cardio, ou dernière course cochée) recalculée à chaque date avec les données disponibles à ce moment-là.</p></div>`;
}

/* ---------------------------------------------------------------- onglet Volume & forme */
function progressVolumeTab(now) {
  const weeks = C.weeklyStats(runs, 26, now);
  return `${trainingChartsCard()}${yearCompareCard()}
  <div class="card"><h2>Répartition de l’intensité par semaine</h2>
    ${Charts.stackedBars({ labels: weeks.map(w => fShort(w.s)), parts: [
      { values: weeks.map(w => w.easy), color: 'var(--z2)', label: 'Facile (Z1-Z2)' },
      { values: weeks.map(w => w.mid), color: 'var(--s4)', label: 'Zone grise (Z3)' },
      { values: weeks.map(w => w.hard), color: 'var(--s2)', label: 'Intense (Z4-Z5)' }],
      tips: weeks.map(w => { const t = w.easy + w.mid + w.hard; return `<b>Semaine du ${fShort(w.s)}</b><br>${t ? `Facile ${Math.round(w.easy / t * 100)} % · Z3 ${Math.round(w.mid / t * 100)} % · intense ${Math.round(w.hard / t * 100)} %` : 'pas de FC'}<br>${fNum(w.km, 1)} km`; }) })}
    <p class="muted small note">Repère : environ 80 % facile, 20 % intense, et peu de zone grise.</p></div>
  ${thresholdProgressCard(now)}${powerProgressCard(now)}`;
}

/* ---------------------------------------------------------------- onglet Analyses */
function progressAnalysesTab(now) {
  const eff = C.efficiencyTrend(runs, PV, 26, now), heat = C.heatEffect(runs, PV);
  const effPts = eff.points.filter(p => p.pace), effChange = effPts.length >= 2 ? effPts[effPts.length - 1].pace - effPts[0].pace : null;
  const curves = [C.bestCurve(runs, 0, now + 1), C.bestCurve(runs, now - 90 * C.DAY, now + 1), C.bestCurve(runs, now - 180 * C.DAY, now - 90 * C.DAY)];
  const tipW = x => 'Semaine du ' + fDate(x, { day: 'numeric', month: 'long' });
  const delta = (a, b) => a && b ? `<span class="${a < b ? 'ok' : a > b ? 'bad' : 'muted'}">${fSigned(a - b, 0)} s</span>` : '';
  return `<div class="card"><h2>Efficacité aérobie : allure à ${eff.ref} bpm</h2>
    ${Charts.lineChart({ xs: eff.points.map(p => p.week), series: [{ ys: eff.points.map(p => p.pace ?? NaN), color: 'var(--s1)', label: 'Allure à ' + eff.ref + ' bpm', fmt: v => fPace(v) + ' /km' }],
      invert: true, yFmt: fPace, xFmt: fShort, tipX: tipW, dots: true })}
    <p class="small note">${effChange != null ? `Sur la période : <b class="${effChange < 0 ? 'ok' : 'bad'}">${fSigned(effChange, 0)} s/km</b> à fréquence cardiaque égale (${effChange < 0 ? 'tu vas plus vite pour le même effort : ton endurance progresse' : 'pas de progrès visible pour l’instant'}).` : ''}
    <span class="muted">Calcul : relation allure ajustée à la pente ↔ FC sur les portions régulières des 6 semaines précédant chaque point (hors 10 premières minutes). Référence ${eff.ref} bpm = 70 % de ta FC de réserve.</span></p></div>
  ${changesCard(eff)}${comparePeriodsCard()}${speedProfileCard()}${kindProgressCard()}${durabilityCard()}
  <div class="card tight"><h2 class="pad">Courbe des meilleurs passages</h2>
    <table><tr><th>Distance</th><th class="r">Record</th><th class="r">Allure</th><th class="r">90 derniers jours</th><th class="r">90 jours d’avant</th><th class="r">Évolution</th></tr>
    ${curves[0].map((r, k) => r.dur ? `<tr class="click" onclick="location.hash='#/sortie/${r.a.id}'"><td>${r.l}</td><td class="r"><b>${fDur(r.dur)}</b></td><td class="r">${fPace(r.pace)}</td>
      <td class="r">${fDur(curves[1][k].dur)}</td><td class="r">${fDur(curves[2][k].dur)}</td><td class="r">${delta(curves[1][k].dur, curves[2][k].dur)}</td></tr>` : '').join('')}
    </table><p class="muted small pad">Évolution = 90 derniers jours comparés aux 90 jours d’avant (négatif = plus rapide). Ce sont des passages à l’intérieur des sorties, entraînements compris.</p></div>
  ${paceDistCard(runs.filter(a => a.start > now - 28 * C.DAY), 'Répartition de tes allures (4 dernières semaines)')}
  ${gradeCard()}
  ${heat.slope != null ? `<div class="card"><h2>Effet de la chaleur</h2>
    ${Charts.scatterChart({ pts: heat.pts.map(p => ({ x: p.temp, y: p.pace, tip: `<b>${fDate(p.a.start)}</b><br>${fNum(p.temp, 0)} °C · ${fPace(p.pace)} /km à ${eff.ref} bpm` })),
      trend: heat.reg, invert: true, xFmt: v => Math.round(v) + ' °C', yFmt: fPace, xLabel: 'Température', yLabel: `Allure à ${eff.ref} bpm` })}
    <p class="small note">À fréquence cardiaque égale, tu perds environ <b>${fNum(heat.slope * 5, 0)} s/km par tranche de 5 °C</b> (${heat.pts.length} sorties).</p></div>`
    : P.weather ? `<div class="card"><h2>Effet de la chaleur</h2><p class="muted">Il faut au moins 8 sorties avec météo et fréquence cardiaque (${heat.pts.length} pour l’instant).</p></div>` : ''}`;
}

/* ---------------------------------------------------------------- onglet Santé & risque */
function progressHealthTab(now) {
  const hdays = Object.values(HEALTH).filter(h => h.date >= isoDate(now - 120 * C.DAY)).sort((a, b) => a.date < b.date ? -1 : 1);
  const hx = hdays.map(h => Date.parse(h.date + 'T12:00:00'));
  const sleep = hdays.some(h => h.sleepSec) ? `<div class="card"><h2>Sommeil (heures)</h2>${Charts.lineChart({ xs: hx, series: [{ ys: hdays.map(h => h.sleepSec ? h.sleepSec / 3600 : NaN), color: 'var(--s3)', label: 'Sommeil', fmt: v => fNum(v, 1) + ' h' }], xFmt: fShort, tipX: x => fDate(x), h: 150 })}</div>` : '';
  const body = `${weekLoadCard().replace('card side', 'card')}${riskCard()}${healthBandsCard()}${sleepCard()}${sleep}${painCard()}`;
  return body.replace(/\s/g, '') ? body : emptyBox(Icons.i('info'), 'Pas encore assez de données', 'Il faut quelques semaines de sorties (et la synchro Garmin pour la FC au repos, la VFC et le sommeil).');
}

function viewProgress() {
  if (!runs.length) return emptyState();
  const now = Date.now(), t = ptab();
  const tab = { objectif: progressGoalTab, volume: progressVolumeTab, analyses: progressAnalysesTab, sante: progressHealthTab }[t](now);
  return `<h1>Forme et progrès</h1><p class="sub">Ce qui montre vraiment si tu progresses, même sans faire de course.</p>
    <nav class="ptabs">${PTABS.map(([k, l]) => `<a href="javascript:void 0" class="${k === t ? 'on' : ''}" onclick="setPtab('${k}')">${l}</a>`).join('')}</nav>${tab}`;
}
