/* =============================================================================
   VUE — Accueil : fil d'activités (une carte par sortie : chiffres clés,
   médailles, tracé, extrait du coach) + colonne de droite (forme du jour,
   semaine en cours, objectifs, points de vigilance, prédictions).
   Les graphiques de volume / forme et les records sont dans Progression
   (trainingChartsCard, défini ici car partagé).
   ============================================================================= */
'use strict';
function emptyState() {
  return `<h1>Bienvenue</h1><p class="sub">Analyse tes sorties de course, suis ta forme et prédis tes temps de course — tout reste sur ton ordinateur.</p>
  ${isApp() ? `<div class="card"><h2>Le plus simple : ton compte Garmin</h2><p>Connecte ton compte Garmin Connect et l’appli récupère toutes tes sorties, puis les nouvelles à chaque ouverture.</p>
    <button class="primary" onclick="garminButton()">Connecter mon compte Garmin</button></div>` : ''}
  <div class="card drop">
    <p style="font-size:17px;margin-top:0"><b>Glisse tes fichiers ici</b> ou utilise « Importer des fichiers »</p>
    <p>Formats acceptés : <b>.fit</b>, <b>.gpx</b>, <b>.tcx</b> (aussi en <b>.gz</b> ou dans un <b>.zip</b>) — Garmin, Coros, Polar, Suunto, Wahoo, Strava…</p>
    <p><button class="primary" onclick="$('#fileIn').click()">Importer des fichiers</button> <button onclick="$('#dirIn').click()">Importer un dossier</button></p>
  </div>
  <div class="card"><h2>Où trouver ses fichiers ?</h2><ul>
    <li><b>Montre Garmin branchée en USB</b> : dossier <code>GARMIN/Activity</code> → « Importer un dossier » (ou le bouton « Montre USB » de l’appli).</li>
    <li><b>Garmin Connect</b> : une activité → ⚙ → « Exporter l’original » (.zip accepté tel quel).</li>
    <li><b>Strava</b> : Paramètres → Mon compte → « Télécharger ou supprimer votre compte » → archive ; importer le dossier <code>activities</code>.</li>
    <li><b>Coros / Polar / Suunto</b> : export d’activité en .fit ou .gpx depuis l’appli.</li></ul>
  <p class="muted small">Pense à renseigner ton profil (FC max, FC repos) pour des zones et des estimations justes.</p></div>`;
}

