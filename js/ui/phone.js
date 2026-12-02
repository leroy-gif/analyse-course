/* =============================================================================
   INTERFACE — Accès sécurisé depuis le téléphone (lecture seule)
   -----------------------------------------------------------------------------
   Sécurité (code PIN, sessions, réseau privé seulement) : backend/telephone.py.
   Quand l'accès est activé, l'appli « photographie » ses pages principales
   (et les 40 dernières sorties) et les envoie au petit serveur Python
   (backend/telephone.py), qui les sert au téléphone. Republié après chaque
   changement (au plus toutes les 5 s). Cartes et boutons retirés : lecture seule.
   ============================================================================= */
'use strict';
const PhoneAccess = (() => {
  let status = null, timer = null, busy = false;
  /* liens internes « #/… » → pages du téléphone */
  const relink = html => {
    // cartes retirées proprement (elles ont besoin de script) avec leur cadre éventuel
    const t = document.createElement('template'); t.innerHTML = html;
    t.content.querySelectorAll('.map').forEach(m => (m.closest('.fc-map, .act-map') || m).remove());
    return t.innerHTML
      .replace(/location\.hash='#\/sortie\/([\w-]+)'/g, "location.href='sortie-$1'")
      .replace(/href="#\/sortie\/([\w-]+)"/g, 'href="sortie-$1"')
      .replace(/location\.hash='#\/[^']*'/g, '').replace(/href="#\/([a-z]+)"/g, 'href="$1"');
  };
  function snapshot() {
    const keep = location.hash;
    const views = { accueil: viewDashboard, calendrier: viewCalendar, sorties: viewList, progression: viewProgress, stats: viewStats, predictions: viewPredict, coach: viewCoachPhone };
    const pages = {};
    for (const [k, f] of Object.entries(views)) { try { Charts.reset(); Maps.reset(); pages[k] = relink(f()); } catch (e) { pages[k] = `<p>Erreur : ${esc(e.message)}</p>`; } }
    for (const a of runs.slice(0, 40)) { try { Charts.reset(); Maps.reset(); pages['sortie-' + a.id] = relink(viewActivity(a.id, { all: true })); } catch (e) { /* page ignorée */ } }
    Charts.reset(); Maps.reset();
    if (location.hash !== keep) location.hash = keep;
    return pages;
  }
  /* Coach sur téléphone : bilans enregistrés seulement */
  function viewCoachPhone() {
    const b = Object.values(Store.kv.get('ac-bilans', {})).sort((x, y) => y.date - x.date);
    return `<h1>Coach</h1>${b.length ? b.map(x => `<div class="card"><h2>${esc(x.label || '')} <span class="muted small normal">${fShort(x.date)}</span></h2><div class="ai-text">${md(x.text)}</div></div>`).join('') : '<p class="muted">Aucun bilan enregistré.</p>'}`;
  }
  async function publish() {
    if (!isApp() || !status || !status.running || busy) return;
    busy = true;
    try { await G.api.phone_publish(snapshot()); status = await G.api.phone_status(); } finally { busy = false; }
  }
  /* appelé après chaque recalcul : republication groupée */
  const schedule = () => { if (status && status.running) { clearTimeout(timer); timer = setTimeout(() => { publish(); }, 5000); } };
  async function toggle(on) {
    status = on ? await G.api.phone_start() : await G.api.phone_stop();
    if (status.error) { toast(`<h3>Téléphone</h3><p class="bad">${esc(status.error)}</p>`, 0); status = await G.api.phone_status(); }
    P.phone = !!(status && status.running); saveP();
    if (P.phone) await publish();
    route();
  }
  async function newCode() { if (!confirm('Changer l’adresse secrète ? L’ancienne (favori du téléphone) ne marchera plus et tous les appareils seront déconnectés.')) return; status = await G.api.phone_new_code(); route(); }
  async function setPin() {
    const a = $('#phPin').value.trim(), b = $('#phPin2').value.trim();
    if (a !== b) return alert('Les deux codes ne sont pas identiques.');
    const r = await G.api.phone_set_pin(a);
    if (r.error) return alert(r.error);
    status = r; toast('<h3>Code enregistré</h3><p>Les appareils déjà connectés devront entrer le nouveau code.</p>', 5000); route();
  }
  async function revoke() { if (!confirm('Déconnecter tous les appareils ? Ils devront entrer le code à nouveau.')) return; status = await G.api.phone_revoke(); route(); }
  async function refresh() { status = await G.api.phone_status(); route(); }
  async function init() { status = await G.api.phone_status(); if (P.phone && !status.running && status.hasPin) await toggle(true); }
  const when = s => s ? new Date(s * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  /* « Mozilla/5.0 (iPhone; CPU iPhone OS 18_1…) » → « iPhone » */
  const device = ua => /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'PC Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Appareil';
  const urlBlock = (title, qr, urls, note) => `<div class="flex" style="align-items:flex-start;margin-top:10px">
      ${qr ? `<div class="qr">${qr}</div>` : ''}
      <div><p><b>${title}</b></p>${urls.map(u => `<p><code>${esc(u)}</code></p>`).join('')}<p class="muted small">${note}</p></div></div>`;
  function card() {
    if (!isApp()) return '';
    const st = status || {}, ts = st.tailscale || {};
    const pinForm = `<div class="form" style="margin-top:8px">
        <label>${st.hasPin ? 'Nouveau code PIN' : 'Choisis un code PIN'} (6 à 12 chiffres)<input id="phPin" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></label>
        <label>Confirme le code<input id="phPin2" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password"></label>
        <button class="${st.hasPin ? '' : 'primary'}" onclick="PhoneAccess.setPin()">${st.hasPin ? 'Changer le code' : 'Enregistrer le code'}</button></div>`;
    return `<div class="card"><h2>Accès sécurisé depuis le téléphone</h2>
      <p class="small">Consulte tes données sur ton téléphone, en lecture seule, protégées par un code PIN. Rien n’est envoyé sur Internet : le téléphone lit directement ce PC, à la maison (Wi-Fi) ou ailleurs grâce à Tailscale.</p>
      ${!st.hasPin ? pinForm : `
      <label class="check"><input type="checkbox" ${st.running ? 'checked' : ''} onchange="PhoneAccess.toggle(this.checked)"> Activer l’accès depuis le téléphone</label>
      ${st.running ? `
        ${(st.urls || []).length ? urlBlock('À la maison (même Wi-Fi)', st.qr, st.urls, 'Scanne le code avec l’appareil photo, puis entre ton code PIN.') : ''}
        ${st.tsUrl ? urlBlock('Partout (Tailscale)', st.qrTs, [st.tsUrl], 'Fonctionne en 4G ou sur un autre Wi-Fi, si Tailscale est actif sur le téléphone avec le même compte.')
          : `<p class="small" style="margin-top:12px"><b>Hors de chez toi</b>, deux possibilités : le <b>VPN personnel</b> ci-dessous (100 % chez toi, réglage de la box nécessaire), ou <b>Tailscale</b> (service gratuit, rien à régler sur la box : installe-le sur ce PC et le téléphone avec le même compte, puis <button class="link" onclick="PhoneAccess.refresh()">actualise</button>${ts.installed ? ' — installé mais pas connecté' : ''}).</p>`}
        <p class="muted small">${st.pages ? `${st.pages} pages publiées${st.updated ? ', mises à jour le ' + new Date(st.updated * 1000).toLocaleTimeString('fr-FR') : ''}.` : 'Publication en cours…'}
          <button class="link" onclick="PhoneAccess.publish().then(route)">mettre à jour maintenant</button></p>` : ''}
      ${VpnAccess.card(st)}
      <h3>Appareils connectés</h3>
      ${(st.devices || []).length ? `<table class="small"><tr><th>Appareil</th><th>Connecté le</th><th>Vu le</th></tr>${st.devices.map(d => `<tr><td>${device(d.ua)}</td><td>${when(d.created)}</td><td>${when(d.seen)}</td></tr>`).join('')}</table>
        <p><button onclick="PhoneAccess.revoke()">Déconnecter tous les appareils</button></p>` : '<p class="muted small">Aucun appareil connecté.</p>'}
      ${(st.events || []).length ? `<details><summary class="small">Journal des accès</summary><ul class="small">${st.events.slice().reverse().map(e => `<li>${when(e.t)} — ${esc(e.txt)}</li>`).join('')}</ul></details>` : ''}
      <details><summary class="small">Changer le code PIN ou l’adresse secrète</summary>${pinForm}<p><button class="link" onclick="PhoneAccess.newCode()">changer l’adresse secrète</button></p></details>`}
      <p class="muted small note">Sécurité : appareils du réseau local et de Tailscale uniquement (le reste d’Internet est refusé), adresse secrète, code PIN haché (jamais stocké en clair), 5 essais puis blocage 15 min, session de 30 jours révocable. La première fois, Windows demande d’autoriser Python sur le réseau : accepte pour les <b>réseaux privés</b>. Le PC doit rester allumé avec l’appli ouverte.</p></div>`;
  }
  window.addEventListener('pywebviewready', async () => { for (let i = 0; i < 50 && !G.api; i++) await new Promise(r => setTimeout(r, 100)); if (G.api && !FOND) init(); });
  return { toggle, publish, schedule, newCode, setPin, revoke, refresh, card, snapshot };   // snapshot : aussi pour le carnet iPhone (iphone.js)
})();
