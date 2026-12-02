/* =============================================================================
   INTERFACE 6 — Garmin Connect, santé et météo (appli de bureau uniquement)
   -----------------------------------------------------------------------------
   1. connexion (mot de passe + code de vérification éventuel)
   2. synchro des activités (fichiers originaux .fit)
   3. synchro santé : FC au repos, VFC, sommeil (stockée dans ac-sante)
   4. météo des sorties (option, Open-Meteo)
   ============================================================================= */
'use strict';
const G = { api: null, status: null, busy: false };
const isApp = () => !!G.api;

/* ------------------------------------------------------------ 1. connexion */
function loginForm(err) {
  modal(`<h2>Connexion à Garmin Connect</h2>
    <p class="small muted">Tes identifiants sont envoyés uniquement à Garmin. Le mot de passe n’est pas enregistré : l’appli garde seulement un jeton de connexion sur ce PC (supprimé si tu te déconnectes).</p>
    ${err ? `<p class="bad small">${esc(err)}</p>` : ''}
    <label>E-mail Garmin<input id="gmE" type="email" autocomplete="username"></label>
    <label style="margin-top:10px">Mot de passe<input id="gmP" type="password" autocomplete="current-password" onkeydown="if(event.key==='Enter')garminLogin()"></label>
    <p class="small muted">Connexion non officielle (Garmin n’ouvre pas son API aux particuliers) : elle peut cesser de fonctionner si Garmin change son système.</p>
    <div class="flex end"><button onclick="closeModal()">Annuler</button><button class="primary" id="gmBtn" onclick="garminLogin()">Se connecter</button></div>`);
}
async function garminLogin() {
  const e = $('#gmE').value.trim(), p = $('#gmP').value;
  if (!e || !p) return;
  $('#gmBtn').disabled = true; $('#gmBtn').textContent = 'Connexion…';
  const r = await G.api.garmin_login(e, p);
  if (r.error) return loginForm(r.error);
  if (r.mfa) return modal(`<h2>Code de vérification</h2><p>Garmin t’a envoyé un code (e-mail ou appli d’authentification).</p>
      <label>Code<input id="gmC" inputmode="numeric" autocomplete="one-time-code" onkeydown="if(event.key==='Enter')garminMfa()"></label>
      <div class="flex end"><button onclick="closeModal()">Annuler</button><button class="primary" id="gmBtn" onclick="garminMfa()">Valider</button></div>`);
  G.status = r; garminConnected();
}
async function garminMfa() {
  const c = $('#gmC').value.trim(); if (!c) return;
  $('#gmBtn').disabled = true;
  const r = await G.api.garmin_mfa(c);
  if (r.error) return loginForm(r.error);
  G.status = r; garminConnected();
}
function garminConnected() {
  updateGarminBtn();
  modal(`<h2>Connecté à Garmin ✓</h2><p>${G.status.name ? `Compte : <b>${esc(G.status.name)}</b>. ` : ''}Quelle période récupérer ?</p>
    <label>Depuis<select id="gmS">
      <option value="90">3 derniers mois</option><option value="180">6 derniers mois</option>
      <option value="365" selected>1 an</option><option value="730">2 ans</option><option value="all">Tout l’historique</option></select></label>
    <label class="check"><input type="checkbox" id="gmAll" ${P.garminAll ? 'checked' : ''}> Récupérer aussi les autres sports (vélo, marche…)</label>
    <p class="small muted">Ensuite, l’appli récupère automatiquement les nouvelles sorties et les données de santé (FC au repos, VFC, sommeil) à chaque ouverture.</p>
    <div class="flex end"><button onclick="closeModal()">Plus tard</button><button class="primary" onclick="garminFirstSync()">Récupérer</button></div>`);
}
function garminFirstSync() {
  const v = $('#gmS').value; P.garminAll = $('#gmAll').checked; saveP();
  closeModal(); garminSync(v === 'all' ? '2000-01-01' : isoDate(Date.now() - (+v) * C.DAY));
}
async function garminLogout() {
  if (!confirm('Se déconnecter de Garmin ? Les sorties déjà récupérées restent dans l’appli.')) return;
  G.status = await G.api.garmin_logout(); updateGarminBtn(); route();
}
function garminButton() {
  if (G.busy) return;
  if (G.status && G.status.connected) return garminSync();
  loginForm(G.status && G.status.error);
}
function updateGarminBtn() {
  const b = $('#btnGarmin'); if (!b) return;
  b.hidden = !isApp();
  b.textContent = G.busy ? 'Garmin : synchro…' : (G.status && G.status.connected) ? '⟳ Synchroniser Garmin' : 'Connecter Garmin';
}

