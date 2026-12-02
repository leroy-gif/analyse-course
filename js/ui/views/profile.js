/* =============================================================================
   VUE — Profil : FC, poids, objectifs de volume, zones, chaussures, fond de
   carte, Garmin, météo, IA, sauvegarde des données
   ============================================================================= */
'use strict';
/* Bilan du nettoyage FC sur toutes les sorties (hrclean.js) */
function hrCleanSummary() {
  if (P.hrClean === false) return 'Désactivé.';
  const fixed = runs.filter(a => a.m.hrFix), spikes = C.sum(fixed.map(a => a.m.hrFix.spikes)), lock = fixed.filter(a => a.m.hrFix.lockSec);
  return fixed.length ? `<b>${fixed.length}</b> sortie(s) corrigée(s) : ${spikes} pic(s)${lock.length ? `, accrochage à la cadence sur ${lock.length} sortie(s)` : ''}.` : 'Aucune erreur trouvée dans tes sorties.';
}
/* Cache des fonds de carte (appli de bureau) : taille affichée après le rendu */
async function showTileInfo() {
  const el = $('#tileInfo'); if (!el || !isApp()) return;
  const r = await G.api.tiles_info(); el.textContent = `${r.count} tuile(s), ${fNum(r.mb, 1)} Mo`;
}
async function clearTiles() {
  if (!confirm('Vider le cache des cartes ? Les fonds seront retéléchargés à l’affichage.')) return;
  await G.api.tiles_clear(); showTileInfo();
}
/* Contrôle des chiffres sur toutes les sorties (check.js) */
function checkSummaryCard() {
  const S = C.checkSummary(runs);
  const title = 'Contrôle des chiffres (appli ↔ montre ↔ Garmin Connect)';
  if (!S.n) return `<div class="card"><h2>${title}</h2><p class="muted small">Aucune sortie à comparer pour l’instant. À la prochaine synchronisation Garmin, l’appli récupère le résumé Garmin Connect de tes sorties (y compris celles déjà importées) ; les fichiers importés à partir de maintenant gardent aussi le résumé écrit par la montre. L’appli vérifie alors qu’elle retrouve les mêmes chiffres.</p></div>`;
  const fmtD = (k, v) => v == null ? '–' : k === 'dist' ? Math.round(v) + ' m' : k === 'time' ? Math.round(v) + ' s' : k === 'vo2' ? fNum(v, 1) : Math.round(v) + (k === 'ascent' ? ' m' : ' bpm');
  const rows = Object.entries(S.metrics).filter(([, o]) => o.n);
  return `<div class="card tight"><h2 class="pad">${title}</h2>
    <p class="pad small">${S.n} sortie(s) comparée(s) (Garmin Connect en priorité, sinon le résumé du fichier de la montre).</p>
    <table class="small"><tr><th>Mesure</th><th class="r">Sorties</th><th class="r">Écart médian</th><th class="r">Hors tolérance</th></tr>
    ${rows.map(([k, o]) => `<tr><td>${o.label}</td><td class="r">${o.n}</td><td class="r">${fmtD(k, o.medDiff)}${o.medPct != null && k !== 'vo2' ? ` <span class="muted">(${fNum(o.medPct, 1)} %)</span>` : ''}</td>
      <td class="r">${o.info ? '<span class="muted">pour info</span>' : o.bad ? `<span class="warn">${o.bad}</span>` : '<span class="ok">0 ✓</span>'}</td></tr>`).join('')}
    </table><p class="pad muted small">Le détail et l’explication de chaque écart sont dans la page de la sortie (« Contrôle des chiffres »).</p></div>`;
}
function viewProfile() {
  if (isApp()) setTimeout(showTileInfo, 0);       // après insertion de la page
  const hrRuns = runs.filter(a => a.m.hasHR).length;
  const st = AI.status;
  return `<h1>Profil</h1><p class="sub">Ces réglages rendent les zones, la charge et les estimations justes. Tout est stocké uniquement sur ce PC.</p>
  <div class="card"><div class="form">
    <label>FC maximale (bpm)<input id="pM" type="number" min="120" max="230" placeholder="${AUTO.fcmax ? 'auto : ' + AUTO.fcmax : 'ex. 190'}" value="${P.fcmax || ''}"></label>
    <label>FC au repos (bpm)<input id="pR" type="number" min="30" max="100" placeholder="${AUTO.fcrepos ? 'auto (Garmin) : ' + AUTO.fcrepos : 'ex. 55'}" value="${P.fcrepos || ''}"></label>
    <label>Sexe (formule de charge)<select id="pS"><option value="H" ${P.sexe !== 'F' ? 'selected' : ''}>Homme</option><option value="F" ${P.sexe === 'F' ? 'selected' : ''}>Femme</option></select></label>
    <label>Poids (kg, pour les W/kg)<input id="pK" type="number" step="0.1" min="30" max="200" placeholder="optionnel" value="${P.poids || ''}"></label>
    <label>VDOT de référence (optionnel)<input id="pV" type="number" step="0.5" min="20" max="85" placeholder="${AUTO.vdot ? 'auto : ' + AUTO.vdot.toFixed(1) : 'auto'}" value="${P.vdotRef || ''}"></label>
  </div>
  <h3>Objectifs de volume (km, laisser vide = aucun)</h3>
  <div class="form">
    <label>Par semaine<input id="gWk" type="number" min="1" value="${P.volGoals.week || ''}"></label>
    <label>Par mois<input id="gMo" type="number" min="1" value="${P.volGoals.month || ''}"></label>
    <label>Par an<input id="gYr" type="number" min="1" value="${P.volGoals.year || ''}"></label>
    <button class="primary" onclick="saveProfile()">Enregistrer</button>
  </div>
  <p class="muted small note">FC max utilisée : <b>${PV.fcmax}</b> bpm (${PV.src.fcmax}${PV.src.fcmax === 'estimée' ? ' : 2<sup>e</sup> plus haute valeur relevée — un test ou une course à fond donne mieux' : ''}) ·
    FC repos : <b>${PV.fcrepos}</b> bpm (${PV.src.fcrepos}${PV.src.fcrepos === 'estimée' ? ' : médiane Garmin des 30 derniers jours' : PV.src.fcrepos === 'par défaut' ? ' — mesure-la au réveil ou synchronise Garmin' : ''}).<br>
    Le VDOT de référence sert seulement à estimer la charge des sorties sans cardio ; laisse vide pour qu’il soit calculé.</p>
  <h3>Nettoyage de la fréquence cardiaque</h3>
  <label class="check"><input type="checkbox" ${P.hrClean !== false ? 'checked' : ''} onchange="P.hrClean=this.checked;saveP();recompute();route()"> Corriger les erreurs du capteur au poignet</label>
  <p class="muted small note">${hrCleanSummary()} Pics isolés remplacés par la valeur voisine ; en début de sortie, les passages où le capteur lit ta cadence au lieu de ton pouls sont ignorés. Les fichiers d’origine ne sont jamais modifiés : décocher rétablit tout.</p></div>
  <div class="card tight"><h2 class="pad">Zones cardiaques</h2>
    <div class="form pad">
      <label>Méthode<select onchange="P.zoneMode=this.value;saveP();recompute();route()">
        ${[['auto', 'Automatique (seuil détecté si fiable, sinon Karvonen)'], ['seuil', 'Seuil détecté (Friel)'], ['karvonen', 'FC de réserve (Karvonen)'], ['manuel', 'Seuil saisi à la main']]
          .map(([v, l]) => `<option value="${v}" ${(P.zoneMode || 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${(P.zoneMode || 'auto') === 'manuel' ? `<label>FC au seuil (bpm)<input type="number" min="120" max="220" value="${P.lthr || ''}" onchange="P.lthr=+this.value||null;saveP();recompute();route()"></label>` : ''}
    </div>
    <p class="pad small">Zones actuelles en <b>${zoneMethodLabel()}</b>.</p>
    <table><tr><th>Zone</th><th class="r">%</th><th class="r">bpm</th></tr>
    ${ZNAME.map((z, k) => `<tr><td><span class="swb" style="background:${ZCOL[k]}"></span>${z}</td><td class="r">${zonePct(k)}</td><td class="r">${zoneBpm(k)}</td></tr>`).join('')}
    </table>
    ${thresholdBox()}</div>
  ${shoesCard()}
  <div class="card"><h2>Apparence</h2>
    <div class="flex">${[['light', 'Clair'], ['auto', 'Comme Windows'], ['dark', 'Sombre']].map(([v, l]) => `<button class="${(P.theme || 'light') === v ? 'primary' : ''}" onclick="P.theme='${v}';saveP();applyTheme();route()">${l}</button>`).join('')}</div>
    <div class="flex" style="margin-top:10px"><span class="small muted">Couleur :</span>${[['orange', 'Orange'], ['bleu', 'Bleu']].map(([v, l]) => `<button class="${(P.accent || 'orange') === v ? 'primary' : ''}" onclick="P.accent='${v}';saveP();applyTheme();route()">${l}</button>`).join('')}</div></div>
  ${checkSummaryCard()}
  <div class="card"><h2>Fond de carte</h2>
    <div class="flex">${[['plan', 'Plan (rues)'], ['sat', 'Satellite'], ['off', 'Aucun (hors ligne)']].map(([v, l]) => `<button class="${(P.mapStyle || 'plan') === v ? 'primary' : ''}" onclick="P.mapStyle='${v}';saveP();route()">${l}</button>`).join('')}</div>
    <p class="muted small note">Le plan et la vue satellite (Esri) sont téléchargés sur Internet : ces services voient seulement quelle zone est affichée, jamais tes sorties ni tes données. Le bouton « Satellite / Plan » en haut à gauche de chaque carte change de fond. « Aucun » : tracés sur fond neutre, entièrement hors ligne.</p>
    ${isApp() ? `<p class="small flex">Cache des cartes : <span id="tileInfo" class="muted">…</span><span class="right"></span><button class="link" onclick="clearTiles()">Vider</button></p>
    <p class="muted small note">Les zones déjà affichées sont gardées sur ce PC (500 Mo au plus) : elles s’affichent ensuite sans Internet et sans nouvelle requête.</p>` : ''}</div>
  ${IPhoneBook.card()}
  ${PhoneAccess.card()}
  ${isApp() ? `<div class="card"><h2>Garmin Connect</h2>
    ${G.status && G.status.connected ? `<p>Connecté ✓ ${G.status.name ? `— <b>${esc(G.status.name)}</b>` : ''}</p>
      <label class="check"><input type="checkbox" ${P.garminAuto !== false ? 'checked' : ''} onchange="P.garminAuto=this.checked;saveP()"> Récupérer les nouvelles sorties et la santé à chaque ouverture</label>
      <label class="check"><input type="checkbox" ${P.garminAll ? 'checked' : ''} onchange="P.garminAll=this.checked;saveP()"> Inclure les autres sports</label>
      <p class="flex"><button class="primary" onclick="garminSync()">Synchroniser maintenant</button><button onclick="garminConnected()">Récupérer une période plus ancienne…</button><button onclick="garminLogout()">Se déconnecter</button></p>
      <p class="muted small note">Santé : ${Object.keys(HEALTH).length} jour(s) de données (FC au repos, VFC, sommeil).</p>`
      : `<p>Non connecté.${G.status && G.status.error ? ` <span class="bad small">${esc(G.status.error)}</span>` : ''}</p><p><button class="primary" onclick="garminButton()">Connecter mon compte Garmin</button></p>`}
  </div>
  <div class="card"><h2>Météo des sorties (optionnel)</h2>
    <label class="check"><input type="checkbox" ${P.weather ? 'checked' : ''} onchange="P.weather=this.checked;saveP();if(this.checked)fetchWeather().then(n=>toast('<h3>Météo</h3><p>'+(n||0)+' sortie(s) complétée(s).</p>',4000))"> Récupérer la température et l’humidité de chaque sortie</label>
    <p class="muted small note">Seule fonction qui utilise Internet sans compte : elle envoie une position <b>arrondie à ~1 km</b> et la date au service gratuit Open-Meteo (archive, disponible avec environ 5 jours de retard). Aucune autre donnée n’est transmise. Permet d’analyser l’effet de la chaleur (onglet Progression).</p></div>
  <div class="card"><h2>Coach IA (local)</h2>
    ${!st ? '<p class="muted">Vérification…</p>' : !st.ok ? `<p class="bad">${esc(st.error)}</p>` : `
    <div class="form"><label>Modèle Ollama<select onchange="P.aiModel=this.value;saveP()">${st.models.map(m => `<option ${m === aiModel() ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>
    <p class="muted small note">L’IA tourne sur ton PC via Ollama (comme Traducteur Manga) : aucune donnée n’est envoyée sur Internet. Un gros modèle (35B) donne de meilleurs conseils mais occupe beaucoup de mémoire : évite de lancer une analyse pendant un jeu ou une traduction.</p>`}
  </div>` : ''}
  <div class="card"><h2>Données</h2>
    <p>${acts.length} activité(s), dont ${runs.length} de course (${hrRuns} avec fréquence cardiaque).</p>
    <p class="flex"><button onclick="downloadBackup()">Sauvegarder dans un fichier</button>
      <button onclick="$('#restoreIn').click()">Restaurer une sauvegarde</button><input type="file" id="restoreIn" accept=".gz,.json" hidden onchange="restoreBackup(this.files[0]);this.value=''">
      <span class="right"></span><button onclick="clearAll()">Tout supprimer</button></p>
    <p class="muted small note">La sauvegarde contient tes sorties, ton profil, tes bilans, tes parcours et tes données de santé. « Tout supprimer » n’efface que les sorties de l’appli, pas tes fichiers d’origine.</p></div>`;
}
/* Seuil détecté automatiquement (voir js/core/threshold.js) */
function thresholdBox() {
  if (!TH) return '<p class="pad muted small">Seuil : pas encore assez de données (il faut des sorties récentes avec FC).</p>';
  return `<div class="pad"><h3>Seuil détecté automatiquement</h3>
    <div class="tiles">${tile('Allure au seuil', fPace(TH.pace) + ' /km', `tenable ~1 h · VDOT ${fNum(TH.vdot, 1)}`)}
      ${tile('FC au seuil', TH.lthr ? TH.lthr + ' bpm' : '–', TH.lthr ? `${Math.round(TH.lthr / PV.fcmax * 100)} % de ta FC max` : 'pas assez de données')}
      ${tile('Confiance', TH.confidence, `${TH.evidence.length} effort(s) au seuil · ${TH.nPts} min analysées`)}</div>
    ${TH.evidence.length ? `<p class="small">Efforts utilisés : ${TH.evidence.slice(0, 5).map(e => `<a href="#/sortie/${e.a.id}">${fShort(e.a.start)}</a> (${fDurHM(e.dur)} à ${fPace(e.pace)} /km, ${Math.round(e.hr)} bpm)`).join(' · ')}</p>` : ''}
    <p class="muted small note">Recalculé à chaque nouvelle sortie sur les 90 derniers jours. Pour une détection plus sûre : un tempo de 20 à 30 min ou une course de 10 km, cochée « Course/test ».</p></div>`;
}
function saveProfile() {
  const num = id => { const v = parseFloat($(id).value); return isFinite(v) ? v : null; };
  P.fcmax = num('#pM'); P.fcrepos = num('#pR'); P.sexe = $('#pS').value; P.vdotRef = num('#pV'); P.poids = num('#pK');
  P.volGoals = { week: num('#gWk'), month: num('#gMo'), year: num('#gYr') };
  if (P.fcmax && P.fcrepos && P.fcrepos >= P.fcmax - 20) { alert('FC repos trop proche de la FC max.'); return; }
  saveP(); recompute(); route(); toast('<h3>Profil enregistré</h3><p>Analyses recalculées.</p>', 3000);
}
async function downloadBackup() {
  await saveBlob(`analyse-course-sauvegarde-${isoDate(Date.now())}.json.gz`, await exportBackup());
}
async function restoreBackup(file) {
  if (!file) return;
  try {
    const { n } = await importBackup(await file.arrayBuffer());
    toast(`<h3>Sauvegarde restaurée</h3><p>${n} activité(s). Rechargement…</p>`, 0);
    setTimeout(() => location.reload(), 1200);
  } catch (e) { toast(`<h3>Restauration impossible</h3><p class="bad">${esc(e.message)}</p>`, 0); }
}
async function clearAll() {
  if (!confirm(`Supprimer définitivement les ${acts.length} activités de l’appli ? Tes fichiers d’origine ne sont pas touchés.`)) return;
  await Store.clear(); acts = []; recompute(); route();
}
