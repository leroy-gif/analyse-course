/* =============================================================================
   INTERFACE — Icônes dessinées (SVG), à la place des emojis
   -----------------------------------------------------------------------------
   Même rendu partout (Windows, iPhone), couleur héritée du texte (currentColor).
     Icons.kind(clé)   type de séance : footing, longue, seuil, fractionne, course,
                       acceleration ; « autre » = autre sport
     Icons.medal(rang) médaille 1 / 2 / 3 (or, argent, bronze)
     Icons.shoe()      chaussure
   ============================================================================= */
'use strict';
const Icons = (() => {
  const svg = (inner, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  const KIND = {
    // coureur
    footing: '<circle cx="14.5" cy="4.2" r="1.9"/><path d="M9.5 21l2.4-5.4 2.9 2.4V22"/><path d="M7 11.5l3.2-3.3 3.6 1.2 2.1 3h3.1"/><path d="M13.8 9.4l-1.9 6.2 3.2 2.1"/>',
    // route qui serpente jusqu'à l'horizon
    longue: '<path d="M12 3c-3 4 6 5 2 9s-9 4-6 9"/><circle cx="12" cy="3" r="1"/><path d="M4 21h4M16 21h4"/>',
    // compteur (seuil, tempo)
    seuil: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4.5-5"/><circle cx="12" cy="16" r="1.4"/><path d="M6.5 11.5l1 .6M12 8v1.2M17.5 11.5l-1 .6"/>',
    // blocs répétés (fractionné)
    fractionne: '<path d="M3 18V12h3v6M9 18V7h3v11M15 18V10h3v8"/><path d="M2 21h20"/>',
    // drapeau d'arrivée (course / test)
    course: '<path d="M6 21V4"/><path d="M6 4h12l-2.5 4L18 12H6"/><path d="M10 4v8M14 4v8"/>',
    // éclair (accélérations)
    acceleration: '<path d="M13 2L5 13h6l-1 9 8-11h-6z"/>',
    autre: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>',
  };
  const MEDAL_COL = { 1: ['#e3a008', '#b7791f'], 2: ['#a9b1bb', '#7b8590'], 3: ['#cd8445', '#9c5c25'] };
  return {
    kind: k => svg(KIND[k] || KIND.footing),
    other: () => svg(KIND.autre),
    // ruban + médaille ; couleurs fixes (styles « inline » : prioritaires sur le CSS des SVG)
    medal: rank => {
      const [c, d] = MEDAL_COL[rank] || MEDAL_COL[3];
      return `<svg class="ic medal-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2.5l3 6.5M16 2.5l-3 6.5" style="stroke:var(--s1);stroke-width:2.6;fill:none"/>
        <circle cx="12" cy="15" r="6.6" style="fill:${c};stroke:${d};stroke-width:1.2"/><text x="12" y="18.3" text-anchor="middle" style="fill:#fff;font-size:9px;font-weight:700">${rank}</text></svg>`;
    },
    shoe: () => svg('<path d="M3 15.5c0-2 .5-5 1.5-7.5l3 1.2c1 .4 2 .2 2.8-.5L12 7l2 3.5c.6 1 1.6 1.6 2.8 1.8l3 .5c1 .2 1.7 1 1.7 2v1.7c0 .8-.7 1.5-1.5 1.5H4.5c-.8 0-1.5-.7-1.5-1.5z"/><path d="M3 15.5h18.5M9 10.5l1 1.5M11.5 9.5l1 1.5"/>'),
  };
})();