/* ------------------------------------------------------------- briques */
const LEVEL = { alerte: [Icons.i('stop'), 'bad'], attention: [Icons.i('alert'), 'warn'], info: [Icons.i('info'), 'muted'] };
function alertsCard(list) {
  if (!list.length) return `<div class="card side"><h2>Points de vigilance</h2><p class="ok small">✓ Rien à signaler : charge, intensité et récupération sont dans les clous.</p></div>`;
  return `<div class="card side"><h2>Points de vigilance</h2>${list.map(x => `<div class="alert"><span class="${LEVEL[x.level][1]}">${LEVEL[x.level][0]}</span><div><b>${esc(x.title)}</b><br><span class="small">${esc(x.text)}</span></div></div>`).join('')}</div>`;
}
function ring(score, color, size = 92) {
  const r = 34, c = 2 * Math.PI * r, f = C.clamp(score, 0, 100) / 100;
  return `<svg class="ring" style="width:${size}px;height:${size}px" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${r}" stroke="var(--grid)"/><circle cx="42" cy="42" r="${r}" stroke="${color}" stroke-dasharray="${c * f} ${c}" transform="rotate(-90 42 42)"/>
    <text x="42" y="47" text-anchor="middle">${score}</text></svg>`;
}
function readinessCard(rd) {
  const col = rd.score >= 75 ? 'var(--goodfill)' : rd.score >= 50 ? 'var(--warn)' : 'var(--crit)';
  return `<div class="card side"><div class="hero-row">${ring(rd.score, col, 78)}<div>
    <div class="k muted small">Forme du jour</div><div class="hero-title">${esc(rd.verdict)}</div></div></div>
    <ul class="why">${(rd.why.length ? rd.why : ['selon ta charge d’entraînement uniquement']).map(w => `<li>${esc(w)}</li>`).join('')}</ul>
    ${rd.hasHealth ? '' : `<p class="muted small" style="margin:4px 0 0">${isApp() ? 'Connecte Garmin pour y ajouter FC au repos, VFC et sommeil.' : 'FC au repos, VFC et sommeil : avec la synchro Garmin.'}</p>`}</div>`;
}
/* Objectifs de volume : jauge + repère « où tu devrais en être » */
function goalsCard() {
  const gp = C.goalProgress(runs, P.volGoals);
  if (!gp.length) return `<div class="card side"><h2>Objectifs</h2><p class="muted small">Fixe-toi un objectif de kilomètres par semaine, mois ou an dans <a href="#/profil">Profil</a>.</p></div>`;
  return `<div class="card side"><h2>Objectifs</h2>${gp.map(g => {
    const pct = Math.min(100, g.done / g.target * 100), exp = Math.min(100, g.expected / g.target * 100), ahead = g.done >= g.expected;
    return `<div class="goal"><div class="flex"><b class="small">${g.label}</b><span class="right small">${fNum(g.done, 1)} / ${g.target} km</span></div>
      <div class="gauge big"><div style="width:${pct}%;background:${g.done >= g.target ? 'var(--goodfill)' : 'var(--accent)'}"></div><i style="left:${exp}%" title="où tu devrais en être aujourd’hui"></i></div>
      <span class="small ${g.done >= g.target || ahead ? 'ok' : 'muted'}">${g.done >= g.target ? '✓ objectif atteint' : `${ahead ? 'en avance' : 'en retard'} de ${fNum(Math.abs(g.done - g.expected), 1)} km · reste ${fNum(g.target - g.done, 1)} km en ${g.daysLeft} j`}</span></div>`; }).join('')}</div>`;
}
/* Cette semaine : barres du lundi au dimanche */
function weekCard() {
  const w0 = C.startOfWeek(Date.now()), days = [];
  for (let k = 0; k < 7; k++) { const d = C.dayKey(w0 + k * C.DAY + 3 * 3600000); days.push({ d, rs: runs.filter(a => C.dayKey(a.start) === d) }); }
  const km = days.map(x => C.sum(x.rs.map(a => a.m.dist)) / 1000), max = Math.max(5, ...km), tot = C.sum(km);
  const time = C.sum(days.flatMap(x => x.rs).map(a => a.m.moving)), up = C.sum(days.flatMap(x => x.rs).map(a => a.m.ascent || 0));
  const st = C.streaks(runs);
  return `<div class="card side"><h2>Cette semaine</h2>
    <div class="week-stats"><div><b>${fNum(tot, 1)}</b><span>km${P.volGoals && P.volGoals.week ? ` / ${P.volGoals.week}` : ''}</span></div><div><b>${fDurHM(time)}</b><span>temps</span></div><div><b>${Math.round(up)}</b><span>m D+</span></div></div>
    ${P.volGoals && P.volGoals.week ? `<div class="gauge" style="margin:-4px 0 12px" title="objectif de la semaine"><div style="width:${Math.min(100, tot / P.volGoals.week * 100)}%;background:${tot >= P.volGoals.week ? 'var(--goodfill)' : 'var(--accent)'}"></div></div>` : ''}
    <div class="week-bars">${days.map((x, k) => `<div class="wb${C.dayKey(Date.now()) === x.d ? ' today' : ''}" data-tip="${esc(`<b>${fDate(x.d, { weekday: 'long', day: 'numeric' })}</b><br>${km[k] ? fNum(km[k], 1) + ' km' : 'repos'}`)}">
      <i style="height:${km[k] ? Math.max(8, km[k] / max * 100) : 0}%;background:${x.rs[0] ? kindColor(x.rs[0]) : 'var(--grid)'}"></i><span>${'LMMJVSD'[k]}</span></div>`).join('')}</div>
    ${st.currentWeeks >= 2 ? `<p class="small" style="margin:8px 0 0"><span class="warn">${Icons.i('flame')}</span> <b>${st.currentWeeks} semaines</b> d’affilée avec au moins une sortie</p>` : ''}</div>`;
}
const MEDAL = { 1: [Icons.medal(1), 'Record'], 2: [Icons.medal(2), '2e meilleur temps'], 3: [Icons.medal(3), '3e meilleur temps'] };
function medalsLine(a, max = 4) {
  const md = (a.m.medals || []).sort((x, y) => x.rank - y.rank || y.D - x.D);
  if (!md.length) return '';
  return `<div class="medals">${md.slice(0, max).map(x => `<span class="medal r${x.rank}" title="${MEDAL[x.rank][1]} sur ${x.l}">${MEDAL[x.rank][0]} ${x.l} <b>${fDur(x.dur)}</b></span>`).join('')}${md.length > max ? `<span class="muted small">+${md.length - max}</span>` : ''}</div>`;
}
/* Badges d'une sortie : séance du plan (et son respect), chaussures */
function feedBadges(a) {
  const b = [], p = a.isRun ? Plan.forAct(a) : null;
  if (p) {
    const c = Plan.matches().cmp.get(p.id), sc = c ? c.score : null;
    b.push(`<span class="badge ${sc == null || sc >= 80 ? 'ok' : 'warn'}" title="Séance prévue dans ton plan">${sc == null || sc >= 80 ? '✓' : '≈'} ${esc(p.w.name)}${sc != null ? ` · ${sc} %` : ''}</span>`);
  }
  const s = a.shoe && Gear.get(a.shoe);
  if (s) b.push(`<span class="badge">${Icons.shoe()} ${esc(s.name)}</span>`);
  return b.length ? `<div class="badges">${b.join('')}</div>` : '';
}
/* Prochaine séance du plan (colonne de droite) */
function nextSessionCard() {
  const today = isoDate(Date.now()), M = Plan.matches();
  const p = Plan.all().find(x => x.date >= today && !M.act.get(x.id));
  if (!p) return '';
  const s = C.workoutSummary(p.w, M.o), when = p.date === today ? 'Aujourd’hui' : fDate(Date.parse(p.date + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'short' });
  return `<div class="card side click-card" onclick="location.hash='#/plan'"><h2>Prochaine séance</h2>
    <div class="muted small">${when}</div><div class="hero-title">${esc(p.w.name)}</div>
    <div class="small">≈ ${fDurHM(s.dur)} · ${fNum(s.dist / 1000, 1)} km${p.garmin && !p.garmin.stale ? ` · ${Icons.i('watch')} sur la montre` : ''}</div></div>`;
}
/* Une carte du fil d'activités */
function feedCard(a) {
  const m = a.m, isRun = a.isRun;
  const kindTxt = isRun && m.kind ? m.kind.label : a.sportLabel;
  const stat = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
  const excerpt = a.ai ? a.ai.text.replace(/\*\*[^*]+\*\*\s*[—:-]?\s*/g, '').split('\n').find(l => l.trim().length > 40) : null;
  return `<article class="card feed-card" onclick="if(!event.target.closest('button,a'))location.hash='#/sortie/${a.id}'">
    <header class="fc-head"><span class="fc-icon" style="background:${kindColor(a)}">${isRun ? Icons.kind(m.kind && m.kind.key) : Icons.other()}</span>
      <div class="fc-title"><b>${esc(a.name)}</b><span class="muted small">${fDate(a.start, { weekday: 'long', day: 'numeric', month: 'long' })} à ${new Date(a.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}${a.place ? ` · ${esc(a.place)}` : ''} · ${esc(kindTxt)}${a.isRace ? ' · course/test' : ''}</span></div></header>
    ${a.note && a.note.comment ? `<p class="fc-desc">${esc(a.note.comment)}</p>` : ''}
    <div class="fc-stats">
      ${stat('Distance', fKm(m.dist, 2) + ' km')}${stat('Allure', fPace(paceOf(m.dist, m.moving)) + ' /km')}${stat('Temps', fDur(m.moving))}
      ${m.ascent != null && m.ascent >= 30 ? stat('Dénivelé', '+' + Math.round(m.ascent) + ' m') : ''}${m.avgHr ? stat('FC moy.', Math.round(m.avgHr) + ' bpm') : ''}
    </div>
    ${medalsLine(a)}${feedBadges(a)}${Photos.strip(a)}
    ${a.lat.length ? `<div class="fc-map">${Maps.view({ tracks: [Maps.slim(a)], h: 220, still: true })}</div>` : ''}
    ${excerpt ? `<p class="small ai-excerpt"><span class="muted">${Icons.i('coach')}</span> ${esc(excerpt)}</p>` : ''}
  </article>`;
}

