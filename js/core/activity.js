/* =============================================================================
   CŒUR 3/5 — Analyse d'UNE sortie
   -----------------------------------------------------------------------------
   C.analyze(activité, profil) calcule tout ce qui ne dépend que de la sortie :
     1. temps en mouvement (pauses exclues)          → tm, mv
     2. vitesse lissée, pente, allure ajustée (GAP)  → vs, grade, gd
     3. résumé : distance, FC, cadence, dénivelé
     4. meilleurs passages (400 m → marathon)
     5. kilomètres (avec allure ajustée)
     6. zones FC, charge (TRIMP), dérive cardiaque
     7. VO2max estimé (FC ↔ allure ajustée)
     8. fenêtres d'efficacité (allure ↔ FC) pour le suivi de progression
     9. foulée : cadence, longueur de pas, contact au sol, oscillation
        (+ puissance de course : voir power.js)
    10. fractionné : répétitions, récupérations, récupération cardiaque
    11. course : gestion de l'allure (si cochée « Course/test »)
   Ce qui dépend de l'historique (type de séance, records…) est dans history.js.
   ============================================================================= */
'use strict';
(function (C) {
  /* Profil effectif : réglages de l'utilisateur, sinon estimations, sinon défauts */
  C.profileValues = function (P, auto) {
    const pick = (user, est, def) => user ? [user, 'profil'] : est ? [est, 'estimée'] : [def, 'par défaut'];
    const [fcmax, srcMax] = pick(P.fcmax, auto.fcmax, 190);
    const [fcrepos, srcRepos] = pick(P.fcrepos, auto.fcrepos, 60);
    const PV = { fcmax, fcrepos, sexe: P.sexe || 'H', vdotRef: P.vdotRef || auto.vdot || 45, src: { fcmax: srcMax, fcrepos: srcRepos } };
    PV.zb = C.karvonenBounds(PV); PV.zoneMethod = 'karvonen';
    return PV;
  };
  C.hrr = (hr, PV) => (hr - PV.fcrepos) / Math.max(20, PV.fcmax - PV.fcrepos); // fraction de FC de réserve
  /* Zones FC = 4 bornes en bpm (bas de Z2, Z3, Z4, Z5). Deux méthodes :
     Karvonen (60/70/80/90 % de la FC de réserve) ou seuil (85/90/95/100 % de la
     FC au seuil, Friel) — voir threshold.js. */
  C.karvonenBounds = PV => [0.6, 0.7, 0.8, 0.9].map(p => Math.round(PV.fcrepos + p * Math.max(20, PV.fcmax - PV.fcrepos)));
  C.zoneIdx = (hr, zb) => hr >= zb[3] ? 4 : hr >= zb[2] ? 3 : hr >= zb[1] ? 2 : hr >= zb[0] ? 1 : 0;
  /* Temps par zone FC d'une sortie (recalculable seul quand les bornes changent) */
  C.hrZoneTimes = function (a, zb) {
    const z = [0, 0, 0, 0, 0], { t, hr } = a, mv = a.m.mv;
    if (!a.m.hasHR) return z;
    for (let i = 1; i < t.length; i++) if (mv[i] && hr[i]) z[C.zoneIdx(hr[i], zb)] += t[i] - t[i - 1];
    return z;
  };

  /* ---- 1. horloge « en mouvement » : arrêts et pauses automatiques exclus */
  function movingClock(t, d) {
    const n = t.length, tm = new Float64Array(n), mv = new Uint8Array(n);
    for (let i = 1; i < n; i++) {
      const dt = t[i] - t[i - 1], dd = d[i] - d[i - 1], v = dt > 0 ? dd / dt : 0;
      const moving = dt > 0 && v >= 0.5 && v < 10 && (dt <= 30 || v >= 1.5);
      mv[i] = moving ? 1 : 0; tm[i] = tm[i - 1] + (moving ? dt : 0);
    }
    return { tm, mv };
  }
  /* ---- 2a. vitesse lissée sur ±15 s */
  function smoothSpeed(t, d, half = 15) {
    const n = t.length, vs = new Float32Array(n);
    let lo = 0, hi = 0;
    for (let i = 0; i < n; i++) {
      while (t[i] - t[lo] > half) lo++;
      while (hi + 1 < n && t[hi + 1] - t[i] <= half) hi++;
      const dt = t[hi] - t[lo]; vs[i] = dt > 0 ? (d[hi] - d[lo]) / dt : 0;
    }
    return vs;
  }
  /* ---- 2b. pente : altitude lissée sur ±30 m, pente mesurée sur ±50 m */
  function gradeSeries(d, alt) {
    const n = d.length, grade = new Float32Array(n);
    let ok = 0; for (let i = 0; i < n; i++) if (!Number.isNaN(alt[i])) ok++;
    if (ok < n * 0.8) return { grade, hasAlt: ok > 0 };
    const a = new Float64Array(n); let last = NaN;
    for (let i = 0; i < n; i++) { if (!Number.isNaN(alt[i])) last = alt[i]; a[i] = last; }
    const first = a.findIndex(x => !Number.isNaN(x)); for (let i = 0; i < first; i++) a[i] = a[first];
    const s = new Float64Array(n);
    { let lo = 0, hi = -1, acc = 0;
      for (let i = 0; i < n; i++) {
        while (hi + 1 < n && d[hi + 1] - d[i] <= 30) { hi++; acc += a[hi]; }
        while (d[i] - d[lo] > 30) { acc -= a[lo]; lo++; }
        s[i] = acc / (hi - lo + 1);
      } }
    { let lo = 0, hi = 0;
      for (let i = 0; i < n; i++) {
        while (d[i] - d[lo] > 50) lo++;
        while (hi + 1 < n && d[hi + 1] - d[i] <= 50) hi++;
        const span = d[hi] - d[lo];
        grade[i] = span >= 30 ? C.clamp((s[hi] - s[lo]) / span, -0.4, 0.4) : 0;
      } }
    return { grade, hasAlt: true, altS: s };
  }

  /* ---- 4. meilleur passage sur une distance D (fenêtre glissante, horloge en mouvement) */
  function bestEffort(d, tm, D) {
    const n = d.length;
    if (d[n - 1] - d[0] < D) return null;
    let best = Infinity, bi = -1, bj = -1, i = 0;
    for (let j = 1; j < n; j++) {
      if (d[j] - d[0] < D) continue;
      while (i + 1 < j && d[j] - d[i + 1] >= D) i++;
      const target = d[j] - D, dd = d[i + 1] - d[i];
      const ts = dd > 0 ? tm[i] + (tm[i + 1] - tm[i]) * C.clamp((target - d[i]) / dd, 0, 1) : tm[i];
      const dur = tm[j] - ts;
      if (dur > 0 && dur < best) { best = dur; bi = i; bj = j; }
    }
    if (!Number.isFinite(best)) return null;
    const maxV = D < 1000 ? 9.5 : D < 3000 ? 7.6 : 7.0; // plus rapide = saut GPS
    return D / best > maxV ? null : { D, dur: best, i: bi, j: bj };
  }

  /* ---- 10. répétitions : tours de la montre s'ils montrent une alternance
          rapide/lent, sinon découpage de la vitesse par tranches de 30 s */
  function findReps(a, tm, gd) {
    const { t } = a, n = t.length;
    const idxAt = ms => { let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] * 1000 < ms) lo = m + 1; else hi = m; } return lo; };
    if (a.laps.length >= 3) {
      const sp = a.laps.map(l => l.dur > 0 ? l.dist / l.dur : 0), med = C.median(sp);
      const blocks = [];
      a.laps.forEach((l, k) => { if (sp[k] > med * 1.08 && l.dur >= 20) blocks.push([idxAt(l.start), idxAt(l.start + l.dur * 1000 + 999)]); });
      if (blocks.length >= 2) return { blocks, source: 'tours' };
      // un seul tour rapide = tempo continu, pas des répétitions
      if (blocks.length === 1 && blocks[0][1] > blocks[0][0]) return { blocks: [], source: 'tours', single: blocks };
    }
    /* Tranches de 30 s. Une tranche est « rapide » si la vitesse réelle ET la vitesse ajustée
       à la pente dépassent de 12 % la partie lente de la séance : une descente (réelle seule)
       ou une côte montée à vitesse constante (ajustée seule) ne créent pas de faux blocs.
       Partie lente = 30e centile (échauffement, footing, récupérations), pas la médiane,
       qui tomberait dans le bloc rapide quand il occupe la moitié de la séance. */
    const { d } = a, ch = []; let i0 = 0;
    for (let i = 1; i < n; i++) if (tm[i] - tm[i0] >= 30) { const dt = tm[i] - tm[i0]; ch.push([i0, i, (d[i] - d[i0]) / dt, (gd[i] - gd[i0]) / dt]); i0 = i; }
    if (ch.length < 6) return { blocks: [], source: 'vitesse' };
    const p30 = k => { const s = ch.map(c => c[k]).sort((x, y) => x - y); return s[Math.floor(s.length * 0.3)]; };
    const baseRaw = p30(2), baseGap = p30(3);
    const fast = ch.map(c => c[2] > baseRaw * 1.12 && c[3] > baseGap * 1.12);
    let blocks = [], cur = null, gap = [], curRaw = [];
    ch.forEach((c, k) => {
      if (fast[k]) {
        /* Deux blocs séparés de 4 min au plus, sans vrai ralentissement entre eux (vitesse réelle
           restée à 92 % du bloc), ne font qu'un : c'est une descente dans un tempo, pas une récupération. */
        if (!cur && blocks.length && gap.length && gap.length <= 8) {
          const ref = C.mean(curRaw);
          if (gap.every(g => ch[g][2] >= ref * 0.92)) { cur = blocks.pop(); }
          else curRaw = [];
        } else if (!cur) curRaw = [];
        if (cur) cur[1] = c[1]; else cur = [c[0], c[1]];
        curRaw.push(c[2]); gap = [];
      } else { if (cur) { blocks.push(cur); cur = null; } gap.push(k); }
    });
    if (cur) blocks.push(cur);
    blocks = blocks.filter(b => tm[b[1]] - tm[b[0]] >= 40);
    // un bloc qui couvre presque toute la sortie = allure régulière, pas un bloc
    if (blocks.length === 1 && tm[blocks[0][1]] - tm[blocks[0][0]] > 0.8 * tm[n - 1]) blocks = [];
    return { blocks: blocks.length >= 2 ? blocks : [], source: 'vitesse', single: blocks.length === 1 ? blocks : null };
  }
  function intervalStats(a, tm, gd) {
    const { t, d, hr } = a, n = t.length;
    const r = findReps(a, tm, gd);
    const seg = (i0, i1) => {
      let hs = 0, hc = 0, hmax = 0; for (let q = i0; q <= i1; q++) if (hr[q]) { hs += hr[q]; hc++; if (hr[q] > hmax) hmax = hr[q]; }
      const dur = tm[i1] - tm[i0], dist = d[i1] - d[i0];
      return { dur, dist, pace: dist > 0 ? dur / dist * 1000 : null, gap: gd[i1] - gd[i0] > 0 ? dur / (gd[i1] - gd[i0]) * 1000 : null,
        hr: hc ? hs / hc : null, hrMax: hmax || null, hrEnd: hr[i1] || null };
    };
    const reps = r.blocks.map(([i0, i1]) => ({ i0, i1, ...seg(i0, i1) })).filter(x => x.dist > 50);
    if (reps.length < 2) return { reps: [], single: r.single ? { i0: r.single[0][0], i1: r.single[0][1], ...seg(r.single[0][0], r.single[0][1]) } : null };
    const recs = [];
    for (let k = 0; k + 1 < reps.length; k++) {
      const i0 = reps[k].i1, i1 = reps[k + 1].i0; if (i1 <= i0) continue;
      const s = seg(i0, i1);
      // récupération cardiaque : baisse de FC 60 s après la fin de la répétition
      let drop = null;
      if (hr[i0]) { let j = i0; while (j < n - 1 && t[j] - t[i0] < 60) j++; if (t[j] - t[i0] >= 55 && j <= i1 + 5 && hr[j]) drop = hr[i0] - hr[j]; }
      recs.push({ ...s, hrDrop60: drop });
    }
    const paces = reps.map(x => x.pace), third = Math.max(1, Math.floor(reps.length / 3));
    const first = C.mean(paces.slice(0, third)), last = C.mean(paces.slice(-third));
    const drops = recs.map(x => x.hrDrop60).filter(x => x != null);
    return {
      reps, recs, source: r.source,
      paceMean: C.mean(paces), paceSd: C.sd(paces),
      fadePct: (last - first) / first * 100,             // > 0 : les dernières plus lentes
      hrEndFirst: reps[0].hrEnd, hrEndLast: reps[reps.length - 1].hrEnd,
      hrr60: drops.length ? C.mean(drops) : null,
    };
  }

  /* ---- 11. course : gestion de l'allure sur le meilleur effort (≥ 3 km) */
  function raceStats(a, tm, efforts) {
    const e = efforts.filter(x => x.D >= 3000).sort((x, y) => y.vdot - x.vdot)[0];
    if (!e) return null;
    const { d } = a; const i0 = e.i, i1 = e.j, d0 = d[i1] - e.D;
    const timeAt = dist => { // temps (horloge en mouvement) quand la distance « dist » est atteinte
      let lo = i0, hi = i1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] < dist) lo = m; else hi = m; }
      const dd = d[hi] - d[lo]; return dd > 0 ? tm[lo] + (tm[hi] - tm[lo]) * C.clamp((dist - d[lo]) / dd, 0, 1) : tm[lo];
    };
    const tStart = timeAt(d0), tHalf = timeAt(d0 + e.D / 2), tEnd = timeAt(d0 + e.D);
    const kms = []; let prev = tStart;
    for (let k = 1; k * 1000 <= e.D + 1; k++) { const tk = timeAt(d0 + k * 1000); kms.push(tk - prev); prev = tk; }
    const avg = e.dur / e.D * 1000;
    const h1 = tHalf - tStart, h2 = tEnd - tHalf;
    return { D: e.D, label: e.l, dur: e.dur, avgPace: avg, halves: [h1, h2], splitPct: (h2 - h1) / h1 * 100,
      kms, startPct: kms.length ? (kms[0] - avg) / avg * 100 : null, lastPct: kms.length ? (kms[kms.length - 1] - avg) / avg * 100 : null,
      kmSd: kms.length > 2 ? C.sd(kms) : null };
  }

  /* =========================================================== analyse */
  C.analyze = function (a, PV) {
    const { t, d, hr, alt } = a; const n = t.length;
    const { tm, mv } = movingClock(t, d);                                  // 1
    const vs = smoothSpeed(t, d);                                          // 2
    const { grade, hasAlt, altS } = gradeSeries(d, alt);
    const gd = new Float64Array(n);  // distance « équivalent plat » cumulée
    for (let i = 1; i < n; i++) gd[i] = gd[i - 1] + (mv[i] ? (d[i] - d[i - 1]) * C.gradeFactor(grade[i]) : 0);

    // 3. résumé
    const dist = d[n - 1] - d[0], moving = tm[n - 1], elapsed = t[n - 1] - t[0];
    const speed = moving > 0 ? dist / moving : 0, gapSpeed = moving > 0 ? gd[n - 1] / moving : 0;
    let hrN = 0; for (let i = 0; i < n; i++) if (hr[i]) hrN++;
    const hasHR = hrN > n * 0.5;
    let hrSum = 0, hrW = 0, hrMax = 0;
    if (hasHR) for (let i = 1; i < n; i++) if (mv[i] && hr[i]) { const dt = t[i] - t[i - 1]; hrSum += hr[i] * dt; hrW += dt; if (hr[i] > hrMax && hr[i] < 230) hrMax = hr[i]; }
    const avgHr = hrW ? hrSum / hrW : null;
    let ascent = a.devAscent, descent = null;
    if (hasAlt && altS) { // hystérésis 3 m sur l'altitude lissée
      let ref = altS[0], up = 0, down = 0;
      for (let i = 1; i < n; i++) { const v = altS[i]; if (v > ref + 3) { up += v - ref; ref = v; } else if (v < ref - 3) { down += ref - v; ref = v; } }
      if (ascent == null) ascent = up; descent = down;
    }

    // 4. meilleurs passages
    // FC moyenne de chaque passage : sert à reconnaître les efforts « à fond » (predict.js)
    const segHr = (i0, i1) => { let s = 0, c = 0; for (let q = i0; q <= i1; q++) if (hr[q]) { s += hr[q]; c++; } return c > (i1 - i0) * 0.5 ? s / c : null; };
    const efforts = [];
    for (const e of C.EFFORT_DISTS) { const b = bestEffort(d, tm, e.d); if (b) efforts.push({ ...b, l: e.l, vdot: C.vdotFrom(e.d, b.dur), hr: segHr(b.i, b.j) }); }
    // sortie entière courte (test VMA, tapis…) : performance de 1 à 3 km d'au moins 4 min
    const perf = dist >= 1000 && dist < 3000 && moving >= 240 ? { D: dist, dur: moving, i: 0, j: n - 1, l: `${(dist / 1000).toFixed(2).replace('.', ',')} km (sortie entière)`,
      vdot: C.vdotFrom(dist, moving), hr: segHr(0, n - 1), whole: true } : null;

    // 5. kilomètres
    const splits = [];
    { let k = 1, prevT = 0, prevI = 0, prevGd = 0;
      const push = (j, tEnd, gEnd, km, sd) => {
        let s = 0, c = 0; for (let q = prevI; q <= j; q++) if (hr[q]) { s += hr[q]; c++; }
        const elev = hasAlt && altS ? altS[j] - altS[prevI] : null;
        splits.push({ km, dist: sd, dur: tEnd - prevT, gap: gEnd - prevGd > 0 ? (tEnd - prevT) / (gEnd - prevGd) * 1000 : null, hr: c ? s / c : null, elev });
      };
      for (let j = 1; j < n; j++) {
        while (d[j] - d[0] >= k * 1000) {
          const target = d[0] + k * 1000, dd = d[j] - d[j - 1], f = dd > 0 ? (target - d[j - 1]) / dd : 1;
          const tc = tm[j - 1] + (tm[j] - tm[j - 1]) * f, gc = gd[j - 1] + (gd[j] - gd[j - 1]) * f;
          push(j, tc, gc, k, 1000); prevT = tc; prevGd = gc; prevI = j; k++;
        }
      }
      const rest = dist - (k - 1) * 1000;
      if (rest >= 100) push(n - 1, moving, gd[n - 1], k - 1 + rest / 1000, rest);
    }
    const full = splits.filter(s => s.dist === 1000).map(s => s.dur);
    const paceCv = full.length >= 3 ? C.sd(full) / C.mean(full) : null;

    // 6. zones, charge, dérive
    const R = PV.fcrepos, HRR = Math.max(20, PV.fcmax - R);
    const [ka, kb] = PV.sexe === 'F' ? [0.86, 1.67] : [0.64, 1.92];
    const zones = [0, 0, 0, 0, 0];
    let trimp = 0, loadFromPace = false;
    for (let i = 1; i < n; i++) {
      if (!mv[i]) continue;
      const dt = t[i] - t[i - 1];
      let x;
      if (hasHR && hr[i]) { x = (hr[i] - R) / HRR; zones[C.zoneIdx(hr[i], PV.zb)] += dt; }
      else if (!hasHR) { x = (C.vo2Cost(vs[i] * C.gradeFactor(grade[i]) * 60) - 3.5) / (PV.vdotRef - 3.5); loadFromPace = true; }
      else continue;
      x = C.clamp(x, 0, 1.05);
      trimp += dt / 60 * x * ka * Math.exp(kb * x);
    }
    let decoupling = null;
    if (hasHR && moving >= 1200) {
      const acc = [[0, 0, 0], [0, 0, 0]];
      for (let i = 1; i < n; i++) {
        if (!mv[i] || !hr[i]) continue; const h = tm[i] < moving / 2 ? 0 : 1, dt = t[i] - t[i - 1];
        acc[h][0] += gd[i] - gd[i - 1]; acc[h][1] += dt; acc[h][2] += hr[i] * dt;
      }
      if (acc[0][1] && acc[1][1]) {
        const ef = k => (acc[k][0] / acc[k][1]) / (acc[k][2] / acc[k][1]);
        decoupling = (ef(0) - ef(1)) / ef(0) * 100;
      }
    }

    // 7 + 8. fenêtres de 60 s après 5 min : VO2max (Swain : %FCR ≈ %VO2R) et efficacité
    let vo2 = null, vo2N = 0; const eff = [];
    if (hasHR) {
      const est = []; let s = 0;
      while (s < n && tm[s] < 300) s++;
      for (let j = s + 1; j < n; j++) {
        if (tm[j] - tm[s] < 60) continue;
        const dtm = tm[j] - tm[s];
        if (t[j] - t[s] <= dtm * 1.3) { // pas de pause dans la fenêtre
          let hs = 0, hc = 0; for (let q = s + 1; q <= j; q++) if (hr[q]) { hs += hr[q]; hc++; }
          const v = (gd[j] - gd[s]) / dtm, raw = (d[j] - d[s]) / dtm;
          if (hc >= (j - s) * 0.6 && raw >= 1.8 && raw <= 7) {
            const h = hs / hc, x = (h - R) / HRR;
            if (x >= 0.45 && x <= 0.97) est.push((C.vo2Cost(v * 60) - 3.5) / x + 3.5);
            if (tm[s] >= 600 && x >= 0.5 && x <= 0.9) eff.push([Math.round(h), +v.toFixed(3)]);
          }
        }
        s = j;
      }
      vo2N = est.length;
      if (est.length >= 5) { const m = C.median(est); if (m > 25 && m < 90) vo2 = m; }
    }
    const effWin = eff.length > 120 ? eff.filter((_, k) => k % Math.ceil(eff.length / 120) === 0) : eff;

    // 9. foulée
    const cads = []; for (let i = 0; i < n; i++) if (a.cad[i] && mv[i]) cads.push(a.cad[i]);
    let cad = C.median(cads); const cadX2 = cad != null && cad < 120; if (cadX2) cad *= 2;
    const medOf = (arr, k = 1) => { if (!arr || !arr.length) return null; const v = []; for (let i = 0; i < n; i++) if (arr[i] && mv[i]) v.push(arr[i] / k); return C.median(v); };
    const gct = medOf(a.gct), vo = medOf(a.vo, 10);
    const step = medOf(a.step) != null ? medOf(a.step) / 1000 : (cad ? speed / (cad / 60) : null); // m
    const dyn = { cad, step, gct, vo, vratio: vo && step ? vo / (step * 1000) * 100 : null, fromWatch: !!(a.step && a.step.length) };
    // cadence par tranche d'allure (fenêtres de 30 s)
    const cadBins = {};
    if (cad) {
      let s = 0;
      for (let j = 1; j < n; j++) {
        if (tm[j] - tm[s] < 30) continue;
        let cs = 0, cc = 0; for (let q = s; q <= j; q++) if (a.cad[q]) { cs += a.cad[q]; cc++; }
        const v = (d[j] - d[s]) / (tm[j] - tm[s]);
        if (cc && v > 1.8 && t[j] - t[s] <= (tm[j] - tm[s]) * 1.3) {
          const pace = Math.round(1000 / v / 15) * 15; (cadBins[pace] = cadBins[pace] || []).push(cs / cc * (cadX2 ? 2 : 1));
        }
        s = j;
      }
      for (const k in cadBins) cadBins[k] = { cad: C.median(cadBins[k]), n: cadBins[k].length };
    }

    const m = { dist, moving, elapsed, speed, gapSpeed, hasHR, avgHr, maxHr: hasHR ? hrMax : null, ascent, descent, hasAlt,
      efforts, perf, splits, paceCv, zones, load: trimp, loadFromPace, decoupling, vo2, vo2N, effWin, dyn, cadBins,
      tm, mv, vs, grade, altS: altS || null };
    m.power = C.powerStats ? C.powerStats(a, tm, mv) : null;              // 9b. puissance (power.js)
    m.intervals = intervalStats(a, tm, gd);                                // 10
    m.race = a.isRace ? raceStats(a, tm, efforts) : null;                  // 11
    m.srpe = a.note && a.note.rpe ? a.note.rpe * moving / 60 : null;       // charge ressentie
    m.hrFix = a._hrFix || null;                                            // corrections de FC (hrclean.js)
    return m;
  };
})(Core);
