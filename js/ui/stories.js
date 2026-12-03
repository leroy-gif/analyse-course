/* =============================================================================
   INTERFACE — « Mon année en stories » (façon « Year in Sport » de Strava)
   -----------------------------------------------------------------------------
   1. Écrans tirés du récap de l'année (C.yearRecap) : distance, temps, plus
      longue sortie (tracé), mois record, dénivelé, records, habitudes.
   2. Chaque écran est DESSINÉ sur un canvas 1080 × 1920 : le même dessin sert à
      l'affichage (plein écran) et à l'export en image (⤓ : partage sur l'iPhone).
   3. Lecteur : défilement automatique (6 s), toucher à droite / à gauche,
      flèches du clavier, Échap pour fermer.
   ============================================================================= */
'use strict';
const Stories = (() => {
  const W = 1080, H = 1920, DUR = 6000;
  const FONT = 'Segoe UI Variable, Segoe UI, system-ui, -apple-system, sans-serif', NUM = `Bahnschrift, "DIN Alternate", ${FONT}`;
  const BG = [['#f26a21', '#a3300a'], ['#2a78d6', '#0d366b'], ['#1baf7a', '#0b5c3f'], ['#6250d6', '#2b1f7a'], ['#e87ba4', '#8c2a52'], ['#eda100', '#8a5a00']];
  let st = null;                                           // { Y, slides, k, timer, t0 }

  /* ---------------------------------------------------------- 1. écrans */
  function slidesOf(Y) {
    const r = C.yearRecap(runs, Y); if (!r) return [];
    const S = [];
    S.push({ kicker: 'Analyse Course', big: String(Y), title: 'Ton année en course', sub: `${r.n} sorties · ${r.days} jours de course` });
    S.push({ kicker: 'Distance', big: fNum(r.km, 0), unit: 'km', sub: r.km >= 775 ? `soit ${fNum(r.km / 775, 1)} Paris-Marseille` : `soit ${fNum(r.km / 42.195, 1)} marathons` });
    S.push({ kicker: 'Temps de course', big: fDurHM(r.time), sub: `en ${r.n} sorties, ${fNum(r.time / 3600 / Math.max(1, r.n) * 60, 0)} min en moyenne` });
    if (r.longest) S.push({ kicker: 'Ta plus longue sortie', big: fKm(r.longest.m.dist, 1), unit: 'km', sub: `${r.longest.name.slice(0, 34)} ·${fDate(r.longest.start, { day: 'numeric', month: 'long' })}`, route: r.longest });
    S.push({ kicker: 'Ton mois le plus chargé', big: MONTHS[r.bestMonth], sub: `${fNum(r.months[r.bestMonth], 0)} km`, bars: r.months, hi: r.bestMonth });
    if (r.ascent > 50) S.push({ kicker: 'Dénivelé positif', big: Math.round(r.ascent).toLocaleString('fr-FR'), unit: 'm', sub: r.ascent >= 8849 ? `≈ ${fNum(r.ascent / 8849, 1)} × l’Everest` : `≈ ${fNum(r.ascent / 330, 0)} tours Eiffel` });
    if (r.prs && r.prs.length) S.push({ kicker: 'Tes meilleurs passages', list: r.prs.slice(0, 5).map(p => [p.l, fDur(p.dur)]) });
    const fav = (r.kinds || []).slice().sort((x, y) => y.n - x.n)[0];
    S.push({ kicker: 'Tes habitudes', big: WEEKDAYS[r.favDay], sub: `ton jour préféré, le plus souvent vers ${r.favHour} h${fav ? ` · surtout du ${(KIND_LABEL[fav.key] || fav.key).toLowerCase()}` : ''}` });
    S.push({ kicker: 'Bravo !', big: `${fNum(r.km, 0)} km`, title: `en ${Y}`, sub: 'À l’année prochaine !' });
    return S.map((s, i) => ({ ...s, bg: BG[i % BG.length] }));
  }

  /* ---------------------------------------------------------- 2. dessin d'un écran */
  function draw(cv, s) {
    const g = cv.getContext('2d');
    const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, s.bg[0]); grd.addColorStop(1, s.bg[1]);
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.globalAlpha = 0.85; g.font = `600 44px ${FONT}`; g.fillText(s.kicker.toUpperCase(), 90, 300); g.globalAlpha = 1;
    let y = 520;
    if (s.big) {
      let size = 240; g.font = `600 ${size}px ${NUM}`;
      while (g.measureText(s.big).width > W - 180 && size > 90) { size -= 10; g.font = `600 ${size}px ${NUM}`; }
      g.fillText(s.big, 90, y + size * 0.4);
      if (s.unit) { const w = g.measureText(s.big).width; g.font = `600 80px ${FONT}`; g.fillText(s.unit, 110 + w, y + size * 0.4); }
      y += size * 0.4 + 110;
    }
    if (s.title) { g.font = `700 76px ${FONT}`; g.fillText(s.title, 90, y); y += 100; }
    if (s.sub) { g.font = `500 48px ${FONT}`; g.globalAlpha = 0.92; wrap(g, s.sub, 90, y, W - 180, 64); g.globalAlpha = 1; }
    if (s.list) s.list.forEach(([l, v], i) => {
      const yy = 470 + i * 190;
      g.globalAlpha = 0.8; g.font = `500 46px ${FONT}`; g.fillText(l, 90, yy); g.globalAlpha = 1;
      g.font = `600 110px ${NUM}`; g.fillText(v, 90, yy + 115);
    });
    if (s.bars) {                                          // 12 mois, le record en blanc plein
      const hi = Math.max(1, ...s.bars), bw = (W - 180) / 12;
      s.bars.forEach((v, i) => {
        const h = v / hi * 560, x = 90 + i * bw;
        g.globalAlpha = i === s.hi ? 1 : 0.4; g.fillRect(x + 8, 1500 - h, bw - 16, h);
        g.globalAlpha = 0.85; g.font = `500 30px ${FONT}`; g.textAlign = 'center'; g.fillText(MONTHS[i][0].toUpperCase(), x + bw / 2, 1550); g.textAlign = 'left';
      });
      g.globalAlpha = 1;
    }
    if (s.route && s.route.lat.length) {                   // tracé blanc
      const t = Maps.slim(s.route); let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
      t.lat.forEach((la, i) => { y0 = Math.min(y0, la); y1 = Math.max(y1, la); x0 = Math.min(x0, t.lon[i]); x1 = Math.max(x1, t.lon[i]); });
      const k = Math.cos((y0 + y1) / 2 * Math.PI / 180), bw = (x1 - x0) * k || 1e-6, bh = (y1 - y0) || 1e-6, sc = Math.min(860 / bw, 700 / bh);
      const ox = (W - bw * sc) / 2, oy = 1000 + (720 - bh * sc) / 2;
      g.beginPath(); t.lat.forEach((la, i) => { const x = ox + (t.lon[i] - x0) * k * sc, yy = oy + (y1 - la) * sc; i ? g.lineTo(x, yy) : g.moveTo(x, yy); });
      g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 22; g.lineJoin = g.lineCap = 'round'; g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 12; g.stroke();
    }
    g.globalAlpha = 0.75; g.font = `600 34px ${FONT}`; g.fillText('ANALYSE COURSE', 90, H - 90); g.globalAlpha = 1;
  }
  function wrap(g, text, x, y, maxW, lh) {
    let line = '';
    for (const w of text.split(' ')) {
      const t = line ? line + ' ' + w : w;
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y); y += lh; line = w; } else line = t;
    }
    if (line) g.fillText(line, x, y);
  }

  /* ---------------------------------------------------------- 3. lecteur plein écran */
  function open(Y) {
    const slides = slidesOf(+Y); if (!slides.length) return toast('<h3>Stories</h3><p>Pas de sortie cette année-là.</p>', 4000);
    close();
    document.body.insertAdjacentHTML('beforeend', `<div id="stories" role="dialog" aria-label="Mon année en stories">
      <div class="st-frame"><div class="st-bars">${slides.map(() => '<i><b></b></i>').join('')}</div>
        <canvas width="${W}" height="${H}"></canvas>
        <div class="st-tap left" onclick="Stories.go(-1)"></div><div class="st-tap right" onclick="Stories.go(1)"></div>
        <div class="st-tools"><button onclick="Stories.save()" title="Enregistrer / partager cet écran">${Icons.i('download')}</button><button onclick="Stories.close()" title="Fermer">✕</button></div></div></div>`);
    st = { Y: +Y, slides, k: 0 };
    addEventListener('keydown', onKey);
    show(0);
  }
  function show(k) {
    if (!st) return;
    st.k = Math.max(0, Math.min(st.slides.length - 1, k));
    draw(document.querySelector('#stories canvas'), st.slides[st.k]);
    document.querySelectorAll('#stories .st-bars i').forEach((el, i) => { el.className = i < st.k ? 'done' : i === st.k ? 'now' : ''; });
    clearTimeout(st.timer);
    if (st.k < st.slides.length - 1) st.timer = setTimeout(() => show(st.k + 1), DUR);
  }
  const go = d => show(st.k + d);
  function close() { if (st) clearTimeout(st.timer); st = null; removeEventListener('keydown', onKey); const el = $('#stories'); if (el) el.remove(); }
  function onKey(e) { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); }
  function save() {
    if (!st) return;
    clearTimeout(st.timer);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; draw(cv, st.slides[st.k]);
    cv.toBlob(b => shareImage(`Mon année ${st.Y} - ${st.k + 1}.png`, b), 'image/png');
  }
  return { open, close, go, save };
})();
