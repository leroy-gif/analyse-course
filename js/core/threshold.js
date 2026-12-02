/* =============================================================================
   CŒUR — Détection automatique du SEUIL (allure et FC)
   -----------------------------------------------------------------------------
   Trois sources, de la plus directe à la plus indirecte :
     1. ALLURE au seuil = allure tenable ~1 h = 88 % du VO2max (Daniels), à
        partir du niveau actuel (VDOT : courses, efforts, cardio).
     2. PREUVES DIRECTES : blocs soutenus ≥ 15 min (tempo, courses) courus à
        ±5 % de cette allure → leur FC moyenne (hors 5 premières minutes),
        corrigée de l'écart d'allure.
     3. RELATION FC ↔ ALLURE : régression sur les portions régulières des 90
        derniers jours, lue à l'allure seuil.
   FC au seuil = médiane des preuves directes (si ≥ 1), sinon la régression.
   Zones « seuil » (Friel) : < 85 % · 85-89 · 90-94 · 95-99 · ≥ 100 % de la FC au seuil.
   ============================================================================= */
'use strict';
(function (C) {
  C.thresholdBounds = lthr => [0.85, 0.90, 0.95, 1.00].map(p => Math.round(lthr * p));

  /* Blocs soutenus d'une sortie : bloc tempo unique, ou effort de course ≥ 5 km */
  function steadyBlocks(a) {
    const m = a.m, out = [];
    const s = m.intervals && m.intervals.single;
    if (s && s.i1 > s.i0 && s.dur >= 900) out.push([s.i0, s.i1]);
    if (a.isRace) {
      const e = m.efforts.filter(x => x.D >= 5000 && x.dur >= 900).sort((x, y) => y.vdot - x.vdot)[0];
      if (e) out.push([e.i, e.j]);
    }
    return out;
  }
  function blockStats(a, i0, i1) {
    const { t, d, hr } = a, tm = a.m.tm;
    let hs = 0, hc = 0;
    for (let q = i0; q <= i1; q++) if (hr[q] && tm[q] - tm[i0] >= 300) { hs += hr[q]; hc++; }
    const dur = tm[i1] - tm[i0];
    // vitesse ajustée à la pente sur le bloc
    let gd = 0; for (let q = i0 + 1; q <= i1; q++) if (a.m.mv[q]) gd += (d[q] - d[q - 1]) * C.gradeFactor(a.m.grade[q]);
    return { hr: hc ? hs / hc : null, v: dur > 0 ? gd / dur : null, dur };
  }

  C.detectThreshold = function (runs, PV, endMs, days = 90) {
    const rs = runs.filter(a => a.start > endMs - days * C.DAY && a.start <= endMs);
    const F = C.fitnessAt(runs, endMs, Math.max(60, days));
    if (!F.synth) return null;
    const vT = C.speedForVO2(F.synth * 0.88), pace = 1000 / vT;
    // 3. régression FC = a + b·vitesse
    const pts = []; for (const a of rs) if (a.m.effWin) pts.push(...a.m.effWin);
    let reg = null, lthrReg = null;
    if (pts.length >= 40) {
      reg = C.linReg(pts.map(p => p[1]), pts.map(p => p[0]));
      const vs = pts.map(p => p[1]), vMax = Math.max(...vs);
      if (reg && reg.b > 0 && vT <= vMax * 1.10) lthrReg = reg.a + reg.b * vT; // pas d'extrapolation lointaine
    }
    // 2. preuves directes
    const evidence = [];
    for (const a of rs) {
      if (!a.m.hasHR) continue;
      for (const [i0, i1] of steadyBlocks(a)) {
        const b = blockStats(a, i0, i1);
        if (!b.hr || !b.v || Math.abs(b.v / vT - 1) > 0.05) continue;
        const adj = reg && reg.b > 0 ? b.hr + reg.b * (vT - b.v) : b.hr;   // ramené à l'allure seuil exacte
        evidence.push({ a, hr: b.hr, adj, pace: 1000 / b.v, dur: b.dur });
      }
    }
    let lthr = evidence.length ? C.median(evidence.map(e => e.adj)) : lthrReg;
    if (lthr && evidence.length && lthrReg) lthr = (2 * lthr + lthrReg) / 3;
    // garde-fous physiologiques : 80 à 97 % de la FC max
    if (lthr && (lthr < 0.8 * PV.fcmax || lthr > 0.97 * PV.fcmax)) lthr = null;
    const confidence = !lthr ? 'aucune' : evidence.length >= 2 ? 'élevée' : evidence.length === 1 || pts.length >= 150 ? 'moyenne' : 'faible';
    return { pace, vT, lthr: lthr ? Math.round(lthr) : null, lthrReg: lthrReg ? Math.round(lthrReg) : null,
      evidence: evidence.sort((x, y) => y.a.start - x.a.start), nPts: pts.length, confidence, vdot: F.synth };
  };
  /* Évolution semaine par semaine (fenêtre de 60 jours) */
  C.thresholdHistory = function (runs, PV, weeks, endMs) {
    const out = [];
    for (let k = weeks - 1; k >= 0; k--) {
      const ref = endMs - k * 7 * C.DAY, th = C.detectThreshold(runs, PV, ref, 60);
      out.push({ day: ref, lthr: th && th.lthr, pace: th && th.pace });
    }
    return out;
  };
})(Core);