/* ---------------------------------------------------- forme et fraîcheur (façon Strava « Fitness & Freshness »)
   Forme = charge moyenne sur 42 jours (CTL), fatigue = sur 7 jours (ATL), fraîcheur = forme − fatigue (TSB).
   Sous la courbe : l'effort de chaque jour. */
const FRESH = tsb => tsb > 5 ? ['Reposé', 'ok'] : tsb > -10 ? ['Équilibré', ''] : tsb > -30 ? ['En charge : bloc productif', 'warn'] : ['Surcharge : risque de fatigue', 'bad'];
function fitnessCard(ls) {
  if (!ls.length) return '';
  const now = ls[ls.length - 1], ago = ls[Math.max(0, ls.length - 29)], tsb = now.ctl - now.atl, [state, cls] = FRESH(tsb);
  const xs = ls.map(d => d.day);
  return `<div class="card"><h2>Forme, fatigue et fraîcheur</h2>
    <div class="you-tiles fit-tiles">
      <div><b style="color:var(--s1)">${fNum(now.ctl, 0)}</b><span>Forme <i class="${now.ctl >= ago.ctl ? 'ok' : 'muted'}">${fSigned(now.ctl - ago.ctl, 0)} en 4 sem.</i></span></div>
      <div><b style="color:var(--s5)">${fNum(now.atl, 0)}</b><span>Fatigue (7 j)</span></div>
      <div><b style="color:var(--s4)">${fSigned(tsb, 0)}</b><span>Fraîcheur</span></div>
      <div><b class="${cls}" style="font-size:16px">${state}</b><span>aujourd’hui</span></div></div>
    ${Charts.lineChart({ xs, zero: true, xFmt: fShort, tipX: x => fDate(x), h: 210, series: [
      { ys: ls.map(d => d.ctl), color: 'var(--s1)', label: 'Forme (42 j)', fmt: v => fNum(v, 0), area: true },
      { ys: ls.map(d => d.atl), color: 'var(--s5)', label: 'Fatigue (7 j)', fmt: v => fNum(v, 0) },
      { ys: ls.map(d => d.ctl - d.atl), color: 'var(--s4)', label: 'Fraîcheur', fmt: v => fSigned(v, 0), dash: true }] })}
    ${Charts.lineChart({ xs, xFmt: fShort, tipX: x => fDate(x), h: 90, series: [{ ys: ls.map(d => d.load), color: 'var(--s2)', label: 'Effort du jour', fmt: v => v ? Math.round(v) : 'repos', area: true }] })}
    <p class="muted small note">Effort = charge TRIMP (fréquence cardiaque, ou allure sans FC). Fraîcheur positive = reposé ; entre −10 et −30 = bloc d’entraînement normal ; plus bas = attention à la fatigue.</p></div>`;
}

