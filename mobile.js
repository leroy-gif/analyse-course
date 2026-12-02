/* =============================================================================
   APPLI IPHONE — démarrage, déchiffrement des données, navigation mobile
   -----------------------------------------------------------------------------
   Même code que l'appli de bureau (js/core, js/ui) : seuls changent
     • la source des données : le fichier « Analyse Course.acdata » déposé par le
       PC dans iCloud Drive / OneDrive, choisi dans l'appli Fichiers, déchiffré
       ICI (WebCrypto) puis rangé dans le stockage local de l'appli ;
     • la navigation (barre d'onglets en bas) et quelques pages (Bilans, Données) ;
     • la lecture seule : les corrections se font sur le PC.

   Format du fichier (écrit par backend/iphone.py) :
     "ACD1" | tours PBKDF2 (uint32 gros-boutiste) | sel 16 o | iv 12 o | AES-256-GCM(chiffré + tag)
   L'en-tête (36 o) est authentifié (données associées).

   La clé dérivée (non exportable) est gardée sur l'iPhone : le mot de passe n'est
   redemandé que s'il change sur le PC (nouveau sel). Rien n'est envoyé nulle part.
   ============================================================================= */
'use strict';
const Mobile = (() => {
  const MAGIC = 'ACD1', HEAD = 36;
  const META = 'acm-meta';                 // { date (export du PC), loaded, n, kb } — préfixe « acm- » : jamais remplacé par les données du PC

  /* ------------------------------------------------------------ 1. clé gardée sur l'iPhone */
  const kdb = () => new Promise((res, rej) => {
    const r = indexedDB.open('analyse-course-cle', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function keyOp(mode, fn) {
    const db = await kdb();
    return new Promise((res, rej) => {
      const t = db.transaction('k', mode), r = fn(t.objectStore('k'));
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    });
  }
  const getSaved = () => keyOp('readonly', s => s.get('cle')).catch(() => null);
  const setSaved = v => keyOp('readwrite', s => s.put(v, 'cle'));
  const clearSaved = () => keyOp('readwrite', s => s.delete('cle')).catch(() => {});

  /* ------------------------------------------------------------ 2. déchiffrement */
  function parse(buf) {
    const u = new Uint8Array(buf);
    if (u.length < HEAD + 16 || String.fromCharCode(...u.subarray(0, 4)) !== MAGIC)
      throw new Error('Ce fichier n’est pas « Analyse Course.acdata » (le fichier de données déposé par le PC).');
    const iter = new DataView(u.buffer, u.byteOffset + 4, 4).getUint32(0, false);
    if (iter < 100000 || iter > 10000000) throw new Error('Fichier de données abîmé.');
    return { iter, salt: u.slice(8, 24), iv: u.slice(24, 36), head: u.slice(0, HEAD), body: u.subarray(HEAD) };
  }
  async function deriveKey(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base,
      { name: 'AES-GCM', length: 256 }, false, ['decrypt']);          // non exportable
  }
  const sameBytes = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);
  /* Clé gardée utilisable pour ce fichier ? (même sel et même nombre de tours) */
  async function savedKeyFor(f) {
    const s = await getSaved();
    return s && s.iter === f.iter && sameBytes(new Uint8Array(s.salt), f.salt) ? s.key : null;
  }
  async function decrypt(f, key) {
    try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: f.iv, additionalData: f.head }, key, f.body); }
    catch { throw new Error('Mot de passe incorrect (ou fichier abîmé).'); }
  }

  /* ------------------------------------------------------------ 3. chargement des données
     buf : contenu du fichier ; password : null → essaie la clé gardée.
     Renvoie { needPassword: true } si la clé gardée ne convient pas. */
  async function open(buf, password, saved = null) {
    const f = parse(buf);
    let key = password ? null : saved;
    if (!key) {
      if (!password) return { needPassword: true };
      key = await deriveKey(password, f.salt, f.iter);
    }
    return { f, key, plain: await decrypt(f, key) };
  }
  async function loadBuffer(buf, password = null) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Cet iPhone est trop ancien pour l’appli : mets iOS à jour (16.4 ou plus récent).');
    if (!crypto.subtle) throw new Error('Déchiffrement indisponible : ouvre l’appli depuis son adresse https://…');
    const o = await open(buf, password, password ? null : await savedKeyFor(parse(buf)));
    if (o.needPassword) return o;
    const { f, key, plain } = o;
    // contrôle AVANT d'effacer quoi que ce soit : le contenu déchiffré doit être une sauvegarde gzip de l'appli
    const p = new Uint8Array(plain, 0, 2);
    if (p[0] !== 0x1f || p[1] !== 0x8b) throw new Error('Contenu inattendu : mets à jour l’appli du PC puis réessaie.');
    // les données du PC remplacent entièrement celles de l'iPhone
    await Store.clear();
    for (const k of Object.keys(localStorage)) if (k.startsWith('ac-')) localStorage.removeItem(k);
    const r = await importBackup(plain);
    try { await setSaved({ key, salt: f.salt, iter: f.iter }); }     // (si le navigateur refuse de garder la clé : mot de passe redemandé)
    catch (e) { console.warn('clé non gardée', e); }
    Store.kv.set(META, { date: r.date, loaded: Date.now(), n: r.n, kb: Math.round(buf.byteLength / 1024) });
    return { ok: true, n: r.n };
  }
  /* Tout effacer de l'iPhone (données + clé) */
  async function forget() {
    if (!confirm('Effacer tes données et la clé de cet iPhone ? Tu pourras les rouvrir depuis iCloud avec ton mot de passe.')) return;
    await Store.clear(); await clearSaved();
    for (const k of Object.keys(localStorage)) if (k.startsWith('ac-') || k.startsWith('acm-')) localStorage.removeItem(k);
    location.replace(location.pathname);
  }

  /* ------------------------------------------------------------ 4. choix du fichier + mot de passe */
  let pending = null;                      // contenu du fichier choisi, en attente du mot de passe
  function pickFile() {
    // • sans « accept » : iOS laisse choisir n'importe quel fichier (l'extension .acdata lui est inconnue) ;
    // • champ ATTACHÉ à la page : sur iPhone, un champ détaché peut ne jamais signaler le fichier choisi.
    let inp = document.getElementById('mFile');
    if (!inp) {
      inp = document.createElement('input'); inp.type = 'file'; inp.id = 'mFile';
      inp.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0;width:1px;height:1px';
      document.body.appendChild(inp);
      inp.addEventListener('change', async () => {
        const file = inp.files && inp.files[0]; if (!file) return;
        busy(`Lecture de « ${file.name} »…`);
        try { const buf = await file.arrayBuffer(); inp.value = ''; await tryFile(buf); }
        catch (e) { inp.value = ''; fail(new Error(`Lecture du fichier impossible (${e.message || e}). S’il est encore en cours de téléchargement depuis iCloud, réessaie dans un instant.`)); }
      });
    }
    inp.value = '';
    inp.click();
  }
  async function tryFile(buf) {
    busy('Ouverture des données…');
    try {
      const r = await loadBuffer(buf);
      if (r.needPassword) { pending = buf; return askPassword(); }
      done(r);
    } catch (e) { fail(e); }
  }
  async function submitPassword() {
    const pwd = $('#mPwd').value; if (!pwd || !pending) return;
    busy('Déchiffrement…');
    try { const r = await loadBuffer(pending, pwd); pending = null; done(r); }
    catch (e) { askPassword(e.message); }
  }
  function done() { location.replace(location.pathname + '#/'); location.reload(); }
  function fail(e) {
    const back = hasData() ? '<p><button onclick="location.reload()">← Retour à mes données</button></p>' : '';
    screen(`<div class="card"><p class="bad"><b>${esc(e.message || String(e))}</b></p>${back}</div>${welcomeHtml()}`);
  }
  function busy(msg) { screen(`<div class="loading"><div class="spinner"></div><p class="muted">${esc(msg)}</p></div>`); }
  function askPassword(err) {
    screen(`<div class="m-hero"><div class="m-logo">🏃</div><h1>Mot de passe</h1>
      <p class="sub">Celui choisi sur le PC (Profil → Version iPhone). Il n’est demandé qu’une fois : ensuite l’iPhone garde la clé.</p></div>
      <div class="card"><form onsubmit="event.preventDefault();Mobile.submitPassword()">
        <input id="mPwd" type="password" autocomplete="current-password" placeholder="Mot de passe" style="width:100%;font-size:17px;padding:10px">
        ${err ? `<p class="bad small">${esc(err)}</p>` : ''}
        <p class="flex" style="margin-top:12px"><button type="button" onclick="Mobile.cancel()">Annuler</button><span class="right"></span><button class="primary">Ouvrir</button></p></form></div>`);
    setTimeout(() => { const i = $('#mPwd'); if (i) i.focus(); }, 50);
  }
  const cancel = () => { pending = null; hasData() ? location.reload() : screen(welcomeHtml()); };

  /* ------------------------------------------------------------ 5. écrans */
  const hasData = () => !!Store.kv.get(META, null);
  const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function screen(html) {
    document.body.classList.add('m-gate');
    $('#app').innerHTML = html;
  }
  const needInstall = () => ios() && !standalone();
  /* Installation sur l'écran d'accueil (affichée tant que l'appli tourne dans Safari) */
  function installHtml() {
    return `<div class="card m-tip"><b>À faire une fois</b> (Apple ne permet pas à un site de s’installer tout seul) :
      <ol class="small"><li>Touche <b>Partager</b> ⬆ dans Safari (pas en navigation privée).</li>
        <li><b>« Sur l’écran d’accueil »</b> (fais défiler la liste si besoin).</li>
        <li>Active <b>« Ouvrir en tant qu’app web »</b> (interrupteur vert), puis <b>Ajouter</b>.</li></ol>
      <p class="small muted">Ensuite, ouvre l’appli depuis son icône : plus de barre d’adresse Safari.</p>
      <p class="small"><b>L’icône rouvre Safari ?</b> Supprime-la, puis installe-la par un profil :</p>
      <p><a class="m-btn" href="installer.mobileconfig">Installer l’icône (profil)</a></p>
      <ol class="small"><li>Touche le bouton, puis <b>Autoriser</b> (ou <b>Télécharger</b> : ouvre alors l’appli <b>Fichiers</b> → Téléchargements → touche « installer.mobileconfig »).</li>
        <li>Ouvre <b>Réglages</b> → <b>« Profil téléchargé »</b> (tout en haut) → <b>Installer</b> (code de l’iPhone) → <b>Installer</b>.</li>
        <li>L’icône « Course » apparaît : elle ouvre l’appli en plein écran. (Le profil n’ajoute que cette icône ; on le supprime dans Réglages → Général → VPN et gestion de l’appareil.)</li></ol></div>`;
  }
  const viewInstall = () => `<h1>Installer l’appli</h1>${standalone() ? '<div class="card"><p>✓ L’appli est déjà installée : tu l’as ouverte depuis son icône.</p></div>' : installHtml()}`;
  function welcomeHtml() {
    const install = needInstall() ? installHtml() : '';
    return `<div class="m-hero"><div class="m-logo">🏃</div><h1>Analyse Course</h1>
      <p class="sub">Tes sorties, tes courbes et tes prédictions, sur ton iPhone.</p></div>
      ${install}
      <div class="card"><h2>Ouvrir mes données</h2>
        <ol class="small"><li>Touche le bouton ci-dessous.</li>
          <li>Va dans <b>iCloud Drive</b> (ou OneDrive) et choisis <b>« Analyse Course.acdata »</b>.</li>
          <li>Entre le mot de passe choisi sur le PC.</li></ol>
        <p><button class="primary m-big" onclick="Mobile.pickFile()">Ouvrir mes données</button></p></div>
      <p class="muted small">Le fichier est déposé par l’appli Analyse Course du PC (Profil → Version iPhone). Il est chiffré : il est déchiffré uniquement sur cet iPhone, rien n’est envoyé sur Internet.</p>`;
  }
  const when = ms => ms ? new Date(ms).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  /* Bandeau du haut : âge des données + mise à jour */
  function header() {
    const m = Store.kv.get(META, {}), age = Date.now() - (m.date || 0);
    const h = document.createElement('header'); h.id = 'mhead';
    h.innerHTML = `<span class="m-brand">🏃 Analyse Course</span><span class="m-age ${age > 3 * C.DAY ? 'warn' : 'muted'}">données du ${when(m.date)}</span>
      <button class="m-sync" title="Mettre à jour (choisir le fichier dans iCloud)" onclick="Mobile.pickFile()">↻</button>`;
    document.body.prepend(h);
    if (needInstall()) {                       // encore dans Safari : rappel pour installer l'icône
      const b = document.createElement('a'); b.className = 'm-install'; b.href = '#/installer';
      b.textContent = '📲 Installer l’appli sur l’écran d’accueil ›';
      h.after(b);
    }
  }

  /* ------------------------------------------------------------ 6. pages propres à l'iPhone */
  const PLUS = [['#/calendrier', 'Calendrier', 'cal'], ['#/stats', 'Statistiques', 'bars'], ['#/segments', 'Segments', 'flag'], ['#/coach', 'Bilans du coach', 'chat'], ['#/profil', 'Données et réglages', 'user'], ['#/installer', 'Installer l’appli', 'home']];
  const TABS = [['#/', 'Accueil', 'home'], ['#/sorties', 'Sorties', 'list'], ['#/progression', 'Progrès', 'trend'], ['#/predictions', 'Prédictions', 'target'], ['#/plus', 'Plus', 'more']];
  function viewPlus() {
    return `<h1>Plus</h1><div class="card m-menu">${PLUS.map(([h, l, i]) => `<a href="${h}"><svg viewBox="0 0 24 24">${ICON[i]}</svg><span>${l}</span><span class="right muted">›</span></a>`).join('')}</div>`;
  }
  /* Coach : bilans et comptes rendus faits sur le PC (l'IA tourne sur le PC) */
  function viewBilans() {
    const b = Object.values(Store.kv.get('ac-bilans', {})).sort((x, y) => y.date - x.date);
    const rep = runs.filter(a => a.ai && a.ai.text).slice(0, 10);
    return `<h1>Coach</h1><p class="sub">Analyses faites par le coach IA sur le PC.</p>
      ${b.length ? b.map((x, k) => `<div class="card"><details ${k ? '' : 'open'}><summary><b>${esc(x.label || 'Bilan')}</b> <span class="muted small">${fShort(x.date)}</span></summary><div class="ai-text">${md(x.text)}</div></details></div>`).join('') : '<div class="card"><p class="muted">Aucun bilan de période pour l’instant (onglet Coach IA de l’appli du PC).</p></div>'}
      ${rep.length ? `<div class="card"><h2>Derniers comptes rendus</h2>${rep.map(a => `<p><a href="#/sortie/${a.id}">${esc(a.name)}</a> <span class="muted small">${fShort(a.start)}</span></p>`).join('')}</div>` : ''}`;
  }
  function viewData() {
    const m = Store.kv.get(META, {});
    return `<h1>Données et réglages</h1>
      <div class="card"><h2>Tes données</h2>
        <p>Données du PC du <b>${when(m.date)}</b><br><span class="muted small">${m.n || 0} activités · ${runs.length} sorties de course · ${fNum((m.kb || 0) / 1024, 1)} Mo · ouvertes sur l’iPhone le ${when(m.loaded)}</span></p>
        <p><button class="primary m-big" onclick="Mobile.pickFile()">↻ Mettre à jour</button></p>
        <p class="muted small">Le PC met le fichier à jour tout seul après chaque synchronisation Garmin. Ici, touche « Mettre à jour » puis choisis à nouveau « Analyse Course.acdata » dans iCloud Drive.</p></div>
      <div class="card"><h2>Apparence</h2>
        <div class="flex">${[['light', 'Clair'], ['auto', 'Comme l’iPhone'], ['dark', 'Sombre']].map(([v, l]) => `<button class="${theme() === v ? 'primary' : ''}" onclick="Mobile.setTheme('${v}')">${l}</button>`).join('')}</div></div>
      <div class="card"><h2>Lecture seule</h2><p class="small">Tes réglages (FC, zones, objectifs), tes notes et les corrections de sorties se font sur le PC : ils arrivent ici à la mise à jour suivante.</p></div>
      <div class="card"><h2>Confidentialité</h2>
        <p class="small">Le fichier d’iCloud est chiffré (AES-256) avec ton mot de passe et déchiffré uniquement sur cet iPhone. L’appli ne contient que du code : elle n’envoie tes données nulle part. Seuls les fonds de carte sont téléchargés (Esri), sans tes tracés.</p>
        <p><button onclick="Mobile.forget()">Effacer les données de cet iPhone</button></p></div>
      <p class="muted small">Version de l’appli : ${esc(window.MOBILE_VERSION || '?')}</p>`;
  }
  /* Thème propre à l'iPhone (le profil venu du PC est remplacé à chaque mise à jour) */
  const theme = () => localStorage.getItem('acm-theme') || 'light';
  function setTheme(t) { localStorage.setItem('acm-theme', t); P.theme = t; applyTheme(); route(); }

  /* ------------------------------------------------------------ 7. lecture seule */
  const READONLY = ['saveNote', 'delAct', 'editAct', 'renameAct', 'createSegment', 'segAction', 'addSuggested', 'delRoute', 'saveGoal', 'delResult', 'addResult', 'saveProfile', 'clearAll', 'garminButton', 'garminSync'];
  function readOnly() { toast('<h3>Lecture seule sur l’iPhone</h3><p>Fais ce changement dans l’appli du PC : il arrivera ici à la prochaine mise à jour.</p>', 4500); }

  /* ------------------------------------------------------------ 8. démarrage */
  function navHtml() {
    return TABS.map(([h, l, i]) => `<a href="${h}"><svg viewBox="0 0 24 24">${ICON[i]}</svg><span>${l}</span></a>`).join('');
  }
  function markTab() {
    const h = location.hash || '#/';
    const k = h.startsWith('#/sortie/') ? '#/sorties' : PLUS.some(p => p[0] === h) ? '#/plus' : h;
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === k));
  }
  async function boot(start) {
    document.body.classList.add('mobile');
    if ('serviceWorker' in navigator && isSecureContext && location.protocol !== 'file:') {
      // nouvelle version de l'appli en ligne → rechargement aussitôt (sinon l'ancienne reste affichée jusqu'au lancement suivant)
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
      navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(e => console.warn('service worker', e));
    }
    if (!hasData()) { screen(welcomeHtml()); return; }
    ICON.more = '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>';
    // pages de l'iPhone à la place des pages réservées au PC
    for (const r of ROUTES) {
      if (r[0] === '#/coach') { r[1] = 'Bilans'; r[2] = viewBilans; }
      if (r[0] === '#/profil') { r[1] = 'Données'; r[2] = viewData; }
    }
    ROUTES.push(['#/plus', 'Plus', viewPlus, 'more'], ['#/installer', 'Installer', viewInstall, 'home']);
    for (const f of READONLY) if (typeof window[f] === 'function') window[f] = readOnly;
    P.theme = theme(); applyTheme();
    header();
    await start();
    $('#nav').innerHTML = navHtml(); markTab();
    addEventListener('hashchange', markTab);
  }
  return { boot, pickFile, submitPassword, cancel, forget, setTheme, loadBuffer, open };
})();
if (typeof module !== 'undefined') module.exports = Mobile;   // tests (Node)
