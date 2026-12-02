// Analyse Course — récupération Garmin depuis l'iPhone (script pour l'appli Scriptable)
// -----------------------------------------------------------------------------------
// Lancé par l'appli Analyse Course (bouton « ⌚ Garmin ») : il va chercher tes nouvelles
// sorties chez Garmin Connect, les COPIE dans le presse-papiers, et l'appli les colle.
// Pourquoi Scriptable : une page web (l'appli) n'a pas le droit d'appeler Garmin ; une
// appli, si. Rien ne passe par un autre serveur : iPhone ⇄ Garmin uniquement.
//
// Connexion : session Garmin À PART créée sur le PC (Profil → Version iPhone → Garmin),
// reçue dans le fichier chiffré, puis gardée dans le trousseau de l'iPhone (Keychain).
// Le mot de passe Garmin n'est jamais ici.
//
// Nom du script dans Scriptable : « Analyse Course Garmin » (exactement).

const VERSION = 1;
const KC = 'analyse-course-garmin';
const API = 'https://connectapi.garmin.com';
const TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
const MAX_DL = 10;                                   // sorties téléchargées par passage
const DAY = 86400000;
const HEADERS = {                                    // identité de l'appli mobile Garmin (comme sur le PC)
  'User-Agent': 'GCM-Android-5.23',
  'X-Garmin-User-Agent': 'com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0',
  'X-Garmin-Paired-App-Version': '10861', 'X-Garmin-Client-Platform': 'Android', 'X-App-Ver': '10861',
  'X-Lang': 'en', 'X-GCExperience': 'GC5', 'Accept-Language': 'en-US,en;q=0.9',
};
const q = args.queryParameters || {};

/* ---------- 1. outils */
const b64url = s => s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4);
const fromB64 = s => Data.fromBase64String(b64url(s)).toRawString();
function jwtExp(tok) {
  try { return JSON.parse(fromB64(tok.split('.')[1])).exp * 1000; } catch (e) { return 0; }
}
function jwtClient(tok) {
  try { return JSON.parse(fromB64(tok.split('.')[1])).client_id || null; } catch (e) { return null; }
}
const ymd = ms => new Date(ms).toISOString().slice(0, 10);
const gmt = s => { const m = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)/.exec(s || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null; };
class AuthError extends Error {}

/* ---------- 2. jetons : graine venue de l'appli, puis trousseau (renouvelés ici) */
function loadState() {
  let st = null;
  try { if (Keychain.contains(KC)) st = JSON.parse(Keychain.get(KC)); } catch (e) { st = null; }
  if (q.graine) {
    const g = JSON.parse(fromB64(q.graine));
    if (!st || st.id !== g.id) st = g;               // nouvelle connexion créée sur le PC → elle remplace l'ancienne
  }
  if (!st || !st.di_token) throw new AuthError('Aucune connexion Garmin pour l’iPhone. Sur le PC : Profil → Version iPhone → « Garmin depuis l’iPhone » → Activer, puis mets à jour les données sur l’iPhone (↻).');
  return st;
}
const saveState = st => Keychain.set(KC, JSON.stringify(st));

async function refresh(st) {
  const r = new Request(TOKEN_URL);
  r.method = 'POST';
  r.headers = Object.assign({}, HEADERS, {
    Authorization: 'Basic ' + Data.fromString(st.di_client_id + ':').toBase64String(),
    Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache',
  });
  r.body = `grant_type=refresh_token&client_id=${encodeURIComponent(st.di_client_id)}&refresh_token=${encodeURIComponent(st.di_refresh_token)}`;
  let j = null;
  try { j = await r.loadJSON(); } catch (e) { j = null; }
  if (!j || !j.access_token) throw new AuthError(`Garmin a refusé de renouveler la connexion (code ${r.response && r.response.statusCode}). Sur le PC : Profil → Version iPhone → « Garmin depuis l’iPhone » → Reconnecter.`);
  st.di_token = j.access_token;
  st.di_refresh_token = j.refresh_token || st.di_refresh_token;
  st.di_client_id = jwtClient(j.access_token) || st.di_client_id;
  saveState(st);                                     // tout de suite : l'ancien jeton de renouvellement peut ne plus valoir
}

