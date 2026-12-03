/* =============================================================================
   INTERFACE 3 — Graphiques (SVG faits main, sans bibliothèque)
   -----------------------------------------------------------------------------
   Toujours UN seul axe Y par graphique. Chaque graphique a une info-bulle au
   survol. Les fonctions renvoient du HTML ; bindCharts() branche le survol
   après insertion dans la page.
     lineChart · barChart · stackedBars · scatterChart · zoneBar (les cartes : map.js)
   ============================================================================= */
'use strict';
const Charts = (() => {
  const TIP = document.getElementById('tip');
  let seq = 0, binds = [];
  const W = 900;

  function showTip(html, e) {
    TIP.innerHTML = html; TIP.style.display = 'block';
    const r = TIP.getBoundingClientRect();
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
    TIP.style.left = x + 'px'; TIP.style.top = y + 'px';
  }
  document.addEventListener('mousemove', e => {
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) showTip(el.dataset.tip, e);
    else if (!(e.target.closest && e.target.closest('.lc-hit, .map'))) TIP.style.display = 'none'; // courbes et cartes gèrent leur info-bulle
  });
  // écran tactile : toucher un élément à info-bulle l'affiche, toucher ailleurs la ferme
  document.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el) showTip(el.dataset.tip, e);
    else if (!(e.target.closest && e.target.closest('.lc-hit, .map'))) TIP.style.display = 'none';
  });

  /* Survol LIÉ (courbes ↔ carte d'une même sortie) : chaque élément s'abonne à une clé
     (l'id de la sortie) et diffuse l'indice du point survolé dans l'activité (ou null).
     src = id de l'émetteur, pour ne pas se répondre à soi-même. Vidé à chaque page. */
  const link = (() => {
    let subs = new Map();
    return {
      on: (key, src, fn) => { if (!subs.has(key)) subs.set(key, []); subs.get(key).push({ src, fn }); },
      emit: (key, p, src) => { for (const s of subs.get(key) || []) if (s.src !== src) s.fn(p); },
      clear: () => { subs = new Map(); },
    };
  })();
  /* Indice dans idx (croissant) le plus proche de la valeur p */
  const nearestIdx = (idx, p) => { let lo = 0, hi = idx.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (idx[m] < p) lo = m; else hi = m; } return Math.abs(idx[lo] - p) <= Math.abs(idx[hi] - p) ? lo : hi; };

  function niceTicks(min, max, count = 4) {
    const span = max - min || 1, raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw);
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(+v.toFixed(8));
    return out;
  }
  const legendHtml = series => series.length > 1
    ? `<div class="legend">${series.map(s => `<span><span class="sw" style="background:${s.color};${s.dash ? 'opacity:.6' : ''}"></span>${esc(s.label)}</span>`).join('')}</div>` : '';
  const empty = '<p class="muted small">Pas assez de données pour ce graphique.</p>';

  /* Courbes. series: [{ ys, color, label, fmt, dash?, area?, fills? }] ; refs: [{ y, label }]
     fills : une couleur par point → aire colorée par tranches (profil d'altitude selon la pente)
     link  : { key, idx } → survol lié à la carte ; idx[i] = indice dans l'activité du point i */
  /* bands : [{ from, to, color, label }] → bandes de fond entre deux valeurs (zones d'allure…) */
  function lineChart({ xs, series, h = 190, yFmt = v => v, xFmt = v => v, xTicks, invert = false, tipX = x => x,
    yPad = 0.06, zero = false, dots = false, refs = [], yMin, yMax, link: lk = null, bands = [] }) {
    const H = h, ml = 52, mr = 14, mt = 10, mb = 26;
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const y of s.ys) if (Number.isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    for (const r of refs) { lo = Math.min(lo, r.y); hi = Math.max(hi, r.y); }
    if (!Number.isFinite(lo) || xs.length < 2) return empty;
    if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    const sp = (hi - lo) || Math.abs(hi) || 1; lo -= sp * yPad; hi += sp * yPad;
    if (yMin != null) lo = yMin; if (yMax != null) hi = yMax;
    const x0 = xs[0], x1 = xs[xs.length - 1];
    const X = x => ml + (x - x0) / ((x1 - x0) || 1) * (W - ml - mr);
    const Y = y => invert ? mt + (y - lo) / (hi - lo) * (H - mt - mb) : H - mb - (y - lo) / (hi - lo) * (H - mt - mb);
    const id = 'lc' + (seq++);
    let g = '';
    for (const b of bands) {                           // bandes de fond (coupées aux bornes du graphique)
      const a = C.clamp(Math.min(b.from, b.to), lo, hi), c = C.clamp(Math.max(b.from, b.to), lo, hi);
      if (c - a <= 0) continue;
      const y1 = Math.min(Y(a), Y(c)), y2 = Math.max(Y(a), Y(c));
      g += `<rect x="${ml}" y="${y1.toFixed(1)}" width="${W - ml - mr}" height="${(y2 - y1).toFixed(1)}" fill="${b.color}" fill-opacity=".13"/>`;
      if (b.label && y2 - y1 > 14) g += `<text x="${W - mr - 6}" y="${(y1 + y2) / 2 + 4}" text-anchor="end" class="band-l">${esc(b.label)}</text>`;
    }
    for (const tv of niceTicks(lo, hi)) {
      g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(tv)}" y2="${Y(tv)}" stroke="var(--grid)"/><text x="${ml - 8}" y="${Y(tv) + 4}" text-anchor="end">${yFmt(tv)}</text>`;
    }
    if (zero && lo < 0) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--axis)"/>`;
    for (const xv of (xTicks || niceTicks(x0, x1, 6))) if (xv >= x0 && xv <= x1) g += `<text x="${X(xv)}" y="${H - 7}" text-anchor="middle">${xFmt(xv)}</text>`;
    g += `<line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" stroke="var(--axis)"/>`;
    for (const r of refs) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(r.y)}" y2="${Y(r.y)}" stroke="var(--muted)" stroke-dasharray="5 4"/><text x="${W - mr - 4}" y="${Y(r.y) - 5}" text-anchor="end">${esc(r.label)}</text>`;
    for (const s of series) {
      let d = '', pen = false, firstX = null, lastX = null;
      for (let i = 0; i < xs.length; i++) {
        const y = s.ys[i]; if (!Number.isFinite(y)) { pen = false; continue; }
        d += (pen ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(y).toFixed(1); pen = true;
        if (firstX == null) firstX = X(xs[i]); lastX = X(xs[i]);
      }
      if (s.fills) {                                   // aire par tranches de même couleur
        let i = 0;
        while (i < xs.length - 1) {
          if (!Number.isFinite(s.ys[i])) { i++; continue; }
          const col = s.fills[i]; let j = i, poly = `M${X(xs[i]).toFixed(1)} ${H - mb}L${X(xs[i]).toFixed(1)} ${Y(s.ys[i]).toFixed(1)}`;
          while (j < xs.length - 1 && s.fills[j] === col && Number.isFinite(s.ys[j + 1])) { j++; poly += `L${X(xs[j]).toFixed(1)} ${Y(s.ys[j]).toFixed(1)}`; }
          if (j === i) { i++; continue; }
          g += `<path d="${poly}L${X(xs[j]).toFixed(1)} ${H - mb}Z" fill="${col}" fill-opacity=".55"/>`;
          i = j;
        }
      } else if (s.area && d) g += `<path d="${d}L${lastX} ${H - mb}L${firstX} ${H - mb}Z" fill="${s.color}" fill-opacity=".15"/>`;
      g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${s.dash ? 'stroke-dasharray="6 4" stroke-opacity=".75"' : ''}/>`;
      if (dots) for (let i = 0; i < xs.length; i++) if (Number.isFinite(s.ys[i])) g += `<circle cx="${X(xs[i])}" cy="${Y(s.ys[i])}" r="4" fill="${s.color}" stroke="var(--card)" stroke-width="2"/>`;
    }
    g += `<line class="xh" x1="0" x2="0" y1="${mt}" y2="${H - mb}" stroke="var(--muted)" visibility="hidden"/>`;
    series.forEach((s, k) => { g += `<circle class="xd" data-k="${k}" r="4.5" fill="${s.color}" stroke="var(--card)" stroke-width="2" visibility="hidden"/>`; });
    g += `<rect class="lc-hit" x="${ml}" y="${mt}" width="${W - ml - mr}" height="${H - mt - mb}" fill="transparent"/>`;
    binds.push({ id, xs, series, X, Y, ml, mr, x0, x1, tipX, link: lk });
    return `${legendHtml(series)}<svg id="${id}" viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
  }
  function bindCharts() {
    for (const b of binds) {
      const svg = document.getElementById(b.id); if (!svg) continue;
      const hit = svg.querySelector('.lc-hit'), xh = svg.querySelector('.xh'), dots = svg.querySelectorAll('.xd');
      const mark = i => {                              // repère vertical + points au point i
        const x = b.X(b.xs[i]);
        xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
        b.series.forEach((s, k) => {
          const y = s.ys[i];
          if (Number.isFinite(y)) { dots[k].setAttribute('cx', x); dots[k].setAttribute('cy', b.Y(y)); dots[k].setAttribute('visibility', 'visible'); }
          else dots[k].setAttribute('visibility', 'hidden');
        });
      };
      const unmark = () => { xh.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); };
      // souris : survol ; doigt (iPhone) : toucher ou glisser horizontalement (le défilement vertical reste libre)
      const onMove = e => {
        const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
        const xv = b.x0 + (px - b.ml) / (W - b.ml - b.mr) * (b.x1 - b.x0);
        let lo = 0, hi = b.xs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b.xs[m] < xv) lo = m; else hi = m; }
        const i = Math.abs(b.xs[lo] - xv) < Math.abs(b.xs[hi] - xv) ? lo : hi;
        mark(i);
        let html = `<b>${b.tipX(b.xs[i], i)}</b>`;
        b.series.forEach(s => { const y = s.ys[i]; html += `<br><span class="sw" style="background:${s.color}"></span>${esc(s.label)} : <b>${Number.isFinite(y) ? s.fmt(y) : '–'}</b>`; });
        showTip(html, e);
        if (b.link) link.emit(b.link.key, b.link.idx[i], b.id);
      };
      hit.addEventListener('pointermove', onMove);
      hit.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') onMove(e); });
      hit.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { unmark(); TIP.style.display = 'none'; if (b.link) link.emit(b.link.key, null, b.id); } });
      // survol venu d'ailleurs (carte, autre courbe de la même sortie)
      if (b.link) link.on(b.link.key, b.id, p => p == null ? unmark() : mark(nearestIdx(b.link.idx, p)));
    }
    binds = [];
  }
  // (le survol lié est vidé par route(), pas ici : les « photos » de la page téléphone appellent reset())
  const reset = () => { binds = []; };

  /* Barre arrondie en haut, ancrée sur la ligne de base */
  const bar = (x, w, y, base, fill, op = 1) => {
    const hgt = base - y; if (hgt <= 0.5) return '';
    const r = Math.min(4, w / 2, hgt);
    return `<path d="M${x} ${base}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${base}Z" fill="${fill}" fill-opacity="${op}"/>`;
  };
  /* Histogramme, une série */
  function barChart({ labels, values, tips, h = 190, yFmt = v => v, color = 'var(--s1)', fadeLast = false }) {
    const H = h, ml = 44, mr = 10, mt = 10, mb = 26, n = values.length;
    if (!n) return empty;
    const hi = Math.max(1, ...values) * 1.08, bw = (W - ml - mr) / n, Y = v => H - mb - v / hi * (H - mt - mb);
    let g = '';
    for (const tv of niceTicks(0, hi)) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(tv)}" y2="${Y(tv)}" stroke="var(--grid)"/><text x="${ml - 8}" y="${Y(tv) + 4}" text-anchor="end">${yFmt(tv)}</text>`;
    values.forEach((v, i) => {
      const x = ml + i * bw + 1, w = Math.max(2, bw - 2);
      g += bar(x, w, Y(v), H - mb, color, fadeLast && i === n - 1 ? 0.45 : 1);
      g += `<rect x="${ml + i * bw}" y="${mt}" width="${bw}" height="${H - mt - mb}" fill="transparent" data-tip="${esc(tips[i])}"/>`;
      if (i % Math.ceil(n / 13) === 0) g += `<text x="${x + w / 2}" y="${H - 7}" text-anchor="middle">${labels[i]}</text>`;
    });
    g += `<line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" stroke="var(--axis)"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
  }
  /* Barres empilées en pourcentage (ou en valeur). parts: [{ values, color, label }] */
  function stackedBars({ labels, parts, tips, h = 190, percent = true }) {
    const H = h, ml = 44, mr = 10, mt = 10, mb = 26, n = labels.length;
    if (!n) return empty;
    const totals = labels.map((_, i) => C.sum(parts.map(p => p.values[i])));
    const hi = percent ? 100 : Math.max(1, ...totals) * 1.08;
    const bw = (W - ml - mr) / n, Y = v => H - mb - v / hi * (H - mt - mb);
    let g = '';
    for (const tv of niceTicks(0, hi)) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(tv)}" y2="${Y(tv)}" stroke="var(--grid)"/><text x="${ml - 8}" y="${Y(tv) + 4}" text-anchor="end">${tv}${percent ? ' %' : ''}</text>`;
    labels.forEach((lab, i) => {
      const x = ml + i * bw + 1, w = Math.max(2, bw - 2);
      let acc = 0;
      parts.forEach(p => {
        const v = percent ? (totals[i] ? p.values[i] / totals[i] * 100 : 0) : p.values[i];
        if (v > 0) { const y0 = Y(acc), y1 = Y(acc + v); g += `<rect x="${x}" y="${y1 + 1}" width="${w}" height="${Math.max(0, y0 - y1 - 2)}" fill="${p.color}" rx="2"/>`; }
        acc += v;
      });
      g += `<rect x="${ml + i * bw}" y="${mt}" width="${bw}" height="${H - mt - mb}" fill="transparent" data-tip="${esc(tips[i])}"/>`;
      if (i % Math.ceil(n / 13) === 0) g += `<text x="${x + w / 2}" y="${H - 7}" text-anchor="middle">${lab}</text>`;
    });
    g += `<line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" stroke="var(--axis)"/>`;
    const legend = `<div class="legend">${parts.map(p => `<span><span class="swb" style="background:${p.color}"></span>${esc(p.label)}</span>`).join('')}</div>`;
    return legend + `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
  }
  /* Nuage de points avec droite de tendance optionnelle. pts: [{ x, y, tip }] */
  function scatterChart({ pts, h = 220, xFmt = v => v, yFmt = v => v, invert = false, trend = null, color = 'var(--s1)', xLabel = '', yLabel = '' }) {
    const H = h, ml = 52, mr = 14, mt = 14, mb = 34;
    if (pts.length < 2) return empty;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const px = (x1 - x0) * 0.05 || 1, py = (y1 - y0) * 0.08 || 1; x0 -= px; x1 += px; y0 -= py; y1 += py;
    const X = x => ml + (x - x0) / (x1 - x0) * (W - ml - mr);
    const Y = y => invert ? mt + (y - y0) / (y1 - y0) * (H - mt - mb) : H - mb - (y - y0) / (y1 - y0) * (H - mt - mb);
    let g = '';
    for (const tv of niceTicks(y0, y1)) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(tv)}" y2="${Y(tv)}" stroke="var(--grid)"/><text x="${ml - 8}" y="${Y(tv) + 4}" text-anchor="end">${yFmt(tv)}</text>`;
    for (const tv of niceTicks(x0, x1, 6)) g += `<text x="${X(tv)}" y="${H - 16}" text-anchor="middle">${xFmt(tv)}</text>`;
    g += `<line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" stroke="var(--axis)"/>`;
    if (xLabel) g += `<text x="${(W + ml) / 2}" y="${H - 2}" text-anchor="middle">${esc(xLabel)}</text>`;
    if (yLabel) g += `<text x="${ml}" y="${mt - 2}" text-anchor="start">${esc(yLabel)}</text>`;
    if (trend) g += `<line x1="${X(x0)}" x2="${X(x1)}" y1="${Y(trend.a + trend.b * x0)}" y2="${Y(trend.a + trend.b * x1)}" stroke="var(--s2)" stroke-width="2" stroke-dasharray="6 4"/>`;
    for (const p of pts) g += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="5" fill="${color}" fill-opacity=".8" stroke="var(--card)" stroke-width="1.5" data-tip="${esc(p.tip || '')}"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
  }
  /* Mini-courbe sans axes (vignettes) : valeurs → ligne + aire, toute la largeur */
  function sparkline(values, { color = 'var(--s1)', h = 34 } = {}) {
    const v = values.filter(Number.isFinite); if (v.length < 2) return '';
    const lo = Math.min(...v), hi = Math.max(...v), W = 100, n = values.length;
    const y = x => Number.isFinite(x) ? (h - 2 - (x - lo) / ((hi - lo) || 1) * (h - 4)).toFixed(1) : null;
    const pts = values.map((x, i) => [(i / (n - 1) * W).toFixed(2), y(x)]).filter(p => p[1] != null);
    const line = pts.map(p => p.join(',')).join(' ');
    return `<svg class="spark" viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" style="height:${h}px">
      <polygon points="0,${h} ${line} ${W},${h}" style="fill:${color};opacity:.15"/><polyline points="${line}" style="fill:none;stroke:${color};stroke-width:1.6;vector-effect:non-scaling-stroke"/></svg>`;
  }
  return { lineChart, barChart, stackedBars, scatterChart, sparkline, bindCharts, reset, showTip, link, nearestIdx };
})();

