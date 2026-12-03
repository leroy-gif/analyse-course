/* =============================================================================
   CŒUR 5/5 — Niveau actuel et PRÉDICTIONS
   -----------------------------------------------------------------------------
     • fitnessAt          niveau (VDOT) à une date : efforts, cardio, courses
     • predictions        temps prédits 5 km → marathon (3 modèles + synthèse)
     • trainingPaces      allures d'entraînement pour un VDOT
     • goalAnalysis       objectif : VDOT requis, projection, probabilité
     • predictionHistory  temps prédit semaine après semaine
     • routePrediction    temps et plan d'allure sur un parcours réel (dénivelé)
   ============================================================================= */
'use strict';
(function (C) {
  /* Réglages fournis par l'interface : FC max (pour reconnaître les efforts à fond)
     et résultats saisis à la main [{ date (ms), d (m), t (s), label }]. */
  C.FIT_OPTS = { fcmax: null, fcrepos: null, results: [] };
  C.HARD_HR = 0.88;   // FC moyenne ≥ 88 % de la FC max pendant ≥ 5 min = effort à fond (course, test)
  /* Seuil de FC « à fond » selon la DURÉE de l'effort : on tient moins haut sur un semi que sur
     un 10 km. Fraction de FC de réserve ≈ part du VO2max tenable (Daniels, C.pctMax) − 6 points,
     jamais plus strict que 88 % de la FC max. Ex. FC max 200, repos 50 : 10 km ≈ 176, semi ≈ 167. */
  C.hardHrFor = function (durS) {
    const o = C.FIT_OPTS || {};
    if (!o.fcmax) return Infinity;
    const flat = o.fcmax * C.HARD_HR;
    if (!o.fcrepos) return flat;
    const frac = Math.min(0.95, C.pctMax(durS / 60)) - 0.06;
    return Math.min(flat, o.fcrepos + frac * (o.fcmax - o.fcrepos));
  };
  C.isHardEffort = e => e.hr != null && e.dur >= 300 && e.hr >= C.hardHrFor(e.dur);

  /* Niveau (VDOT) à une date. Trois sources :
       R  = performances de référence : courses/tests cochés, efforts à fond reconnus
            par la FC, résultats saisis (y compris efforts courts ≥ 1 km, ex. test VMA) ;
       A  = meilleur passage de ≥ 3 km (ou une référence) : ce que tu as RÉELLEMENT couru ;
       B  = estimation « cardio » (relation allure ↔ FC, sorties régulières seulement).
     Règle : la synthèse n'est JAMAIS plus lente qu'une performance réelle. */
  C.fitnessAt = function (runs, refMs, windowDays) {
    const from = refMs - windowDays * C.DAY, opt = C.FIT_OPTS || {};
    const rs = runs.filter(a => a.start > from && a.start <= refMs);
    let A = null, R = null;
    const consider = (a, e) => {
      const hard = C.isHardEffort(e);
      const ref = a.isRace || hard;
      if (e.D < 3000 && !(ref && e.D >= 1000 && e.dur >= 240)) return;   // court : seulement si c'est un vrai test
      const c = { v: e.vdot, a, e, kind: a.isRace ? 'course' : hard ? 'auto' : null };
      if (!A || c.v > A.v) A = c;
      if (ref && (!R || c.v > R.v)) R = c;
    };
    for (const a of rs) { for (const e of a.m.efforts) consider(a, e); if (a.m.perf) consider(a, a.m.perf); }
    for (const r of opt.results || []) {                                // résultats saisis
      if (r.date <= from || r.date > refMs || !(r.d > 0) || !(r.t > 0)) continue;
      const e = { D: r.d, dur: r.t, l: r.label || `${(r.d / 1000).toFixed(2).replace('.', ',')} km`, vdot: C.vdotFrom(r.d, r.t) };
      const c = { v: e.vdot, a: { start: r.date, name: r.label || 'Résultat saisi', manual: true }, e, kind: 'saisi' };
      if (!A || c.v > A.v) A = c;
      if (!R || c.v > R.v) R = c;
    }
    // cardio : sorties régulières seulement (le fractionné fausse le lien allure ↔ FC)
    const hv = rs.filter(a => a.m.vo2 != null && !(a.m.kind && ['fractionne', 'acceleration'].includes(a.m.kind.key)))
      .sort((x, y) => y.start - x.start).slice(0, 10);
    const B = hv.length >= 3 ? C.median(hv.map(a => a.m.vo2)) : null;
    let synth = null, how = '';
    const refTxt = r => r.kind === 'saisi' ? 'résultat saisi' : r.kind === 'course' ? 'course/test' : 'effort à fond reconnu par la FC';
    if (R) { synth = Math.max(R.v, A.v); how = refTxt(R); }
    else if (A && B != null) {
      if (B <= A.v) { synth = A.v; how = 'meilleur effort réel (la cardio, plus basse, est ignorée)'; }
      else { synth = (A.v + B) / 2; how = 'moyenne effort réel + cardio'; }
    }
    else if (A) { synth = A.v; how = 'meilleurs efforts'; }
    else if (B != null) { synth = B; how = 'cardio'; }
    return { A, B, R, synth, how, n: rs.length, nB: hv.length };
  };
  /* Performances de référence entre deux dates : pour chaque sortie cochée « course/test »
     ou reconnue « à fond » par la FC, un passage ; plus les résultats saisis.
       mode 'niveau'    : le passage au meilleur VDOT (ce que tu vaux au mieux) ;
       mode 'calibrage' : la DISTANCE réellement courue à fond — course : le plus long passage
                          (la course entière, pas son meilleur 5 km) ; effort reconnu par la FC :
                          le plus long passage soutenu, jamais dans une séance de fractionné
                          (les récupérations faussent le temps).
     → [{ date, D, t, vdot, label, kind: 'course'|'auto'|'saisi', a?, e?, hr?, k? }] (plus récent d'abord) */
  C.refPerformances = function (runs, fromMs, toMs, mode = 'niveau') {
    const opt = C.FIT_OPTS || {}, out = [];
    const calib = mode === 'calibrage';
    for (const a of runs) {
      if (a.start <= fromMs || a.start > toMs) continue;
      if (calib && !a.isRace && a.m.kind && ['fractionne', 'acceleration'].includes(a.m.kind.key)) continue;
      const cands = [...a.m.efforts, ...(a.m.perf ? [a.m.perf] : [])]
        .filter(e => a.isRace || C.isHardEffort(e))
        .filter(e => e.D >= 3000 || (e.D >= 1000 && e.dur >= 240));
      const e = cands.sort(calib ? (x, y) => y.D - x.D || y.vdot - x.vdot : (x, y) => y.vdot - x.vdot)[0];
      if (e) out.push({ date: a.start, D: e.D, t: e.dur, vdot: e.vdot, label: `${a.name} — ${e.l}`, kind: a.isRace ? 'course' : 'auto', a, e, hr: e.hr });
    }
    (opt.results || []).forEach((r, k) => {
      if (r.date <= fromMs || r.date > toMs || !(r.d > 0) || !(r.t > 0)) return;
      out.push({ date: r.date, D: r.d, t: r.t, vdot: C.vdotFrom(r.d, r.t), label: r.label || `${(r.d / 1000).toFixed(2).replace('.', ',')} km`, kind: 'saisi', k });
    });
    return out.sort((x, y) => y.date - x.date);
  };

  /* ------------------------------------------- endurance personnelle (Riegel calibré)
     Les tables de Daniels et la formule de Riegel supposent qu'on ralentit « comme
     tout le monde » quand la distance s'allonge (exposant ≈ 1,06). Avec au moins
     deux performances de référence de distances bien différentes (rapport ≥ 2,
     moins de 120 jours d'écart), on mesure TON exposant k :
         T₂ = T₁ × (D₂ / D₁)^k        (k petit = tu ralentis peu = bonne endurance)
     k = médiane des paires (paires plausibles : 0,98-1,25), borné à 1,01-1,20. kRef = l'exposant que donneraient
     les tables de Daniels sur les mêmes paires (pour comparer). */
  C.PERSO = { minRatio: 2, maxGapDays: 120, kMin: 1.01, kMax: 1.2, pairMin: 0.98, pairMax: 1.25 };
  C.personalRiegel = function (runs, refMs, days = 365) {
    const all = C.refPerformances(runs, refMs - days * C.DAY, refMs, 'calibrage'), pairs = [];
    // un effort reconnu par la FC n'est gardé que s'il est proche de ton meilleur niveau du moment
    // (FC haute un jour de chaleur ≠ course à fond) ; toujours gardés : courses cochées, résultats
    // saisis et efforts sur toute la sortie (une course non cochée)
    const gap = C.PERSO.maxGapDays * C.DAY;
    const whole = r => r.a && r.e && r.e.D >= 0.9 * r.a.m.dist;
    const refs = all.filter(r => r.kind !== 'auto' || whole(r) || r.vdot >= 0.9 * Math.max(...all.filter(x => Math.abs(x.date - r.date) <= gap).map(x => x.vdot)));
    for (let i = 0; i < refs.length; i++) for (let j = 0; j < refs.length; j++) {
      const s = refs[i], l = refs[j];
      if (l.D < s.D * C.PERSO.minRatio || Math.abs(l.date - s.date) > C.PERSO.maxGapDays * C.DAY) continue;
      const k = Math.log(l.t / s.t) / Math.log(l.D / s.D);
      if (!(k > C.PERSO.pairMin && k < C.PERSO.pairMax)) continue;         // paire incohérente (effort raté, mesure fausse…)
      const kRef = Math.log(C.timeForVdot(l.D, s.vdot) / s.t) / Math.log(l.D / s.D);
      pairs.push({ s, l, k, kRef });
    }
    if (!pairs.length) return null;
    const k = C.clamp(C.median(pairs.map(p => p.k)), C.PERSO.kMin, C.PERSO.kMax);
    return { k, kRef: C.mean(pairs.map(p => p.kRef)), pairs, maxD: Math.max(...pairs.map(p => p.l.D)), minD: Math.min(...pairs.map(p => p.s.D)) };
  };

  C.volumeStats = function (runs, refMs) {
    const w6 = runs.filter(a => a.start > refMs - 42 * C.DAY && a.start <= refMs);
    const w8 = runs.filter(a => a.start > refMs - 56 * C.DAY && a.start <= refMs);
    return { kmWeek: C.sum(w6.map(a => a.m.dist)) / 1000 / 6, longest: Math.max(0, ...w8.map(a => a.m.dist)) };
  };
  /* pers = C.personalRiegel(…) ou null. S'il existe, la prédiction retenue applique TON
     exposant (modèle « perso ») au niveau retenu (F.synth), au lieu des tables standard.
     Ancrage : la distance de la performance qui donne ce niveau (temps = celui de cette
     performance) ; sinon le milieu des distances de calibrage. */
  C.predictions = function (F, vol, dists = C.PRED_DISTS, pers = null) {
    const best = F.R || F.A;
    const top = [F.R, F.A].filter(Boolean).sort((x, y) => y.v - x.v)[0];
    const D0 = !pers || F.synth == null ? null : top && Math.abs(top.v - F.synth) < 1e-9 ? top.e.D : Math.sqrt(pers.minD * pers.maxD);
    const T0 = D0 ? C.timeForVdot(D0, F.synth) : null;
    return dists.map(pd => {
      const models = {};
      if (F.A) models.efforts = C.timeForVdot(pd.d, F.A.v);
      if (F.B != null) models.cardio = C.timeForVdot(pd.d, F.B);
      if (best) models.riegel = C.riegel(best.e.dur, best.e.D, pd.d);
      if (D0) models.perso = C.riegel(T0, D0, pd.d, pers.k);
      const vals = Object.values(models);
      const warn = [];
      const ref = F.R || F.A;
      const covered = pers && pd.d <= pers.maxD * 1.5;                     // distance proche de tes vraies courses
      if (ref && F.synth === ref.v && ref.e.D < 5000 && pd.d >= ref.e.D * 4 && !covered)
        warn.push(`extrapolé depuis un effort court (${ref.e.l}) : optimiste si ton endurance est encore jeune`);
      if (pd.d >= 21000 && vol) {
        const needLong = pd.d >= 42000 ? 28000 : 15000, needKm = pd.d >= 42000 ? 50 : 30;
        if (vol.longest < needLong) warn.push(`sortie la plus longue ${(vol.longest / 1000).toFixed(1).replace('.', ',')} km (< ${needLong / 1000} km)`);
        if (vol.kmWeek < needKm) warn.push(`${vol.kmWeek.toFixed(0)} km/sem en moyenne (< ${needKm})`);
      }
      const synth = models.perso != null ? models.perso : F.synth != null ? C.timeForVdot(pd.d, F.synth) : null;
      return { ...pd, synth, perso: models.perso != null, models,
        lo: vals.length ? Math.min(...vals) : null, hi: vals.length ? Math.max(...vals) : null, warn };
    });
  };
  C.trainingPaces = function (vdot) {
    const p = pct => 1000 / C.speedForVO2(vdot * pct); // s/km
    /* % du VO2max calés sur les tables de Daniels (vérifié pour VDOT 40, 50, 60 :
       M, T, I, R à quelques secondes près des valeurs publiées) */
    return [
      { k: 'Endurance fondamentale', r: [p(0.74), p(0.62)], note: 'footings, sortie longue — 62-74 % du VO2max' },
      { k: 'Marathon', r: [C.timeForVdot(42195, vdot) / 42.195], note: 'allure marathon prédite' },
      { k: 'Seuil', r: [p(0.88), p(0.86)], note: 'tempo, 20-40 min cumulées (≈ allure tenue 1 h)' },
      { k: 'Intervalles (VO2max)', r: [p(1.0), p(0.975)], note: '3-5 min, récupération égale' },
      { k: 'Répétitions (vitesse)', r: [p(1.075), p(1.05)], note: '200-400 m, récupération complète' },
    ];
  };
  /* Tendance du VDOT sur 12 semaines (pente plafonnée) et probabilité d'atteindre l'objectif */
  C.goalAnalysis = function (runs, F, goal, nowMs, windowDays) {
    const req = C.vdotFrom(goal.d, goal.t);
    const weeks = [];
    for (let k = 11; k >= 0; k--) {
      const ref = nowMs - k * 7 * C.DAY, f = C.fitnessAt(runs, ref, Math.max(42, windowDays));
      if (f.synth != null && f.n >= 3) weeks.push({ x: (ref - nowMs) / C.DAY, y: f.synth });
    }
    const reg = weeks.length >= 4 ? C.linReg(weeks.map(w => w.x), weeks.map(w => w.y)) : null;
    const days = Math.max(0, (goal.date - nowMs) / C.DAY);
    const slopeMonth = reg ? C.clamp(reg.b * 30, -0.5, 1.0) : 0;
    const cur = F.synth;
    const proj = cur != null ? cur + slopeMonth / 30 * Math.min(days, 180) : null;
    const sigma = Math.min(4, 1 + 0.3 * days / 30 + (reg ? reg.sd / 2 : 0.5));
    return { req, cur, proj, prob: proj != null ? C.normCdf((proj - req) / sigma) : null,
      slopeMonth, rawSlope: reg ? reg.b * 30 : null, nWeeks: weeks.length, days, sigma };
  };
  C.predictionHistory = function (runs, dist, weeks, endMs, windowDays) {
    const out = [];
    for (let k = weeks - 1; k >= 0; k--) {
      const ref = endMs - k * 7 * C.DAY, f = C.fitnessAt(runs, ref, Math.max(42, windowDays));
      out.push({ day: ref, time: f.synth != null && f.n >= 3 ? C.timeForVdot(dist, f.synth) : null, vdot: f.synth });
    }
    return out;
  };

  /* ------------------------------------------- prédiction sur un parcours
     Principe « effort constant » : l'allure ajustée à la pente (équivalent
     plat) reste la même tout du long ; l'allure réelle ralentit dans les
     montées et accélère (un peu) dans les descentes.
     mode = { vdot } (selon ta forme) ou { target } (temps visé en s). */
  C.routeSegments = function (route) {
    // pente lissée sur ±60 m, segments de 20 m
    const p = route.pts, n = p.length, segs = [];
    for (let i = 1; i < n; i++) {
      const lo = Math.max(0, i - 3), hi = Math.min(n - 1, i + 2);
      const g = route.hasEle ? (p[hi].ele - p[lo].ele) / (p[hi].d - p[lo].d || 1) : 0;
      segs.push({ d0: p[i - 1].d, d1: p[i].d, len: p[i].d - p[i - 1].d, grade: C.clamp(g, -0.3, 0.3), ele: p[i].ele, up: Math.max(0, p[i].ele - p[i - 1].ele) });
    }
    return segs;
  };
  /* mode.gradeFn : coût de la pente personnel (C.personalGrade(…).fn), sinon Minetti (C.gradeFactor) */
  C.routePrediction = function (route, mode) {
    const segs = C.routeSegments(route), D = route.total, gf = mode.gradeFn || C.gradeFactor;
    const flatTimeFor = v0 => C.sum(segs.map(s => s.len * gf(s.grade) / v0));
    let v0;                                                    // vitesse « équivalent plat » (m/s)
    if (mode.target) { v0 = flatTimeFor(1) / mode.target; }   // temps total = Σ len·f / v0
    else { const flatT = C.timeForVdot(D, mode.vdot); v0 = D / flatT; }
    const total = flatTimeFor(v0), flat = D / v0;
    const kms = []; let acc = 0, km = 1, kt = 0, kup = 0, kdown = 0, eleStart = segs.length ? route.pts[0].ele : 0;
    for (const s of segs) {
      const dt = s.len * gf(s.grade) / v0;
      kt += dt; acc += dt;
      const de = s.ele - eleStart; if (de > 0) kup += de; else kdown -= de; eleStart = s.ele;
      if (s.d1 >= km * 1000 - 1e-6 || s === segs[segs.length - 1]) {
        const len = Math.min(1000, s.d1 - (km - 1) * 1000);
        kms.push({ km, len, time: kt, pace: kt / len * 1000, cum: acc, up: kup, down: kdown });
        km++; kt = 0; kup = 0; kdown = 0;
      }
    }
    const up = C.sum(segs.map(s => s.up));
    return { total, flat, extra: total - flat, v0, flatPace: 1000 / v0, kms, up, segs };
  };
})(Core);