/* ---------------------------------------------------- graphiques (Progression) */
function trainingChartsCard() {
  const now = Date.now();
  const RANGES = { '3m': ['3 mois', 13], '6m': ['6 mois', 26], '1y': ['1 an', 52], all: ['Tout', Math.min(260, Math.ceil((now - runs[runs.length - 1].start) / (7 * C.DAY)) + 1)] };
  const rk = RANGES[P.dashRange] ? P.dashRange : '6m', NW = Math.max(2, RANGES[rk][1]);
  const weeks = C.weeklyStats(runs, NW, now), ls = C.loadSeries(runs, NW * 7, now);
  const recs = C.bestCurve(runs, rk === 'all' ? 0 : weeks[0].s, now + 1).filter(r => r.dur);
  return `<div class="flex" style="margin-bottom:10px"><h2 style="margin:0">Volume et forme</h2><span class="right"></span>
      <span class="range">${Object.entries(RANGES).map(([k, v]) => `<button class="${k === rk ? 'primary' : ''}" onclick="P.dashRange='${k}';saveP();route()">${v[0]}</button>`).join('')}</span></div>
  <div class="card"><h2>Volume par semaine (km)</h2>
    ${Charts.barChart({ labels: weeks.map(w => fShort(w.s)), values: weeks.map(w => w.km), fadeLast: true, color: 'var(--s1)',
      tips: weeks.map(w => `<b>Semaine du ${fDate(w.s, { day: 'numeric', month: 'long' })}</b><br>${fNum(w.km, 1)} km · ${w.n} sortie(s) · ${fDurHM(w.time)}`) })}
    <p class="muted small note">La dernière barre (atténuée) est la semaine en cours.</p></div>
  ${fitnessCard(ls)}
  <div class="card tight"><h2 class="pad">Records ${rk === 'all' ? '' : `<span class="muted small normal">— ${RANGES[rk][0]}</span>`}</h2>
    <table><tr><th>Distance</th><th class="r">Temps</th><th class="r">Allure</th><th>Date</th><th>Sortie</th></tr>
    ${recs.map(r => `<tr class="click" onclick="location.hash='#/sortie/${r.a.id}'"><td>${r.l}</td><td class="r"><b>${fDur(r.dur)}</b></td><td class="r">${fPace(r.pace)} /km</td><td>${fDate(r.a.start)}</td><td>${esc(r.a.name)}</td></tr>`).join('')}
    </table></div>`;
}

