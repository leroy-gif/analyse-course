/* =============================================================================
   VUE — Parcours : traceur sur la carte, boucles proposées, mes parcours
   (logique : js/ui/parcours.js)
   ============================================================================= */
'use strict';
function viewParcours() {
  const S = Parcours.S, app = isApp(), garmin = app && G.status && G.status.connected, pts = Parcours.points(), len = Parcours.length(pts);
  const routes = Routes.all();
  // chemins OSM déjà gardés pour la zone : chargés une fois à l'ouverture (sans téléchargement)
  if (app && !S.osmTried) setTimeout(() => Parcours.loadOsm(false), 0);
  const loops = S.loops.length ? `<div class="loops">${S.loops.map((L, i) => `<button class="loop" onclick="Parcours.pickLoop(${i})">
      <span class="swb" style="background:${Parcours.LOOP_COL[i]}"></span><b>${fNum(L.len / 1000, 1)} km</b>
      <span class="muted small">${Math.round(L.known * 100)} % déjà couru${L.overlap > 0.05 ? ` · ${Math.round(L.overlap * 100)} % aller-retour` : ''}</span><span class="right small">Choisir ›</span></button>`).join('')}</div>` : '';
  const osm = S.osmInfo;
  return `<div class="flex"><h1>Parcours</h1><span class="right"></span>${S.busy ? `<span class="muted small"><span class="spinner sm"></span> ${esc(S.busy)}</span>` : ''}</div>
  <p class="sub">Clique sur la carte pour tracer ton parcours : il suit les chemins que tu as déjà courus${osm && osm.ways ? ' et ceux d’OpenStreetMap' : ''}. Ou demande une boucle de la distance voulue.</p>
  <div class="parcours">
    <div class="card tight">${Parcours.mapHtml()}</div>
    <div>
      <div class="card"><h2>Tracer</h2>
        <p class="big-km"><b>${fNum(len / 1000, 2)}</b> km <span class="muted small">${S.wp.length ? `${S.wp.length} point(s)` : 'clique sur la carte pour commencer (D = départ)'}</span></p>
        <label class="check"><input type="checkbox" ${S.follow ? 'checked' : ''} onchange="Parcours.setFollow(this.checked)"> Suivre les chemins (sinon : ligne droite)</label>
        <p class="flex"><button onclick="Parcours.undo()" ${S.wp.length ? '' : 'disabled'}>↶ Annuler</button><button onclick="Parcours.closeLoop()" ${S.wp.length > 1 ? '' : 'disabled'}>⟲ Revenir au départ</button><button class="link" onclick="Parcours.clear()" ${S.wp.length ? '' : 'disabled'}>Effacer</button></p>
        ${pts.length > 1 ? `<div class="form"><label>Nom<input id="prName" placeholder="ex. Boucle des crêtes"></label></div>
        <p class="flex">${app ? `<button class="primary" onclick="Parcours.save()" ${S.busy ? 'disabled' : ''}>Enregistrer</button>` : ''}<button onclick="Parcours.exportGpx()">Exporter en GPX</button></p>
        <p class="muted small">Enregistré, il apparaît dans <a href="#/predictions">Prédictions</a> (temps prévu avec le relief, allure à chaque km). ${app ? 'Ensuite, envoie-le à ta montre depuis « Mes parcours » (Garmin ou USB).' : 'Le GPX s’importe dans Garmin Connect (Entraînement → Parcours) pour le suivre sur la montre.'}</p>` : ''}</div>
      <div class="card"><h2>Boucle proposée</h2>
        <div class="flex"><label style="margin:0">Distance <input id="prKm" class="ed-n" value="${fNum(S.target, 0)}"> km</label><button class="primary" onclick="Parcours.proposeLoops()" ${S.busy ? 'disabled' : ''}>Proposer 3 boucles</button></div>
        <p class="muted small">Départ : ${S.wp.length ? 'le point D' : 'ton départ habituel (ou clique sur la carte pour en choisir un)'}. Les boucles évitent de repasser par les mêmes rues et préfèrent les chemins que tu connais.</p>
        ${loops}</div>
      ${app ? `<div class="card"><h2>Chemins OpenStreetMap</h2>
        <p class="small">${osm && osm.error ? `<span class="bad">${esc(osm.error)}</span>` : osm ? `${osm.ways} chemins gardés pour cette zone${osm.missing ? ` (${osm.missing} case(s) de la zone pas encore téléchargée(s))` : ''}.` : 'Seulement tes propres tracés pour l’instant.'} Pour tracer ailleurs que là où tu as déjà couru, télécharge les rues et sentiers de la zone affichée (une fois, gardés sur le PC).</p>
        <p><button onclick="Parcours.loadOsm(true)" ${S.busy ? 'disabled' : ''}>Télécharger les chemins de la zone affichée</button></p>
        <p class="muted small note">Seule la zone affichée (un rectangle de carte) est envoyée aux serveurs OpenStreetMap, comme pour les fonds de carte — jamais tes sorties. Relief : tuiles ouvertes (Mapzen / AWS).</p></div>` : ''}
    </div>
  </div>
  <div class="card"><h2>Mes parcours</h2>
    ${routes.length ? `<table class="small"><tr><th>Nom</th><th class="r">Distance</th><th class="r">D+</th><th></th></tr>
      ${routes.map(x => { const r = Routes.unpack(x); let up = 0; for (let i = 1; i < r.pts.length; i++) up += Math.max(0, r.pts[i].ele - r.pts[i - 1].ele);
        return `<tr><td>${esc(x.name)}</td><td class="r">${fKm(x.total, 1)} km</td><td class="r">${x.hasEle ? Math.round(up) + ' m' : '–'}</td>
          <td class="r nowrap"><button class="link" onclick="Parcours.load('${x.id}')">Afficher</button>
          <button class="link" onclick="sessionStorage.setItem('ac-route','${x.id}');location.hash='#/predictions'">Prédire</button>
          <button class="link" onclick="Parcours.exportGpx('${x.id}')">GPX</button>
          ${app ? `${garmin ? `<button class="link" onclick="Parcours.sendGarmin('${x.id}')" title="${x.garmin ? 'Déjà dans tes parcours Garmin Connect (renvoyer)' : 'Ajouter à tes parcours Garmin Connect : la montre le reçoit à sa synchro'}">${Icons.i('watch')} Garmin${x.garmin ? ' ✓' : ''}</button>` : ''}
          <button class="link" onclick="Parcours.sendUsb('${x.id}')" title="Montre branchée en USB : copie dans GARMIN\\NewFiles">USB</button>
          <button class="link" onclick="delRoute('${x.id}')" title="Supprimer">${Icons.i('trash')}</button>` : ''}</td></tr>`; }).join('')}</table>
      ${app ? `<p class="muted small note">Vers la montre : « Garmin » ajoute le parcours à tes parcours Garmin Connect, en favori, et ta montre le reçoit à sa prochaine synchronisation. « USB » le copie sur la montre branchée, qui l’importe au débranchement. Sur la montre : Courir → Navigation → Parcours (guidage et profil d’altitude).</p>` : ''}`
      : `<div class="empty" style="padding:18px"><div class="empty-ic">${Icons.kind('longue')}</div><b>Aucun parcours enregistré</b><p class="muted">Trace-en un sur la carte ci-dessus, ou importe le GPX d’une course dans Prédictions.</p></div>`}</div>`;
}
