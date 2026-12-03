/* =============================================================================
   INTERFACE — Parcours : tracer sur la carte, boucles proposées, enregistrer
   (calculs : js/core/routing.js ; données de carte : backend/carto.py)
   -----------------------------------------------------------------------------
   1. Réseau de chemins : TES tracés (toujours, sans Internet) + chemins
      OpenStreetMap de la zone (téléchargés une fois sur demande, gardés sur le PC).
   2. Traceur : chaque clic ajoute un point ; le tronçon suit les chemins
      (plus court chemin sur le réseau) ou va en ligne droite.
   3. Boucles : depuis le départ (1er point, sinon ton départ habituel), 3
      propositions de la distance voulue, dans des directions différentes.
   4. Enregistrer : altitude ajoutée (relief), rangé avec les parcours de
      Prédictions (même stockage « ac-parcours ») ; export GPX pour la montre.
   ============================================================================= */
'use strict';
const Parcours = (() => {
  const S = { wp: [], legs: [], follow: true, loops: [], target: 10, keep: null, mapId: null, osm: new Map(), osmInfo: null, busy: '' };
  let net = null;                                          // { key, g }

  /* ------------------------------------------------------------ 1. réseau */
  /* tes tracés : un point tous les ~10 m, sorties de course autour de la zone */
  function ownLines(center) {
    const out = [];
    for (const a of runs) {
      if (!a.lat.length) continue;
      const s = Maps.slim(a);
      if (!s.lat.length || (center && C.flatDist(s.lat[0], s.lon[0], center[0], center[1]) > 40000)) continue;
      const pts = []; let last = -1e9;
      for (let i = 0; i < a.lat.length; i++) {
        if (Number.isNaN(a.lat[i])) continue;
        if (a.d[i] - last >= 10) { pts.push([a.lat[i], a.lon[i]]); last = a.d[i]; }
      }
      if (pts.length > 1) out.push({ kind: 'known', pts });
    }
    return out;
  }
  function network() {
    const c = home();
    const key = runs.length + ':' + S.osm.size;
    if (net && net.key === key) return net.g;
    const lines = ownLines(c);
    for (const ways of S.osm.values()) for (const w of ways) lines.push({ kind: w.k, pts: w.p });
    net = { key, g: lines.length ? C.netBuild(lines) : null };
    return net.g;
  }
  /* départ habituel : médiane des départs de tes sorties */
  function home() {
    const st = runs.filter(a => a.lat.length).map(a => Maps.slim(a)).filter(s => s.lat.length).map(s => [s.lat[0], s.lon[0]]);
    return st.length ? [C.median(st.map(p => p[0])), C.median(st.map(p => p[1]))] : null;
  }
  /* chemins OSM de la zone affichée : déjà gardés (download=false, une seule fois à l'ouverture) ou téléchargés.
     Zone ramenée à ≈ 13 × 11 km autour du centre si la carte montre plus large (limite du serveur). */
  async function loadOsm(download) {
    if (!isApp() || (!download && S.osmTried)) return;
    S.osmTried = true;
    const v = Maps.viewState(S.mapId); if (!v) return;
    let [s, w, n, e] = v.bbox;
    const cy = (s + n) / 2, cx = (w + e) / 2;
    s = Math.max(s, cy - 0.06); n = Math.min(n, cy + 0.06); w = Math.max(w, cx - 0.08); e = Math.min(e, cx + 0.08);
    if (download) { S.busy = 'Téléchargement des chemins OpenStreetMap de la zone (jusqu’à 1 à 2 min la 1re fois)…'; refresh(); }
    try {
      const r = await G.api.carto_osm(s, w, n, e, !!download);
      if (r.error) { S.osmInfo = { error: r.error }; if (download) toast(`<h3>Chemins OpenStreetMap</h3><p class="bad">${esc(r.error)}</p>`, 0); return; }
      S.osm.set(`${s.toFixed(3)},${w.toFixed(3)},${n.toFixed(3)},${e.toFixed(3)}`, r.ways);
      S.osmInfo = { cells: r.cells, missing: r.missing, ways: r.ways.length };
      if (download) toast(`<h3>Chemins OpenStreetMap ✓</h3><p>${r.ways.length} chemins dans la zone, gardés sur le PC.</p>`, 5000);
    } finally { S.busy = ''; refresh(); }
  }

  /* ------------------------------------------------------------ 2. traceur */
  /* rayon d'accroche du clic au chemin le plus proche : ~18 pixels à l'écran (30 à 400 m selon le zoom) */
  function snapRadius(lat) {
    const v = Maps.viewState(S.mapId), z = v ? v.z : 15;
    return C.clamp(18 * 156543 * Math.cos(lat * Math.PI / 180) / 2 ** z, 30, 400);
  }
  function tap(lat, lon) {
    const g = S.follow ? network() : null;
    const n = g ? C.netNearest(g, lat, lon, snapRadius(lat)) : null;
    const p = n ? { lat: n.lat, lon: n.lon, node: n.k } : { lat, lon };
    if (S.wp.length) S.legs.push(leg(S.wp[S.wp.length - 1], p, g));
    S.wp.push(p); S.loops = [];
    refresh();
  }
  /* tronçon entre deux points : sur le réseau si possible, sinon ligne droite */
  function leg(a, b, g) {
    if (g && a.node && b.node) {
      const r = C.netPath(g, g.nodes.get(a.node), g.nodes.get(b.node));
      if (r) return r.nodes.map(x => [x.lat, x.lon]);
    }
    return [[a.lat, a.lon], [b.lat, b.lon]];
  }
  const points = () => S.legs.length ? S.legs.flatMap((l, i) => i ? l.slice(1) : l) : S.wp.map(p => [p.lat, p.lon]);
  const length = pts => { let d = 0; for (let i = 1; i < pts.length; i++) d += C.haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); return d; };
  function undo() { S.wp.pop(); S.legs.pop(); refresh(); }
  function clear() { S.wp = []; S.legs = []; S.loops = []; refresh(); }
  function closeLoop() { if (S.wp.length > 1) tap(S.wp[0].lat, S.wp[0].lon); }
  function setFollow(on) { S.follow = !!on; refresh(); }

  /* ------------------------------------------------------------ 3. boucles */
  async function proposeLoops() {
    const km = parseFloat(String($('#prKm').value).replace(',', '.'));
    if (!(km >= 2 && km <= 60)) return alert('Distance entre 2 et 60 km.');
    S.target = km;
    const start = S.wp[0] ? [S.wp[0].lat, S.wp[0].lon] : home();
    if (!start) return alert('Clique d’abord sur la carte pour choisir le départ.');
    S.busy = 'Calcul des boucles…'; refresh();
    await new Promise(r => setTimeout(r, 30));             // laisse s'afficher le message
    try {
      const g = network();
      S.loops = g ? C.netLoops(g, { lat: start[0], lon: start[1] }, km * 1000, { n: 3 }) : [];
      if (!S.loops.length) toast(`<h3>Boucles</h3><p>Aucune boucle de ${fNum(km, 1)} km trouvée depuis ce départ avec les chemins connus.${isApp() ? ' Télécharge les chemins OpenStreetMap de la zone (bouton à droite) pour en avoir davantage.' : ''}</p>`, 0);
    } finally { S.busy = ''; refresh(); }
  }
  function pickLoop(i) {
    const L = S.loops[i]; if (!L) return;
    const p0 = { lat: L.pts[0][0], lon: L.pts[0][1] };
    S.wp = [p0, { ...p0 }]; S.legs = [L.pts]; S.loops = [];
    refresh();
  }

  /* ------------------------------------------------------------ 4. enregistrer / exporter */
  async function withElevation(pts) {
    const r = C.routeFromPoints('x', pts);                 // points tous les 20 m
    if (!isApp()) return r;
    const e = await G.api.carto_elevations(r.pts.map(p => [p.lat, p.lon]));
    if (e && e.ele) { r.pts.forEach((p, i) => { p.ele = e.ele[i]; }); r.hasEle = true; }
    return r;
  }
  async function save() {
    const pts = points(); if (pts.length < 2) return;
    const name = ($('#prName').value || '').trim() || `Parcours ${fNum(length(pts) / 1000, 1)} km`;
    S.busy = 'Ajout du relief…'; refresh();
    try {
      const r = await withElevation(pts); r.name = name;
      const list = Routes.all(), packed = Routes.pack(r); list.push(packed); Routes.save(list);
      sessionStorage.setItem('ac-route', packed.id);
      toast(`<h3>Parcours enregistré ✓</h3><p>${esc(name)} — ${fNum(r.total / 1000, 2)} km${r.hasEle ? `, D+ ${Math.round(climb(r.pts))} m` : ''}. <a href="#/predictions">Prédire mon temps ›</a></p>
        <p>Vers la montre : ${G.status && G.status.connected ? `<button onclick="Parcours.sendGarmin('${packed.id}')">${Icons.i('watch')} Garmin</button> ` : ''}<button onclick="Parcours.sendUsb('${packed.id}')">USB</button></p>`, 12000);
    } catch (e) { toast(`<h3>Parcours</h3><p class="bad">${esc(e.message)}</p>`, 0); }
    finally { S.busy = ''; refresh(); }
  }
  const climb = pts => { let up = 0; for (let i = 1; i < pts.length; i++) up += Math.max(0, pts[i].ele - pts[i - 1].ele); return up; };
  function gpx(name, pts) {
    const x = s => esc(s);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Analyse Course" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${x(name)}</name><trkseg>\n`
      + pts.map(p => `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${Number.isFinite(p.ele) && p.ele ? `<ele>${p.ele.toFixed(1)}</ele>` : ''}</trkpt>`).join('\n')
      + '\n</trkseg></trk></gpx>\n';
  }
  async function exportGpx(id) {
    let r, name;
    if (id) { const x = Routes.all().find(q => q.id === id); if (!x) return; r = Routes.unpack(x); name = x.name; }
    else { const pts = points(); if (pts.length < 2) return; S.busy = 'Ajout du relief…'; refresh(); try { r = await withElevation(pts); } finally { S.busy = ''; refresh(); } name = ($('#prName') && $('#prName').value.trim()) || 'Parcours'; }
    saveBlob(`${C.asciiName(name).replace(/[^A-Za-z0-9]+/g, '_') || 'parcours'}.gpx`, new Blob([gpx(name, r.pts)], { type: 'application/gpx+xml' }));
  }
  /* ------------------------------------------------------------ 5. vers la montre
     a) Garmin Connect : le GPX devient un parcours favori → la montre le reçoit à sa synchro ;
     b) USB : fichier « parcours » .fit dans GARMIN\NewFiles, importé au débranchement.
     Sur la montre : Courir → Navigation → Parcours. */
  const routeOf = id => { const x = Routes.all().find(q => q.id === id); return x ? { x, r: Routes.unpack(x) } : null; };
  const fileBase = name => C.asciiName(name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'Parcours';
  async function sendGarmin(id) {
    const o = routeOf(id); if (!o) return;
    const old = o.x.garmin && o.x.garmin.courseId;
    if (old && !confirm(`« ${o.x.name} » est déjà sur Garmin Connect. Le remplacer par cette version ?`)) return;
    toast('<h3>Garmin</h3><p>Envoi du parcours…</p>', 0);
    const r = await G.api.garmin_send_course(gpx(o.x.name, o.r.pts), C.asciiName(o.x.name) || 'Parcours', old || null);
    if (r.error) return toast(`<h3>Garmin</h3><p class="bad">${esc(r.error)}</p>`, 0);
    const list = Routes.all(), it = list.find(q => q.id === id); if (it) { it.garmin = { courseId: r.courseId, favorite: r.favorite, date: Date.now() }; Routes.save(list); }
    toast(`<h3>Parcours envoyé ✓</h3><p>« ${esc(o.x.name)} » est dans tes parcours Garmin Connect${r.favorite ? ' (favori)' : ''}. Synchronise ta montre : il sera dans Courir → Navigation → Parcours.${r.favorite ? '' : ' <span class="warn">Il n’a pas pu être mis en favori : fais-le dans Garmin Connect pour qu’il aille sur la montre.</span>'}</p>`, 10000);
    route();
  }
  async function sendUsb(id) {
    const o = routeOf(id); if (!o) return;
    toast('<h3>Montre USB</h3><p>Recherche de la montre et copie…</p>', 0);
    const v = currentVdot(), pace = v ? C.timeForVdot(o.r.total, v) / o.r.total * 1000 : 330;   // partenaire virtuel à ton allure prédite
    const fit = C.routeToCourseFIT(o.x.name, o.r.pts, { pace });
    const r = await G.api.usb_push([{ name: fileBase(o.x.name) + '.fit', data: await blobToB64(new Blob([fit])) }]);
    if (r.error) return toast(`<h3>Montre USB</h3><p class="bad">${esc(r.error)}</p>`, 0);
    toast(`<h3>Montre USB ✓</h3><p>« ${esc(o.x.name)} » copié sur ${esc(r.devices.join(', '))}. Éjecte la montre : elle l’importe au débranchement (Courir → Navigation → Parcours).</p>`, 9000);
  }

  /* parcours enregistré → sur la carte (pour le modifier ou le regarder) */
  function load(id) {
    const x = Routes.all().find(q => q.id === id); if (!x) return;
    const pts = Routes.unpack(x).pts.map(p => [p.lat, p.lon]);
    S.wp = [{ lat: pts[0][0], lon: pts[0][1] }, { lat: pts[pts.length - 1][0], lon: pts[pts.length - 1][1] }];
    S.legs = [pts]; S.loops = []; S.keep = null;
    route();
  }

  /* ------------------------------------------------------------ affichage */
  const LOOP_COL = ['var(--s1)', 'var(--s2)', 'var(--s4)'];
  function mapTracks() {
    const t = [], pts = points();
    if (pts.length > 1) t.push({ lat: pts.map(p => p[0]), lon: pts.map(p => p[1]), color: 'var(--accent)', width: 4.5 });
    S.loops.forEach((L, i) => t.push({ lat: L.pts.map(p => p[0]), lon: L.pts.map(p => p[1]), color: LOOP_COL[i], width: 4 }));
    return t;
  }
  function mapMarks() {
    return S.wp.map((p, i) => ({ lat: p.lat, lon: p.lon, label: i === 0 ? 'D' : String(i), kind: 'rep' }));
  }
  /* redessin : carte gardée telle quelle (zoom, position) */
  function refresh() {
    if (location.hash !== '#/parcours') return;
    S.keep = Maps.viewState(S.mapId) || S.keep;
    route();
  }
  function mapHtml() {
    const tracks = mapTracks(), h = home();
    const html = Maps.view({ tracks, marks: mapMarks(), markers: false, h: 560, onTap: tap,
      keep: S.keep, bounds: !S.keep && !tracks.length && h ? [h[0] - 0.03, h[0] + 0.03, h[1] - 0.045, h[1] + 0.045] : null });
    S.mapId = html.match(/id="(map\d+)"/)[1];
    return html;
  }
  return { S, tap, undo, clear, closeLoop, setFollow, proposeLoops, pickLoop, save, exportGpx, sendGarmin, sendUsb, load, loadOsm, points, length, mapHtml, home, network, LOOP_COL };
})();
