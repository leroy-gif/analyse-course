/* =============================================================================
   INTERFACE 7 — Navigation et démarrage
   ============================================================================= */
'use strict';
/* Icônes du menu (traits SVG 24×24) */
const ICON = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  bars: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  plan: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 4V2.5h6V4"/><path d="M8 11l2 2 4-4M8 17h8"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6"/>',
};
/* Toutes les pages : [adresse, titre, vue, icône] (l'appli iPhone s'en sert aussi, mobile/mobile.js) */
const ROUTES = [
  ['#/', 'Accueil', () => viewDashboard(), 'home'],
  ['#/calendrier', 'Calendrier', () => viewCalendar(), 'cal'],
  ['#/plan', 'Plan', () => viewPlan(), 'plan'],
  ['#/progression', 'Forme et progrès', () => viewProgress(), 'trend'],
  ['#/sorties', 'Sorties', () => viewList(), 'list'],
  ['#/parcours', 'Parcours', () => viewParcours(), 'route'],
  ['#/segments', 'Segments', () => viewSegments(), 'flag'],
  ['#/chaleur', 'Carte de chaleur', () => viewHeat(), 'map'],
  ['#/toi', 'Mon profil', () => viewYou(), 'user'],
  ['#/stats', 'Statistiques', () => viewStats(), 'bars'],
  ['#/predictions', 'Prédictions', () => viewPredict(), 'target'],
  ['#/profil', 'Profil et réglages', () => viewProfile(), 'gear'],
  ['#/coach', 'Coach IA', () => viewCoach(), 'chat'],
];
/* Menu du PC : 6 groupes (comme Strava), chaque groupe = des sous-onglets en haut de la page */
const GROUPS = [
  ['Accueil', 'home', ['#/']],
  ['Entraînement', 'cal', ['#/calendrier', '#/plan', '#/progression']],
  ['Sorties', 'list', ['#/sorties']],
  ['Cartes', 'route', ['#/parcours', '#/segments', '#/chaleur']],
  ['Toi', 'user', ['#/toi', '#/stats', '#/predictions', '#/profil']],
  ['Coach', 'chat', ['#/coach']],
];
const pageKey = h => h.startsWith('#/sortie/') ? '#/sorties' : ROUTES.some(r => r[0] === h) ? h : '#/';
const groupOf = h => GROUPS.find(g => g[2].includes(pageKey(h))) || GROUPS[0];
/* Sous-onglets du groupe de la page (PC seulement : l'iPhone a sa barre d'onglets) */
function subnav(h) {
  const g = groupOf(h), key = pageKey(h);
  if (g[2].length < 2 || typeof Mobile !== 'undefined') return '';
  return `<nav class="subnav">${g[2].map(r => `<a href="${r}" class="${r === key ? 'on' : ''}">${ROUTES.find(x => x[0] === r)[1]}</a>`).join('')}</nav>`;
}
/* Chiffres qui montent jusqu'à leur valeur à l'ouverture d'une page (nombres simples seulement :
   « 1 234 », « 24,04 » — jamais les durées ni les allures) */
const COUNT_SEL = '.bs b, .you-tiles b, .tile .v, .week-stats b, .th-stats b';
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of [...root.querySelectorAll(COUNT_SEL)].slice(0, 60)) {
    const txt = el.textContent.trim(), m = /^(\d{1,3}(?:[\s  ]\d{3})+|\d+)(?:,(\d+))?$/.exec(txt);
    if (!m) continue;
    const dec = m[2] ? m[2].length : 0, target = parseFloat(m[1].replace(/\D/g, '') + (dec ? '.' + m[2] : ''));
    if (!(target > 0)) continue;
    const grouped = /\D/.test(m[1]), t0 = performance.now(), D = 650;
    const fmt = v => dec ? v.toFixed(dec).replace('.', ',') : grouped ? Math.round(v).toLocaleString('fr-FR') : String(Math.round(v));
    const step = now => {
      if (!el.isConnected) return;
      const k = Math.min(1, (now - t0) / D);
      el.textContent = k < 1 ? fmt(target * (1 - (1 - k) ** 3)) : txt;   // la valeur exacte d'origine à la fin
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
/* Explications discrètes (comme Strava : peu de texte à l'écran) : chaque paragraphe « note »
   d'une carte devient un petit ⓘ à côté du titre (survol / toucher). Ceux qui contiennent un lien
   ou un bouton restent visibles. */
function compactNotes(root) {
  for (const p of root.querySelectorAll('.card p.note')) {
    if (p.querySelector('a,button,input,select')) continue;
    const h = p.closest('.card').querySelector('h2'); if (!h) continue;
    const old = h.querySelector('button.info');                 // plusieurs notes dans une carte : un seul ⓘ
    if (old) old.dataset.tip += '<hr>' + p.innerHTML;
    else {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'info'; b.setAttribute('aria-label', 'Explication'); b.textContent = 'i';
      b.dataset.tip = p.innerHTML; h.appendChild(b);
    }
    p.remove();
  }
}
let lastHash = null;
function route() {
  const h = location.hash || '#/';
  const g = groupOf(h);
  document.querySelectorAll('#nav a[data-g]').forEach(a => a.classList.toggle('on', a.dataset.g === g[0]));
  Charts.reset(); Maps.reset(); Charts.link.clear();
  $('#tip').style.display = 'none';            // info-bulle de la page précédente
  let html;
  try {
    if (h.startsWith('#/sortie/')) html = viewActivity(decodeURIComponent(h.slice(9)));
    else html = (ROUTES.find(r => r[0] === h) || ROUTES[0])[2]();
  } catch (e) { console.error(e); html = `<div class="card"><b>Erreur d’affichage :</b> ${esc(e.message)}</div>`; }
  const app = $('#app');
  app.innerHTML = (h.startsWith('#/sortie/') ? '' : subnav(h)) + html;
  app.classList.remove('appear'); void app.offsetWidth; app.classList.add('appear');   // petit fondu à chaque page
  compactNotes(app);
  Charts.bindCharts(); Maps.bind();
  if (h !== lastHash) { countUp(app); lastHash = h; }        // seulement en arrivant sur la page (pas à chaque rafraîchissement)
}
async function start() {
  // logo et pictos de la barre du haut (dessinés : js/ui/icons.js)
  $('#brandLogo').innerHTML = Icons.logo();
  document.querySelectorAll('#side [data-ic]').forEach(b => b.insertAdjacentHTML('afterbegin', Icons.i(b.dataset.ic) + ' '));
  $('#nav').innerHTML = GROUPS.map(g => `<a href="${g[2][0]}" data-g="${g[0]}" title="${g[0]}"><svg viewBox="0 0 24 24">${ICON[g[1]]}</svg><span>${g[0]}</span></a>`).join('');
  // menu « Importer ▾ » : se referme après un choix ou un clic ailleurs
  addEventListener('click', e => { for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target) || e.target.closest('button')) d.open = false; });
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
  initImport();
  try { acts = await Store.all(); } catch (e) { acts = []; toast(`<h3>Stockage indisponible</h3><p>${esc(e.message)}</p>`, 0); }
  await Photos.load();                         // vignettes des photos en mémoire (affichage immédiat)
  recompute(); route();
  // l'API Python peut être arrivée avant la fin du chargement
  if (window.pywebview && window.pywebview.api && !G.api) window.dispatchEvent(new Event('pywebviewready'));
}
// appli iPhone (mobile/mobile.js) : elle décide quand démarrer (données à déchiffrer d'abord)
if (typeof Mobile !== 'undefined') Mobile.boot(start); else start();