/* ------------------------------------------------------------- vue */
function viewDashboard() {
  if (!runs.length) return emptyState();
  const now = Date.now();
  const F = C.fitnessAt(runs, now, P.window), pr = C.predictions(F, C.volumeStats(runs, now), undefined, persModel(now));
  const rd = C.readiness(runs, HEALTH, now);
  const al = C.alerts(runs, now, { readiness: rd });
  for (const w of Gear.warnings()) al.push({ level: w.km >= w.s.limit ? 'attention' : 'info', title: `Chaussures « ${w.s.name} » usées`, text: `${Math.round(w.km)} km pour une limite de ${w.s.limit} km : pense à les remplacer (amorti moins bon).` });
  const nFeed = +(sessionStorage.getItem('ac-feed') || 8);
  const feed = [...acts].sort((x, y) => y.start - x.start).slice(0, nFeed);
  return `<div class="home">
    <section class="feed">
      <div class="flex"><h1>Fil d’activités</h1><span class="right"></span>${isApp() ? `<button title="Petite fenêtre toujours visible : forme du jour, semaine, prochaine séance, objectif" onclick="Widget.show()">${Icons.i('watch')} Mini-fenêtre</button>` : ''}</div><p class="sub">${runs.length} sortie(s) de course · dernière le ${fDate(runs[0].start, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      ${feed.map(feedCard).join('')}
      ${acts.length > nFeed ? `<p style="text-align:center"><button onclick="sessionStorage.setItem('ac-feed',${nFeed + 10});route()">Voir plus d’activités</button></p>` : ''}
    </section>
    <aside class="widgets">
      ${readinessCard(rd)}
      ${nextSessionCard()}
      ${weekCard()}
      ${weekLoadCard()}
      ${weekBilanCard()}
      <div class="card side"><h2>Niveau et prédictions</h2>
        <div class="pred-mini"><div><span>Niveau (VDOT)</span><b>${fNum(F.synth, 1)}</b></div><div><span>5 km</span><b>${fDur(pr[0].synth)}</b></div>
          <div><span>10 km</span><b>${fDur(pr[1].synth)}</b></div><div><span>Semi</span><b>${fDur(pr[2].synth)}</b></div></div>
        <p class="muted small" style="margin:6px 0 0">${esc(F.how || '')} · <a href="#/predictions">détails</a></p></div>
      ${goalsCard()}
      ${alertsCard(al)}
    </aside>
  </div>`;
}
