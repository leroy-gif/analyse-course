/* =============================================================================
   CŒUR 1/5 — Outils mathématiques et modèles physiologiques
   -----------------------------------------------------------------------------
   Aucune dépendance, aucun accès à la page : utilisable dans le navigateur et
   dans Node (tests). Tous les modules du cœur s'accrochent à l'objet global Core.
   ============================================================================= */
'use strict';
var Core = (typeof globalThis !== 'undefined' ? globalThis : window).Core || {};
(typeof globalThis !== 'undefined' ? globalThis : window).Core = Core;

(function (C) {
  C.DAY = 86400000;
  C.FIT_EPOCH = 631065600; // 31/12/1989 00:00 UTC, en secondes Unix

  /* Distances des « meilleurs passages » cherchés dans chaque sortie */
  C.EFFORT_DISTS = [
    { d: 400, l: '400 m' }, { d: 1000, l: '1 km' }, { d: 1609.34, l: '1 mile' }, { d: 2000, l: '2 km' },
    { d: 3000, l: '3 km' }, { d: 5000, l: '5 km' }, { d: 10000, l: '10 km' },
    { d: 15000, l: '15 km' }, { d: 21097.5, l: 'Semi-marathon' }, { d: 42195, l: 'Marathon' },
  ];
  C.PRED_DISTS = [
    { d: 5000, l: '5 km' }, { d: 10000, l: '10 km' },
    { d: 21097.5, l: 'Semi-marathon' }, { d: 42195, l: 'Marathon' },
  ];

  /* ------------------------------------------------------------ statistiques */
  C.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  C.sum = arr => { let s = 0; for (const x of arr) s += x; return s; };
  C.mean = arr => arr.length ? C.sum(arr) / arr.length : null;
  C.median = arr => {
    const s = arr.filter(Number.isFinite).sort((x, y) => x - y);
    if (!s.length) return null;
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  C.sd = arr => {
    if (arr.length < 2) return 0;
    const m = C.mean(arr);
    return Math.sqrt(arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1));
  };
  /* Régression linéaire y = a + b·x ; sd = écart-type des résidus */
  C.linReg = (xs, ys) => {
    const n = xs.length; if (n < 2) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i]; }
    const den = n * sxx - sx * sx; if (!den) return null;
    const b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
    let ss = 0; for (let i = 0; i < n; i++) ss += (ys[i] - a - b * xs[i]) ** 2;
    return { a, b, n, sd: n > 2 ? Math.sqrt(ss / (n - 2)) : 0 };
  };
  /* Fonction de répartition de la loi normale (Abramowitz-Stegun) */
  C.normCdf = z => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const p = t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    const c = 1 - Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) * p;
    return z >= 0 ? c : 1 - c;
  };
  C.haversine = (la1, lo1, la2, lo2) => {
    const R = 6371008.8, r = Math.PI / 180;
    const dla = (la2 - la1) * r, dlo = (lo2 - lo1) * r;
    const h = Math.sin(dla / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };

  /* ------------------------------------------------------------- calendrier */
  C.dayKey = ms => { const x = new Date(ms); x.setHours(0, 0, 0, 0); return x.getTime(); };
  C.nextDay = k => C.dayKey(k + C.DAY * 1.5); // robuste aux changements d'heure
  C.startOfWeek = ms => { const x = new Date(C.dayKey(ms)); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x.getTime(); };
  C.isoDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  /* -------------------------------------- modèle de Daniels-Gilbert (VDOT) */
  C.vo2Cost = v => -4.60 + 0.182258 * v + 0.000104 * v * v;                      // v en m/min → ml/kg/min
  C.pctMax = tmin => 0.8 + 0.1894393 * Math.exp(-0.012778 * tmin) + 0.2989558 * Math.exp(-0.1932605 * tmin);
  C.vdotFrom = (distM, sec) => { const tm = sec / 60; return C.vo2Cost(distM / tm) / C.pctMax(tm); };
  C.timeForVdot = (distM, vdot) => {                                              // durée (s) prédite
    let lo = 30, hi = 12 * 3600;
    for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (C.vdotFrom(distM, mid) > vdot) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  C.speedForVO2 = vo2 => {                                                         // m/s pour un coût en O2
    const a = 0.000104, b = 0.182258, c = -(4.60 + vo2);
    return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) / 60;
  };
  C.riegel = (t1, d1, d2, k = 1.06) => t1 * Math.pow(d2 / d1, k);

  /* ------------------------------------------- coût de la pente (Minetti 2002)
     Coût énergétique de la course selon la pente i (fraction, 0.05 = 5 %).
     Facteur > 1 en montée : à effort égal on va moins vite. Sert à l'« allure
     ajustée à la pente » (équivalent plat) et aux prédictions sur parcours. */
  C.minettiCost = i => { i = C.clamp(i, -0.45, 0.45); return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6; };
  /* En descente, le modèle de laboratoire promet un gain irréaliste en course
     (on freine, on ne peut pas aller deux fois plus vite) :
       • gain plafonné à 20 % (atteint vers −4 %) ;
       • au-delà de −10 %, on freine de plus en plus : le gain diminue et
         disparaît vers −25 % ; plus raide, la descente coûte plus que le plat. */
  C.gradeFactor = i => {
    if (i >= -0.10) return Math.max(0.8, C.minettiCost(i) / 3.6);
    return Math.min(1.3, 0.8 + (Math.min(-i, 0.45) - 0.10) / 0.15 * 0.2);
  };
})(Core);
if (typeof module !== 'undefined') module.exports = Core;
