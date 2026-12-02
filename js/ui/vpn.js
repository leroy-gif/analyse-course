/* =============================================================================
   INTERFACE — VPN personnel WireGuard (accès hors de la maison, sans tiers)
   -----------------------------------------------------------------------------
   Assistant en 5 étapes, chacune cochée quand elle est faite :
     1. WireGuard installé sur le PC
     2. adresse publique de la box
     3. téléphone ajouté (QR code affiché UNE fois : sa clé privée n'est pas gardée)
     4. VPN activé sur le PC (accord de Windows)
     5. redirection du port sur la box (à faire soi-même)
   Logique et sécurité : backend/vpn.py.
   ============================================================================= */
'use strict';
const VpnAccess = (() => {
  let st = null, shown = null, busy = '';
  async function refresh() { st = await G.api.vpn_status(); route(); }
  async function run(label, fn) {
    if (busy) return; busy = label; route();
    try { const r = await fn(); if (r && r.error) toast(`<h3>VPN</h3><p class="bad">${esc(r.error)}</p>`, 0); if (r && !r.conf) st = r.wgInstalled !== undefined ? r : await G.api.vpn_status(); return r; }
    finally { busy = ''; route(); }
  }
  const install = () => {
    if (!confirm('Installer WireGuard (logiciel libre, wireguard.com) avec l’installateur de Windows ?\nEn continuant, tu acceptes sa licence. Windows peut demander une autorisation.')) return;
    run('Installation de WireGuard…', () => G.api.vpn_install_wireguard());
  };
  const setEndpoint = () => run('', () => G.api.vpn_set_endpoint($('#vpnEp').value, $('#vpnPort').value));
  const addPeer = async () => { const r = await run('', () => G.api.vpn_add_peer($('#vpnName').value || 'iPhone')); if (r && r.conf) { shown = r; st = await G.api.vpn_status(); route(); } };
  const removePeer = ip => { if (confirm('Retirer cet appareil ? Il ne pourra plus se connecter (pense ensuite à « Appliquer »).')) run('', () => G.api.vpn_remove_peer(ip)); };
  const apply = () => run('Activation du VPN (accepte la demande de Windows)…', () => G.api.vpn_apply());
  const disable = () => { if (confirm('Désactiver le VPN sur ce PC ?')) run('Désactivation…', () => G.api.vpn_disable()); };
  const hideQr = () => { shown = null; route(); };
  const step = (done, n, title, body) => `<div class="vstep${done ? ' done' : ''}"><div class="vnum">${done ? '✓' : n}</div><div><b>${title}</b>${body ? `<div class="small">${body}</div>` : ''}</div></div>`;

  function card(phone) {
    if (!isApp()) return '';
    if (!st) { G.api.vpn_status().then(r => { st = r; route(); }); return '<p class="muted small">VPN : vérification…</p>'; }
    const s = st, peers = s.peers || [], on = s.service === 'running';
    return `<div class="vpn"><h3>Hors de la maison, sans service tiers : VPN personnel (WireGuard)</h3>
      <p class="small">Ton téléphone se connecte directement à ce PC par un tunnel chiffré, à travers ta box. Aucun compte, aucun serveur extérieur. Sans la bonne clé, ton PC ne répond même pas.</p>
      ${busy ? `<p class="flex"><span class="spinner sm"></span> ${esc(busy)}</p>` : ''}
      ${step(s.wgInstalled, 1, 'WireGuard installé sur le PC', s.wgInstalled ? '' : `<button onclick="VpnAccess.install()">Installer WireGuard</button> <span class="muted">(ou depuis wireguard.com/install)</span>`)}
      ${step(!!s.endpoint, 2, 'Adresse publique de ta box', `<div class="form" style="margin-top:6px"><label>Adresse IP publique ou nom de la box<input id="vpnEp" value="${esc(s.endpoint)}" placeholder="ex. 81.240.12.34"></label>
          <label>Port UDP<input id="vpnPort" type="number" value="${s.port}" min="1024" max="65535"></label><button onclick="VpnAccess.setEndpoint()">${s.endpoint ? 'Modifier' : 'Enregistrer'}</button></div>
          <span class="muted">Tu la trouves dans la page d’administration de ta box (souvent « Internet », « État de la connexion » ou « Adresse IPv4 publique »). Si elle commence par 100.64 à 100.127, ton fournisseur la partage (CGNAT) : l’accès entrant est alors impossible, il faut Tailscale.</span>`)}
      ${step(peers.length > 0, 3, 'Ajouter ton téléphone', `
          ${shown ? `<div class="flex" style="align-items:flex-start;margin-top:8px"><div class="qr">${shown.qr || ''}</div><div>
              <p><b>Sur l’iPhone</b> : installe l’appli <b>WireGuard</b> (App Store, gratuite, sans compte) → « + » → « Créer à partir d’un code QR » → scanne → nomme-le « Analyse Course ».</p>
              <p class="bad small">Ce code contient la clé secrète du téléphone : il n’est affiché qu’une fois et n’est gardé nulle part. Ne le prends pas en photo.</p>
              <button class="primary" onclick="VpnAccess.hideQr()">C’est scanné, masquer</button></div></div>` : ''}
          ${peers.length ? `<table class="small" style="margin-top:6px"><tr><th>Appareil</th><th>Adresse VPN</th><th>Ajouté le</th><th></th></tr>${peers.map(p => `<tr><td>${esc(p.name)}</td><td>${p.ip}</td><td>${fShort(p.created * 1000)}</td><td><button class="link" onclick="VpnAccess.removePeer('${p.ip}')">retirer</button></td></tr>`).join('')}</table>` : ''}
          ${s.endpoint && !shown ? `<div class="flex" style="margin-top:6px"><input id="vpnName" style="width:180px" placeholder="nom (ex. iPhone)"><button onclick="VpnAccess.addPeer()">${peers.length ? 'Ajouter un autre appareil' : 'Ajouter mon téléphone'}</button></div>` : ''}`)}
      ${step(on && s.applied, 4, 'Activer le VPN sur ce PC', s.wgInstalled && peers.length ? `<div class="flex" style="margin-top:6px">
          <button class="${on && s.applied ? '' : 'primary'}" onclick="VpnAccess.apply()">${on ? (s.applied ? 'Réappliquer' : 'Appliquer les changements') : 'Activer le VPN'}</button>
          ${on ? '<button onclick="VpnAccess.disable()">Désactiver</button>' : ''}<span class="muted">Windows demande ton accord (droits administrateur) : service WireGuard + 2 règles de pare-feu.</span></div>` : '<span class="muted">après les étapes 1 à 3</span>')}
      ${step(false, 5, 'Rediriger le port sur ta box (à faire toi-même, une fois)', `Dans la page d’administration de la box : « Redirection de ports » (ou « NAT/PAT », « Port forwarding ») → protocole <b>UDP</b>, port externe <b>${s.port}</b> → vers <b>${esc(s.lanIp || 'l’adresse de ce PC')}</b>, port <b>${s.port}</b>.
          Réserve aussi cette adresse pour ce PC (« bail DHCP statique ») pour qu’elle ne change pas.`)}
      ${peers.length ? `<p class="small" style="margin-top:10px"><b>Ensuite, hors de chez toi</b> : active le tunnel dans l’appli WireGuard de l’iPhone, puis ouvre <code>${esc(phone.vpnUrl || '')}</code> et entre ton code PIN. ${phone.running ? '' : '<span class="bad">(active d’abord l’accès téléphone ci-dessus)</span>'}</p>
        <p class="muted small">Si ton adresse publique change (certains fournisseurs la changent de temps en temps), mets-la à jour à l’étape 2, puis retire et ré-ajoute le téléphone.</p>` : ''}
    </div>`;
  }
  return { card, refresh, install, setEndpoint, addPeer, removePeer, apply, disable, hideQr };
})();
