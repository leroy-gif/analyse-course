/* =============================================================================
   INTERFACE — Icônes dessinées (SVG), à la place des emojis
   -----------------------------------------------------------------------------
   Même rendu partout (Windows, iPhone), couleur héritée du texte (currentColor).
     Icons.kind(clé)   type de séance : footing, longue, seuil, fractionne, course,
                       acceleration ; « autre » = autre sport
     Icons.medal(rang) médaille 1 / 2 / 3 (or, argent, bronze)
     Icons.shoe()      chaussure
     Icons.i(nom)      pictos d'interface (flag, camera, coach, flame, pencil, share, trophy,
                       mountain, target, watch, alert, stop, info, import, folder, usb, trash, download)
     Icons.trophy(e)   picto d'un trophée (le cœur de calcul fournit un emoji)
     Icons.logo()      logo de l'appli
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
  /* pictos d'interface (Icons.i('nom')) — remplacent les emojis */
  const UI = {
    flag: KIND.course,
    camera: '<path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/>',
    coach: '<path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"/><path d="M18.5 15l.8 1.8 1.7.7-1.7.8-.8 1.7-.7-1.7-1.8-.8 1.8-.7z"/>',
    flame: '<path d="M12 21c3.9 0 6.5-2.6 6.5-6.2 0-3.6-2.6-5.4-3.8-8.8-1.6 1.4-2.2 3-2.2 4.6-1.2-.9-1.9-2.4-2-3.9C8 8.6 5.5 11.3 5.5 14.8 5.5 18.4 8.1 21 12 21z"/>',
    pencil: '<path d="M4 20l4.2-1 10.3-10.3a2 2 0 0 0-3-3L5.2 16 4 20z"/><path d="M13.5 7.5l3 3"/>',
    share: '<path d="M12 15V3M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z"/>',
    mountain: '<path d="M3 19l6.5-11 4 6.5 2.5-3.5L21 19z"/><path d="M8 10.5l1.5 1.5 1.5-1"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>',
    watch: '<rect x="6.5" y="6.5" width="11" height="11" rx="3"/><path d="M9 6.5L9.6 3h4.8l.6 3.5M9 17.5l.6 3.5h4.8l.6-3.5M12 9.5V12l1.6 1.2"/>',
    alert: '<path d="M12 3.5L21.5 20h-19z"/><path d="M12 10v4.2M12 17.2v.3"/>',
    stop: '<path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z"/><path d="M12 8v5M12 16v.3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.3"/>',
    import: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5"/><path d="M5 17v2a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2"/>',
    folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
    usb: '<path d="M12 3v14M12 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 13l-4-2.5V8M12 11l4-2.5V6.5"/><rect x="6.6" y="6" width="2.8" height="2.4" rx=".4"/><circle cx="16" cy="5.5" r="1.3"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
  };
  /* emojis des trophées (calculés par js/core/stats.js) → pictos */
  const TROPHY = { '🏅': 'medal', '⛰': 'mountain', '🎯': 'target', '👟': 'shoe', '🔥': 'flame', '🏁': 'flag', '🏆': 'trophy', '⚡': 'acceleration' };
  /* logo de l'appli : courbe de progression blanche sur fond de couleur (comme l'icône iPhone) */
  const LOGO = '<svg class="logo-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 16.8l4.3-4 3.2 1.6 3.5-4.6 2.3.9 2.2-4.5" style="fill:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round"/><path d="M5 20h14" style="stroke:#fff;stroke-width:2.2;stroke-linecap:round"/></svg>';
  const MEDAL_COL ={ 1: ['#e3a008', '#b7791f'], 2: ['#a9b1bb', '#7b8590'], 3: ['#cd8445', '#9c5c25'] };
  return {
    kind: k => svg(KIND[k] || KIND.footing),
    other: () => svg(KIND.autre),
    // ruban + médaille ; couleurs fixes (styles « inline » : prioritaires sur le CSS des SVG)
    medal: rank => {
      const [c, d] = MEDAL_COL[rank] || MEDAL_COL[3];
      return `<svg class="ic medal-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2.5l3 6.5M16 2.5l-3 6.5" style="stroke:var(--s1);stroke-width:2.6;fill:none"/>
        <circle cx="12" cy="15" r="6.6" style="fill:${c};stroke:${d};stroke-width:1.2"/><text x="12" y="18.3" text-anchor="middle" style="fill:#fff;font-size:9px;font-weight:700">${rank}</text></svg>`;
    },
    i: name => svg(UI[name] || UI.info),
    logo: () => LOGO,
    /* picto d'un trophée (emoji du cœur de calcul) */
    trophy: emoji => { const k = TROPHY[emoji]; return k === 'medal' ? Icons.medal(1) : k === 'shoe' ? Icons.shoe() : k === 'acceleration' ? svg(KIND.acceleration) : svg(UI[k] || UI.trophy); },
    shoe: () => svg('<path d="M3 15.5c0-2 .5-5 1.5-7.5l3 1.2c1 .4 2 .2 2.8-.5L12 7l2 3.5c.6 1 1.6 1.6 2.8 1.8l3 .5c1 .2 1.7 1 1.7 2v1.7c0 .8-.7 1.5-1.5 1.5H4.5c-.8 0-1.5-.7-1.5-1.5z"/><path d="M3 15.5h18.5M9 10.5l1 1.5M11.5 9.5l1 1.5"/>'),
  };
})();
