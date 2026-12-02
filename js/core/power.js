/* =============================================================================
   CŒUR — Puissance de course et zones d'allure
   -----------------------------------------------------------------------------
   PUISSANCE (montres Garmin récentes, capteurs) :
     • moyenne, puissance normalisée (NP), max
     • courbe de puissance : meilleure moyenne sur 5 s … 60 min
     • puissance critique (CP) : modèle travail = CP·t + W' sur 3 à 20 min
     • zones de puissance (en % de CP), efficacité (vitesse ÷ W/kg)
   ZONES D'ALLURE : à partir du VDOT (allures de Daniels), sur l'allure
   ajustée à la pente.
   ============================================================================= */
'use strict';
(function (C) {
  C.POWER_DURS = [5, 15, 30, 60, 180, 300, 600, 1200, 1800, 3600];
  C.powerDurLabel = s => s < 60 ? `${s} s` : `${s / 60} min`;
  C.PZONES = [{ l: 'Z1 Facile', lo: 0 }, { l: 'Z2 Modéré', lo: 0.80 }, { l: 'Z3 Seuil', lo: 0.90 }, { l: 'Z4 Intervalles', lo: 1.00 }, { l: 'Z5 Vitesse', lo: 1.15 }];

  /* Analyse de la puissance d'une sortie. tm/mv : horloge en mouvement (activity.js) */
  C.powerStats = function (a, tm, mv) {
    const pw = a.pw, t = a.t, n = t.length;
    if (!pw || !pw.length) return null;
    // énergie cumulée sur l'horloge en mouvement → moyennes glissantes en O(n)
    const E = new Float64Array(n); let max = 0;
    for (let i = 1; i < n; i++) {
      const dt = mv[i] ? t[i] - t[i - 1] : 0;
      E[i] = E[i - 1] + pw[i] * dt;
      if (mv[i] && pw[i] > max) max = pw[i];
    }
    const moving = tm[n - 1]; if (moving < 60 || E[n - 1] <= 0) return null;
    const avg = E[n - 1] / moving;
    // puissance normalisée : moyenne glissante 30 s, puissance 4, moyenne, racine 4e
    let acc4 = 0, cnt = 0, lo = 0;
    for (let i = 1; i < n; i++) {
      if (!mv[i]) continue;
      while (tm[i] - tm[lo] > 30) lo++;
      if (tm[i] - tm[lo] >= 25) { const p = (E[i] - E[lo]) / (tm[i] - tm[lo]); acc4 += p ** 4; cnt++; }
    }
    const np = cnt ? Math.pow(acc4 / cnt, 0.25) : avg;
    // courbe : meilleure moyenne sur chaque durée
    const curve = {};
    for (const D of C.POWER_DURS) {
      if (moving < D) break;
      let best = 0, i = 0;
      for (let j = 1; j < n; j++) {
        while (i + 1 < j && tm[j] - tm[i + 1] >= D) i++;
        const span = tm[j] - tm[i];
        if (span >= D && span < D * 1.5) { const p = (E[j] - E[i]) / span; if (p > best) best = p; }
      }
      if (best > 0) curve[D] = best;
    }
    return { avg, np, max, curve };
  };
  /* Temps par zone de puissance (calculé à l'affichage : dépend de la CP du moment) */
  C.powerZones = function (a, cp) {
    const z = [0, 0, 0, 0, 0], { t, pw } = a, mv = a.m.mv;
    if (!pw || !pw.length || !cp) return null;
    for (let i = 1; i < t.length; i++) if (mv[i] && pw[i]) {
      const x = pw[i] / cp; let k = 0; for (let q = 1; q < 5; q++) if (x >= C.PZONES[q].lo) k = q;
      z[k] += t[i] - t[i - 1];
    }
    return z;
  };

  /* Puissance critique à partir d'une courbe de meilleures puissances (3 à 20 min) */
  C.criticalPower = function (curve) {
    const pts = [180, 300, 600, 1200].filter(D => curve[D]).map(D => [D, curve[D] * D]);
    if (pts.length < 2) return null;
    const r = C.linReg(pts.map(p => p[0]), pts.map(p => p[1])); // travail = CP·t + W'
    if (!r || r.b <= 0 || r.a < 0) return null;
    return { cp: r.b, wPrime: r.a };
  };
  /* Meilleure courbe de puissance sur un ensemble de sorties */
  C.bestPowerCurve = function (runs, fromMs, toMs) {
    const out = {};
    for (const a of runs) {
      if (a.start < fromMs || a.start >= toMs || !a.m.power) continue;
      for (const [D, p] of Object.entries(a.m.power.curve)) if (!out[D] || p > out[D].p) out[D] = { p, a };
    }
    return out;
  };

  /* ------------------------------------------------------------- zones d'allure
     Bornes en % du VO2max (Daniels) appliquées à l'allure ajustée à la pente. */
  C.PACE_ZONES = [
    { l: 'Récupération', lo: 0 }, { l: 'Endurance', lo: 0.62 }, { l: 'Marathon', lo: 0.80 },
    { l: 'Seuil', lo: 0.86 }, { l: 'VO2max', lo: 0.95 }, { l: 'Vitesse', lo: 1.03 },
  ];
  C.paceZoneLimits = vdot => C.PACE_ZONES.map(z => z.lo ? C.speedForVO2(vdot * z.lo) : 0); // m/s, bas de chaque zone
  C.paceZones = function (a, vdot) {
    const lim = C.paceZoneLimits(vdot), z = C.PACE_ZONES.map(() => 0), { t } = a, m = a.m;
    for (let i = 1; i < t.length; i++) {
      if (!m.mv[i]) continue;
      const v = m.vs[i] * C.gradeFactor(m.grade[i]);
      let k = 0; for (let q = 1; q < lim.length; q++) if (v >= lim[q]) k = q;
      z[k] += t[i] - t[i - 1];
    }
    return z;
  };
})(Core);
