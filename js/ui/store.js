/* =============================================================================
   INTERFACE 2 — Stockage local (tout reste dans l'appli, sur ce PC)
   -----------------------------------------------------------------------------
   • IndexedDB « acts »       : les sorties (tableaux de mesures + notes + IA)
   • localStorage (JSON)      : profil, bilans, parcours, santé, discussion
   ============================================================================= */
'use strict';
/* Passage en arrière-plan (fenêtre invisible lancée par la tâche planifiée, voir js/ui/fond.js) :
   page ouverte avec « #fond » (pywebview ne transmet pas « ?… » sur un fichier local). */
const FOND = location.hash === '#fond';
const Store = (() => {
  const dbp = new Promise((res, rej) => {
    const r = indexedDB.open('analyse-course', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('acts', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await dbp;
    return new Promise((res, rej) => {
      const t = db.transaction('acts', mode), r = fn(t.objectStore('acts'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    });
  }
  /* Ce qui est recalculé à chaque chargement (a.m et les caches « _… ») n'est pas stocké */
  const strip = a => {
    const o = {}; for (const k in a) if (k !== 'm' && k[0] !== '_') o[k] = a[k];
    if (a._hrRaw) o.hr = a._hrRaw;          // on stocke toujours la FC d'origine, jamais la FC nettoyée
    return o;
  };
  const kv = {
    get: (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? def; } catch { return def; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };
  return {
    all: () => tx('readonly', st => st.getAll()),
    put: a => tx('readwrite', st => st.put(strip(a))),
    del: id => tx('readwrite', st => st.delete(id)),
    clear: () => tx('readwrite', st => st.clear()),
    kv,
  };
})();

/* Profil de l'utilisateur (réglages) */
const P = Object.assign({ fcmax: null, fcrepos: null, sexe: 'H', vdotRef: null, poids: null, window: 60, goal: null,
  volGoals: { week: null, month: null, year: null }, results: [], garminAuto: true, garminAll: false, weather: false, mapStyle: 'plan', aiModel: null },
  Store.kv.get('ac-profil', {}));
const saveP = () => Store.kv.set('ac-profil', P);

/* Thème : 'light' (par défaut), 'auto' (suit Windows) ou 'dark'.
   Passage unique au clair : l'ancien défaut « auto » donnait un fond noir avec Windows en sombre. */
if (!P.themeV2) { P.theme = 'light'; P.themeV2 = 1; saveP(); }
/* Fond de carte : P.mapStyle 'plan' (défaut) | 'sat' | 'off' — remplace l'ancienne case P.mapTiles */
if (!P.mapV2) { P.mapStyle = 'plan'; P.mapV2 = 1; delete P.mapTiles; saveP(); }
function applyTheme() {
  const t = P.theme || 'light';
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  document.documentElement.dataset.accent = P.accent || 'orange';
}
const isDark = () => document.documentElement.dataset.theme === 'dark' ||
  (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
applyTheme();

/* Sauvegarde complète (sorties + réglages) dans un fichier, et restauration.
   light = true : version pour l'appli iPhone (sans l'original des sorties corrigées
   ni la discussion avec le coach), plus légère à transférer. */
async function exportBackup(light = false) {
  const acts = await Store.all();
  // tableaux typés → { __t, d } (récursif : a.orig contient aussi des tableaux typés)
  // (NaN = mesure absente : JSON le transformerait en null puis en 0 → codé explicitement)
  const ser = v => ArrayBuffer.isView(v) ? { __t: v.constructor.name, d: Array.from(v, x => Number.isNaN(x) ? null : x) }
    : Array.isArray(v) ? v.map(ser) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)])) : v;
  const slim = a => { if (!light || !a.orig) return a; const o = { ...a }; delete o.orig; return o; };
  const data = { app: 'analyse-course', version: 2, date: Date.now(), acts: acts.map(a => ser(slim(a))), local: {} };
  for (const k of Object.keys(localStorage)) if (k.startsWith('ac-') && !(light && k === 'ac-chat')) data.local[k] = localStorage.getItem(k);
  if (typeof Photos !== 'undefined') data.photos = await Photos.dump(light);     // allégée : vignettes seulement
  // compressé en gzip (≈ 8 fois plus petit)
  const gz = new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(gz).blob();
}
async function importBackup(buf) {
  const bytes = new Uint8Array(buf);
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(buf);
  const data = JSON.parse(raw);
  if (data.app !== 'analyse-course' || !Array.isArray(data.acts)) throw new Error('ce fichier n’est pas une sauvegarde d’Analyse Course');
  const T = { Float32Array, Float64Array, Uint8Array, Uint16Array };
  const de = v => v && v.__t && T[v.__t] ? T[v.__t].from(v.d, x => x === null ? NaN : x)
    : Array.isArray(v) ? v.map(de) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, de(x)])) : v;
  for (const a of data.acts) await Store.put(de(a));
  for (const [k, v] of Object.entries(data.local || {})) localStorage.setItem(k, v);
  if (data.photos && typeof Photos !== 'undefined') await Photos.restore(data.photos);
  return { n: data.acts.length, date: data.date, iphone: data.iphone || null };   // iphone : ajouté par le PC pour l'appli iPhone (mobile.js)
}
/* Blob → base64 (pour l'envoyer à Python) */
async function blobToB64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
