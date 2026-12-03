/* =============================================================================
   INTERFACE — Cartes : tracé d'une sortie, segments, carte de chaleur
   -----------------------------------------------------------------------------
   1. Fond de carte (Profil → « Fond de carte ») : plan des rues (Esri « World
      Street Map ») ou satellite (Esri), bouton Plan/Satellite sur chaque carte,
      + relief ombré (Esri « World Hillshade ») posé sur le plan, bouton Relief.
      Dans l'appli de bureau, les tuiles passent par le cache local (tuiles.py) :
      une zone déjà vue s'affiche ensuite sans Internet. « Aucun » : fond neutre.
   2. Tracés dessinés sur un <canvas> (rapide même avec des centaines de sorties),
      d'une couleur ou colorés point par point (allure, FC, pente : t.col).
   3. Repères : bornes kilométriques et répétitions (marks).
   4. Survol lié aux courbes de la sortie (Charts.link) : la carte montre le point
      survolé sur une courbe, et inversement.
   5. Traceur de parcours : onTap(lat, lon) au clic, Maps.update(id, {tracks, marks})
      pour redessiner sans recadrer, Maps.viewState(id) pour la zone affichée.
   Utilisation : Maps.view({...}) renvoie le HTML ; Maps.bind() après insertion.
   ============================================================================= */