async function api(st, path, binary) {
  for (let essai = 0; essai < 2; essai++) {
    if (jwtExp(st.di_token) - Date.now() < 15 * 60000) await refresh(st);
    const r = new Request(API + path);
    r.headers = Object.assign({}, HEADERS, { Authorization: 'Bearer ' + st.di_token, Accept: binary ? '*/*' : 'application/json' });
    r.timeoutInterval = 60;
    const body = binary ? await r.load() : await r.loadString();
    const code = r.response && r.response.statusCode;
    if (code === 401 && essai === 0) { st.di_token = ''; continue; }      // jeton refusé : on renouvelle une fois
    if (code === 401) throw new AuthError('Connexion Garmin refusée. Sur le PC : Profil → Version iPhone → « Garmin depuis l’iPhone » → Reconnecter.');
    if (code === 429) throw new Error('Garmin limite les demandes : réessaie dans quelques minutes.');
    if (!code || code >= 400) throw new Error(`Garmin a répondu « ${code || 'pas de réponse'} » (${path.split('?')[0]}).`);
    return binary ? body : JSON.parse(body || 'null');
  }
}

/* ---------- 3. nouvelles sorties */
function summary(a) {
  const num = k => typeof a[k] === 'number' && a[k] > 0 ? a[k] : null;
  return { dist: num('distance'), dur: num('duration'), moving: num('movingDuration'), avgHr: num('averageHR'),
    maxHr: num('maxHR'), gain: num('elevationGain'), vo2: num('vO2MaxValue') };
}
async function run() {
  const st = loadState();
  const since = +q.depuis || Date.now() - 30 * DAY;  // départ de la dernière sortie connue de l'iPhone
  const type = q.types === 'all' ? '' : '&activityType=running';
  const list = [];
  for (let start = 0; start < 100; start += 20) {
    const page = await api(st, `/activitylist-service/activities/search/activities?startDate=${ymd(since - 2 * DAY)}&start=${start}&limit=20${type}`);
    if (!Array.isArray(page) || !page.length) break;
    list.push(...page);
    if (page.length < 20) break;
  }
  const fresh = list.map(a => ({ a, t: gmt(a.startTimeGMT) }))
    .filter(x => x.t && x.t > since + 120000)
    .sort((x, y) => x.t - y.t);
  const todo = fresh.slice(-MAX_DL), out = [], err = [];
  for (const { a, t } of todo) {
    try {
      const data = await api(st, `/download-service/files/activity/${a.activityId}`, true);
      out.push({ id: a.activityId, name: a.activityName || '', start: t, dist: a.distance || 0,
        type: (a.activityType || {}).typeKey || '', race: ((a.eventType || {}).typeKey) === 'race',
        sum: summary(a), data: data.toBase64String() });
    } catch (e) {
      if (e instanceof AuthError) throw e;
      err.push(`${a.activityName || a.activityId} : ${e.message}`);
    }
  }
  saveState(st);
  return { app: 'analyse-course-garmin', v: VERSION, date: Date.now(), activities: out, skipped: fresh.length - todo.length, err };
}

/* ---------- 4. résultat → presse-papiers → retour dans l'appli */
async function tell(title, message) {
  const al = new Alert(); al.title = title; al.message = message; al.addAction('OK'); await al.present();
}
try {
  const res = await run();
  Pasteboard.copyString('ACGARMIN1\n' + JSON.stringify(res));
  const n = res.activities.length;
  await tell(n ? `✓ ${n} sortie${n > 1 ? 's' : ''} récupérée${n > 1 ? 's' : ''}` : 'Aucune nouvelle sortie',
    (n ? 'Reviens dans l’appli Analyse Course et touche « Coller les sorties ».' : 'Rien de nouveau chez Garmin depuis ta dernière sortie. (Ta montre est-elle synchronisée avec Garmin Connect ?)')
    + (res.skipped ? `\n${res.skipped} plus ancienne(s) viendront du PC.` : '')
    + (res.err.length ? `\n\nNon récupérée(s) :\n${res.err.join('\n')}` : ''));
} catch (e) {
  Pasteboard.copyString('ACGARMIN1\n' + JSON.stringify({ app: 'analyse-course-garmin', v: VERSION, date: Date.now(), error: e.message, auth: e instanceof AuthError }));
  await tell('Garmin : échec', e.message + '\n\nReviens dans l’appli pour voir le détail.');
}
Script.complete();
