/* =============================================================================
   CŒUR — Analyses avancées (sans interface, testé dans Node)
   -----------------------------------------------------------------------------
   1. Profil vitesse / endurance : niveau (VDOT) de tes meilleurs passages par
      distance → points forts et points faibles.
   2. Progression par type de séance (allure et FC moyennes semaine après semaine).
   3. Endurance sur les sorties longues (dérive cardiaque au fil des mois).
   4. Paliers et bonds de progression dans une série + explication probable.
   5. Ton coût de la pente, mesuré sur tes sorties (vs le modèle de Minetti).
   6. Répartition des allures ; habitudes (jour × heure) ; comparaison de deux périodes.
   ============================================================================= */
'use strict';
(function (C) {
  const DAY = C.DAY;

  /* ---------------------------------------------------------- 1. profil vitesse / endurance */
  C.speedProfile = function (best) {
    const pts = best.filter(r => r.dur && r.D >= 800).map(r => ({ l: r.l, D: r.D, vdot: C.vdotFrom(r.D, r.dur), a: r.a }));
    if (pts.length < 3) return null;
    const med = C.median(pts.map(p => p.vdot));
    for (const p of pts) p.diff = p.vdot - med;
    const short = C.mean(pts.filter(p => p.D <= 3000).map(p => p.vdot)), long = C.mean(pts.filter(p => p.D >= 10000).map(p => p.vdot));
    let verdict = 'profil équilibré entre vitesse et endurance';
    if (short != null && long != null && short - long > 2) verdict = 'plutôt rapide sur le court : l’endurance (sorties longues, seuil) est ta marge de progrès';
    else if (short != null && long != null && long - short > 2) verdict = 'plutôt endurant : la vitesse (VMA, côtes, 400 m) est ta marge de progrès';
    return { pts, med, short, long, verdict };
  };

  /* ---------------------------------------------------------- 2. progression par type de séance */
  C.KIND_KEYS = ['footing', 'longue', 'seuil', 'fractionne'];
  C.kindProgress = function (runs, weeks, endMs) {
    const w0 = C.startOfWeek(endMs), out = {};
    for (const k of C.KIND_KEYS) out[k] = [];
    for (let i = weeks - 1; i >= 0; i--) {
      const s = w0 - i * 7 * DAY, e = s + 7 * DAY;
      for (const k of C.KIND_KEYS) {
        const rs = runs.filter(a => a.start >= s && a.start < e && a.m.kind && a.m.kind.key === k);
        const paces = rs.map(a => k === 'fractionne' && a.m.intervals.reps.length ? a.m.intervals.paceMean : a.m.moving / a.m.dist * 1000).filter(Number.isFinite);
        const hrs = rs.map(a => a.m.avgHr).filter(Boolean);
        out[k].push({ week: s, pace: paces.length ? C.mean(paces) : null, hr: hrs.length ? C.mean(hrs) : null, n: rs.length });
      }
    }
    return out;
  };

  /* ---------------------------------------------------------- 3. endurance sur les sorties longues */
  C.longRunDurability = function (runs) {
    return runs.filter(a => a.m.decoupling != null && (a.m.dist >= 15000 || (a.m.kind && a.m.kind.key === 'longue')))
      .sort((x, y) => x.start - y.start).map(a => ({ t: a.start, dec: a.m.decoupling, dist: a.m.dist, a }));
  };

  /* ---------------------------------------------------------- 4. paliers et bonds
     series : [{ t, v }] hebdomadaire ; lowerBetter : une valeur plus basse = progrès (allure).
     Bond = moyenne des 4 semaines suivantes nettement différente des 4 précédentes. */
  C.changePoints = function (series, { lowerBetter = true, why = null } = {}) {
    const p = series.filter(x => x.v != null);
    if (p.length < 10) return [];
    const noise = C.median(p.slice(1).map((x, i) => Math.abs(x.v - p[i].v))) || 1e-9, out = [];
    for (let i = 4; i <= p.length - 4; i++) {
      const before = C.mean(p.slice(i - 4, i).map(x => x.v)), after = C.mean(p.slice(i, i + 4).map(x => x.v)), d = after - before;
      if (Math.abs(d) < 2.5 * noise) continue;
      const good = lowerBetter ? d < 0 : d > 0;
      if (out.length && p[i].t - out[out.length - 1].t < 28 * DAY) { if (Math.abs(d) > Math.abs(out[out.length - 1].delta)) out.pop(); else continue; }
      out.push({ t: p[i].t, kind: good ? 'bond' : 'recul', delta: d, why: why ? why(p[i].t) : null });
    }
    const last = p.slice(-8);
    if (last.length === 8) {
      const r = C.linReg(last.map((x, i) => i), last.map(x => x.v));
      if (r && Math.abs(r.b * 8) < 1.5 * noise) out.push({ t: last[0].t, kind: 'palier', delta: r.b * 8, why: why ? why(last[0].t) : null });
    }
    return out;
  };
  /* explication probable d'un changement à la date t : volume et intensité des 4 semaines d'avant vs les 4 précédentes */
  C.changeReasons = function (runs, t) {
    const sum = (s, e) => { const rs = runs.filter(a => a.start >= s && a.start < e); return { km: C.sum(rs.map(a => a.m.dist)) / 4000, hard: C.sum(rs.map(a => a.m.hasHR ? a.m.zones[3] + a.m.zones[4] : 0)) / 4 }; };
    const A = sum(t - 28 * DAY, t), B = sum(t - 56 * DAY, t - 28 * DAY), out = [];
    if (B.km && A.km / B.km > 1.15) out.push(`volume en hausse (${Math.round(B.km)} → ${Math.round(A.km)} km/sem)`);
    if (B.km && A.km / B.km < 0.85) out.push(`volume en baisse (${Math.round(B.km)} → ${Math.round(A.km)} km/sem)`);
    if (A.hard > B.hard * 1.3 && A.hard - B.hard > 300) out.push('plus de travail intense');
    if (A.hard < B.hard * 0.7 && B.hard - A.hard > 300) out.push('moins de travail intense');
    return out.join(', ') || 'sans changement net de volume ni d’intensité';
  };

  /* ---------------------------------------------------------- 5. ton coût de la pente
     Sur chaque sortie (FC + altitude) : vitesse ÷ FC par tranche de pente, rapportée à celle
     du plat de la même sortie (> 1 = plus coûteux). Médiane sur toutes les sorties. */
  const GRADE_BINS = [-0.10, -0.08, -0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06, 0.08, 0.10];
  C.personalGrade = function (runs) {
    const acc = GRADE_BINS.map(() => []);
    for (const a of runs) {
      const m = a.m; if (!m.hasAlt || !m.hasHR || !m.grade) continue;
      const sums = GRADE_BINS.map(() => [0, 0]);                         // [Σ vitesse/FC, n]
      for (let i = 0; i < m.vs.length; i += 5) {
        if (!m.mv[i] || m.vs[i] < 1.2 || !a.hr[i] || a.hr[i] < 100) continue;
        const k = Math.round(C.clamp(m.grade[i], -0.1, 0.1) / 0.02) + 5;
        sums[k][0] += m.vs[i] / a.hr[i]; sums[k][1]++;
      }
      const flat = sums[5][1] >= 60 ? sums[5][0] / sums[5][1] : null; if (!flat) continue;
      sums.forEach(([s, n], k) => { if (k !== 5 && n >= 20) acc[k].push(flat / (s / n)); });
    }
    const bins = GRADE_BINS.map((g, k) => ({ g, factor: k === 5 ? 1 : acc[k].length >= 3 ? C.median(acc[k]) : null, n: acc[k].length, model: C.gradeFactor(g) }));
    const known = bins.filter(b => b.factor != null);
    if (known.length < 5) return null;
    /* fonction utilisable par C.routePrediction : interpolation entre les tranches mesurées */
    const fn = g => {
      g = C.clamp(g, -0.1, 0.1);
      let lo = known[0], hi = known[known.length - 1];
      for (const b of known) { if (b.g <= g) lo = b; if (b.g >= g) { hi = b; break; } }
      if (g < known[0].g || g > known[known.length - 1].g) return C.gradeFactor(g);     // hors mesures : modèle
      return hi.g === lo.g ? lo.factor : lo.factor + (hi.factor - lo.factor) * (g - lo.g) / (hi.g - lo.g);
    };
    return { bins, fn };
  };

  /* ---------------------------------------------------------- 6. répartition, habitudes, périodes */
  /* secondes passées par tranche d'allure (binSec s/km), en mouvement */
  C.paceDistribution = function (list, binSec = 15) {
    const h = new Map();
    for (const a of list) for (let i = 1; i < a.m.vs.length; i++) {
      if (!a.m.mv[i] || a.m.vs[i] < 1.6) continue;
      const p = Math.round(1000 / a.m.vs[i] / binSec) * binSec; if (p < 150 || p > 600) continue;
      h.set(p, (h.get(p) || 0) + (a.t[i] - a.t[i - 1]));
    }
    return [...h.entries()].sort((x, y) => x[0] - y[0]).map(([pace, sec]) => ({ pace, sec }));
  };
  C.habits = function (runs) {
    const grid = Array.from({ length: 7 }, () => new Array(24).fill(0));
    for (const a of runs) { const d = new Date(a.start); grid[(d.getDay() + 6) % 7][d.getHours()]++; }
    let best = [0, 0, 0]; grid.forEach((row, d) => row.forEach((n, h) => { if (n > best[2]) best = [d, h, n]; }));
    return { grid, best };
  };
  /* comparaison de deux périodes [s, e[ : volume, intensité, efficacité, meilleurs passages */
  C.comparePeriods = function (runs, A, B, PV) {
    const ref = C.efficiencyRef(PV);
    const one = ([s, e]) => {
      const rs = runs.filter(a => a.start >= s && a.start < e), weeks = (e - s) / (7 * DAY);
      const z = [0, 0, 0, 0, 0]; for (const a of rs) if (a.m.hasHR) a.m.zones.forEach((v, i) => z[i] += v);
      const zt = C.sum(z), pts = rs.flatMap(a => a.m.effWin || []);
      const r = pts.length >= 30 ? C.linReg(pts.map(p => p[0]), pts.map(p => p[1])) : null;
      const best = C.bestCurve(rs, s, e);
      return { n: rs.length, km: C.sum(rs.map(a => a.m.dist)) / 1000, kmWeek: C.sum(rs.map(a => a.m.dist)) / 1000 / weeks,
        time: C.sum(rs.map(a => a.m.moving)), longest: Math.max(0, ...rs.map(a => a.m.dist)),
        easyPct: zt ? (z[0] + z[1]) / zt * 100 : null, hardPct: zt ? (z[3] + z[4]) / zt * 100 : null,
        effPace: r && r.b > 0 ? 1000 / (r.a + r.b * ref) : null,
        b5: (best.find(x => x.D === 5000) || {}).dur || null, b10: (best.find(x => x.D === 10000) || {}).dur || null };
    };
    return { A: one(A), B: one(B), ref };
  };
})(Core);
