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
  plan: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 4V2.5h6V4"/><path d="M8 11l2 2 4-4M8 17h8"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8 18h6a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6"/>',
};
const ROUTES = [
  ['#/', 'Accueil', () => viewDashboard(), 'home'],
  ['#/calendrier', 'Calendrier', () => viewCalendar(), 'cal'],
  ['#/plan', 'Plan', () => viewPlan(), 'plan'],
  ['#/sorties', 'Sorties', () => viewList(), 'list'],
  ['#/progression', 'Progression', () => viewProgress(), 'trend'],
  ['#/segments', 'Segments', () => viewSegments(), 'flag'],
  ['#/stats', 'Statistiques', () => viewStats(), 'bars'],
  ['#/predictions', 'Prédictions', () => viewPredict(), 'target'],
  ['#/parcours', 'Parcours', () => viewParcours(), 'route'],
  ['#/coach', 'Coach IA', () => viewCoach(), 'chat'],
  ['#/profil', 'Profil et réglages', () => viewProfile(), 'user'],
];
function route() {
  const h = location.hash || '#/';
  const navKey = h.startsWith('#/sortie/') ? '#/sorties' : h;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === navKey));
  Charts.reset(); Maps.reset(); Charts.link.clear();
  $('#tip').style.display = 'none';            // info-bulle de la page précédente
  let html;
  try {
    if (h.startsWith('#/sortie/')) html = viewActivity(decodeURIComponent(h.slice(9)));
    else html = (ROUTES.find(r => r[0] === h) || ROUTES[0])[2]();
  } catch (e) { console.error(e); html = `<div class="card"><b>Erreur d’affichage :</b> ${esc(e.message)}</div>`; }
  $('#app').innerHTML = html;
  Charts.bindCharts(); Maps.bind();
}
async function start() {
  $('#nav').innerHTML = ROUTES.map(r => `<a href="${r[0]}" title="${r[1]}"><svg viewBox="0 0 24 24">${ICON[r[3]]}</svg><span>${r[1]}</span></a>`).join('');
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
  initImport();
  try { acts = await Store.all(); } catch (e) { acts = []; toast(`<h3>Stockage indisponible</h3><p>${esc(e.message)}</p>`, 0); }
  recompute(); route();
  // l'API Python peut être arrivée avant la fin du chargement
  if (window.pywebview && window.pywebview.api && !G.api) window.dispatchEvent(new Event('pywebviewready'));
}
// appli iPhone (mobile/mobile.js) : elle décide quand démarrer (données à déchiffrer d'abord)
if (typeof Mobile !== 'undefined') Mobile.boot(start); else start();