/* ------------------------------------------------------- 2. activités */
const b64ToBuf = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };
async function garminSync(since, auto = false) {
  if (G.busy) return; G.busy = true; updateGarminBtn();
  try {
    if (!since) {
      const last = acts.filter(a => a.garminId).reduce((m, a) => Math.max(m, a.start), 0) || acts.reduce((m, a) => Math.max(m, a.start), 0);
      since = isoDate((last || Date.now() - 365 * C.DAY) - 2 * C.DAY);
    }
    if (!auto) toast('<h3>Garmin</h3><p>Recherche des activités…</p>', 0);
    const r = await G.api.garmin_list(since, P.garminAll ? 'all' : 'running');
    if (r.error) { toast(`<h3>Garmin</h3><p class="bad">${esc(r.error)}</p>`, 0); return; }
    const skipped = new Set(Store.kv.get('ac-garmin-ignores', []));
    const todo = r.activities.filter(g => !skipped.has(g.id) && !acts.some(a => a.garminId === g.id || Math.abs(a.start - g.start) < 120000)).sort((x, y) => x.start - y.start);
    const tot = { ok: 0, err: [] }, downloaded = new Set(); let batch = [];
    const flush = async () => { if (!batch.length) return; const rep = await importFiles(batch, { quiet: true }); tot.ok += rep.ok.length + rep.other.length; tot.err.push(...rep.err); batch = []; };
    for (let i = 0; i < todo.length; i++) {
      const g = todo[i];
      toast(`<h3>Garmin : récupération</h3><p>${i + 1} / ${todo.length} — ${esc(g.name)} (${fDate(g.start)})</p>`, 0);
      const d = await G.api.garmin_download(g.id);
      if (d.error) { tot.err.push(`${g.name} : ${d.error}`); if (/Internet|temporairement|connecté/.test(d.error)) break; continue; }
      downloaded.add(g.id);
      batch.push({ name: `garmin_${g.id}.zip`, buf: b64ToBuf(d.data), meta: { name: g.name, garminId: g.id, race: g.race, sum: g.sum } });
      if (batch.length >= 10) await flush();
    }
    await flush();
    // activités téléchargées mais sans données exploitables (muscu…) : ne plus les redemander
    for (const g of todo) if (downloaded.has(g.id) && !acts.some(a => a.garminId === g.id)) skipped.add(g.id);
    Store.kv.set('ac-garmin-ignores', [...skipped]);
    await garminBackfillSummaries();
    const health = await healthSync();
    if (todo.length || !auto) toast(`<h3>Garmin : terminé</h3><p>${todo.length ? `<b>${tot.ok}</b> nouvelle(s) activité(s) récupérée(s).` : 'Aucune nouvelle activité.'}${health ? ` Santé : ${health} jour(s) mis à jour.` : ''}</p>
      ${tot.err.length ? `<p class="small">${tot.err.length} non importée(s) (ex. activités sans GPS ni distance) :</p><ul class="small">${tot.err.slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, tot.err.length ? 0 : 6000);
  } catch (e) { toast(`<h3>Garmin</h3><p class="bad">${esc(e.message || e)}</p>`, 0); }
  finally { G.busy = false; updateGarminBtn(); }
}

/* Résumés Garmin Connect des sorties déjà récupérées avant le « contrôle des chiffres »
   (une seule requête : la liste des activités depuis la plus ancienne sans résumé) */
async function garminBackfillSummaries() {
  const missing = acts.filter(a => a.garminId && !a.garmin);
  if (!missing.length) return 0;
  const since = isoDate(Math.min(...missing.map(a => a.start)) - C.DAY);
  const r = await G.api.garmin_list(since, 'all');
  if (!r || r.error || !r.activities) return 0;
  const byId = new Map(r.activities.map(g => [g.id, g.sum]));
  let n = 0;
  for (const a of missing) { const s = byId.get(a.garminId); if (s) { a.garmin = s; await saveAct(a); n++; } }
  return n;
}

/* ------------------------------------------------------- 3. santé */
async function healthSync() {
  const known = Object.keys(HEALTH).sort();
  const start = known.length ? known[Math.max(0, known.length - 3)] : isoDate(Date.now() - 60 * C.DAY); // 3 derniers jours revus
  const r = await G.api.garmin_health(start, isoDate(Date.now()));
  if (!r || r.error || !r.days) return 0;
  for (const d of r.days) HEALTH[d.date] = { ...(HEALTH[d.date] || {}), ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)) };
  Store.kv.set('ac-sante', HEALTH);
  recompute(); route();
  return r.days.length;
}

/* ------------------------------------------------------- 4. météo (option) */
async function fetchWeather(list) {
  if (!isApp() || !P.weather) return;
  const todo = (list || runs).filter(a => a.isRun && !a.weather && a.lat.length && Date.now() - a.start > 6 * C.DAY).slice(0, 200);
  let n = 0;
  for (const a of todo) {
    let i = 0; while (i < a.lat.length && Number.isNaN(a.lat[i])) i++;
    if (i >= a.lat.length) continue;
    const w = await G.api.weather(a.lat[i], a.lon[i], a.start, a.m.elapsed);
    if (w && !w.error) { a.weather = w; await saveAct(a); n++; }
  }
  if (n) { recompute(); route(); }
  return n;
}

/* Démarrage : la page reçoit l'API Python */
window.addEventListener('pywebviewready', async () => {
  if (G.api) return;
  G.api = window.pywebview.api; updateGarminBtn();
  // fonds de carte via le cache local (tuiles.py) : zones déjà vues disponibles hors ligne
  try { Maps.setTileBase(await G.api.tiles_base()); } catch (e) { console.warn(e); }
  route();
  // résultats de course/test déposés en dehors de l'appli (voir analyse_course.py)
  try {
    const pend = await G.api.pending_results();
    const fresh = (pend || []).filter(r => !(P.results || []).some(x => x.date === r.date && x.d === r.d && x.t === r.t));
    if (fresh.length) {
      P.results = [...(P.results || []), ...fresh]; saveP(); recompute(); route();
      toast(`<h3>Résultat ajouté</h3><p>${fresh.map(r => `${esc(r.label || 'Résultat')} : ${r.d} m en ${fDur(r.t)} (${fDate(r.date)})`).join('<br>')}<br>Prédictions recalculées.</p>`, 8000);
    }
  } catch (e) { console.warn(e); }
  try {
    G.status = await G.api.garmin_status(); updateGarminBtn(); route();
    if (G.status.connected && (P.garminAuto !== false || FOND)) await garminSync(null, true);
    if (P.weather) await fetchWeather();
  } finally { G.startupDone = true; }     // (attendu par le passage en arrière-plan, js/ui/fond.js)
});
