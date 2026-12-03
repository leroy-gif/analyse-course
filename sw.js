/* Appli iPhone : fonctionnement hors connexion.
   • code de l'appli : mis en cache à l'installation (liste et version écrites par outils/construire_mobile.py) ;
   • fonds de carte (Esri) : gardés au fur et à mesure (2 000 tuiles au plus).
   Les données (déchiffrées) ne passent jamais par ici : elles sont dans le stockage de l'appli. */
const VERSION = "d53c8ebecd";
const FILES = [
 "./",
 "css/app.css",
 "garmin-scriptable.js",
 "icons/icon-180.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "index.html",
 "js/ai/chat.js",
 "js/ai/coach.js",
 "js/ai/summaries.js",
 "js/core/activity.js",
 "js/core/check.js",
 "js/core/edit.js",
 "js/core/history.js",
 "js/core/hrclean.js",
 "js/core/insights.js",
 "js/core/parsers.js",
 "js/core/plantools.js",
 "js/core/power.js",
 "js/core/predict.js",
 "js/core/projection.js",
 "js/core/routing.js",
 "js/core/segments.js",
 "js/core/stats.js",
 "js/core/threshold.js",
 "js/core/util.js",
 "js/core/workout.js",
 "js/ui/charts.js",
 "js/ui/fond.js",
 "js/ui/format.js",
 "js/ui/garmin.js",
 "js/ui/gear.js",
 "js/ui/icons.js",
 "js/ui/import.js",
 "js/ui/iphone.js",
 "js/ui/map.js",
 "js/ui/parcours.js",
 "js/ui/phone.js",
 "js/ui/photos.js",
 "js/ui/plan.js",
 "js/ui/plancoach.js",
 "js/ui/replay.js",
 "js/ui/report.js",
 "js/ui/router.js",
 "js/ui/state.js",
 "js/ui/store.js",
 "js/ui/stories.js",
 "js/ui/usb.js",
 "js/ui/views/activities.js",
 "js/ui/views/activity.js",
 "js/ui/views/calendar.js",
 "js/ui/views/coach.js",
 "js/ui/views/dashboard.js",
 "js/ui/views/insights.js",
 "js/ui/views/parcours.js",
 "js/ui/views/plan.js",
 "js/ui/views/predict.js",
 "js/ui/views/profile.js",
 "js/ui/views/progress.js",
 "js/ui/views/segments.js",
 "js/ui/views/stats.js",
 "js/ui/views/you.js",
 "js/ui/vpn.js",
 "js/ui/widget.js",
 "manifest.webmanifest",
 "mobile.css",
 "mobile.js"
];
const CODE = 'code-' + VERSION, TILES = 'tuiles', MAX_TILES = 2000;

self.addEventListener('install', e => {
  // cache: 'reload' : fichiers pris sur le serveur, jamais dans le cache HTTP du navigateur
  // (GitHub Pages le garde 10 min : sinon la nouvelle version pourrait contenir d'anciens fichiers)
  e.waitUntil(caches.open(CODE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CODE && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
async function trimTiles(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.endsWith('.mobileconfig')) return;        // profil d'installation : toujours depuis le réseau (Safari le télécharge)
  if (url.origin === location.origin) {
    // code : cache d'abord (version figée), réseau sinon
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
  } else if (/arcgisonline\.com$/.test(url.hostname) && url.pathname.includes('/tile/')) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') { c.put(req, res.clone()); trimTiles(c); }
      return res;
    }));
  }
});
