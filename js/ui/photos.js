/* =============================================================================
   INTERFACE — Photos des sorties (gardées sur le PC, rien n'est envoyé)
   -----------------------------------------------------------------------------
   1. Stockage : base locale à part « analyse-course-photos » (IndexedDB), deux
      magasins : « mini » (vignette 420 px, gardée en mémoire pour l'affichage)
      et « full » (1600 px, lue seulement à l'ouverture d'une photo).
   2. Ajout : chaque image est réduite (JPEG) sur le PC : quelques centaines de Ko
      au lieu de plusieurs Mo. Ordre = date de la photo (fichier).
   3. Sauvegarde : complète → vignettes + grandes ; allégée (iPhone) → vignettes
      seulement. Restauration : fusionnée (photos déjà présentes remplacées).
   4. Affichage : bandeau dans le fil, carte « Photos » de la sortie, visionneuse.
   ============================================================================= */
'use strict';
const Photos = (() => {
  const FULL_PX = 1600, MINI_PX = 420;
  let mem = new Map();                                     // id de sortie → [{ id, act, date, mini }]

  /* ---------------------------------------------------------- 1. stockage */
  const dbp = () => new Promise((res, rej) => {
    const r = indexedDB.open('analyse-course-photos', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('mini', { keyPath: 'id' }); r.result.createObjectStore('full', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function tx(store, mode, fn) {
    const db = await dbp();
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode), r = fn(t.objectStore(store));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    });
  }
  function index(list) {
    mem = new Map();
    for (const p of list.sort((x, y) => x.date - y.date)) { if (!mem.has(p.act)) mem.set(p.act, []); mem.get(p.act).push(p); }
  }
  async function load() { try { index(await tx('mini', 'readonly', s => s.getAll()) || []); } catch (e) { console.warn('photos', e); } }
  const of = actId => mem.get(actId) || [];
  const count = () => [...mem.values()].reduce((s, l) => s + l.length, 0);

  /* ---------------------------------------------------------- 2. ajout / suppression */
  async function toJpeg(bitmap, max, q) {
    const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height)), cv = document.createElement('canvas');
    cv.width = Math.round(bitmap.width * k); cv.height = Math.round(bitmap.height * k);
    cv.getContext('2d').drawImage(bitmap, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', q);
  }
  async function add(actId, files) {
    const list = [...files].filter(f => /^image\//.test(f.type)); if (!list.length) return;
    toast(`<h3>Photos</h3><p>Ajout de ${list.length} photo(s)…</p>`, 0);
    let n = 0;
    for (const f of list) {
      try {
        const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
        const id = 'ph' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36), date = f.lastModified || Date.now();
        const mini = await toJpeg(bmp, MINI_PX, 0.75), full = await toJpeg(bmp, FULL_PX, 0.82);
        await tx('full', 'readwrite', s => s.put({ id, data: full }));
        await tx('mini', 'readwrite', s => s.put({ id, act: actId, date, mini }));
        n++;
      } catch (e) { console.warn('photo', f.name, e); }
    }
    await load(); route();
    toast(`<h3>Photos</h3><p>${n} photo(s) ajoutée(s)${n < list.length ? ` (${list.length - n} illisible(s))` : ''}.</p>`, 4000);
  }
  async function remove(id) {
    if (!confirm('Supprimer cette photo de l’appli ? (le fichier d’origine n’est pas touché)')) return;
    await tx('mini', 'readwrite', s => s.delete(id)); await tx('full', 'readwrite', s => s.delete(id));
    closeView(); await load(); route();
  }
  async function clear() { try { await tx('mini', 'readwrite', s => s.clear()); await tx('full', 'readwrite', s => s.clear()); } catch { /* base absente */ } mem = new Map(); }

  /* ---------------------------------------------------------- 3. sauvegarde */
  async function dump(light) {
    const minis = await tx('mini', 'readonly', s => s.getAll()) || [];
    if (light) return minis;
    const fulls = new Map((await tx('full', 'readonly', s => s.getAll()) || []).map(f => [f.id, f.data]));
    return minis.map(p => ({ ...p, full: fulls.get(p.id) || null }));
  }
  async function restore(list) {
    for (const p of list || []) {
      if (!p.id || !p.act || !p.mini) continue;
      await tx('mini', 'readwrite', s => s.put({ id: p.id, act: p.act, date: p.date || 0, mini: p.mini }));
      await tx('full', 'readwrite', s => s.put({ id: p.id, data: p.full || p.mini }));      // (iPhone : la vignette sert aussi d'image)
    }
    await load();
  }

  /* ---------------------------------------------------------- 4. affichage */
  const strip = (a, max = 4) => { const l = of(a.id); return l.length ? `<div class="ph-strip">${l.slice(0, max).map(p => `<img src="${p.mini}" alt="" loading="lazy" onclick="event.stopPropagation();Photos.view('${a.id}','${p.id}')">`).join('')}${l.length > max ? `<span>+${l.length - max}</span>` : ''}</div>` : ''; };
  function card(a) {
    const l = of(a.id), canAdd = typeof Mobile === 'undefined';
    if (!l.length && !canAdd) return '';
    return `<div class="card"><div class="flex"><h2 style="margin:0">Photos${l.length ? ` <span class="muted small normal">${l.length}</span>` : ''}</h2><span class="right"></span>
        ${canAdd ? `<button onclick="$('#phIn').click()">+ Ajouter des photos</button><input type="file" id="phIn" accept="image/*" multiple hidden onchange="Photos.add('${a.id}',this.files);this.value=''">` : ''}</div>
      ${l.length ? `<div class="ph-grid">${l.map(p => `<img src="${p.mini}" alt="" loading="lazy" onclick="Photos.view('${a.id}','${p.id}')">`).join('')}</div>`
        : '<p class="muted small" style="margin:8px 0 0">Ajoute les photos prises pendant la sortie : elles restent sur ce PC (réduites) et apparaissent dans le fil.</p>'}</div>`;
  }
  /* visionneuse plein écran : ← → pour naviguer, Échap pour fermer */
  async function view(actId, id) {
    const l = of(actId), k = l.findIndex(p => p.id === id); if (k < 0) return;
    closeView();
    document.body.insertAdjacentHTML('beforeend', `<div id="lightbox" onclick="if(event.target===this)Photos.closeView()">
      <img src="${l[k].mini}" alt=""><div class="lb-tools">${k > 0 ? `<button onclick="Photos.view('${actId}','${l[k - 1].id}')">←</button>` : ''}
      <span>${k + 1} / ${l.length}</span>${k < l.length - 1 ? `<button onclick="Photos.view('${actId}','${l[k + 1].id}')">→</button>` : ''}
      ${typeof Mobile === 'undefined' ? `<button onclick="Photos.remove('${id}')" title="Supprimer">${Icons.i('trash')}</button>` : ''}<button onclick="Photos.closeView()">✕</button></div></div>`);
    onkey = e => { if (e.key === 'Escape') closeView(); else if (e.key === 'ArrowLeft' && k > 0) view(actId, l[k - 1].id); else if (e.key === 'ArrowRight' && k < l.length - 1) view(actId, l[k + 1].id); };
    addEventListener('keydown', onkey);
    const f = await tx('full', 'readonly', s => s.get(id)).catch(() => null);
    const img = document.querySelector('#lightbox img'); if (f && img) img.src = f.data;      // la grande image remplace la vignette
  }
  let onkey = null;
  function closeView() { const el = $('#lightbox'); if (el) el.remove(); if (onkey) removeEventListener('keydown', onkey); onkey = null; }
  return { load, of, count, add, remove, clear, dump, restore, strip, card, view, closeView };
})();
