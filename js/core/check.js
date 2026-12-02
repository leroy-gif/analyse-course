/* =============================================================================
   CŒUR — Contrôle des chiffres : l'appli comparée à la montre et à Garmin
   -----------------------------------------------------------------------------
   Deux références possibles pour une sortie :
     • a.watch  : résumé écrit par la montre dans le fichier FIT (à l'import) ;
     • a.garmin : résumé affiché par Garmin Connect (récupéré à la synchro).
   C.checkActivity(a)  → lignes { key, label, unit, app, refs: [{ src, v, diff, ok }], why }
   C.checkSummary(runs) → par mesure : nombre de sorties comparées, écart médian,
                          nombre hors tolérance.
   Le VO2max est affiché pour information : Garmin (Firstbeat) et l'appli
   utilisent des modèles différents, un écart n'est pas une erreur.
   ============================================================================= */
'use strict';
(function (C) {
  /* Tolérances : au-delà, l'écart est signalé (avec son explication probable) */
  const METRICS = [
    { key: 'dist', label: 'Distance', unit: 'm', app: m => m.dist, tol: v => Math.max(20, v * 0.01),
      why: () => 'distance recalculée depuis le GPS ou sortie corrigée/rognée dans l’appli' },
    { key: 'time', label: 'Temps en mouvement', unit: 's', app: m => m.moving, tol: v => Math.max(20, v * 0.03),
      why: () => 'l’appli retire aussi les arrêts et la marche très lente, la montre seulement ses pauses automatiques' },
    { key: 'avgHr', label: 'FC moyenne', unit: 'bpm', app: m => m.avgHr, tol: () => 3,
      why: m => m.hrFix ? 'erreurs du capteur corrigées par le nettoyage de la FC' : 'la montre compte aussi les pauses' },
    { key: 'maxHr', label: 'FC max', unit: 'bpm', app: m => m.maxHr, tol: () => 3,
      why: m => m.hrFix ? 'pic du capteur retiré par le nettoyage de la FC' : 'pic pendant une pause (non compté par l’appli)' },
    { key: 'ascent', label: 'Dénivelé positif', unit: 'm', app: m => m.ascent, tol: v => Math.max(10, v * 0.15),
      why: () => 'altitude lissée différemment (baromètre de la montre ou altitude GPS)' },
    { key: 'vo2', label: 'VO2max', unit: '', app: m => m.vo2, tol: () => Infinity, info: true,
      why: () => 'modèles différents (Garmin/Firstbeat et appli) : pour information' },
  ];
  /* Valeur d'une référence pour une mesure (null si absente) */
  const refValue = (src, ref, key) => {
    if (!ref) return null;
    if (key === 'time') return src === 'garmin' ? (ref.moving || ref.dur || null) : (ref.timer || null);
    if (key === 'ascent') return ref.ascent ?? ref.gain ?? null;
    return ref[key] ?? null;
  };

  C.CHECK_METRICS = METRICS;
  C.checkActivity = function (a) {
    const m = a.m, rows = [];
    if (a.edited) return rows;               // sortie rognée/corrigée : les résumés d'origine ne correspondent plus
    for (const M of METRICS) {
      const app = M.app(m);
      const refs = [];
      for (const [src, ref] of [['montre', a.watch], ['garmin', a.garmin]]) {
        const v = refValue(src, ref, M.key);
        if (v == null || !Number.isFinite(v) || v <= 0) continue;
        const diff = app != null ? app - v : null;
        refs.push({ src, v, diff, ok: M.info || diff == null ? null : Math.abs(diff) <= M.tol(v) });
      }
      if (refs.length) rows.push({ key: M.key, label: M.label, unit: M.unit, app, refs, info: !!M.info,
        why: refs.some(r => r.ok === false) ? M.why(m) : null });
    }
    return rows;
  };
  C.checkSummary = function (runs) {
    const out = {};
    for (const M of METRICS) out[M.key] = { label: M.label, unit: M.unit, info: !!M.info, n: 0, bad: 0, diffs: [], pct: [] };
    let n = 0;
    for (const a of runs) {
      const rows = C.checkActivity(a); if (rows.length) n++;
      for (const r of rows) {
        const ref = r.refs.find(x => x.src === 'garmin') || r.refs[0];   // Garmin Connect en priorité
        if (ref.diff == null) continue;
        const o = out[r.key]; o.n++; o.diffs.push(Math.abs(ref.diff)); o.pct.push(Math.abs(ref.diff) / ref.v * 100);
        if (ref.ok === false) o.bad++;
      }
    }
    for (const k in out) { const o = out[k]; o.medDiff = C.median(o.diffs); o.medPct = C.median(o.pct); delete o.diffs; delete o.pct; }
    return { n, metrics: out };
  };
})(Core);
