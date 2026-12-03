/* =============================================================================
   INTERFACE 1 — Mise en forme (nombres, durées, allures, dates, texte)
   ============================================================================= */
'use strict';
const C = window.Core;
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');

function fDur(s) {
  if (s == null || !isFinite(s)) return '–';
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
}
function fDurHM(s) {
  if (s == null || !isFinite(s)) return '–';
  s = Math.round(s / 60); return s >= 60 ? `${Math.floor(s / 60)} h ${pad(s % 60)}` : `${s} min`;
}
function fPace(spk) { // secondes par km → m:ss
  if (!spk || !isFinite(spk) || spk > 3600) return '–';
  const s = Math.round(spk); return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}
const paceOf = (dist, sec) => dist > 0 && sec > 0 ? sec / dist * 1000 : null;
function fNum(x, d = 1) {
  if (x == null || !isFinite(x)) return '–';
  const s = x.toFixed(d).replace('.', ',');
  return /^-0(,0*)?$/.test(s) ? s.slice(1) : s;
}
const fSigned = (x, d = 0) => x == null || !isFinite(x) ? '–' : (x > 0 ? '+' : '') + fNum(x, d);
const fKm = (m, d = 2) => fNum(m / 1000, d);
const fDate = (ms, opt) => new Date(ms).toLocaleDateString('fr-FR', opt || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fShort = ms => fDate(ms, { day: 'numeric', month: 'short' });
const fDateTime = ms => new Date(ms).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isoDate = C.isoDate;

/* Écran vide soigné : picto (Icons), titre, phrase, action éventuelle (HTML) */
function emptyBox(icon, title, text, action = '') {
  return `<div class="card empty"><div class="empty-ic">${icon}</div><b>${title}</b><p class="muted">${text}</p>${action}</div>`;
}
/* Petite tuile « chiffre clé » (k = titre, v = valeur, n = note, tip = info-bulle) */
function tile(k, v, n = '', tip = '') {
  return `<div class="tile"${tip ? ` data-tip="${esc(tip)}"` : ''}><div class="k">${k}</div><div class="v">${v}</div>${n ? `<div class="n">${n}</div>` : ''}</div>`;
}

/* « 1:30:00 », « 42:10 », « 1h30 » → secondes */
function parseTime(str) {
  const p = String(str).trim().split(/[:h']/).map(x => x.trim()).filter(x => x !== '').map(Number);
  if (!p.length || p.some(x => !isFinite(x))) return null;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0] * 60;
}

/* Markdown minimal produit par l'IA → HTML sûr (texte échappé d'abord) */
function md(text) {
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  let html = '', list = null;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of esc(text).split('\n')) {
    const l = raw.trim(); let m;
    if (!l) { close(); continue; }
    if ((m = l.match(/^#{1,4}\s+(.*)$/)) || (m = l.match(/^\*\*([^*]+)\*\*\s*:?$/))) { close(); html += `<h3>${inline(m[1])}</h3>`; continue; }
    if ((m = l.match(/^[-*•]\s+(.*)$/))) { if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; continue; }
    if ((m = l.match(/^\d+[.)]\s+(.*)$/))) { if (list !== 'ol') { close(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; continue; }
    close(); html += `<p>${inline(l)}</p>`;
  }
  close();
  return html;
}
