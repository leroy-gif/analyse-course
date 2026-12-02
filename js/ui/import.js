/* =============================================================================
   INTERFACE 5 — Import de fichiers, fenêtres de message, notifications
   -----------------------------------------------------------------------------
   Accepte .fit / .gpx / .tcx, éventuellement en .gz ou dans un .zip (export
   Garmin Connect, archive Strava). Glisser-déposer partout dans la fenêtre.
   ============================================================================= */
'use strict';

/* ------------------------------------------------- notifications et fenêtres */
let toastTimer;
function toast(html, ms) {
  let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
  el.innerHTML = html + '<div style="text-align:right;margin-top:6px"><button class="link" onclick="this.closest(\'.toast\').remove()">Fermer</button></div>';
  clearTimeout(toastTimer); if (ms) toastTimer = setTimeout(() => el.remove(), ms);
}
function modal(html) {
  let el = $('#modal');
  if (!el) { el = document.createElement('div'); el.id = 'modal'; document.body.appendChild(el); }
  el.innerHTML = `<div class="mbox">${html}</div>`; el.style.display = 'flex';
  const first = el.querySelector('input'); if (first) first.focus();
}
const closeModal = () => { const el = $('#modal'); if (el) el.style.display = 'none'; };

/* ------------------------------------------------------- archives */
const streamToBuf = (buf, fmt) => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream(fmt))).arrayBuffer();
async function unzip(buf) { // lecteur ZIP minimal : fichiers stockés ou « deflate »
  const dv = new DataView(buf), out = [];
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('archive zip illisible');
  const cnt = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  for (let k = 0; k < cnt; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const ds = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const data = buf.slice(ds, ds + csize);
    if (method === 0) out.push({ name: name.split('/').pop(), buf: data });
    else if (method === 8) out.push({ name: name.split('/').pop(), buf: await streamToBuf(data, 'deflate-raw') });
  }
  return out;
}
async function expand(name, buf) {
  const low = name.toLowerCase();
  if (low.endsWith('.zip')) { const r = []; for (const f of await unzip(buf)) r.push(...await expand(f.name, f.buf)); return r; }
  if (low.endsWith('.gz')) return expand(name.slice(0, -3), await streamToBuf(buf, 'gzip'));
  return /\.(fit|gpx|tcx)$/.test(low) ? [{ name, buf }] : [];
}
function readOne(name, buf) {
  const low = name.toLowerCase();
  let raw;
  if (low.endsWith('.fit')) raw = C.fitToRaw(C.parseFIT(buf));
  else {
    const text = new TextDecoder().decode(buf).replace(/^﻿/, '').trimStart();
    raw = low.endsWith('.gpx') ? C.parseGPX(text) : C.parseTCX(text);
  }
  return C.buildActivity(raw, name);
}

/* ------------------------------------------------------- import
   files : File[] ou objets { name, buf, meta? } (meta = infos Garmin) */
async function importFiles(fileList, opts = {}) {
  const report = { ok: [], dup: [], other: [], err: [], added: [] };
  const files = [...fileList];
  if (!opts.quiet) toast(`<h3>Import en cours…</h3><p>${files.length} fichier(s)</p>`, 0);
  for (const f of files) {
    try {
      for (const part of await expand(f.name, f.buf || await f.arrayBuffer())) {
        try {
          const a = readOne(part.name, part.buf);
          if (f.meta) { if (f.meta.name) a.name = f.meta.name; a.garminId = f.meta.garminId; if (f.meta.race) a.isRace = true; if (f.meta.sum) a.garmin = f.meta.sum; if (f.meta.phone) a.phone = true; }
          if (acts.some(x => x.id === a.id || Math.abs(x.start - a.start) < 120000)) { report.dup.push(part.name); continue; }
          await saveAct(a); acts.push(a); report.added.push(a);
          (a.isRun ? report.ok : report.other).push(part.name);
        } catch (e) { report.err.push(`${part.name} : ${e.message}`); }
      }
    } catch (e) { report.err.push(`${f.name} : ${e.message}`); }
  }
  await Gear.assignDefault(report.added);              // paire de chaussures par défaut
  recompute(); route();
  if (P.weather && report.added.length) fetchWeather(report.added);
  if (opts.quiet) return report;
  const li = (arr, max = 8) => arr.slice(0, max).map(x => `<li>${esc(x)}</li>`).join('') + (arr.length > max ? `<li class="muted">… et ${arr.length - max} autre(s)</li>` : '');
  toast(`<h3>Import terminé</h3>
    <p><b>${report.ok.length}</b> sortie(s) de course ajoutée(s)${report.other.length ? `, ${report.other.length} activité(s) d’un autre sport (gardées mais ignorées dans les analyses)` : ''}${report.dup.length ? `, ${report.dup.length} déjà présente(s)` : ''}.</p>
    ${report.err.length ? `<p>${report.err.length} fichier(s) non importé(s) :</p><ul class="small">${li(report.err)}</ul>` : ''}`, report.err.length ? 0 : 7000);
  return report;
}

/* ------------------------------------------------------- branchements */
function initImport() {
  $('#btnImport').onclick = () => $('#fileIn').click();
  $('#btnFolder').onclick = () => $('#dirIn').click();
  $('#fileIn').onchange = e => { importFiles(e.target.files); e.target.value = ''; };
  $('#dirIn').onchange = e => { importFiles([...e.target.files].filter(f => /\.(fit|gpx|tcx|gz|zip)$/i.test(f.name))); e.target.value = ''; };
  let dragN = 0;
  addEventListener('dragenter', e => { e.preventDefault(); dragN++; document.body.classList.add('dragging'); });
  addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; document.body.classList.remove('dragging'); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault(); dragN = 0; document.body.classList.remove('dragging');
    if (!e.dataTransfer.files.length) return;
    if (location.hash === '#/predictions' && typeof importRoutes === 'function') importRoutes(e.dataTransfer.files); // parcours
    else importFiles(e.dataTransfer.files);
  });
}
