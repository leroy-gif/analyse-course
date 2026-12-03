/* =============================================================================
   INTERFACE 4 — État de l'appli : sorties chargées et recalcul des analyses
   -----------------------------------------------------------------------------
   acts   : toutes les activités (tous sports)
   runs   : sorties de course, analysées, de la plus récente à la plus ancienne
   PV     : profil effectif (réglages, sinon estimations)
   HEALTH : santé Garmin par jour { 'AAAA-MM-JJ': { rhr, hrv, sleepSec… } }
   ============================================================================= */
'use strict';
let acts = [], runs = [], AUTO = {}, PV = C.profileValues(P, {});
let HEALTH = Store.kv.get('ac-sante', {});
let recomputeGen = 0; // change à chaque recalcul : invalide les caches (segments…)

function recompute() {
  recomputeGen++;
  for (const a of acts) C.applyHRClean(a, P.hrClean !== false);   // pics + accrochage à la cadence (hrclean.js)
  for (const a of acts) { let mx = 0; for (const h of a.hr) if (h > mx && h < 230) mx = h; a._maxHr = mx; }
  runs = acts.filter(a => a.isRun).sort((x, y) => y.start - x.start);
  AUTO = C.autoProfile(runs, HEALTH);
  PV = C.profileValues(P, AUTO);
  C.FIT_OPTS = { fcmax: PV.fcmax, fcrepos: PV.fcrepos, results: (P.results || []) };   // efforts à fond + résultats saisis (predict.js)
  for (const a of acts) a.m = C.analyze(a, PV);
  // 2e passage : la charge des sorties sans cardio dépend du niveau estimé
  if (!P.vdotRef) {
    const F = C.fitnessAt(runs, Date.now(), 120);
    if (F.synth) { AUTO.vdot = F.synth; PV = C.profileValues(P, AUTO); for (const a of acts) if (!a.m.hasHR) a.m = C.analyze(a, PV); }
  }
  C.classifyAll(runs);   // (classifyAll après le 2e passage : la cardio de fitnessAt ignore le fractionné)
  // « Fractionné du mercredi matin » plutôt qu'un nom de fichier ou « Huy Course à pied » (la ville est gardée à part)
  for (const a of acts) if (C.isPlainName(a)) { const pl = C.placeOf(a); if (pl) a.place = pl; a.name = C.autoTitle(a); }
  C.runAchievements(runs);
  applyThreshold();
  if (typeof PhoneAccess !== 'undefined') PhoneAccess.schedule(); // pages du téléphone à republier
  if (typeof IPhoneBook !== 'undefined') IPhoneBook.schedule();   // carnet PDF chiffré (au plus 1 fois / min)
  if (typeof Widget !== 'undefined') Widget.schedule();           // mini-fenêtre du PC, si ouverte
}

/* ---- Seuil détecté → zones FC à jour toutes seules
   P.zoneMode : 'auto' (seuil si détection fiable, sinon Karvonen), 'seuil',
   'karvonen' ou 'manuel' (FC au seuil saisie dans P.lthr). */
let TH = null;
function applyThreshold() {
  TH = runs.length ? C.detectThreshold(runs, PV, Date.now()) : null;
  const mode = P.zoneMode || 'auto';
  let lthr = null;
  if (mode === 'manuel') lthr = P.lthr;
  else if (mode === 'seuil') lthr = TH && TH.lthr;
  else if (mode === 'auto') lthr = TH && TH.lthr && TH.confidence !== 'faible' ? TH.lthr : null;
  if (lthr) {
    PV.zb = C.thresholdBounds(lthr); PV.zoneMethod = 'seuil'; PV.lthr = lthr;
    for (const a of runs) a.m.zones = C.hrZoneTimes(a, PV.zb);
  }
  // prévenir quand le seuil détecté évolue nettement
  if (TH && TH.lthr) {
    const prev = Store.kv.get('ac-seuil', null);
    const moved = prev && (Math.abs(prev.lthr - TH.lthr) >= 2 || Math.abs(prev.pace - TH.pace) >= 3);
    if (!prev || moved) Store.kv.set('ac-seuil', { lthr: TH.lthr, pace: TH.pace, date: Date.now() });
    if (moved && typeof toast === 'function') setTimeout(() => toast(`<h3>Seuil mis à jour</h3><p>FC au seuil <b>${TH.lthr} bpm</b> (avant ${prev.lthr}), allure au seuil <b>${fPace(TH.pace)} /km</b> (avant ${fPace(prev.pace)}).${PV.zoneMethod === 'seuil' ? ' Tes zones cardiaques ont été recalculées.' : ''}</p>`, 9000), 500);
  }
}
const findAct = id => acts.find(a => a.id === id);
/* Puissance critique actuelle (meilleures puissances des 90 derniers jours) */
function currentCP() {
  const best = C.bestPowerCurve(runs, Date.now() - 90 * C.DAY, Date.now() + 1);
  return C.criticalPower(Object.fromEntries(Object.entries(best).map(([D, x]) => [D, x.p])));
}
/* Endurance personnelle (exposant de Riegel calibré sur tes courses de l'année) */
const persModel = (ms = Date.now()) => C.personalRiegel(runs, ms, 365);
/* VDOT actuel (sert aux zones d'allure) */
const currentVdot = () => C.fitnessAt(runs, Date.now(), Math.max(P.window, 120)).synth || PV.vdotRef;
async function saveAct(a) { await Store.put(a); }
