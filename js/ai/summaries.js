/* =============================================================================
   IA 1/3 — Résumés chiffrés envoyés à l'IA
   -----------------------------------------------------------------------------
   Règle d'or : l'appli calcule et INTERPRÈTE déjà les faits (type de séance,
   répétitions, relief, fatigue…) ; l'IA ne fait que les commenter. Sans ça, le
   modèle recompte mal et invente (constaté : « 4 répétitions » au lieu de 5,
   « parcours vallonné » pour 5 m/km, repos forcé pour une fatigue normale).
   ============================================================================= */
'use strict';
const Sum = (() => {
  const paceTxt = (dist, sec) => fPace(paceOf(dist, sec)) + ' /km';
  const zonePct = z => { const t = C.sum(z); return t ? z.map(x => Math.round(x / t * 100)) : null; };
  const dayTxt = ms => fDate(ms, { weekday: 'short', day: 'numeric', month: 'short' });

  function profile(refMs) {
    const F = C.fitnessAt(runs, refMs, P.window);
    const L = [
      `FC max : ${PV.fcmax} bpm (${PV.src.fcmax}) ; FC repos : ${PV.fcrepos} bpm (${PV.src.fcrepos}).`,
      `Zones FC (${zoneMethodLabel()}) : ${ZNAME.map((z, k) => `${z} ${zoneBpm(k)}`).join(' ; ')}.`,
      TH && TH.lthr ? `Seuil détecté par l’appli : FC ${TH.lthr} bpm, allure ${fPace(TH.pace)} /km (confiance ${TH.confidence}).` : '',
    ];
    if (F.synth) {
      L.push(`VDOT estimé à cette date : ${fNum(F.synth, 1)} (${F.how}).`);
      L.push('Allures conseillées : ' + C.trainingPaces(F.synth).map(p => `${p.k} ${p.r.length > 1 ? fPace(p.r[0]) + '-' + fPace(p.r[1]) : fPace(p.r[0])} /km`).join(' ; ') + '.');
    }
    if (P.goal) L.push(`Objectif déclaré : ${fKm(P.goal.d, 1)} km en ${fDur(P.goal.t)} le ${fDate(P.goal.date)}.`);
    return L.filter(Boolean).join('\n');
  }
  function raceTxt(a) {
    const r = a.m.race;
    return r ? `COURSE/TEST : ${r.label} en ${fDur(r.dur)} (${fPace(r.avgPace)} /km), le reste = échauffement/retour au calme` : 'COURSE/TEST';
  }
  /* Allure de la partie rapide d'une séance (sinon l'IA juge l'allure moyenne, échauffement compris) */
  function workTxt(m) {
    const iv = m.intervals;
    if (iv.reps.length) return `, répétitions à ${fPace(iv.paceMean)} /km`;
    if (iv.single && m.kind && m.kind.key === 'seuil') return `, bloc soutenu de ${fDurHM(iv.single.dur)} à ${fPace(iv.single.pace)} /km`;
    return '';
  }
  function runLine(a) {
    const m = a.m;
    return `${dayTxt(a.start)} : ${m.kind ? m.kind.label + ', ' : ''}${fKm(m.dist, 1)} km en ${fDur(m.moving)} (${paceTxt(m.dist, m.moving)} en moyenne${workTxt(m)})` +
      `${m.avgHr ? `, FC moy ${Math.round(m.avgHr)}` : ''}, charge ${Math.round(m.load)}${a.note && a.note.rpe ? `, effort ressenti ${a.note.rpe}/10` : ''}` +
      `${a.note && a.note.pain && a.note.pain !== 'non' ? `, DOULEUR ${a.note.pain}${a.note.painWhere ? ' (' + a.note.painWhere + ')' : ''}` : ''}${a.isRace ? ` — ${raceTxt(a)}` : ''}`;
  }
  function healthTxt(endMs) {
    const rd = C.readiness(runs, HEALTH, endMs);
    return `Forme du jour estimée par l’appli : ${rd.score}/100 (${rd.verdict})${rd.why.length ? ' — ' + rd.why.join(' ; ') : ''}.`;
  }

  /* ----------------------------------------------------- une sortie */
  function run(a) {
    const m = a.m, out = [];
    const before = runs.filter(x => x.start < a.start), last42 = before.filter(x => x.start > a.start - 42 * C.DAY);
    out.push('## Coureur', profile(a.start), '\n## Sortie à analyser');
    out.push(`Date : ${fDateTime(a.start)}. Nom : « ${a.name} ». Type de séance (déterminé par l’appli) : ${m.kind ? m.kind.label : 'inconnu'}.`);
    out.push(`Distance ${fKm(m.dist)} km ; temps en mouvement ${fDur(m.moving)} (total ${fDur(m.elapsed)}) ; allure moyenne ${paceTxt(m.dist, m.moving)}${m.hasAlt ? ` ; allure ajustée à la pente ${fPace(1000 / m.gapSpeed)} /km` : ''}.`);
    out.push(m.avgHr ? `FC moyenne ${Math.round(m.avgHr)} bpm, max ${m.maxHr} bpm.` : 'Pas de fréquence cardiaque enregistrée.');
    if (m.hrFix) out.push(`FC du capteur au poignet nettoyée par l'appli (${m.hrFix.spikes} pic(s) corrigé(s)${m.hrFix.lockSec ? `, ${Math.round(m.hrFix.lockSec / 60)} min de début ignorées : capteur accroché à la cadence` : ''}) : chiffres FC fiables, ne pas commenter ces erreurs de capteur.`);
    const mpk = m.ascent != null && m.dist > 0 ? m.ascent / (m.dist / 1000) : null;
    out.push(`Dénivelé ${m.ascent != null ? `+${Math.round(m.ascent)} m, soit ${fNum(mpk, 0)} m/km (${mpk < 10 ? 'parcours plat ou presque' : mpk < 25 ? 'parcours légèrement vallonné' : 'parcours vallonné'})` : 'inconnu'}.`);
    if (a.weather) out.push(`Météo : ${fNum(a.weather.temp, 0)} °C${a.weather.hum != null ? `, ${a.weather.hum} % d’humidité` : ''}${a.weather.temp >= 22 ? ' (chaud : FC plus haute à allure égale)' : ''}.`);
    out.push(`Charge (TRIMP) ${Math.round(m.load)}${m.loadFromPace ? ' (estimée via l’allure)' : ''}.`);
    const zp = zonePct(m.zones); if (zp) out.push(`Temps par zone : ${ZNAME.map((z, k) => `${z} ${zp[k]} %`).join(', ')}.`);
    if (m.decoupling != null) out.push(`Dérive cardiaque : ${fNum(m.decoupling, 1)} % (< 5 % = stable)${m.paceCv != null && m.paceCv >= 0.08 ? ' — peu significatif car allure variable' : ''}.`);
    if (m.vo2) out.push(`VO2max estimé via la FC sur cette sortie : ${fNum(m.vo2, 1)}.`);
    if (m.dyn.cad) out.push(`Foulée : cadence ${Math.round(m.dyn.cad)} pas/min${m.dyn.step ? `, pas de ${fNum(m.dyn.step, 2)} m` : ''}${m.dyn.gct ? `, contact au sol ${Math.round(m.dyn.gct)} ms` : ''}${m.dyn.vo ? `, oscillation ${fNum(m.dyn.vo / 10, 1)} cm` : ''}.`);
    if (m.power) { const cp = currentCP(); out.push(`Puissance : moyenne ${Math.round(m.power.avg)} W, normalisée ${Math.round(m.power.np)} W, max ${Math.round(m.power.max)} W${cp ? ` (normalisée = ${Math.round(m.power.np / cp.cp * 100)} % de la puissance critique actuelle de ${Math.round(cp.cp)} W)` : ''}.`); }
    if (a.lat.length && typeof Segs !== 'undefined') {
      const sg = Segs.inActivity(a);
      if (sg.length) out.push('Segments personnels : ' + sg.map(x => `« ${x.s.name} » en ${fDur(x.p.time)} (${x.pr ? 'NOUVEAU RECORD' : `${x.rank}e sur ${x.total} passages`})`).join(' ; ') + '.');
    }
    const iv = m.intervals;
    if (iv.reps.length) {
      out.push(`Répétitions (${iv.source === 'tours' ? 'selon les tours de la montre' : 'détectées sur la vitesse'}) : ${iv.reps.length} × ${fDur(C.mean(iv.reps.map(r => r.dur)))} (≈ ${fKm(C.mean(iv.reps.map(r => r.dist)))} km) à ${fPace(iv.paceMean)} /km en moyenne, écart-type ${Math.round(iv.paceSd)} s/km, évolution dernières vs premières ${fSigned(iv.fadePct, 1)} %${iv.hrEndFirst ? `, FC en fin de répétition ${iv.hrEndFirst} → ${iv.hrEndLast} bpm` : ''}.`);
      if (iv.recs.length) out.push(`Récupérations : ${iv.recs.length} × ${fDur(C.mean(iv.recs.map(r => r.dur)))} à ${fPace(C.mean(iv.recs.map(r => r.pace).filter(Number.isFinite)))} /km${iv.hrr60 != null ? ` ; la FC redescend de ${Math.round(iv.hrr60)} bpm en 60 s en moyenne (> 25-30 = bonne récupération)` : ''}.`);
    }
    if (m.race) {
      const r = m.race;
      out.push(`Course : ${r.label} en ${fDur(r.dur)} ; 1re moitié ${fDur(r.halves[0])}, 2e moitié ${fDur(r.halves[1])} (écart ${fSigned(r.splitPct, 1)} %) ; 1er km ${fSigned(r.startPct, 1)} % vs allure moyenne, dernier km ${fSigned(r.lastPct, 1)} %.`);
    }
    if (a.laps.length > 1 && a.laps.length <= 30) out.push('\nTours de la montre :\n' + a.laps.map((l, i) => `- Tour ${i + 1} : ${fKm(l.dist)} km en ${fDur(l.dur)} (${paceTxt(l.dist, l.dur)})${l.hr ? `, FC ${Math.round(l.hr)}` : ''}`).join('\n'));
    else if (m.splits.length) {
      const step = m.splits.length > 30 ? 2 : 1, L = [];
      for (let i = 0; i < m.splits.length; i += step) {
        const g = m.splits.slice(i, i + step), d = C.sum(g.map(x => x.dist)), t = C.sum(g.map(x => x.dur));
        const hrs = g.map(x => x.hr).filter(Boolean), el = C.sum(g.map(x => x.elev || 0));
        const lab = `${i + 1}${g.length > 1 ? '-' + (i + g.length) : ''}${g[g.length - 1].dist < 1000 ? ` (fin, ${fKm(d)} km)` : ''}`;
        L.push(`- km ${lab} : ${paceTxt(d, t)}${hrs.length ? `, FC ${Math.round(C.mean(hrs))}` : ''}${g[0].elev != null ? `, ${fSigned(el, 0)} m` : ''}`);
      }
      out.push('\nKilomètres :\n' + L.join('\n'));
    }
    const prs = [];
    for (const e of m.efforts) {
      if (e.D < 1000) continue;
      const prev = before.flatMap(x => x.m.efforts.filter(y => y.D === e.D).map(y => y.dur));
      if (!prev.length) continue;
      const best = Math.min(...prev);
      if (e.dur < best) prs.push(`${e.l} en ${fDur(e.dur)} (ancien meilleur ${fDur(best)})`);
    }
    if (prs.length) out.push('\nMeilleurs passages chronométrés battus (entraînements compris, pas forcément des records de course) : ' + prs.join(' ; ') + '.');
    if (a.note && (a.note.rpe || a.note.comment || (a.note.pain && a.note.pain !== 'non')))
      out.push(`\nRessenti du coureur : effort ${a.note.rpe || '?'}/10${a.note.pain && a.note.pain !== 'non' ? `, douleur ${a.note.pain}${a.note.painWhere ? ' (' + a.note.painWhere + ')' : ''}` : ''}${a.note.comment ? `, « ${a.note.comment} »` : ''}.`);
    out.push('\n## Contexte');
    const st = C.loadSeries(runs, 100000, a.start + C.DAY).find(d => d.day === C.dayKey(a.start));
    if (st) out.push(`Avant cette sortie : forme (CTL) ${fNum(st.ctl, 0)}, fatigue (ATL) ${fNum(st.atl, 0)}, fraîcheur (TSB) ${fNum(st.tsb, 0)} → ${C.tsbWord(st.tsb)}.`);
    const vol = C.volumeStats(runs, a.start - 1);
    out.push(`Volume moyen des 6 semaines précédentes : ${fNum(vol.kmWeek, 0)} km/semaine ; plus longue sortie des 8 semaines précédentes : ${fKm(vol.longest, 1)} km.`);
    const easy = last42.filter(x => x.m.kind && x.m.kind.key === 'footing' && x.m.avgHr);
    if (easy.length >= 3) out.push(`Footings récents (${easy.length}, 6 semaines) : allure médiane ${fPace(C.median(easy.map(x => paceOf(x.m.dist, x.m.moving))))} /km à FC médiane ${Math.round(C.median(easy.map(x => x.m.avgHr)))} bpm.`);
    const prev = before.filter(x => x.start > a.start - 14 * C.DAY);
    out.push(prev.length ? 'Sorties des 14 jours précédents :\n' + prev.map(x => '- ' + runLine(x)).join('\n') : 'Aucune sortie dans les 14 jours précédents.');
    return out.join('\n');
  }

  /* ----------------------------------------------------- une période */
  function periods(now = Date.now()) {
    const w0 = C.startOfWeek(now), d = new Date(now);
    const m0 = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), pm0 = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
    return [
      { k: 'last7', l: '7 derniers jours', s: C.dayKey(now) - 6 * C.DAY, e: now },
      { k: 'week', l: 'Cette semaine', s: w0, e: now },
      { k: 'pweek', l: 'Semaine dernière', s: w0 - 7 * C.DAY, e: w0 - 1 },
      { k: 'last28', l: '4 dernières semaines', s: C.dayKey(now) - 27 * C.DAY, e: now },
      { k: 'month', l: 'Ce mois-ci', s: m0, e: now },
      { k: 'pmonth', l: 'Mois dernier', s: pm0, e: m0 - 1 },
    ];
  }
  function period(per) {
    const { s, e } = per, days = Math.max(1, Math.round((e - s) / C.DAY));
    const rs = runs.filter(a => a.start >= s && a.start <= e).sort((x, y) => x.start - y.start);
    const prev = runs.filter(a => a.start < s && a.start >= s - 28 * C.DAY);
    const km = C.sum(rs.map(a => a.m.dist)) / 1000;
    const z = [0, 0, 0, 0, 0]; let noHr = 0;
    for (const a of rs) { if (a.m.hasHR) a.m.zones.forEach((v, k) => z[k] += v); else noHr++; }
    const zp = zonePct(z);
    const ls = C.loadSeries(runs, 100000, e), at = ms => ls.filter(d => d.day <= ms).pop();
    const L0 = at(s - C.DAY), L1 = at(e);
    const F1 = C.fitnessAt(runs, e, P.window), F0 = C.fitnessAt(runs, e - 28 * C.DAY, P.window);
    const out = ['## Coureur', profile(e), `\n## Période analysée : ${per.l} (du ${fDate(s)} au ${fDate(Math.min(e, Date.now()))}, ${days} jours)`];
    if (!rs.length) out.push('Aucune sortie de course sur la période.');
    else {
      out.push(`${rs.length} sortie(s), ${fNum(km, 1)} km, ${fDurHM(C.sum(rs.map(a => a.m.moving)))} de course, dénivelé ${Math.round(C.sum(rs.map(a => a.m.ascent || 0)))} m, charge totale ${Math.round(C.sum(rs.map(a => a.m.load)))}.`);
      out.push(`Rythme équivalent : ${fNum(km / days * 7, 1)} km/semaine. Plus longue sortie : ${fKm(Math.max(...rs.map(a => a.m.dist)), 1)} km.`);
      out.push('Détail des sorties :\n' + rs.map(a => '- ' + runLine(a) + (a.m.decoupling != null && a.m.decoupling > 7 && (a.m.paceCv ?? 1) < 0.08 ? `, dérive cardiaque ${fNum(a.m.decoupling, 0)} %` : '')).join('\n'));
      if (zp) out.push(`Répartition de l'intensité (temps, sorties avec FC) : facile Z1-Z2 ${zp[0] + zp[1]} %, Z3 ${zp[2]} %, intense Z4-Z5 ${zp[3] + zp[4]} %${noHr ? ` (${noHr} sortie(s) sans FC non comptées)` : ''}.`);
    }
    out.push(`\nComparaison : les 4 semaines avant la période = ${fNum(C.sum(prev.map(a => a.m.dist)) / 4000, 1)} km/semaine en moyenne, ${prev.length} sorties.`);
    if (L0 && L1) out.push(`Forme (CTL) ${fNum(L0.ctl, 0)} → ${fNum(L1.ctl, 0)} ; fatigue (ATL) ${fNum(L0.atl, 0)} → ${fNum(L1.atl, 0)} ; fraîcheur (TSB) en fin de période ${fNum(L1.ctl - L1.atl, 0)} → ${C.tsbWord(L1.ctl - L1.atl)}.`);
    const al = C.alerts(runs, e);
    out.push(al.length ? 'Alertes calculées par l’appli : ' + al.map(x => `${x.title} (${x.text})`).join(' ; ') : 'Aucune alerte de charge ou d’intensité calculée par l’appli.');
    if (F1.synth) {
      out.push(`VDOT estimé : ${F0.synth ? fNum(F0.synth, 1) + ' il y a 4 semaines → ' : ''}${fNum(F1.synth, 1)} à la fin de la période.`);
      out.push('Temps prédits : ' + C.predictions(F1, C.volumeStats(runs, e), undefined, persModel(e)).map(p => `${p.l} ${fDur(p.synth)}${p.warn.length ? ` (prédiction ${p.l.toLowerCase()} probablement optimiste : ${p.warn.join(', ')})` : ''}`).join(' ; ') + '.');
    }
    const eff = C.efficiencyTrend(runs, PV, 8, e).points.filter(p => p.pace);
    if (eff.length >= 2) out.push(`Efficacité aérobie (allure à ${C.efficiencyRef(PV)} bpm) : ${fPace(eff[0].pace)} il y a ~8 semaines → ${fPace(eff[eff.length - 1].pace)} /km maintenant (${fSigned(eff[eff.length - 1].pace - eff[0].pace, 0)} s/km ; négatif = progrès).`);
    if (P.goal && F1.synth) { const ga = C.goalAnalysis(runs, F1, P.goal, e, P.window); out.push(`Objectif : VDOT requis ${fNum(ga.req, 1)}, probabilité estimée ${Math.round(ga.prob * 100)} %.`); }
    if (Object.keys(HEALTH).length && e > Date.now() - 2 * C.DAY) out.push(healthTxt(e));
    return out.join('\n');
  }

  /* ----------------------------------------------------- état actuel (discussion) */
  function now() {
    const t = Date.now(), last = runs.slice(0, 6);
    const gp = C.goalProgress(runs, P.volGoals, t), st = C.streaks(runs, t), shoes = Gear.warnings();
    return [`Date du jour : ${fDateTime(t)}.`, profile(t),
      `Sorties enregistrées : ${runs.length} (de ${runs.length ? fDate(runs[runs.length - 1].start) : '–'} à ${runs.length ? fDate(runs[0].start) : '–'}).`,
      'Dernières sorties :\n' + last.map(a => '- ' + runLine(a)).join('\n'), healthTxt(t),
      gp.length ? 'Objectifs de volume : ' + gp.map(g => `${g.label} ${fNum(g.done, 1)}/${g.target} km (attendu à ce jour ${fNum(g.expected, 1)})`).join(' ; ') + '.' : '',
      `Série en cours : ${st.currentWeeks} semaine(s) d’affilée avec au moins une sortie (record ${st.weeks.best}).`,
      shoes.length ? 'Chaussures usées : ' + shoes.map(x => `${x.s.name} ${Math.round(x.km)}/${x.s.limit} km`).join(', ') + '.' : ''].filter(Boolean).join('\n');
  }
  return { run, period, periods, now, runLine, profile };
})();
