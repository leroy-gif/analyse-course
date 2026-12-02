/* =============================================================================
   CŒUR — Segments personnels (comme les segments Strava, mais contre toi-même)
   -----------------------------------------------------------------------------
   Un segment = une portion de parcours (tracé tous les 25 m). Pour chaque
   sortie, on cherche les PASSAGES : départ du segment frôlé (< 30 m), arrivée
   frôlée ensuite après une distance plausible, et tracé suivi dans l'ordre
   (chaque repère tous les 100 m approché à < 40 m). Temps = temps réel écoulé.
     • segmentFromActivity : créer un segment depuis une sortie (km a → km b)
     • matchSegment        : passages d'une sortie sur un segment
     • suggestClimbs       : côtes repérées automatiquement dans tes sorties
   ============================================================================= */
'use strict';
(function (C) {
  /* Distance rapide en mètres (approximation plane, très précise à < 10 km) */
  const flat = (la1, lo1, la2, lo2) => {
    const k = Math.cos((la1 + la2) * Math.PI / 360);
    const dx = (lo2 - lo1) * 111320 * k, dy = (la2 - la1) * 110574;
    return Math.sqrt(dx * dx + dy * dy);
  };
  C.flatDist = flat;
  const R_START = 30, R_PATH = 40;

  /* Points tous les `step` m d'une sortie entre les distances d0 et d1 */
  function resample(a, d0, d1, step) {
    const out = []; let i = 0;
    for (let s = d0; s <= d1 + 1e-6; s += step) {
      while (i < a.d.length - 1 && a.d[i] < s) i++;
      if (!Number.isNaN(a.lat[i])) out.push([a.lat[i], a.lon[i], Number.isNaN(a.alt[i]) ? null : a.alt[i]]);
    }
    return out;
  }
  C.segmentFromActivity = function (a, d0, d1, name) {
    if (!a.lat.length) throw new Error('cette sortie n’a pas de GPS');
    if (d1 - d0 < 200) throw new Error('un segment doit faire au moins 200 m');
    const pts = resample(a, d0, d1, 25);
    if (pts.length < 8) throw new Error('pas assez de points GPS sur cette portion');
    let up = 0; for (let i = 1; i < pts.length; i++) if (pts[i][2] != null && pts[i - 1][2] != null && pts[i][2] > pts[i - 1][2]) up += pts[i][2] - pts[i - 1][2];
    const e0 = pts[0][2], e1 = pts[pts.length - 1][2];
    return { id: 's' + Date.now() + Math.floor(Math.random() * 1000), name: name || `Segment de ${((d1 - d0) / 1000).toFixed(2)} km`,
      len: d1 - d0, pts: pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]), up: Math.round(up),
      grade: e0 != null && e1 != null ? (e1 - e0) / (d1 - d0) : null, created: Date.now() };
  };

  /* Boîte englobante (pour écarter vite les sorties loin du segment) */
  const bbox = pts => { let a = 90, b = -90, c = 180, d = -180; for (const p of pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); } return [a, b, c, d]; };
  function runBox(a) {
    if (a._bbox !== undefined) return a._bbox;
    let x = 90, y = -90, z = 180, w = -180, ok = false;
    for (let i = 0; i < a.lat.length; i++) if (!Number.isNaN(a.lat[i])) { ok = true; x = Math.min(x, a.lat[i]); y = Math.max(y, a.lat[i]); z = Math.min(z, a.lon[i]); w = Math.max(w, a.lon[i]); }
    return (a._bbox = ok ? [x, y, z, w] : null);
  }
  const PAD = 0.002; // ~200 m
  const overlap = (b1, b2) => b1 && b2 && !(b1[1] + PAD < b2[0] || b2[1] + PAD < b1[0] || b1[3] + PAD < b2[2] || b2[3] + PAD < b1[2]);

  /* Passages d'une sortie sur un segment */
  C.matchSegment = function (seg, a) {
    if (!a.lat.length || !overlap(seg._bb || (seg._bb = bbox(seg.pts)), runBox(a))) return [];
    const { lat, lon, d, t, hr } = a, n = lat.length;
    const S = seg.pts[0], E = seg.pts[seg.pts.length - 1], L = seg.len;
    const near = (i, p, r) => !Number.isNaN(lat[i]) && flat(lat[i], lon[i], p[0], p[1]) < r;
    const closest = (i, p) => { // point le plus proche de p dans le passage qui commence en i
      let best = i, bd = Infinity;
      for (let k = i; k < n && near(k, p, R_START * 1.5); k++) { const dd = flat(lat[k], lon[k], p[0], p[1]); if (dd < bd) { bd = dd; best = k; } }
      return best;
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!near(i, S, R_START)) continue;
      const i0 = closest(i, S);
      // arrivée : après 80 % de la longueur, avant 130 %
      let j0 = -1;
      for (let j = i0 + 1; j < n && d[j] - d[i0] <= L * 1.3; j++) if (d[j] - d[i0] >= L * 0.8 && near(j, E, R_START)) { j0 = closest(j, E); break; }
      if (j0 < 0) { i = i0; continue; }
      // tracé suivi dans l'ordre : un repère tous les 100 m
      let k = i0, ok = true;
      for (let q = 4; q < seg.pts.length - 1 && ok; q += 4) {
        const p = seg.pts[q]; let found = false;
        for (; k <= j0; k++) if (near(k, p, R_PATH)) { found = true; break; }
        ok = found;
      }
      if (ok) {
        let hs = 0, hc = 0; for (let q = i0; q <= j0; q++) if (hr[q]) { hs += hr[q]; hc++; }
        const time = t[j0] - t[i0];
        out.push({ a, i0, i1: j0, time, dist: d[j0] - d[i0], pace: time / L * 1000, hr: hc ? hs / hc : null });
      }
      i = j0; // pas de chevauchement entre passages
    }
    return out;
  };
  /* Classement d'un segment sur toutes les sorties (meilleur passage de chaque sortie) */
  C.segmentEfforts = function (seg, runs) {
    const all = [];
    for (const a of runs) { const p = C.matchSegment(seg, a); if (p.length) all.push(p.reduce((x, y) => y.time < x.time ? y : x)); }
    return all.sort((x, y) => x.time - y.time);
  };

  /* Côtes repérées automatiquement : pente ≥ 3 % sur ≥ 300 m et ≥ 15 m de montée,
     regroupées entre sorties (départ et arrivée à < 50 m) ; gardées si ≥ 2 sorties. */
  C.suggestClimbs = function (runs, existing = []) {
    const cands = [];
    for (const a of runs) {
      if (!a.lat.length || !a.m.hasAlt) continue;
      const g = a.m.grade, d = a.d, n = d.length;
      let s = -1, lastUp = -1;
      const close = j => {
        if (s >= 0 && lastUp > s && d[lastUp] - d[s] >= 300) {
          const alt = a.m.altS || a.alt;
          const gain = (C.median([alt[lastUp], alt[Math.max(s, lastUp - 2)]]) || 0) - (C.median([alt[s], alt[s + 1]]) || 0);
          const len = d[lastUp] - d[s];
          if (gain >= 15 && !Number.isNaN(a.lat[s]) && !Number.isNaN(a.lat[lastUp])) cands.push({ a, d0: d[s], d1: d[lastUp], len, gain, grade: gain / len });
        }
        s = -1; lastUp = -1;
      };
      for (let i = 0; i < n; i++) {
        if (g[i] >= 0.03) { if (s < 0) s = i; lastUp = i; }
        else if (s >= 0 && (g[i] < 0 || d[i] - d[lastUp] > 60)) close(i); // petit replat toléré (< 60 m)
      }
      close(n - 1);
    }
    // regroupement
    const clusters = [];
    for (const c of cands) {
      const a = c.a, i0 = a.d.findIndex(x => x >= c.d0), i1 = a.d.findIndex(x => x >= c.d1);
      const S = [a.lat[i0], a.lon[i0]], E = [a.lat[i1], a.lon[i1]];
      const cl = clusters.find(k => flat(k.S[0], k.S[1], S[0], S[1]) < 50 && flat(k.E[0], k.E[1], E[0], E[1]) < 50);
      if (cl) { cl.items.push(c); if (!cl.runs.includes(a)) cl.runs.push(a); } else clusters.push({ S, E, items: [c], runs: [a] });
    }
    const known = existing.map(s => [s.pts[0], s.pts[s.pts.length - 1]]);
    return clusters.filter(k => k.runs.length >= 2 && !known.some(([s, e]) => flat(s[0], s[1], k.S[0], k.S[1]) < 60 && flat(e[0], e[1], k.E[0], k.E[1]) < 60))
      .map(k => { const c = k.items.sort((x, y) => y.a.start - x.a.start)[0];
        return { from: c.a, d0: c.d0, d1: c.d1, len: c.len, gain: c.gain, grade: c.grade, count: k.runs.length }; })
      .sort((x, y) => y.count - x.count || y.gain - x.gain).slice(0, 20);
  };
})(Core);
