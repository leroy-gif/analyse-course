/* =============================================================================
   CŒUR — Outils du plan d'entraînement (sans interface, testé dans Node)
   -----------------------------------------------------------------------------
   1. Allures du plan recalculées quand ton niveau (VDOT) change : chaque cible
      garde la même INTENSITÉ (% du VO2max), au nouveau niveau.
   2. Plan qui s'adapte : suggestions (séance clé manquée → déplacée ; fatigue →
      séance intense remplacée par un footing).
   3. Jour J : temps ajusté à la chaleur, ravitaillement (gels, eau).
   4. Plan généré vers un objectif : phases (base, développement, spécifique,
      affûtage), semaine allégée toutes les 4 semaines, séances aux allures de
      Daniels (VDOT) — modèle de séance de workout.js.
   ============================================================================= */
'use strict';
(function (C) {
  const DAY = C.DAY;

  /* ---------------------------------------------------------- 1. allures recalculées */
  /* fraction du VO2max qui donne la vitesse v au niveau vdot (recherche par dichotomie) */
  const fracFor = (v, vdot) => { let lo = 0.3, hi = 1.4; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (C.speedForVO2(vdot * m) < v) lo = m; else hi = m; } return (lo + hi) / 2; };
  C.retuneWorkout = function (w, vdotOld, vdotNew) {
    const copy = JSON.parse(JSON.stringify(w));
    const walk = steps => { for (const s of steps) {
      if (s.type === 'repeat') { walk(s.steps); continue; }
      const t = s.target; if (!t || t.by !== 'pace') continue;
      t.slow = C.speedForVO2(vdotNew * fracFor(t.slow, vdotOld)); t.fast = C.speedForVO2(vdotNew * fracFor(t.fast, vdotOld));
    } };
    walk(copy.steps);
    return copy;
  };

  /* ---------------------------------------------------------- 2. plan qui s'adapte */
  /* séance « clé » : au moins une cible d'allure nettement plus rapide que l'allure facile */
  C.isQualityWorkout = (w, easySpeed) => C.workoutSequence(w).some(x => x.step.target && x.step.target.by === 'pace' && (x.step.target.slow + x.step.target.fast) / 2 > easySpeed * 1.12);
  /* footing de remplacement (70 % de la durée prévue, allure facile) */
  C.easyVersion = (w, easySpeed) => {
    const dur = Math.max(1200, Math.round(C.workoutSummary(w, { easy: easySpeed }).dur * 0.7 / 60) * 60);
    return { name: 'Footing (allege)', steps: [{ type: 'run', name: 'Footing facile', end: { by: 'time', v: dur }, target: { by: 'pace', slow: easySpeed * 0.9, fast: easySpeed * 1.05 } }] };
  };
  /* plans : [{ id, date, w }] ; done : Map id → sortie ; tsb : fraîcheur du jour */
  C.adaptSuggestions = function (plans, done, { todayIso, tsb = 0, readiness = 100, easySpeed = 2.9 }) {
    const out = [], dayMs = d => Date.parse(d + 'T12:00:00'), iso = ms => C.isoDate(ms);
    const taken = new Set(plans.map(p => p.date));
    // a) séance clé manquée ces 3 derniers jours → le prochain jour libre de la semaine
    for (const p of plans) {
      const age = (dayMs(todayIso) - dayMs(p.date)) / DAY;
      if (age < 1 || age > 3 || done.get(p.id) || !C.isQualityWorkout(p.w, easySpeed)) continue;
      for (let k = 0; k <= 3; k++) {
        const d = iso(dayMs(todayIso) + k * DAY);
        if (!taken.has(d)) { out.push({ id: p.id, kind: 'move', date: d, text: `« ${p.w.name} » manquée le ${p.date} : la faire le ${d} (jour libre)` }); break; }
      }
    }
    // b) fatigue → la prochaine séance clé (3 jours) devient un footing
    if (tsb < -25 || readiness < 50) {
      const next = plans.find(p => p.date >= todayIso && dayMs(p.date) - dayMs(todayIso) <= 3 * DAY && !done.get(p.id) && C.isQualityWorkout(p.w, easySpeed));
      if (next) out.push({ id: next.id, kind: 'ease', text: `fatigue (${tsb < -25 ? `fraîcheur ${Math.round(tsb)}` : `forme ${readiness}/100`}) : remplacer « ${next.w.name} » du ${next.date} par un footing facile` });
    }
    return out;
  };

  /* ---------------------------------------------------------- 3. jour J */
  /* chaleur : ≈ 0,35 % de temps en plus par °C au-dessus de 15 °C, ou ta propre pente (s/km par °C) si mesurée */
  C.raceDay = function (totalSec, distM, { tempC = null, heatSlope = null } = {}) {
    let extra = 0;
    if (tempC != null && tempC > 15) extra = heatSlope ? Math.max(0, heatSlope) * (tempC - 15) * distM / 1000 : totalSec * 0.0035 * (tempC - 15);
    const total = totalSec + extra, gels = [], waters = [];
    if (total > 75 * 60) for (let t = 35 * 60; t < total - 10 * 60; t += 35 * 60) gels.push({ t, km: distM / total * t / 1000 });
    for (let km = 5; km < distM / 1000; km += 5) waters.push(km);
    return { total, extra, pace: total / distM * 1000, gels, waters, carbsPerHour: total > 75 * 60 ? (total > 150 * 60 ? 60 : 40) : 0 };
  };

  /* ---------------------------------------------------------- 4. plan généré */
  const step = (type, name, end, target = null) => ({ type, name, end, target });
  /* plage d'allure (s/km, dans n'importe quel ordre) élargie de pad secondes → cible du modèle (vitesses lente / rapide) */
  const band = (r, pad = 0) => ({ by: 'pace', slow: 1000 / (Math.max(...r) + pad), fast: 1000 / (Math.min(...r) - pad) });
  const min = m => ({ by: 'time', v: Math.round(m * 60) }), meters = d => ({ by: 'dist', v: d });
  /* jours de séance (0 = lundi) : Q = séance clé, E = footing, L = sortie longue */
  const PATTERN = {
    3: [[1, 'Q1'], [3, 'E'], [6, 'L']], 4: [[1, 'Q1'], [3, 'Q2'], [5, 'E'], [6, 'L']],
    5: [[1, 'Q1'], [2, 'E'], [3, 'Q2'], [5, 'E'], [6, 'L']], 6: [[0, 'E'], [1, 'Q1'], [2, 'E'], [3, 'Q2'], [5, 'E'], [6, 'L']],
  };
  const PEAK_KM = d => d >= 42000 ? 70 : d >= 21000 ? 50 : d >= 10000 ? 40 : 30;
  const LONG_MAX = d => d >= 42000 ? 150 : d >= 21000 ? 110 : d >= 10000 ? 80 : 65;     // minutes
  /* o : { goalD, goalT (s, optionnel), goalDate, startMs, vdot, days (3-6), weekKm0 } → [{ date, w, week, phase }] */
  C.generatePlan = function (o) {
    const P = C.trainingPaces(o.vdot), E = P[0].r, T = P[2].r, I = P[3].r, R = P[4].r;
    const ePace = band(E), tPace = band(T, 3), iPace = band(I, 3), rPace = band(R, 3);
    const race = o.goalT ? o.goalT / o.goalD * 1000 : C.timeForVdot(o.goalD, o.vdot) / o.goalD * 1000, gPace = band([race], 4);
    const easyMinPerKm = (E[0] + E[1]) / 2 / 60;
    const w0 = C.startOfWeek(o.startMs) + (o.startMs > C.startOfWeek(o.startMs) + 2 * DAY ? 7 * DAY : 0);   // semaine 1 = la semaine prochaine si on est déjà mercredi
    const nWeeks = Math.max(4, Math.min(30, Math.floor((C.startOfWeek(o.goalDate) - w0) / (7 * DAY)) + 1));
    const taper = o.goalD >= 21000 ? 2 : 1, peakKm = Math.max(o.weekKm0 || 20, PEAK_KM(o.goalD) * (o.days <= 3 ? 0.75 : 1));
    const pattern = PATTERN[C.clamp(o.days || 4, 3, 6)], out = [];
    let km = Math.max(15, o.weekKm0 || 20);
    for (let wk = 1; wk <= nWeeks; wk++) {
      const left = nWeeks - wk, phase = left < taper ? 'affûtage' : wk <= Math.ceil(nWeeks * 0.35) ? 'base' : wk <= Math.ceil(nWeeks * 0.7) ? 'développement' : 'spécifique';
      const recovery = phase !== 'affûtage' && wk % 4 === 0;
      if (wk > 1 && !recovery && phase !== 'affûtage') km = Math.min(peakKm, km * 1.08);
      const weekKm = phase === 'affûtage' ? km * (left === 0 ? 0.45 : 0.65) : recovery ? km * 0.75 : km;
      const L = Math.min(LONG_MAX(o.goalD), Math.max(45, weekKm * 0.35 * easyMinPerKm));     // ≈ 35 % du volume de la semaine
      const tag = `S${String(wk).padStart(2, '0')}`;
      for (const [dow, kind] of pattern) {
        const date = C.isoDate(w0 + (wk - 1) * 7 * DAY + dow * DAY + 12 * 3600000);
        if (Date.parse(date + 'T23:00:00') < o.startMs) continue;
        if (left === 0 && date >= C.isoDate(o.goalDate)) continue;                 // rien le jour J ni après (la course)
        const warm = step('warmup', 'Echauffement', min(15), ePace), cool = step('cooldown', 'Retour calme', min(10), ePace);
        let w;
        if (kind === 'L') {
          const spec = phase === 'spécifique' && o.goalD >= 21000;
          w = { name: `${tag} Sortie longue ${Math.round(L)}min`, steps: spec ? [step('run', 'Endurance', min(L - 25), ePace), step('run', 'Allure objectif', min(20), gPace), step('cooldown', 'Retour calme', min(5), ePace)] : [step('run', 'Sortie longue', min(L), ePace)] };
        } else if (kind === 'E' || (kind === 'Q2' && (phase === 'base' || recovery))) {
          const m = Math.max(30, Math.min(60, weekKm * 0.18 * easyMinPerKm));
          w = { name: `${tag} Footing ${Math.round(m)}min`, steps: [step('run', 'Footing', min(m), ePace)] };
        } else if (kind === 'Q1') {                                                      // vitesse : VMA / répétitions
          w = phase === 'base' || recovery ? { name: `${tag} 8x200m vite`, steps: [warm, { type: 'repeat', times: 8, steps: [step('run', '200m', meters(200), rPace), step('recovery', 'Recup trot', min(1.5))] }, cool] }
            : phase === 'affûtage' ? { name: `${tag} 4x400m rappel`, steps: [warm, { type: 'repeat', times: 4, steps: [step('run', '400m', meters(400), iPace), step('recovery', 'Recup', min(2))] }, cool] }
            : phase === 'développement' ? { name: `${tag} 6x800m VMA`, steps: [warm, { type: 'repeat', times: 6, steps: [step('run', '800m', meters(800), iPace), step('recovery', 'Recup', min(2))] }, cool] }
            : { name: `${tag} 5x1000m VMA`, steps: [warm, { type: 'repeat', times: 5, steps: [step('run', '1000m', meters(1000), iPace), step('recovery', 'Recup', min(2.5))] }, cool] };
        } else {                                                                         // Q2 : seuil / allure objectif
          w = phase === 'spécifique' && o.goalD >= 10000
            ? { name: `${tag} 3x${o.goalD >= 21000 ? 3 : 2}km allure objectif`, steps: [warm, { type: 'repeat', times: 3, steps: [step('run', 'Allure objectif', meters(o.goalD >= 21000 ? 3000 : 2000), gPace), step('recovery', 'Recup', min(2))] }, cool] }
            : phase === 'affûtage' ? { name: `${tag} 2x8min seuil`, steps: [warm, { type: 'repeat', times: 2, steps: [step('run', 'Seuil', min(8), tPace), step('recovery', 'Recup', min(2))] }, cool] }
            : { name: `${tag} 3x10min seuil`, steps: [warm, { type: 'repeat', times: 3, steps: [step('run', 'Seuil', min(10), tPace), step('recovery', 'Recup', min(2))] }, cool] };
        }
        out.push({ date, w, week: wk, phase });
      }
    }
    return out;
  };
})(Core);
