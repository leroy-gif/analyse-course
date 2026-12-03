/* =============================================================================
   CŒUR 4/5 — Analyses sur l'HISTORIQUE (plusieurs sorties)
   -----------------------------------------------------------------------------
   Toutes les fonctions reçoivent « runs » = sorties de course déjà analysées
   (a.m rempli), triées de la plus récente à la plus ancienne.
     • autoProfile        FC max / FC repos estimées
     • classify           type de chaque séance (footing, seuil, fractionné…)
     • loadSeries         forme / fatigue / fraîcheur (CTL / ATL / TSB)
     • weeklyStats        volume et répartition de l'intensité par semaine
     • alerts             risques : hausse de charge, monotonie, zone grise…
     • efficiencyTrend    allure à FC donnée, semaine par semaine
     • bestCurve          meilleurs passages par période
     • comparables        même parcours / même séance
     • heatEffect         effet de la température (si météo activée)
     • readiness          forme du jour (fatigue + santé Garmin + ressenti)
   ============================================================================= */
'use strict';
(function (C) {
  C.autoProfile = function (runs, health) {
    const maxes = runs.map(a => a._maxHr).filter(x => x > 0).sort((x, y) => y - x);
    const rhr = health ? C.median(Object.values(health).filter(h => h.date >= C.isoDate(Date.now() - 30 * C.DAY)).map(h => h.rhr).filter(Boolean)) : null;
    return { fcmax: maxes.length >= 2 ? maxes[1] : maxes[0] || null, fcrepos: rhr ? Math.round(rhr) : null };
  };

  /* --------------------------------------------------- type de séance */
  C.classify = function (a, ref) {
    const m = a.m;
    if (a.isRace) return { key: 'course', label: 'course / test' };
    // effort à fond (FC élevée pour sa durée, predict.js) sur presque toute la sortie : une course
    // non cochée (les ravitaillements et la foule ne doivent pas la faire passer pour du fractionné)
    const whole = [...m.efforts, ...(m.perf ? [m.perf] : [])].find(e => e.D >= 0.9 * m.dist && C.isHardEffort && C.isHardEffort(e));
    if (whole) return { key: 'course', label: 'course / effort à fond' };
    const z = m.zones, tot = C.sum(z);
    const intense = tot ? (z[3] + z[4]) / tot * 100 : null;
    const reps = m.intervals.reps;
    const hard = intense != null ? intense >= 20 : (reps.length >= 3 || (m.intervals.single && m.intervals.single.dur >= 480));
    if (reps.length >= 3 && (hard || intense == null)) {
      const meanDist = C.mean(reps.map(r => r.dist));
      return { key: 'fractionne', label: `fractionné ${reps.length} × ${meanDist >= 950 ? (meanDist / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(meanDist / 50) * 50 + ' m'}` };
    }
    if (hard) return { key: 'seuil', label: 'tempo / seuil' };
    const medDist = C.median(ref.map(x => x.m.dist)) || m.dist;
    if (m.dist >= 1.4 * medDist && m.dist >= 12000) return { key: 'longue', label: 'sortie longue' };
    if (reps.length >= 4 && C.sum(reps.map(r => r.dur)) < 300) return { key: 'acceleration', label: 'footing + accélérations' };
    return { key: 'footing', label: 'footing / endurance' };
  };
  C.classifyAll = function (runs) {
    for (const a of runs) {
      const ref = runs.filter(x => x.start < a.start && x.start > a.start - 42 * C.DAY);
      a.m.kind = C.classify(a, ref);
    }
  };

  /* ---------------------------------------- titre automatique (façon « Course du matin » de Strava)
     Seulement si le nom est celui du fichier (« S13_2_fractionne ») ou un nom générique de montre.
     Les noms choisis par le coureur ou par Garmin (« Huy - Côtes 10x30s ») ne sont jamais touchés. */
  const GENERIC = /^(course( à pied)?|running|run|activit[ée]|sortie|trail|treadmill running|course sur tapis)$/i;
  const GARMIN_DEFAULT = /^(.+?)\s+(course à pied|running|course sur tapis|trail running|trail)$/i;   // « Huy Course à pied » : ville + sport
  C.placeOf = a => { const m = GARMIN_DEFAULT.exec((a.name || '').trim()); return m ? m[1].trim() : null; };
  C.isPlainName = a => {
    const n = (a.name || '').trim();
    if (!n || GENERIC.test(n) || GARMIN_DEFAULT.test(n)) return true;
    const base = (a.file || '').replace(/\.(fit|gpx|tcx)(\.gz)?$/i, '');
    return !!base && n === base;
  };
  const KIND_TITLE = { footing: 'Footing', longue: 'Sortie longue', seuil: 'Séance de seuil', fractionne: 'Fractionné', course: 'Course', acceleration: 'Footing et accélérations' };
  const WEEKDAY = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  C.autoTitle = a => {
    const d = new Date(a.start), h = d.getHours();
    const moment = h < 5 ? 'de nuit' : h < 11 ? 'matin' : h < 14 ? 'midi' : h < 18 ? 'après-midi' : h < 22 ? 'soir' : 'de nuit';
    const what = a.isRun ? (a.m && a.m.kind && KIND_TITLE[a.m.kind.key]) || 'Course' : a.sportLabel || 'Activité';
    return `${what} du ${WEEKDAY[d.getDay()]} ${moment}`;
  };

  /* --------------------------------------- forme / fatigue / fraîcheur */
  C.loadSeries = function (runs, days, endMs) {
    if (!runs.length) return [];
    const byDay = new Map();
    for (const a of runs) { const k = C.dayKey(a.start); byDay.set(k, (byDay.get(k) || 0) + a.m.load); }
    let ctl = 0, atl = 0; const out = [];
    const last = C.dayKey(endMs);
    for (let k = C.dayKey(Math.min(...runs.map(a => a.start))); k <= last; k = C.nextDay(k)) {
      const L = byDay.get(k) || 0, tsb = ctl - atl; // fraîcheur du matin (avant la séance du jour)
      ctl += (L - ctl) / 42; atl += (L - atl) / 7;
      out.push({ day: k, load: L, ctl, atl, tsb });
    }
    return out.slice(-days);
  };
  C.tsbWord = t => t > 5 ? 'frais, reposé' : t >= -10 ? 'fatigue légère, normale à l’entraînement' : t >= -30 ? 'en pleine charge d’entraînement (normal pendant un bloc)' : 'fatigue élevée';

  /* ------------------------------------------------- semaines */
  C.weeklyStats = function (runs, weeks, endMs) {
    const w0 = C.startOfWeek(endMs), out = [];
    for (let k = weeks - 1; k >= 0; k--) {
      const s = w0 - k * 7 * C.DAY, e = s + 7 * C.DAY; // décalage d'heure : ±1 h sans effet sur les sorties du matin
      const rs = runs.filter(a => a.start >= s && a.start < e);
      const z = [0, 0, 0, 0, 0]; let noHr = 0;
      for (const a of rs) { if (a.m.hasHR) a.m.zones.forEach((v, i) => z[i] += v); else noHr += a.m.moving; }
      out.push({ s, n: rs.length, km: C.sum(rs.map(a => a.m.dist)) / 1000, time: C.sum(rs.map(a => a.m.moving)), load: C.sum(rs.map(a => a.m.load)),
        easy: z[0] + z[1], mid: z[2], hard: z[3] + z[4], noHr, longest: Math.max(0, ...rs.map(a => a.m.dist)) });
    }
    return out;
  };

  /* ------------------------------------------------- alertes */
  /* ------------------------------------------------- médailles
     Pour chaque sortie : ses meilleurs passages qui se classent dans ton top 3
     À CETTE DATE (1 = record, 2 = 2e meilleur temps, 3 = 3e). → a.m.medals */
  C.runAchievements = function (runs) {
    const asc = [...runs].sort((x, y) => x.start - y.start);
    for (const a of asc) a.m.medals = [];
    for (const E of C.EFFORT_DISTS) {
      const best = [];                                   // 3 meilleurs temps jusqu'ici
      for (const a of asc) {
        const e = a.m.efforts.find(x => x.D === E.d); if (!e) continue;
        const rank = best.filter(t => t < e.dur).length + 1;
        if (rank <= 3) a.m.medals.push({ l: E.l, rank, dur: e.dur, D: E.d });
        best.push(e.dur); best.sort((x, y) => x - y); best.length = Math.min(best.length, 3);
      }
    }
  };

  C.alerts = function (runs, endMs, opts = {}) {
    const out = [], add = (level, title, text) => out.push({ level, title, text });
    const inDays = (a, d0, d1) => a.start > endMs - d0 * C.DAY && a.start <= endMs - d1 * C.DAY;
    const load7 = C.sum(runs.filter(a => inDays(a, 7, 0)).map(a => a.m.load));
    const load28 = C.sum(runs.filter(a => inDays(a, 28, 0)).map(a => a.m.load)) / 4;
    const old = runs.filter(a => a.start <= endMs - 28 * C.DAY).length > 0;
    // 1. rapport charge aiguë / chronique
    if (old && load28 > 0) {
      const r = load7 / load28;
      if (r > 1.5) add('alerte', 'Hausse brutale de la charge', `Charge des 7 derniers jours = ${r.toFixed(2).replace('.', ',')} × ta moyenne des 4 semaines (au-delà de 1,5, le risque de blessure augmente nettement).`);
      else if (r > 1.3) add('attention', 'Charge en hausse', `Charge des 7 derniers jours = ${r.toFixed(2).replace('.', ',')} × ta moyenne des 4 semaines (zone sûre : 0,8 à 1,3).`);
    }
    // 2. volume hebdomadaire
    const km7 = C.sum(runs.filter(a => inDays(a, 7, 0)).map(a => a.m.dist)) / 1000;
    const km3w = C.sum(runs.filter(a => inDays(a, 28, 7)).map(a => a.m.dist)) / 1000 / 3;
    if (old && km3w >= 10 && km7 > km3w * 1.3) add('attention', 'Volume en forte hausse', `${km7.toFixed(0)} km sur 7 jours contre ${km3w.toFixed(0)} km/semaine avant (+${Math.round((km7 / km3w - 1) * 100)} %). Repère courant : +10 % par semaine au plus.`);
    // 3. monotonie (Foster) : charge très uniforme jour après jour
    const daily = []; for (let k = 0; k < 7; k++) { const d0 = C.dayKey(endMs) - k * C.DAY; daily.push(C.sum(runs.filter(a => C.dayKey(a.start) === d0).map(a => a.m.load))); }
    const sd = C.sd(daily), mono = sd > 0 ? C.mean(daily) / sd : null;
    if (mono != null && mono > 2 && C.sum(daily) > 0) add('attention', 'Entraînement monotone', `Monotonie ${mono.toFixed(1).replace('.', ',')} (> 2) : les jours se ressemblent trop. Alterne vraies journées faciles (ou repos) et séances clés.`);
    // 4. sortie beaucoup plus longue que d'habitude (règle des 10 %)
    const last = runs.filter(a => inDays(a, 7, 0) && a.m.dist >= 8000).sort((x, y) => y.m.dist - x.m.dist)[0]; // la plus longue de la semaine
    if (last) {
      const prev = Math.max(0, ...runs.filter(a => a.start < last.start && a.start > last.start - 30 * C.DAY).map(a => a.m.dist));
      if (prev > 0 && last.m.dist > prev * 1.1) add('attention', 'Sortie plus longue que d’habitude', `${(last.m.dist / 1000).toFixed(1).replace('.', ',')} km le ${new Date(last.start).toLocaleDateString('fr-FR')} contre ${(prev / 1000).toFixed(1).replace('.', ',')} km au plus sur les 30 jours d’avant (+${Math.round((last.m.dist / prev - 1) * 100)} %).`);
    }
    // 5. répartition de l'intensité sur 4 semaines
    const z = [0, 0, 0, 0, 0]; for (const a of runs.filter(a => inDays(a, 28, 0) && a.m.hasHR)) a.m.zones.forEach((v, i) => z[i] += v);
    const tot = C.sum(z);
    if (tot > 3 * 3600) {
      const mid = z[2] / tot * 100, hard = (z[3] + z[4]) / tot * 100;
      if (mid > 30) add('info', 'Beaucoup de « zone grise »', `${Math.round(mid)} % du temps en zone 3 sur 4 semaines : ni vraiment facile, ni assez intense pour un vrai travail. Ralentis les footings.`);
      if (hard > 25) add('attention', 'Beaucoup d’intensité', `${Math.round(hard)} % du temps en zones 4-5 sur 4 semaines (repère : 10 à 20 %).`);
    }
    // 6. fatigue
    const ls = C.loadSeries(runs, 1, endMs)[0];
    if (ls && ls.ctl - ls.atl < -30) add('alerte', 'Fatigue élevée', `Fraîcheur (TSB) à ${Math.round(ls.ctl - ls.atl)} : prévois quelques jours faciles.`);
    // 7. santé (Garmin) et ressenti
    for (const x of (opts.readiness && opts.readiness.flags) || []) add(x.level, x.title, x.text);
    const pain = runs.filter(a => inDays(a, 10, 0) && a.note && a.note.pain && a.note.pain !== 'non');
    if (pain.length) add(pain.some(a => a.note.pain === 'forte') ? 'alerte' : 'attention', 'Douleur signalée', `${pain.length} sortie(s) avec douleur ces 10 derniers jours${pain[0].note.painWhere ? ` (${pain[0].note.painWhere})` : ''}. Si elle persiste ou modifie ta foulée, fais une pause et consulte.`);
    return out;
  };

  /* ---------------------------------------- efficacité aérobie
     Pour chaque semaine : régression vitesse ↔ FC sur les fenêtres de 60 s des
     6 semaines précédentes, lue à une FC de référence → « allure à X bpm ». */
  C.efficiencyRef = PV => Math.round(PV.fcrepos + 0.7 * (PV.fcmax - PV.fcrepos));
  C.efficiencyTrend = function (runs, PV, weeks, endMs) {
    const ref = C.efficiencyRef(PV), out = [];
    const w0 = C.startOfWeek(endMs);
    for (let k = weeks - 1; k >= 0; k--) {
      const e = w0 + 7 * C.DAY - k * 7 * C.DAY, s = e - 42 * C.DAY;
      const pts = []; for (const a of runs) if (a.start >= s && a.start < e && a.m.effWin) pts.push(...a.m.effWin);
      let pace = null;
      if (pts.length >= 30) {
        const r = C.linReg(pts.map(p => p[0]), pts.map(p => p[1]));
        const hrs = pts.map(p => p[0]); const lo = Math.min(...hrs), hi = Math.max(...hrs);
        if (r && r.b > 0 && ref >= lo - 5 && ref <= hi + 5) pace = 1000 / (r.a + r.b * ref);
      }
      out.push({ week: e - 7 * C.DAY, pace, n: pts.length });
    }
    return { ref, points: out };
  };

  /* ---------------------------------------- courbe des meilleurs passages */
  C.bestCurve = function (runs, fromMs, toMs) {
    return C.EFFORT_DISTS.map(e => {
      let best = null;
      for (const a of runs) if (a.start >= fromMs && a.start < toMs) for (const x of a.m.efforts) if (x.D === e.d && (!best || x.dur < best.dur)) best = { ...x, a };
      return best ? { D: e.d, l: e.l, dur: best.dur, pace: best.dur / e.d * 1000, a: best.a } : { D: e.d, l: e.l, dur: null };
    });
  };

  /* ---------------------------------------- sorties comparables */
  const endpoints = a => {
    const n = a.lat.length; if (!n) return null;
    let i = 0; while (i < n && Number.isNaN(a.lat[i])) i++;
    let j = n - 1; while (j > 0 && Number.isNaN(a.lat[j])) j--;
    return i < j ? [a.lat[i], a.lon[i], a.lat[j], a.lon[j]] : null;
  };
  C.comparables = function (a, runs) {
    const ea = endpoints(a);
    const route = [], session = [];
    for (const b of runs) {
      if (b === a) continue;
      const eb = endpoints(b);
      if (ea && eb && Math.abs(b.m.dist - a.m.dist) / a.m.dist < 0.07 &&
          C.haversine(ea[0], ea[1], eb[0], eb[1]) < 150 && C.haversine(ea[2], ea[3], eb[2], eb[3]) < 150) route.push(b);
      else if (a.m.kind && b.m.kind && a.m.kind.key === b.m.kind.key) {
        if (a.m.kind.key === 'fractionne') {
          const ra = a.m.intervals.reps, rb = b.m.intervals.reps;
          if (Math.abs(ra.length - rb.length) <= 1 && Math.abs(C.mean(ra.map(r => r.dist)) - C.mean(rb.map(r => r.dist))) / C.mean(ra.map(r => r.dist)) < 0.2) session.push(b);
        } else if (Math.abs(b.m.dist - a.m.dist) / a.m.dist < 0.2) session.push(b);
      }
    }
    const sortD = arr => arr.sort((x, y) => y.start - x.start).slice(0, 12);
    return { route: sortD(route), session: sortD(session) };
  };

  /* ---------------------------------------- effet de la chaleur */
  C.heatEffect = function (runs, PV) {
    const ref = C.efficiencyRef(PV), pts = [];
    for (const a of runs) {
      if (!a.weather || a.weather.temp == null || !a.m.effWin || a.m.effWin.length < 5) continue;
      const r = C.linReg(a.m.effWin.map(p => p[0]), a.m.effWin.map(p => p[1]));
      const v = r && r.b > 0 ? r.a + r.b * ref : C.median(a.m.effWin.map(p => p[1]));
      if (v > 1.5 && v < 7) pts.push({ temp: a.weather.temp, pace: 1000 / v, a });
    }
    if (pts.length < 8) return { pts, slope: null };
    const r = C.linReg(pts.map(p => p.temp), pts.map(p => p.pace));
    return { pts, slope: r ? r.b : null, reg: r }; // s/km par °C
  };

  /* ---------------------------------------- forme du jour
     health : { 'AAAA-MM-JJ': { rhr, hrv, hrvLow, hrvHigh, hrvStatus, sleepSec, sleepScore } } */
  C.readiness = function (runs, health, endMs) {
    let score = 100; const why = [], flags = [];
    const ls = C.loadSeries(runs, 1, endMs)[0];
    if (ls) {
      const tsb = ls.ctl - ls.atl;
      if (tsb < -30) { score -= 25; why.push(`fraîcheur ${Math.round(tsb)} (fatigue élevée)`); }
      else if (tsb < -15) { score -= 10; why.push(`fraîcheur ${Math.round(tsb)} (en charge)`); }
      else if (tsb > 5) why.push(`fraîcheur ${Math.round(tsb)} (reposé)`);
    }
    const today = C.isoDate(endMs), H = health || {};
    const day = H[today] || H[C.isoDate(endMs - C.DAY)];
    const base = C.median(Object.values(H).filter(h => h.date < today && h.date >= C.isoDate(endMs - 30 * C.DAY)).map(h => h.rhr).filter(Boolean));
    let hasHealth = false;
    if (day) {
      hasHealth = true;
      if (day.rhr && base) {
        const dv = day.rhr - base;
        if (dv >= 5) { score -= 20; why.push(`FC au repos ${day.rhr} (+${Math.round(dv)} vs ta normale ${Math.round(base)})`); flags.push({ level: 'attention', title: 'FC au repos élevée', text: `${day.rhr} bpm ce matin contre ${Math.round(base)} habituellement : fatigue, maladie qui couve ou mauvaise nuit possible.` }); }
        else if (dv >= 3) { score -= 10; why.push(`FC au repos ${day.rhr} (+${Math.round(dv)})`); }
        else why.push(`FC au repos ${day.rhr} (normale)`);
      }
      if (day.hrv && day.hrvLow) {
        if (day.hrv < day.hrvLow) { score -= 20; why.push(`VFC ${day.hrv} ms sous ta zone habituelle (${day.hrvLow}-${day.hrvHigh})`); flags.push({ level: 'attention', title: 'VFC basse', text: `VFC de la nuit ${day.hrv} ms, sous ta zone habituelle (${day.hrvLow}-${day.hrvHigh} ms).` }); }
        else why.push(`VFC ${day.hrv} ms (dans ta zone)`);
      }
      if (day.sleepSec) {
        const h = day.sleepSec / 3600;
        if (h < 6) { score -= 15; why.push(`sommeil ${h.toFixed(1).replace('.', ',')} h (court)`); }
        else if (h < 7) { score -= 5; why.push(`sommeil ${h.toFixed(1).replace('.', ',')} h`); }
        else why.push(`sommeil ${h.toFixed(1).replace('.', ',')} h`);
      }
      if (day.sleepScore && day.sleepScore < 60) { score -= 10; why.push(`score de sommeil ${day.sleepScore}`); }
    }
    const pain = runs.find(a => a.start > endMs - 4 * C.DAY && a.note && a.note.pain && a.note.pain !== 'non');
    if (pain) { score -= pain.note.pain === 'forte' ? 30 : 15; why.push(`douleur signalée le ${new Date(pain.start).toLocaleDateString('fr-FR')}`); }
    score = C.clamp(Math.round(score), 0, 100);
    const verdict = score >= 75 ? 'Prêt pour une séance exigeante' : score >= 50 ? 'Plutôt une séance modérée ou facile' : 'Journée de récupération conseillée';
    return { score, verdict, why, flags, hasHealth };
  };
})(Core);
