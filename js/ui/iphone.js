/* =============================================================================
   INTERFACE — Version iPhone : données chiffrées dans un dossier synchronisé
   -----------------------------------------------------------------------------
   Pour voir ses données de partout, même PC éteint :
   A. Données de l'APPLI iPhone (dossier mobile/) : la sauvegarde allégée de
      l'appli (exportBackup(true)), chiffrée par Python → « Analyse Course.acdata ».
   B. Carnet PDF (option) :
     1. l'appli assemble un « carnet » (sommaire, accueil, prédictions,
        progression, stats, calendrier, bilans, sorties récentes en détail) à
        partir des mêmes pages que l'accès téléphone (cartes et boutons retirés) ;
     2. Python l'imprime en PDF au format téléphone, le chiffre (AES-256, ton mot
        de passe) et le dépose dans OneDrive / iCloud Drive (backend/iphone.py) ;
     3. l'iPhone l'ouvre dans l'appli Fichiers : iOS demande le mot de passe.
   Mis à jour tout seul (au plus une fois par minute) après chaque changement.
   ============================================================================= */
'use strict';
const IPhoneBook = (() => {
  let st = null, timer = null, busy = false;
  const SECTIONS = [['accueil', 'Accueil'], ['predictions', 'Prédictions'], ['progression', 'Progression'], ['stats', 'Statistiques'], ['calendrier', 'Calendrier'], ['coach', 'Bilans du coach']];
  const N_RUNS = 25;                      // sorties détaillées dans le carnet (taille du fichier raisonnable)
  const DELAY = 60000;

  /* ------------------------------------------------------------ 1. le carnet */
  // liens des pages « téléphone » (sortie-<id>, accueil…) → ancres internes du PDF
  const toAnchors = html => html
    .replace(/href="(sortie-[\w-]+)"/g, 'href="#$1"')
    .replace(/href="([a-z]+)"/g, (m, k) => SECTIONS.some(s => s[0] === k) || k === 'sorties' ? `href="#${k}"` : m);
  function build() {
    const pages = PhoneAccess.snapshot(), recent = runs.slice(0, N_RUNS);
    const nav = '<p class="pnav"><a href="#sommaire">↑ Sommaire</a><a href="#sorties">Sorties</a><a href="#predictions">Prédictions</a></p>';
    const sec = (id, html) => `<section class="pg" id="${id}">${nav}${toAnchors(html || '')}</section>`;
    const cover = `<section class="pg" id="sommaire"><h1>Analyse Course</h1>
      <p class="sub">Carnet mis à jour le ${new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${runs.length} sorties</p>
      <div class="card"><h2>Sommaire</h2><ul>${SECTIONS.map(([k, l]) => `<li><a href="#${k}">${l}</a></li>`).join('')}<li><a href="#sorties">Sorties récentes (${recent.length})</a></li></ul></div>
      <p class="muted small">Touche un titre pour y aller. Lecture seule : les cartes et les réglages restent dans l’appli du PC.</p></section>`;
    const list = `<h1>Sorties récentes</h1><div class="card tight"><table class="small"><tr><th>Date</th><th>Sortie</th><th class="r">Km</th><th class="r">Allure</th><th class="r">FC</th></tr>
      ${recent.map(a => `<tr><td>${fShort(a.start)}</td><td><a href="#sortie-${a.id}">${esc(a.name)}</a><br><span class="muted">${esc(a.m.kind ? a.m.kind.label : '')}</span></td>
        <td class="r">${fKm(a.m.dist, 1)}</td><td class="r">${fPace(paceOf(a.m.dist, a.m.moving))}</td><td class="r">${a.m.avgHr ? Math.round(a.m.avgHr) : '–'}</td></tr>`).join('')}</table></div>`;
    const body = [cover, ...SECTIONS.map(([k]) => sec(k, pages[k])), sec('sorties', list),
      ...recent.filter(a => pages['sortie-' + a.id]).map(a => sec('sortie-' + a.id, pages['sortie-' + a.id]))];
    return { html: body.join('\n'), count: body.length };
  }

  /* ------------------------------------------------------------ 2. publication
     a) les données de l'appli iPhone (sauvegarde allégée, chiffrée par Python) ;
     b) le carnet PDF, si l'option est cochée. */
  async function publish(manual = false) {
    if (!isApp() || busy || !(st && st.configured)) return;
    busy = true; if (manual) route();
    try {
      let r = await G.api.iphone_publish_data(await blobToB64(await exportBackup(true)), runs.length);
      if (!(r && r.error) && st.pdf !== false) { const b = build(); r = await G.api.iphone_publish(b.html, b.count); }
      if (r && r.error && manual) toast(`<h3>Version iPhone</h3><p class="bad">${esc(r.error)}</p>`, 0);
      else if (manual && r && !r.busy) toast('<h3>Version iPhone mise à jour</h3><p>Les fichiers arriveront sur ton téléphone à la prochaine synchronisation d’iCloud / OneDrive.</p>', 5000);
      st = await G.api.iphone_status();
    } catch (e) { console.warn(e); if (manual) toast(`<h3>Version iPhone</h3><p class="bad">${esc(e.message)}</p>`, 0); }
    finally { busy = false; if (manual || location.hash === '#/profil') route(); }
  }
  async function setPdf(on) { st = await G.api.iphone_set_pdf(on); route(); if (on) publish(true); }
  /* appelé après chaque recalcul : une mise à jour groupée au plus une fois par minute */
  const schedule = () => { if (st && st.configured && !FOND) { clearTimeout(timer); timer = setTimeout(() => publish(false), DELAY); } };

  /* ------------------------------------------------------------ 3. réglages */
  async function chooseFolder() { const r = await G.api.iphone_choose_folder(); if (r && r.folder) { $('#ipFolder').value = r.folder; } }
  async function setup() {
    const folder = $('#ipFolder').value.trim(), a = $('#ipPwd').value, b = $('#ipPwd2').value;
    if (a !== b) return alert('Les deux mots de passe ne sont pas identiques.');
    const r = await G.api.iphone_setup(folder, a);
    if (r.error) return alert(r.error);
    st = r; route(); publish(true);
  }
  async function disable() {
    if (!confirm('Désactiver la version iPhone ? Le carnet sera supprimé du dossier synchronisé (et donc du téléphone).')) return;
    st = await G.api.iphone_disable(); route();
  }
  const when = ms => ms ? new Date(ms).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  function form(s) {
    const sug = (s.suggestions || []);
    return `<div class="form" style="margin-top:8px">
      <label>Dossier synchronisé<input id="ipFolder" value="${esc(s.folder || (sug[0] && sug[0].path) || '')}" placeholder="ex. C:\\Users\\…\\OneDrive"></label>
      <button onclick="IPhoneBook.chooseFolder()">Choisir…</button></div>
      ${sug.length ? `<p class="muted small">Trouvé sur ce PC : ${sug.map(x => `${esc(x.name)} (<code>${esc(x.path)}</code>)`).join(', ')}.</p>` : '<p class="muted small">Aucun OneDrive ni iCloud Drive trouvé : installe l’un des deux sur ce PC (et sur l’iPhone), ou choisis un autre dossier synchronisé.</p>'}
      <div class="form">
      <label>Mot de passe du carnet (10 caractères au moins)<input id="ipPwd" type="password" minlength="10" autocomplete="new-password" placeholder="ex. une phrase facile à retenir"></label>
      <label>Confirme le mot de passe<input id="ipPwd2" type="password" minlength="10" autocomplete="new-password"></label>
      <button class="primary" onclick="IPhoneBook.setup()">${s.configured ? 'Enregistrer' : 'Activer'}</button></div>`;
  }
  const mb = kb => kb != null ? fNum(kb / 1024, 1) + ' Mo' : '';
  function card() {
    if (!isApp()) return '';
    const s = st || {};
    const cloud = /icloud/i.test(s.folder || '') ? 'iCloud Drive' : /onedrive/i.test(s.folder || '') ? 'OneDrive' : 'ton dossier synchronisé';
    return `<div class="card"><h2>Version iPhone</h2>
      <p class="small">Tes données, <b>chiffrées avec ton mot de passe</b>, sont déposées dans iCloud Drive (ou OneDrive) et mises à jour toutes seules. Sur l’iPhone, l’<b>appli Analyse Course</b> les lit : courbes, cartes, sorties, prédictions — de partout, <b>même PC éteint</b>, sans rien régler sur ta box.</p>
      ${!s.configured ? form(s) : `
        <p>${s.dataExists ? `✓ Données de l’appli à jour du <b>${when(s.dataUpdated)}</b> — ${s.dataRuns || '?'} sorties, ${mb(s.dataKb)}` : busy ? 'Préparation des données…' : 'Données pas encore créées.'}</p>
        <label class="check"><input type="checkbox" ${s.pdf !== false ? 'checked' : ''} onchange="IPhoneBook.setPdf(this.checked)"> Aussi le carnet PDF (lisible dans l’appli Fichiers, sans l’appli)</label>
        ${s.pdf !== false ? `<p class="small muted">${s.exists ? `Carnet du ${when(s.updated)} — ${s.pages || '?'} pages, ${mb(s.size_kb)}` : 'Carnet pas encore créé.'}</p>` : ''}
        <p class="small muted">Dossier : <code>${esc(s.folder || '')}</code></p>
        ${s.error ? `<p class="bad small">Dernière mise à jour impossible : ${esc(s.error)}</p>` : ''}
        <p class="flex"><button class="primary" ${busy ? 'disabled' : ''} onclick="IPhoneBook.publish(true)">${busy ? 'Mise à jour…' : 'Mettre à jour maintenant'}</button><span class="right"></span><button class="link" onclick="IPhoneBook.disable()">désactiver</button></p>
        ${autoBlock()}
        ${garminBlock(s)}
        <details><summary class="small">Changer de dossier ou de mot de passe</summary>${form(s)}</details>`}
      <h3>Sur l’iPhone</h3>
      ${s.site ? `<div class="flex" style="align-items:flex-start">${s.siteQr ? `<div class="qr">${s.siteQr}</div>` : ''}<div>
        <ol class="small"><li>Scanne ce code avec l’appareil photo (ou ouvre <code>${esc(s.site)}</code> dans <b>Safari</b>).</li>
        <li>Touche <b>Partager</b> ⬆ puis <b>« Sur l’écran d’accueil »</b>, avec <b>« Ouvrir en tant qu’app web »</b> activé. Si l’icône rouvre Safari : bandeau orange <b>« Installer l’appli »</b> → installation par profil.</li>
        <li>Dans l’appli : <b>Ouvrir mes données</b> → ${cloud} → « Analyse Course.acdata », puis ton mot de passe (demandé une seule fois).</li>
        <li>Après une nouvelle sortie : bouton <b>↻</b> en haut de l’appli, puis le même fichier.</li></ol></div></div>`
        : '<p class="small muted">L’adresse de l’appli iPhone apparaîtra ici une fois l’appli mise en ligne.</p>'}
      ${s.pdf !== false ? `<p class="small">Carnet PDF : appli <b>Fichiers</b> → ${cloud} → « Analyse Course.pdf », puis le mot de passe.</p>` : ''}
      <p class="muted small note">Sécurité : fichiers chiffrés en AES-256 ; iCloud/OneDrive ne stockent que des fichiers illisibles sans ton mot de passe, et l’appli en ligne ne contient que du code (aucune donnée) : le déchiffrement se fait sur l’iPhone. Choisis un mot de passe long (une phrase), car un fichier volé pourrait être attaqué hors ligne. Sur ce PC, le mot de passe est protégé par Windows (lisible seulement depuis ta session) pour les mises à jour automatiques ; rien n’est gardé en clair.</p></div>`;
  }
  let readyResolve; const ready = new Promise(r => { readyResolve = r; });
  async function init() {
    try {
      st = await G.api.iphone_status();
      bg = await G.api.background_status();
      if (st.configured && !FOND) schedule();   // carnet rafraîchi peu après l'ouverture (nouvelles sorties Garmin…)
      if (location.hash === '#/profil') route();
    } finally { readyResolve(); }
  }
  window.addEventListener('pywebviewready', async () => { for (let i = 0; i < 50 && !G.api; i++) await new Promise(r => setTimeout(r, 100)); if (G.api) init(); });

  /* ------------------------------------------------------------ 4. mise à jour en arrière-plan (backend/fond.py)
     Tâche planifiée Windows : synchro Garmin + fichiers iPhone sans ouvrir l'appli. */
  let bg = null;
  async function setAuto(on) {
    const hours = +($('#ipHours') ? $('#ipHours').value : 2) || 2;
    bg = on ? await G.api.background_enable(hours) : await G.api.background_disable();
    if (bg && bg.error) toast(`<h3>Mise à jour automatique</h3><p class="bad">${esc(bg.error)}</p>`, 0);
    route();
  }
  function autoBlock() {
    const b = bg || {};
    const t = iso => iso ? new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
    return `<h3>Mise à jour automatique (sans ouvrir l’appli)</h3>
      <label class="check"><input type="checkbox" ${b.enabled ? 'checked' : ''} onchange="IPhoneBook.setAuto(this.checked)"> Récupérer les sorties Garmin et mettre à jour l’iPhone en arrière-plan</label>
      <div class="form"><label>Toutes les<select id="ipHours" onchange="if(${!!b.enabled})IPhoneBook.setAuto(true)">${[1, 2, 3, 4, 6].map(h => `<option value="${h}" ${(b.hours || 2) === h ? 'selected' : ''}>${h} h</option>`).join('')}</select></label></div>
      ${b.enabled ? `<p class="small muted">Dernier passage : ${t(b.last)}${b.last && b.lastResult ? ` <span class="warn">(code ${b.lastResult})</span>` : ''} · prochain : ${t(b.next)}</p>` : ''}
      <p class="muted small note">Tâche planifiée de Windows : 2 min après l’ouverture de ta session, puis à intervalle régulier, tant que le PC est allumé. Invisible (aucune fenêtre), sans IA ; si l’appli est déjà ouverte, c’est elle qui s’en charge. PC éteint ou en veille : rien ne se met à jour.</p>`;
  }
  /* ------------------------------------------------------------ 5. Garmin depuis l'iPhone
     Session Garmin À PART (pas celle du PC) : ses jetons partent, chiffrés, dans le fichier
     de données ; l'appli iPhone les passe au script Scriptable (mobile/garmin-scriptable.js). */
  function garminBlock(s) {
    return `<h3>Garmin depuis l’iPhone (sans le PC)</h3>
      ${s.garmin ? `<p class="small">✓ Activé le ${when(s.garminDate)}. Sur l’iPhone : bouton <b>montre</b> en haut de l’appli (après avoir rechargé les données avec ↻).
        ${s.scriptable ? 'Script déposé dans Scriptable via iCloud ✓' : 'Installe l’appli <b>Scriptable</b> sur l’iPhone et ouvre-la une fois : le script y sera déposé tout seul (ou bouton « Copier le script » dans l’appli iPhone).'}</p>
        <p class="flex"><button onclick="IPhoneBook.garminLogin()">Reconnecter</button><span class="right"></span><button class="link" onclick="IPhoneBook.garminOff()">désactiver</button></p>`
      : `<p class="small">L’iPhone pourra récupérer tes nouvelles sorties directement chez Garmin, même PC éteint, avec l’appli gratuite <b>Scriptable</b>.</p>
        <p><button class="primary" onclick="IPhoneBook.garminLogin()">Activer…</button></p>`}
      <p class="muted small note">Une connexion Garmin <b>séparée</b> est créée pour l’iPhone (ton mot de passe Garmin est demandé une fois, puis oublié) : celle du PC n’est pas touchée. Elle voyage chiffrée dans le fichier de données et reste ensuite dans le trousseau de l’iPhone.</p>`;
  }
  function garminLogin(err) {
    modal(`<h2>Garmin pour l’iPhone</h2>
      <p class="small muted">Crée une connexion Garmin réservée à l’iPhone. Identifiants envoyés uniquement à Garmin, mot de passe jamais enregistré. (Environ 20 secondes.)</p>
      ${err ? `<p class="bad small">${esc(err)}</p>` : ''}
      <label>E-mail Garmin<input id="ipgE" type="email" autocomplete="username"></label>
      <label style="margin-top:10px">Mot de passe<input id="ipgP" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')IPhoneBook.garminGo()"></label>
      <div class="flex end"><button onclick="closeModal()">Annuler</button><button class="primary" id="ipgBtn" onclick="IPhoneBook.garminGo()">Se connecter</button></div>`);
  }
  async function garminDone(r) {
    if (r.error) return garminLogin(r.error);
    if (r.mfa) return modal(`<h2>Code de vérification</h2><p>Garmin t’a envoyé un code (e-mail ou appli d’authentification).</p>
      <label>Code<input id="ipgC" inputmode="numeric" autocomplete="one-time-code" onkeydown="if(event.key==='Enter')IPhoneBook.garminCode()"></label>
      <div class="flex end"><button onclick="closeModal()">Annuler</button><button class="primary" id="ipgBtn" onclick="IPhoneBook.garminCode()">Valider</button></div>`);
    st = r; closeModal();
    toast('<h3>Garmin pour l’iPhone ✓</h3><p>Connexion créée. Mise à jour du fichier de l’iPhone… Ensuite, sur l’iPhone : ↻ pour recharger les données, puis le bouton montre.</p>', 8000);
    publish(false);
  }
  async function garminGo() {
    const e = $('#ipgE').value.trim(), p = $('#ipgP').value; if (!e || !p) return;
    $('#ipgBtn').disabled = true; $('#ipgBtn').textContent = 'Connexion…';
    garminDone(await G.api.iphone_garmin_login(e, p));
  }
  async function garminCode() {
    const c = $('#ipgC').value.trim(); if (!c) return;
    $('#ipgBtn').disabled = true;
    garminDone(await G.api.iphone_garmin_mfa(c));
  }
  async function garminOff() {
    if (!confirm('Retirer l’accès Garmin de l’iPhone ? Le bouton montre disparaîtra à la prochaine mise à jour des données sur l’iPhone.')) return;
    st = await G.api.iphone_garmin_off(); route(); publish(false);
  }
  return { card, publish, schedule, setup, chooseFolder, disable, build, setPdf, setAuto, garminLogin, garminGo, garminCode, garminOff, ready: () => ready, status: () => st };
})();
