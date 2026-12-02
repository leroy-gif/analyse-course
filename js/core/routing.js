/* =============================================================================
   CŒUR — Itinéraires : réseau de chemins, plus court chemin, boucles
   -----------------------------------------------------------------------------
   1. Réseau : des lignes (tes propres tracés, chemins OpenStreetMap) posées sur
      une grille de ~12 m. Chaque case occupée = un nœud ; deux points qui se
      suivent sur une ligne relient leurs cases. Les cases voisines sont aussi
      reliées entre elles : les tracés GPS d'une même rue (décalés de quelques
      mètres) et les chemins OSM qui se touchent forment un seul réseau.
      Coût d'un tronçon = longueur × facteur (chemin déjà couru < sentier < rue
      < grande route) : les itinéraires préfèrent les chemins de coureur.
   2. Plus court chemin (A*) entre deux points du réseau.
   3. Boucles d'une distance donnée depuis un départ : triangles orientés dans
      8 directions, tracés sur le réseau en évitant de repasser par les mêmes
      tronçons, taille ajustée jusqu'à tomber sur la distance voulue.
   Tout se calcule ici, sur le PC : rien n'est envoyé nulle part.
   ============================================================================= */
'use strict';
(function (C) {
  const R = 6371008.8, RAD = Math.PI / 180;
  /* facteurs de coût par type de chemin (« known » = déjà couru) */
  C.WAY_COST = { known: 0.8, footway: 0.9, path: 0.9, track: 0.9, pedestrian: 0.9, cycleway: 0.95, living_street: 0.95,
    residential: 1, unclassified: 1, service: 1.1, tertiary: 1.2, secondary: 1.4, steps: 2, other: 1.2 };

  /* ---------------------------------------------------------- 1. réseau */
  /* lines : [{ pts: [[lat, lon], …], kind }] ; cell : taille de la grille (m) */
  C.netBuild = function (lines, cell = 12) {
    const ref = lines.find(l => l.pts.length);
    const lat0 = ref ? ref.pts[0][0] : 0, kx = R * RAD * Math.cos(lat0 * RAD), ky = R * RAD;
    const nodes = new Map();
    const keyOf = (la, lo) => `${Math.round(la * ky / cell)},${Math.round(lo * kx / cell)}`;
    const node = (la, lo) => {
      const k = keyOf(la, lo);
      let n = nodes.get(k);
      if (!n) { n = { k, lat: la, lon: lo, n: 1, adj: new Map() }; nodes.set(k, n); }
      else { n.n++; n.lat += (la - n.lat) / n.n; n.lon += (lo - n.lon) / n.n; }      // position moyenne des points de la case
      return n;
    };
    const link = (a, b, f) => {
      if (a === b) return;
      const d = Math.hypot((a.lat - b.lat) * ky, (a.lon - b.lon) * kx);
      const old = a.adj.get(b.k);
      if (!old || old.f > f) { a.adj.set(b.k, { d, f }); b.adj.set(a.k, { d, f }); }
    };
    for (const l of lines) {
      const f = C.WAY_COST[l.kind] || C.WAY_COST.other;
      let prev = null;
      for (let i = 0; i < l.pts.length; i++) {
        const [la, lo] = l.pts[i];
        if (!Number.isFinite(la) || !Number.isFinite(lo)) { prev = null; continue; }
        if (prev) {                                        // points intermédiaires : pas de saut de case
          const steps = Math.floor(Math.hypot((la - prev.la) * ky, (lo - prev.lo) * kx) / (cell * 0.7));
          let p = prev.n;
          for (let s = 1; s <= steps; s++) { const q = node(prev.la + (la - prev.la) * s / (steps + 1), prev.lo + (lo - prev.lo) * s / (steps + 1)); link(p, q, f); p = q; }
          const n = node(la, lo); link(p, n, f); prev = { n, la, lo };
        } else prev = { n: node(la, lo), la, lo };
      }
    }
    // cases voisines reliées (tracés parallèles d'une même rue, croisements)
    for (const n of nodes.values()) {
      const [y, x] = n.k.split(',').map(Number);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dy && !dx) continue;
        const m = nodes.get(`${y + dy},${x + dx}`);
        if (m && !n.adj.has(m.k)) link(n, m, 1);
      }
    }
    // longueurs recalculées sur les positions FINALES des nœuds (moyennes des points de chaque case)
    for (const n of nodes.values()) for (const [k, e] of n.adj) { const m = nodes.get(k); e.d = Math.hypot((n.lat - m.lat) * ky, (n.lon - m.lon) * kx); }
    return { nodes, kx, ky, cell, keyOf };
  };
  const dist = (g, a, b) => Math.hypot((a.lat - b.lat) * g.ky, (a.lon - b.lon) * g.kx);
  /* nœud le plus proche (≤ maxM mètres), ou null */
  C.netNearest = function (g, lat, lon, maxM = 150) {
    const r = Math.ceil(maxM / g.cell), [y, x] = g.keyOf(lat, lon).split(',').map(Number), p = { lat, lon };
    let best = null, bd = maxM;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const n = g.nodes.get(`${y + dy},${x + dx}`); if (!n) continue;
      const d = dist(g, n, p); if (d < bd) { bd = d; best = n; }
    }
    return best;
  };

  /* ---------------------------------------------------------- 2. plus court chemin (A*) */
  class Heap {                                             // tas binaire (coût minimal en tête)
    constructor() { this.a = []; }
    push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
    pop() {
      const a = this.a, top = a[0], last = a.pop();
      if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
      return top;
    }
    get size() { return this.a.length; }
  }
  /* penalty : Map « k1|k2 » → multiplicateur (tronçons déjà utilisés par la boucle) */
  C.netPath = function (g, from, to, penalty = null) {
    if (!from || !to) return null;
    if (from === to) return { nodes: [from], len: 0 };
    const minF = 0.8, h = n => dist(g, n, to) * minF;
    const best = new Map([[from.k, 0]]), prev = new Map(), heap = new Heap();
    heap.push(h(from), from);
    let seen = 0;
    while (heap.size) {
      const [, n] = heap.pop();
      if (n === to) break;
      if (++seen > 400000) return null;                    // garde-fou
      const base = best.get(n.k);
      for (const [k, e] of n.adj) {
        const pen = penalty ? penalty.get(n.k < k ? n.k + '|' + k : k + '|' + n.k) || 1 : 1;
        const c = base + e.d * e.f * pen;
        if (c < (best.get(k) ?? Infinity)) { best.set(k, c); prev.set(k, n); heap.push(c + h(g.nodes.get(k)), g.nodes.get(k)); }
      }
    }
    if (!prev.has(to.k)) return null;
    const out = [to]; let n = to;
    while (n !== from) { n = prev.get(n.k); out.push(n); }
    out.reverse();
    let len = 0; for (let i = 1; i < out.length; i++) len += out[i - 1].adj.get(out[i].k).d;
    return { nodes: out, len };
  };

  /* ---------------------------------------------------------- 3. boucles */
  const edgeKey = (a, b) => a.k < b.k ? a.k + '|' + b.k : b.k + '|' + a.k;
  /* point à « d » mètres du départ dans la direction « deg » (0 = nord) */
  const offset = (g, p, d, deg) => ({ lat: p.lat + d * Math.cos(deg * RAD) / g.ky, lon: p.lon + d * Math.sin(deg * RAD) / g.kx });
  function loopThrough(g, start, r, deg) {
    const pa = offset(g, start, r, deg), pb = offset(g, start, r, deg + 60), snap = Math.max(150, r * 0.35);
    const a = C.netNearest(g, pa.lat, pa.lon, snap), b = C.netNearest(g, pb.lat, pb.lon, snap);
    if (!a || !b || a === b) return null;
    const pen = new Map(), parts = [], used = [];
    for (const [x, y] of [[start, a], [a, b], [b, start]]) {
      const p = C.netPath(g, x, y, pen); if (!p) return null;
      parts.push(p);
      for (let i = 1; i < p.nodes.length; i++) { const k = edgeKey(p.nodes[i - 1], p.nodes[i]); used.push(k); pen.set(k, 4); }   // repasser coûte 4 fois plus
    }
    const nodes = parts.flatMap((p, i) => i ? p.nodes.slice(1) : p.nodes);
    const len = parts.reduce((s, p) => s + p.len, 0);
    const twice = used.length - new Set(used).size;                         // tronçons parcourus deux fois
    let known = 0, tot = 0;
    for (let i = 1; i < nodes.length; i++) { const e = nodes[i - 1].adj.get(nodes[i].k); tot += e.d; if (e.f <= C.WAY_COST.known) known += e.d; }
    return { nodes, len, deg, overlap: used.length ? twice / used.length : 0, known: tot ? known / tot : 0 };
  }
  /* start : { lat, lon } ; target : distance voulue (m) → jusqu'à n boucles, la meilleure d'abord */
  C.netLoops = function (g, start, target, { n = 3, dirs = 8 } = {}) {
    const s = C.netNearest(g, start.lat, start.lon, 300);
    if (!s) return [];
    const found = [];
    for (let k = 0; k < dirs; k++) {
      const deg = k * 360 / dirs;
      let r = target / 3.9, best = null;                   // triangle équilatéral : périmètre 3r × détours ≈ 1,3
      for (let it = 0; it < 4; it++) {
        const L = loopThrough(g, s, r, deg);
        if (!L) break;
        if (!best || Math.abs(L.len - target) < Math.abs(best.len - target)) best = L;
        if (Math.abs(L.len - target) < target * 0.04) break;
        r *= C.clamp(target / L.len, 0.6, 1.6);
      }
      if (best) found.push({ ...best, err: Math.abs(best.len - target) / target });
    }
    // note : écart à la distance, puis allers-retours ; bonus si chemins déjà courus
    const score = L => L.err * 2 + L.overlap - L.known * 0.15;
    found.sort((x, y) => score(x) - score(y));
    const out = [];
    for (const L of found) {                               // directions vraiment différentes
      if (L.err > 0.25) continue;
      if (out.some(o => Math.abs(((o.deg - L.deg + 540) % 360) - 180) < 60)) continue;
      out.push(L); if (out.length >= n) break;
    }
    return out.map(L => ({ len: L.len, deg: L.deg, overlap: L.overlap, known: L.known, pts: L.nodes.map(x => [x.lat, x.lon]) }));
  };

  /* Points [[lat, lon]] → parcours { name, total, hasEle, pts: [{ d, ele, lat, lon }] } tous les ~20 m
     (même forme que C.parseRoute : utilisable dans Prédictions → parcours) */
  C.routeFromPoints = function (name, pts, ele = null) {
    const P = pts.map((p, i) => ({ lat: p[0], lon: p[1], ele: ele ? ele[i] : NaN })).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    return C.routeResample(name, P);
  };
})(Core);