'use strict';
const Maps = (() => {
  const TILE = 256;
  let seq = 0, pending = [];
  const wx = (lon, z) => (lon + 180) / 360 * TILE * 2 ** z;
  const wy = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * TILE * 2 ** z; };

  /* ---------------------------------------------------------- 1. fonds de carte
     'plan' | 'sat' | 'off'. Esri sans clé (CARTO exige désormais une clé d'API). */
  const ATTRIB = { plan: 'Carte © Esri, HERE, Garmin, OpenStreetMap', sat: 'Imagerie © Esri, Maxar, Earthstar Geographics' };
  const ESRI = { plan: 'World_Street_Map', sat: 'World_Imagery', relief: 'Elevation/World_Hillshade' };
  const RELIEF_MAX_Z = 16;          // au-delà : l'ombrage du zoom 16, agrandi
  const reliefOn = () => P.mapRelief !== false;
  let tileBase = null;               // « http://127.0.0.1:port/tuile » quand le cache local tourne (appli de bureau)
  const tileUrl = (layer, z, x, y) => tileBase ? `${tileBase}/${layer}/${z}/${x}/${y}`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/${ESRI[layer]}/MapServer/tile/${z}/${y}/${x}`;
  const layerOf = () => ['plan', 'sat', 'off'].includes(P.mapStyle) ? P.mapStyle : 'plan';

  /* Tracé réduit (~600 points) mis en cache sur l'activité (vignettes, carte de chaleur) */
  function slim(a) {
    if (a._slim) return a._slim;
    const n = a.lat.length, step = Math.max(1, Math.floor(n / 600)), la = [], lo = [];
    for (let i = 0; i < n; i += step) if (!Number.isNaN(a.lat[i])) { la.push(a.lat[i]); lo.push(a.lon[i]); }
    return (a._slim = { lat: la, lon: lo });
  }

  /* tracks  : [{ lat, lon, color?, width?, col?: couleur par point, idx?: indice du point dans l'activité }]
     heat    : carte de chaleur ; markers : départ/arrivée ; bounds : cadrage imposé
     marks   : [{ lat, lon, label, kind: 'km' | 'rep' }]
     link    : { key, tip(p) } — survol lié aux courbes (p = indice dans l'activité)
     still   : vignette figée (fil d'activités) — ni zoom, ni déplacement, ni survol */
  function view({ tracks, h = 320, heat = false, markers = true, bounds = null, still = false, marks = [], link = null, onTap = null, keep = null }) {
    const id = 'map' + (seq++), layer = layerOf();
    // onTap(lat, lon) : clic / toucher sur la carte (traceur de parcours) ; keep : cadrage à reprendre { z, cx, cy }
    pending.push({ id, tracks, heat, markers, bounds, still, layer, marks, link, onTap, keep });
    return `<div class="map${still ? ' still' : ''}" id="${id}" style="height:${h}px"><div class="tiles"></div><canvas></canvas><canvas class="ov"></canvas>
      ${still ? '' : `<div class="mapctl"><button data-z="1" title="Zoom avant">+</button><button data-z="-1" title="Zoom arrière">−</button></div>
      ${layer !== 'off' ? `<button class="maplayer" title="Changer de fond de carte">${layer === 'sat' ? 'Plan' : 'Satellite'}</button>
        <button class="maprelief${reliefOn() ? ' on' : ''}" title="Relief ombré (collines et vallées)"${layer === 'sat' ? ' hidden' : ''}>Relief</button>` : ''}`}
      ${layer !== 'off' ? `<div class="attrib">${ATTRIB[layer]}</div>` : ''}</div>`;
  }
  function fit(st, el) {
    let a = 90, b = -90, c = 180, d = -180;
    if (st.bounds) [a, b, c, d] = st.bounds;
    else for (const t of st.tracks) for (let i = 0; i < t.lat.length; i++) { const la = t.lat[i], lo = t.lon[i]; if (Number.isNaN(la)) continue; a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
    if (a > b) { st.z = 2; st.cx = wx(0, 2); st.cy = wy(30, 2); return; }
    const W = el.clientWidth, H = el.clientHeight;
    let z = 17; while (z > 2 && (wx(d, z) - wx(c, z) > W - 40 || wy(a, z) - wy(b, z) > H - 40)) z--;
    st.z = z; st.cx = (wx(c, z) + wx(d, z)) / 2; st.cy = (wy(a, z) + wy(b, z)) / 2;
  }
  /* Position écran d'un point (lat, lon) pour l'état st, et l'inverse */
  const screen = (st, el, la, lo) => [wx(lo, st.z) - (st.cx - el.clientWidth / 2), wy(la, st.z) - (st.cy - el.clientHeight / 2)];
  function unproject(st, el, sx, sy) {
    const W = TILE * 2 ** st.z, x = st.cx - el.clientWidth / 2 + sx, y = st.cy - el.clientHeight / 2 + sy;
    return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / W))) * 180 / Math.PI, x / W * 360 - 180];
  }
  /* Les couleurs « var(--x) » ne sont pas comprises par le canvas : on les résout */
  function colorResolver() {
    const css = getComputedStyle(document.documentElement), cache = new Map();
    return c => { if (!c || !c.startsWith('var(')) return c; if (!cache.has(c)) cache.set(c, css.getPropertyValue(c.slice(4, -1)).trim()); return cache.get(c); };
  }

  /* ---------------------------------------------------------- 2. dessin */
  function drawTiles(st, el) {
    const tiles = el.querySelector('.tiles');
    el.classList.toggle('sat', st.layer === 'sat');
    if (st.layer === 'off') { tiles.innerHTML = ''; return; }
    const W = el.clientWidth, H = el.clientHeight, z = st.z, x0 = st.cx - W / 2, y0 = st.cy - H / 2, n = 2 ** z;
    let html = '';
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + W) / TILE); tx++)
      for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + H) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        const wrapX = ((tx % n) + n) % n;
        html += `<img src="${tileUrl(st.layer, z, wrapX, ty)}" loading="lazy" style="left:${tx * TILE - x0}px;top:${ty * TILE - y0}px" alt="" draggable="false">`;
      }
    // relief ombré posé sur le plan (mélange « multiplier » : les rues restent lisibles)
    if (st.layer === 'plan' && reliefOn() && !st.still) {             // (pas sur les vignettes : deux fois plus de tuiles)
      const zr = Math.min(z, RELIEF_MAX_Z), T = TILE * 2 ** (z - zr), nr = 2 ** zr;
      for (let tx = Math.floor(x0 / T); tx <= Math.floor((x0 + W) / T); tx++)
        for (let ty = Math.floor(y0 / T); ty <= Math.floor((y0 + H) / T); ty++) {
          if (ty < 0 || ty >= nr) continue;
          html += `<img class="relief" src="${tileUrl('relief', zr, ((tx % nr) + nr) % nr, ty)}" loading="lazy" style="left:${tx * T - x0}px;top:${ty * T - y0}px;width:${T}px;height:${T}px" alt="" draggable="false">`;
        }
    }
    tiles.innerHTML = html;
  }
  function strokeTrack(g, st, el, t, col) {
    // tracé d'une seule couleur, ou par tronçons de même couleur (t.col)
    const pts = [];
    for (let i = 0; i < t.lat.length; i++) pts.push(Number.isNaN(t.lat[i]) ? null : screen(st, el, t.lat[i], t.lon[i]));
    const path = (from, to) => {
      g.beginPath(); let pen = false, lx = 0, ly = 0;
      for (let i = from; i <= to; i++) {
        const p = pts[i]; if (!p) { pen = false; continue; }
        if (!pen) { g.moveTo(p[0], p[1]); pen = true; lx = p[0]; ly = p[1]; }
        else if (i === to || Math.abs(p[0] - lx) + Math.abs(p[1] - ly) >= 1.5) { g.lineTo(p[0], p[1]); lx = p[0]; ly = p[1]; }
      }
    };
    const w = t.width || 3.5;
    if (st.heat) { path(0, pts.length - 1); g.strokeStyle = col(t.color) || st.accent; g.globalAlpha = st.layer === 'sat' ? 0.45 : 0.28; g.lineWidth = 2.5; g.stroke(); g.globalAlpha = 1; return; }
    if (st.layer !== 'off') { path(0, pts.length - 1); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = w + 3; g.stroke(); } // liseré blanc
    if (!t.col) { path(0, pts.length - 1); g.strokeStyle = col(t.color) || st.accent; g.lineWidth = w; g.stroke(); return; }
    let i = 0;
    while (i < pts.length - 1) {
      let j = i; while (j < pts.length - 1 && t.col[j + 1] === t.col[i]) j++;
      path(i, Math.min(j + 1, pts.length - 1));                        // +1 : tronçons jointifs
      g.strokeStyle = col(t.col[i]); g.lineWidth = w; g.stroke();
      i = j + 1;
    }
  }
  function drawMarks(g, st, el, css) {
    if (st.markers && !st.heat && st.tracks[0]) {                       // départ (vert) / arrivée (rouge)
      const t = st.tracks[0]; let i = 0; while (i < t.lat.length && Number.isNaN(t.lat[i])) i++;
      let j = t.lat.length - 1; while (j > 0 && Number.isNaN(t.lat[j])) j--;
      const dot = (k, c) => { const [x, y] = screen(st, el, t.lat[k], t.lon[k]); g.beginPath(); g.arc(x, y, 6, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); };
      if (i < j) { dot(j, '#1a1a1a'); dot(i, css.getPropertyValue('--goodfill').trim()); }   // départ vert, arrivée noire (comme Strava)
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const mk of st.marks) {                                        // bornes km (petites, discrètes) et répétitions (accent)
      const [x, y] = screen(st, el, mk.lat, mk.lon), rep = mk.kind === 'rep', r = rep ? (mk.label.length > 2 ? 11 : 9) : (mk.label.length > 2 ? 9 : 7.5);
      g.font = rep ? '600 10.5px system-ui, "Segoe UI", sans-serif' : '600 9px system-ui, "Segoe UI", sans-serif';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = rep ? st.accent : 'rgba(255,255,255,.95)'; g.fill();
      g.lineWidth = 1; g.strokeStyle = rep ? '#fff' : 'rgba(0,0,0,.28)'; g.stroke();
      g.fillStyle = rep ? '#fff' : '#555'; g.fillText(mk.label, x, y + 0.5);
    }
  }
  function draw(st) {
    const el = document.getElementById(st.id); if (!el) return;
    drawTiles(st, el);
    const W = el.clientWidth, H = el.clientHeight, dpr = devicePixelRatio || 1, css = getComputedStyle(document.documentElement);
    st.accent = css.getPropertyValue('--accent').trim() || '#d9480f';
    for (const cv of el.querySelectorAll('canvas')) { cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    const g = el.querySelector('canvas').getContext('2d'); g.scale(dpr, dpr); g.lineJoin = 'round'; g.lineCap = 'round';
    const col = colorResolver();
    for (const t of st.tracks) strokeTrack(g, st, el, t, col);
    drawMarks(g, st, el, css);
    drawHover(st);
  }

  /* ---------------------------------------------------------- 4. survol lié */
  function drawHover(st) {
    const el = document.getElementById(st.id); if (!el) return;
    const ov = el.querySelector('canvas.ov'), dpr = devicePixelRatio || 1, g = ov.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, ov.width, ov.height);
    // points animés (rejouer une sortie, course contre son record) : { lat, lon, color, label }
    for (const d of st.dots || []) {
      const [x, y] = screen(st, el, d.lat, d.lon);
      g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = d.color; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
      if (d.label) { g.font = '700 11px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText(d.label, x, y + 4); }
    }
    const t = st.tracks[0]; if (st.hover == null || !t) return;
    const [x, y] = screen(st, el, t.lat[st.hover], t.lon[st.hover]);
    g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = st.accent; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
  }
  /* Points animés sur une carte affichée (sans redessiner le fond) */
  function setDots(id, dots) { const st = live.get(id); if (st) { st.dots = dots; drawHover(st); } }
  /* Point du tracé le plus proche de la souris (≤ 16 px), en indice du tracé affiché */
  function nearestOnTrack(st, el, mx, my, radius = 16) {
    const t = st.tracks[0]; if (!t) return null;
    let best = radius * radius, bi = null;
    for (let i = 0; i < t.lat.length; i++) {
      if (Number.isNaN(t.lat[i])) continue;
      const [x, y] = screen(st, el, t.lat[i], t.lon[i]), d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    return bi;
  }
  function bindLink(st, el) {
    const t = st.tracks[0], key = st.link.key, toAct = i => t.idx ? t.idx[i] : i;
    Charts.link.on(key, st.id, p => { st.hover = p == null ? null : (t.idx ? Charts.nearestIdx(t.idx, p) : p); drawHover(st); });
    // point le plus proche du pointeur (souris : survol ; doigt : toucher, avec une zone plus large)
    st.pick = (e, radius = 16) => {
      const r = el.getBoundingClientRect(), i = nearestOnTrack(st, el, e.clientX - r.left, e.clientY - r.top, radius);
      if (i === st.hover) { if (i != null && st.link.tip) Charts.showTip(st.link.tip(toAct(i)), e); return; }
      st.hover = i; drawHover(st);
      Charts.link.emit(key, i == null ? null : toAct(i), st.id);
      if (i != null && st.link.tip) Charts.showTip(st.link.tip(toAct(i)), e);
      else document.getElementById('tip').style.display = 'none';
    };
    el.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !drag) st.pick(e); });
    el.addEventListener('pointerleave', e => { if (e.pointerType !== 'mouse') return; st.hover = null; drawHover(st); Charts.link.emit(key, null, st.id); document.getElementById('tip').style.display = 'none'; });
  }

  /* ---------------------------------------------------------- branchements */
  function bind() {
    for (const st of pending) {
      const el = document.getElementById(st.id); if (!el) continue;
      if (st.keep) Object.assign(st, st.keep); else fit(st, el);
      live.set(st.id, st); draw(st);
      if (st.still) continue;
      const zoom = (dz, mx, my) => { // zoom autour du point (mx, my)
        const nz = C.clamp(st.z + dz, 2, 18); if (nz === st.z) return;
        const k = 2 ** (nz - st.z), W = el.clientWidth, H = el.clientHeight;
        const ax = st.cx - W / 2 + mx, ay = st.cy - H / 2 + my;
        st.cx = ax * k - mx + W / 2; st.cy = ay * k - my + H / 2; st.z = nz; draw(st);
      };
      el.querySelectorAll('.mapctl button').forEach(b => b.onclick = () => zoom(+b.dataset.z, el.clientWidth / 2, el.clientHeight / 2));
      const lb = el.querySelector('.maplayer'); // bascule Plan ⇄ Satellite (mémorisée pour les autres cartes)
      const rb = el.querySelector('.maprelief');   // relief ombré (mémorisé pour les autres cartes)
      if (lb) lb.onclick = () => {
        st.layer = P.mapStyle = st.layer === 'sat' ? 'plan' : 'sat'; saveP();
        lb.textContent = st.layer === 'sat' ? 'Plan' : 'Satellite';
        if (rb) rb.hidden = st.layer === 'sat';
        el.querySelector('.attrib').textContent = ATTRIB[st.layer]; draw(st);
      };
      if (rb) rb.onclick = () => { P.mapRelief = !reliefOn(); saveP(); rb.classList.toggle('on', reliefOn()); draw(st); };
      // molette : zoom seulement après un clic sur la carte (ou avec Ctrl), sinon la page défile normalement
      el.addEventListener('wheel', e => {
        if (!e.ctrlKey && !el.classList.contains('active')) return;
        e.preventDefault(); const r = el.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
      el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') el.classList.remove('active'); });
      el.addEventListener('pointerdown', e => {
        if (e.target.closest('.mapctl,.maplayer,.maprelief')) return;
        if (e.pointerType === 'mouse') { el.classList.add('active'); startDrag(st, el, e); drag.tap = true; return; }
        // doigt : le 1er toucher « active » la carte (avant, la page défile normalement par-dessus)
        if (!el.classList.contains('active')) { el.classList.add('active'); if (st.pick) st.pick(e, 28); return; }
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 1) { startDrag(st, el, e); drag.tap = true; }
        else if (fingers.size === 2) { drag = null; pinch = { st, el, zoom, d: fingerDist(), m: fingerMid() }; }
      });
      if (st.link) bindLink(st, el);
    }
    pending = [];
  }
  /* Glisser pour déplacer (souris ou un doigt), pincer pour zoomer (deux doigts) :
     un seul jeu d'écouteurs pour toutes les cartes */
  let drag = null, pinch = null;
  const fingers = new Map();
  const fingerDist = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const fingerMid = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  function startDrag(st, el, e) { drag = { st, el, x: e.clientX, y: e.clientY, cx: st.cx, cy: st.cy }; el.classList.add('grab'); }
  addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && fingers.size >= 2) {
      const { st, el } = pinch, m = fingerMid(), d = fingerDist(), r = el.getBoundingClientRect();
      st.cx -= m.x - pinch.m.x; st.cy -= m.y - pinch.m.y; pinch.m = m;          // déplacement à deux doigts
      if (d / pinch.d > 1.5) { pinch.zoom(1, m.x - r.left, m.y - r.top); pinch.d = d; }
      else if (d / pinch.d < 0.67) { pinch.zoom(-1, m.x - r.left, m.y - r.top); pinch.d = d; }
      else draw(st);
      return;
    }
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.tap = false;
    drag.st.cx = drag.cx - (e.clientX - drag.x); drag.st.cy = drag.cy - (e.clientY - drag.y); draw(drag.st);
  });
  const endPointer = e => {
    if (drag && drag.tap) {                                                  // clic / toucher sans glisser
      if (drag.st.onTap) { const r = drag.el.getBoundingClientRect(); drag.st.onTap(...unproject(drag.st, drag.el, e.clientX - r.left, e.clientY - r.top)); }
      else if (drag.st.pick && e.pointerType !== 'mouse') drag.st.pick(e, 28);   // doigt : point du tracé (la souris le montre au survol)
    }
    fingers.delete(e.pointerId);
    if (fingers.size < 2) pinch = null;
    if (drag) drag.el.classList.remove('grab');
    drag = null;
  };
  addEventListener('pointerup', endPointer);
  addEventListener('pointercancel', endPointer);
  // toucher en dehors d'une carte : elle se « désactive » (la page redéfile normalement)
  addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    document.querySelectorAll('.map.active').forEach(m => { if (!m.contains(e.target)) m.classList.remove('active'); });
  }, true);
  const reset = () => { pending = []; live.clear(); };
  /* Cartes affichées : redessin sans recadrer (traceur), zone et cadrage visibles */
  const live = new Map();
  function update(id, patch) { const st = live.get(id); if (!st) return; Object.assign(st, patch); draw(st); }
  function viewState(id) {
    const st = live.get(id), el = document.getElementById(id); if (!st || !el) return null;
    const [n, w] = unproject(st, el, 0, 0), [s, e] = unproject(st, el, el.clientWidth, el.clientHeight);
    return { z: st.z, cx: st.cx, cy: st.cy, bbox: [s, w, n, e] };
  }

  /* Zone principale pour la carte de chaleur : autour de la médiane des départs (30 km) */
  function heatTracks(list) {
    const starts = list.filter(a => a.lat.length).map(a => { const s = slim(a); return s.lat.length ? [s.lat[0], s.lon[0]] : null; }).filter(Boolean);
    if (!starts.length) return { tracks: [], bounds: null };
    const c = [C.median(starts.map(s => s[0])), C.median(starts.map(s => s[1]))];
    const near = list.filter(a => { const s = slim(a); return s.lat.length && C.flatDist(s.lat[0], s.lon[0], c[0], c[1]) < 30000; });
    const tracks = near.map(slim);
    const lats = tracks.flatMap(t => t.lat).sort((x, y) => x - y), lons = tracks.flatMap(t => t.lon).sort((x, y) => x - y);
    const q = (arr, f) => arr[Math.floor((arr.length - 1) * f)];
    return { tracks, bounds: lats.length ? [q(lats, 0.02), q(lats, 0.98), q(lons, 0.02), q(lons, 0.98)] : null, count: near.length };
  }
  const setTileBase = b => { tileBase = b || null; };
  return { view, bind, reset, slim, heatTracks, setTileBase, update, viewState, setDots };
})();