/* Zones cardiaques (communes à plusieurs vues) */
const ZCOL = ['var(--z1)', 'var(--z2)', 'var(--z3)', 'var(--z4)', 'var(--z5)'];
const ZNAME = ['Z1 Récupération', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Seuil', 'Z5 VO2max'];
/* Bornes en bpm de la zone k (méthode Karvonen ou seuil, voir PV.zb) */
function zoneBpm(k) {
  const b = PV.zb;
  return k === 0 ? `< ${b[0]}` : k === 4 ? `≥ ${b[3]}` : `${b[k - 1]}–${b[k] - 1}`;
}
/* Même chose en % (de la FC de réserve ou de la FC au seuil) */
function zonePct(k) {
  const p = PV.zoneMethod === 'seuil' ? [85, 90, 95, 100] : [60, 70, 80, 90];
  return k === 0 ? `< ${p[0]} %` : k === 4 ? `≥ ${p[3]} %` : `${p[k - 1]}–${p[k]} %`;
}
const zoneMethodLabel = () => PV.zoneMethod === 'seuil' ? `% de la FC au seuil (${PV.lthr} bpm)` : '% de la FC de réserve (Karvonen)';
/* Barre de temps par zone (générique) : z = secondes par zone, names, colors, range(k) = texte des bornes */
function zoneBarGeneric(z, names, colors, range) {
  const tot = C.sum(z); if (!tot) return '<p class="muted small">Pas de données.</p>';
  return `<div class="zbar">${z.map((v, k) => v > 0 ? `<div style="flex:${v};background:${colors[k]}" data-tip="<b>${names[k]}</b><br>${range(k)}<br>${fDur(v)} · ${Math.round(v / tot * 100)} %"></div>` : '').join('')}</div>
  <div class="zl" style="grid-template-columns:repeat(${z.length},1fr)">${z.map((v, k) => `<div><span class="swb" style="background:${colors[k]}"></span>${names[k]}<br><b>${Math.round(v / tot * 100)} %</b> <span class="muted">${fDurHM(v)}</span></div>`).join('')}</div>`;
}
const zoneBar = z => C.sum(z) ? zoneBarGeneric(z, ZNAME, ZCOL, k => zoneBpm(k) + ' bpm') : '<p class="muted small">Pas de fréquence cardiaque.</p>';
const PCOL = ['var(--z0)', 'var(--z1)', 'var(--z2)', 'var(--z3)', 'var(--z4)', 'var(--z5)'];
