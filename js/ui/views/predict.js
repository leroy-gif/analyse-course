/* =============================================================================
   VUE — Prédictions : niveau, temps prédits, objectif, allures, PARCOURS
   ============================================================================= */
'use strict';
const PROB_TXT = p => p == null ? '–' : p > 0.8 ? 'très probable' : p > 0.55 ? 'probable' : p > 0.35 ? 'serré' : p > 0.15 ? 'ambitieux' : 'très ambitieux';
const DIST_OPTS = [['5000', '5 km'], ['10000', '10 km'], ['21097.5', 'Semi-marathon'], ['42195', 'Marathon']];

/* ------------------------------------------------------------- parcours */
const Routes = {
  all: () => Store.kv.get('ac-parcours', []),
  save: list => Store.kv.set('ac-parcours', list),
  // stockage compact : [d, ele, lat, lon] arrondis
  pack: r => ({ id: 'r' + Date.now() + Math.floor(Math.random() * 1000), name: r.name, total: r.total, hasEle: r.hasEle,
    pts: r.pts.map(p => [Math.round(p.d), Math.round(p.ele * 10) / 10, +p.lat.toFixed(5), +p.lon.toFixed(5)]) }),
  unpack: r => ({ ...r, pts: r.pts.map(([d, ele, lat, lon]) => ({ d, ele, lat, lon })) }),
};
async function importRoutes(files) {
  const list = Routes.all(), errs = [];
  for (const f of files) {
    try { list.push(Routes.pack(C.parseRoute(f.name, await f.arrayBuffer()))); }
    catch (e) { errs.push(`${f.name} : ${e.message}`); }
  }
  Routes.save(list);
  if (list.length) sessionStorage.setItem('ac-route', list[list.length - 1].id);
  route();
  if (errs.length) toast(`<h3>Parcours</h3><ul class="small">${errs.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, 0);
}
function delRoute(id) {
  if (!confirm('Supprimer ce parcours ?')) return;
  Routes.save(Routes.all().filter(r => r.id !== id)); route();
}
/* prédiction sur un parcours : selon ma forme ou pour un temps visé ; coût de la pente
   personnel si coché (Forme et progrès › Analyses), sinon Minetti */
function routePred(r, F, mode, target) {
  const pg = P.myGrade ? myGrade() : null, gradeFn = pg ? pg.fn : undefined;
  return mode === 'objectif' && target ? C.routePrediction(r, { target, gradeFn }) : F.synth ? C.routePrediction(r, { vdot: F.synth, gradeFn }) : null;
}
function routeCard(F) {
  const list = Routes.all();
  const sel = list.find(r => r.id === sessionStorage.getItem('ac-route')) || list[0];
  const head = `<div class="flex"><h2 style="margin:0">Prédiction sur un parcours</h2><span class="right"></span>
    <button onclick="$('#routeIn').click()">Ajouter un parcours (GPX / FIT)</button>
    <input type="file" id="routeIn" accept=".gpx,.fit,.tcx" multiple hidden onchange="importRoutes(this.files);this.value=''"></div>`;
  if (!sel) return `<div class="card">${head}<p class="muted">Charge le tracé d’une course (GPX ou FIT « parcours » exporté de Garmin, Strava, du site de l’organisateur…) : l’appli prédit ton temps en tenant compte du dénivelé et te donne l’allure à tenir à chaque kilomètre. Tu peux aussi le glisser-déposer sur cette page.</p></div>`;
  const r = Routes.unpack(sel);
  const mode = sessionStorage.getItem('ac-route-mode') || 'forme';
  const target = parseTime(sessionStorage.getItem('ac-route-target') || '') || (P.goal && Math.abs(P.goal.d - r.total) < 500 ? P.goal.t : null);
  const pr = routePred(r, F, mode, target);
  const xs = r.pts.map(p => p.d / 1000);
  return `<div class="card">${head}
    <div class="flex" style="margin:12px 0">
      <select style="width:auto" onchange="sessionStorage.setItem('ac-route',this.value);route()">${list.map(x => `<option value="${x.id}" ${x.id === sel.id ? 'selected' : ''}>${esc(x.name)} — ${fKm(x.total, 1)} km</option>`).join('')}</select>
      <button class="link" onclick="delRoute('${sel.id}')">supprimer</button>
      ${myGrade() ? `<label class="check" style="margin:0"><input type="checkbox" ${P.myGrade ? 'checked' : ''} onchange="P.myGrade=this.checked;saveP();route()"> mon coût de la pente</label>` : ''}
      <span class="right"></span>
      <button class="${mode === 'forme' ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-route-mode','forme');route()">Selon ma forme</button>
      <button class="${mode === 'objectif' ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-route-mode','objectif');route()">Pour un temps visé</button>
      ${mode === 'objectif' ? `<input style="width:110px" value="${target ? fDur(target) : ''}" placeholder="1:30:00" onchange="sessionStorage.setItem('ac-route-target',this.value);route()">` : ''}
    </div>
    ${r.hasEle ? Charts.lineChart({ xs, series: [{ ys: r.pts.map(p => p.ele), color: 'var(--s3)', label: 'Altitude', fmt: v => Math.round(v) + ' m', area: true }], xFmt: v => v + ' km', tipX: x => fNum(x, 2) + ' km', h: 150, yPad: 0.2, yFmt: v => Math.round(v) }) : '<p class="muted small">Ce tracé n’a pas d’altitude : prédiction faite comme sur du plat.</p>'}
    ${!pr ? `<p class="muted">${mode === 'objectif' ? 'Indique un temps visé.' : 'Pas encore assez de données pour estimer ta forme.'}</p>` : `
    <div class="tiles" style="margin-top:12px">
      ${tile(mode === 'objectif' ? 'Temps visé' : 'Temps prédit', fDur(pr.total), `${fPace(pr.total / r.total * 1000)} /km de moyenne`)}
      ${tile('Sur le plat, ce serait', fDur(pr.flat), `le dénivelé coûte ${fSigned(pr.extra, 0)} s`)}
      ${tile('Dénivelé positif', `${Math.round(pr.up)} m`, `${fNum(pr.up / r.total * 1000, 0)} m/km`)}
      ${tile('Effort à tenir', fPace(pr.flatPace) + ' /km', 'allure « équivalent plat », constante tout du long')}
    </div>
    <table class="small"><tr><th>Km</th><th class="r">Allure à tenir</th><th class="r">Temps du km</th><th class="r">Temps cumulé</th><th class="r">Montée</th><th class="r">Descente</th></tr>
    ${pr.kms.map(k => `<tr><td>${k.len < 1000 ? fNum(k.km - 1 + k.len / 1000, 2) : k.km}</td><td class="r"><b>${fPace(k.pace)}</b></td><td class="r">${fDur(k.time)}</td><td class="r">${fDur(k.cum)}</td><td class="r">${k.up >= 1 ? '+' + Math.round(k.up) + ' m' : ''}</td><td class="r">${k.down >= 1 ? '−' + Math.round(k.down) + ' m' : ''}</td></tr>`).join('')}
    </table>
    <p class="muted small note">Principe : effort constant. L’allure ralentit dans les montées et accélère un peu dans les descentes (coût de la pente ${P.myGrade && myGrade() ? '<b>mesuré sur tes sorties</b>' : 'selon Minetti'}, gain en descente plafonné). ${mode === 'forme' ? `Forme utilisée : VDOT ${fNum(F.synth, 1)}.` : ''} Ne tient pas compte du vent, de la chaleur ni des virages.</p>`}
  </div>`;
}

/* ------------------------------------------------------------- vue */
function viewPredict() {
  if (!runs.length) return emptyState() + routeCard({});
  const now = Date.now();
  const F = C.fitnessAt(runs, now, P.window), vol = C.volumeStats(runs, now), pers = persModel(now), pr = C.predictions(F, vol, undefined, pers);
  const G0 = P.goal || { d: 21097.5, t: 5400, date: now + 120 * C.DAY };
  const ga = F.synth != null ? C.goalAnalysis(runs, F, G0, now, P.window) : null;
  const isStd = DIST_OPTS.some(o => +o[0] === G0.d);
  const paces = F.synth ? C.trainingPaces(F.synth) : [];
  return `<h1>Prédictions</h1>
  <p class="sub">Basées sur tes sorties des
    <select style="width:auto;display:inline-block;margin:0 4px" onchange="P.window=+this.value;saveP();route()">
      ${[30, 60, 90, 180, 365].map(w => `<option value="${w}" ${P.window === w ? 'selected' : ''}>${w}</option>`).join('')}
    </select> derniers jours (${F.n} sortie(s)).</p>
  ${F.synth == null ? `<div class="card"><p>Pas assez de données récentes : il faut au moins une sortie de 3 km ou plus sur la période${runs.some(a => a.m.hasHR) ? '' : ', ou des sorties avec fréquence cardiaque'}.</p></div>` : `
  <div class="tiles">
    ${tile('VDOT retenu', fNum(F.synth, 1), F.how)}
    ${tile(F.R ? 'Performance de référence' : 'D’après tes efforts', F.A ? fNum((F.R || F.A).v, 1) : '–', F.A ? `${(F.R || F.A).e.l} en ${fDur((F.R || F.A).e.dur)} le ${fShort((F.R || F.A).a.start)}` : 'aucun effort ≥ 3 km')}
    ${tile('D’après la cardio', F.B != null ? fNum(F.B, 1) : '–', F.B != null ? `médiane de ${F.nB} sorties` : 'FC max/repos + sorties avec FC requises')}
    ${tile('Volume récent', fNum(vol.kmWeek, 0) + ' km/sem', `plus longue : ${fKm(vol.longest, 1)} km`)}
  </div>
  <div class="card tight"><h2 class="pad">Temps prédits</h2>
    <table><tr><th>Distance</th><th class="r">Prédiction</th><th class="r">Allure</th><th class="r">Fourchette des modèles</th><th class="r">Efforts</th><th class="r">Cardio</th><th class="r">Riegel</th>${pers ? '<th class="r">Perso</th>' : ''}</tr>
    ${pr.map(p => `<tr><td>${p.l}</td><td class="r"><b>${fDur(p.synth)}</b></td><td class="r">${fPace(paceOf(p.d, p.synth))} /km</td>
      <td class="r">${p.lo != null ? `${fDur(p.lo)} – ${fDur(p.hi)}` : '–'}</td>
      <td class="r muted">${fDur(p.models.efforts)}</td><td class="r muted">${fDur(p.models.cardio)}</td><td class="r muted">${fDur(p.models.riegel)}</td>${pers ? `<td class="r muted">${fDur(p.models.perso)}</td>` : ''}</tr>
      ${p.warn.length ? `<tr><td></td><td colspan="${pers ? 7 : 6}" class="warnline">Probablement optimiste : ${p.warn.join(', ')}.</td></tr>` : ''}`).join('')}
    </table>
    ${persCard(pers)}
    <div class="small muted pad"><p><b>Efforts</b> : ton meilleur passage récent ≥ 3 km converti avec les tables de Jack Daniels (VDOT). Si tu n’as couru qu’en endurance, il sous-estime ton niveau — coche tes courses/tests dans « Sorties ».<br>
      <b>Cardio</b> : relation allure ajustée ↔ fréquence cardiaque sur tes portions régulières (même principe que l’estimation VO2max des montres). Dépend de FC max et FC repos justes.<br>
      <b>Riegel</b> : extrapolation T₂ = T₁ × (D₂/D₁)<sup>1,06</sup> depuis ton meilleur effort.<br>
      <b>Perso</b> : même formule avec <b>ton</b> exposant, mesuré sur tes propres performances (voir « Ton endurance »). Quand il existe, c’est lui qui donne la prédiction.<br>
      Les prédictions supposent un entraînement adapté à la distance, un parcours plat et de bonnes conditions.</p></div>
  </div>`}
  <div class="card"><h2>Objectif</h2>
    <div class="form">
      <label>Distance<select id="gD" onchange="$('#gX').disabled=this.value!=='x'">${DIST_OPTS.map(o => `<option value="${o[0]}" ${+o[0] === G0.d ? 'selected' : ''}>${o[1]}</option>`).join('')}<option value="x" ${isStd ? '' : 'selected'}>Autre…</option></select></label>
      <label>Autre distance (km)<input id="gX" type="number" step="0.1" min="1" value="${isStd ? '' : G0.d / 1000}" ${isStd ? 'disabled' : ''}></label>
      <label>Temps visé (h:mm:ss)<input id="gT" value="${fDur(G0.t)}"></label>
      <label>Date de la course<input id="gW" type="date" value="${isoDate(G0.date)}"></label>
      <button class="primary" onclick="saveGoal()">Calculer</button>
    </div>
    ${ga ? `<div style="margin-top:18px">
      <p class="verdict">${PROB_TXT(ga.prob)} <span class="muted" style="font-weight:400;font-size:15px">— environ ${Math.round(ga.prob * 100)} % de chances selon la tendance actuelle</span></p>
      <div class="tiles" style="margin-top:12px">
        ${tile('Allure à tenir', fPace(paceOf(G0.d, G0.t)), `/km sur ${fKm(G0.d, G0.d % 1000 ? 1 : 0)} km`)}
        ${tile('VDOT nécessaire', fNum(ga.req, 1), ga.req <= ga.cur ? '<span class="ok">✓ déjà à ton niveau</span>' : `+${fNum(ga.req - ga.cur, 1)} à gagner`)}
        ${tile('VDOT actuel', fNum(ga.cur, 1), `tendance ${ga.rawSlope != null ? fSigned(ga.rawSlope, 2) + ' / mois' + (Math.abs(ga.rawSlope - ga.slopeMonth) > 0.01 ? ` (comptée ${fSigned(ga.slopeMonth, 1)})` : '') : 'inconnue'}`)}
        ${tile('VDOT projeté le jour J', fNum(ga.proj, 1), `dans ${Math.round(ga.days)} jours · temps projeté ${fDur(C.timeForVdot(G0.d, ga.proj))}`)}
      </div>
      <p class="muted small">Projection : tendance de ton VDOT sur 12 semaines, plafonnée à +1 point/mois et appliquée au maximum sur 6 mois. La probabilité tient compte de l’incertitude, qui grandit avec l’éloignement de la date. C’est une indication, pas une garantie.</p>
    </div>` : ''}
  </div>
  ${raceDayCard(F)}
  ${resultsCard()}
  ${paces.length ? `<div class="card tight"><h2 class="pad">Allures d’entraînement conseillées (VDOT ${fNum(F.synth, 1)})</h2>
    <table><tr><th>Type</th><th class="r">Allure (min/km)</th><th>Usage</th></tr>
    ${paces.map(p => `<tr><td>${p.k}</td><td class="r"><b>${p.r.length > 1 ? `${fPace(p.r[0])} – ${fPace(p.r[1])}` : fPace(p.r[0])}</b></td><td class="muted">${p.note}</td></tr>`).join('')}
    </table></div>` : ''}
  ${routeCard(F)}`;
}
/* ------------------------------------------------- endurance personnelle (modèle perso) */
function persCard(pers) {
  const head = '<h3 class="pad">Ton endurance (prédictions calibrées sur toi)</h3>';
  if (!pers) return `<div class="pad small">${head}<p class="muted">Pas encore calibré : il faut au moins <b>deux performances de référence</b> de distances bien différentes (l’une au moins le double de l’autre, à moins de ${C.PERSO.maxGapDays} jours d’écart) — par exemple un 5 km et un 10 km à fond, ou un test VMA et un 10 km. Coche tes courses dans la page de la sortie, ou saisis un résultat ci-dessous.</p></div>`;
  const diff = pers.k - pers.kRef;
  const verdict = diff < -0.01 ? 'meilleure que ne le prévoient les tables : tu ralentis peu quand la distance s’allonge (profil endurant)'
    : diff > 0.01 ? 'moins bonne que ne le prévoient les tables : tu es plus « vitesse » qu’« endurance » — le volume et les sorties longues te feront gagner le plus'
    : 'conforme aux tables standard';
  return `<div class="pad small">${head}
    <p>Ton exposant : <b>${fNum(pers.k, 3)}</b> (tables standard sur les mêmes distances : ${fNum(pers.kRef, 3)}). Endurance <b>${verdict}</b>.</p>
    <p class="muted">Mesuré sur ${pers.pairs.length} paire(s) : ${pers.pairs.slice(0, 4).map(p => `${fKm(p.s.D, 1)} km en ${fDur(p.s.t)} → ${fKm(p.l.D, 1)} km en ${fDur(p.l.t)}`).join(' · ')}.
      Fiable entre ${fKm(pers.minD, 1)} et ${fKm(pers.maxD * 1.5, 0)} km ; au-delà, c’est une extrapolation.</p></div>`;
}
/* ------------------------------------------------- performances de référence
   Ce qui sert de base aux prédictions : courses/tests cochés, efforts à fond
   reconnus par la FC, et résultats saisis à la main (test VMA, course sans montre). */
function resultsCard() {
  const now = Date.now(), from = now - P.window * C.DAY;
  const srcOf = x => x.kind === 'course' ? 'course cochée' : x.kind === 'saisi' ? 'saisi' : `à fond (FC ${Math.round(x.hr)} = ${Math.round(x.hr / PV.fcmax * 100)} %)`;
  const list = C.refPerformances(runs, from, now).map(x => ({ ...x, src: srcOf(x), id: x.a && x.a.id }));
  // résultats saisis trop anciens : affichés (pour pouvoir les supprimer) mais ignorés
  (P.results || []).forEach((r, k) => { if (r.date <= from) list.push({ date: r.date, label: r.label || `${fKm(r.d, 2)} km`, t: r.t, vdot: C.vdotFrom(r.d, r.t), src: 'saisi', k, old: true }); });
  list.sort((x, y) => y.date - x.date);
  return `<div class="card"><h2>Performances de référence</h2>
    <p class="small">Les prédictions partent de ta meilleure performance <b>réelle</b> des ${P.window} derniers jours : courses ou tests cochés, efforts « à fond » reconnus automatiquement (au moins 5 min à une FC moyenne élevée pour la durée de l’effort : ${Math.round(C.hardHrFor(2700))} bpm sur ~45 min, ${Math.round(C.hardHrFor(6600))} bpm sur ~1 h 50), et résultats que tu saisis. Elles ne sont jamais plus lentes que ce que tu as réellement couru.</p>
    ${list.length ? `<table class="small"><tr><th>Date</th><th>Performance</th><th class="r">Temps</th><th class="r">VDOT</th><th>Source</th><th></th></tr>
      ${list.map(x => `<tr${x.id ? ` class="click" onclick="if(!event.target.closest('button'))location.hash='#/sortie/${x.id}'"` : ''}><td>${fDate(x.date)}</td><td>${esc(x.label)}</td><td class="r">${fDur(x.t)}</td><td class="r"><b>${fNum(x.vdot, 1)}</b></td>
        <td>${esc(x.src)}${x.old ? ' <span class="muted">(trop ancien, ignoré)</span>' : ''}</td><td>${x.k != null ? `<button class="link" onclick="delResult(${x.k})">✕</button>` : ''}</td></tr>`).join('')}</table>`
      : '<p class="muted small">Aucune performance de référence sur la période.</p>'}
    <h3>Ajouter un résultat (test VMA, course sans montre…)</h3>
    <div class="form">
      <label>Date<input id="rsDate" type="date" value="${isoDate(now)}"></label>
      <label>Distance (mètres)<input id="rsDist" type="number" min="400" step="1" placeholder="ex. 1560"></label>
      <label>Temps (m:ss ou h:mm:ss)<input id="rsTime" placeholder="ex. 6:00"></label>
      <label>Nom<input id="rsName" placeholder="ex. Test VMA 6 min"></label>
      <button onclick="addResult()">Ajouter</button>
    </div>
    <p class="muted small note">Test VMA de 6 min : distance parcourue en 6:00 (ex. 1 560 m pour 15,6 km/h). Un test court reflète bien ta vitesse, mais il peut rendre les prédictions longues (semi, marathon) optimistes si ton endurance est encore jeune : c’est signalé dans le tableau.</p></div>`;
}
function addResult() {
  const date = new Date($('#rsDate').value + 'T12:00').getTime(), d = parseFloat($('#rsDist').value), t = parseTime($('#rsTime').value);
  if (!isFinite(date) || !(d >= 400) || !(t >= 60)) return alert('Vérifie la date, la distance (en mètres) et le temps (ex. 6:00).');
  const v = C.vdotFrom(d, t);
  if (v < 20 || v > 85) return alert('Ce résultat semble impossible : vérifie la distance et le temps.');
  P.results = [...(P.results || []), { date, d, t, label: $('#rsName').value.trim() || null }]; saveP(); recompute(); route();
}
function delResult(k) { if (!confirm('Supprimer ce résultat ?')) return; P.results = (P.results || []).filter((_, i) => i !== k); saveP(); recompute(); route(); }
function saveGoal() {
  const dv = $('#gD').value, d = dv === 'x' ? parseFloat($('#gX').value) * 1000 : +dv;
  const t = parseTime($('#gT').value), date = new Date($('#gW').value + 'T09:00').getTime();
  if (!(d > 500) || !t || !isFinite(date)) { alert('Vérifie la distance, le temps (ex. 1:30:00) et la date.'); return; }
  P.goal = { d, t, date }; saveP(); route();
}

/* ------------------------------------------------- jour J : chaleur, ravitaillement, bracelet
   Base : temps visé (objectif) ou temps prédit ; + chaleur (ta propre perte par °C si mesurée) ;
   temps de passage au km (parcours chargé de la même distance : allures selon le dénivelé). */
function raceDayPlan(F) {
  const G = P.goal; if (!G) return null;
  const basis = sessionStorage.getItem('ac-rd-basis') || 'objectif', temp = parseFloat(sessionStorage.getItem('ac-rd-temp') || '15');
  const base = basis === 'forme' && F.synth ? C.timeForVdot(G.d, F.synth) : G.t;
  const slope = memo('heat', () => C.heatEffect(runs, PV)).slope;
  const rd = C.raceDay(base, G.d, { tempC: temp, heatSlope: slope });
  const r = Routes.all().map(Routes.unpack).find(x => Math.abs(x.total - G.d) < G.d * 0.03);
  const rp = r ? routePred(r, F, 'objectif', rd.total) : null;
  const splits = rp ? rp.kms.map(k => ({ km: k.len < 1000 ? fNum(k.km - 1 + k.len / 1000, 1) : String(k.km), cum: k.cum, pace: k.pace }))
    : [...Array.from({ length: Math.floor(G.d / 1000) }, (_, i) => ({ km: String(i + 1), cum: rd.pace * (i + 1), pace: rd.pace })),
      ...(G.d % 1000 > 50 ? [{ km: fNum(G.d / 1000, 1), cum: rd.total, pace: rd.pace }] : [])];
  return { G, basis, temp, base, slope, rd, splits, route: r ? r.name : null };
}
function raceDayCard(F) {
  const x = raceDayPlan(F); if (!x) return '';
  const { G, rd } = x, set = (k, v) => `sessionStorage.setItem('${k}',${v});route()`;
  return `<div class="card"><div class="flex"><h2 style="margin:0">Jour J : ${fKm(G.d, G.d % 1000 ? 1 : 0)} km le ${fDate(G.date, { day: 'numeric', month: 'long' })}</h2><span class="right"></span>
      <select style="width:auto" onchange="${set('ac-rd-basis', 'this.value')}"><option value="objectif" ${x.basis === 'objectif' ? 'selected' : ''}>pour mon objectif (${fDur(G.t)})</option>${F.synth ? `<option value="forme" ${x.basis === 'forme' ? 'selected' : ''}>selon ma forme actuelle</option>` : ''}</select>
      <label class="check" style="margin:0">Température <input type="number" min="-10" max="40" value="${x.temp}" style="width:64px" onchange="${set('ac-rd-temp', 'this.value')}"> °C</label></div>
    <div class="tiles" style="margin-top:12px">
      ${tile('Temps de base', fDur(x.base), x.basis === 'objectif' ? 'ton objectif' : 'prédit aujourd’hui')}
      ${tile('Effet de la chaleur', rd.extra ? '+' + fDur(rd.extra) : '0', x.temp > 15 ? (x.slope ? `mesuré sur toi : ${fNum(x.slope, 1)} s/km par °C` : 'estimation générale (≈ 0,35 % par °C au-dessus de 15 °C)') : 'pas de pénalité sous 15 °C')}
      ${tile('Temps réaliste', fDur(rd.total), fPace(rd.pace) + ' /km de moyenne')}
      ${tile('Glucides', rd.carbsPerHour ? rd.carbsPerHour + ' g / heure' : 'pas nécessaire', rd.gels.length ? `${rd.gels.length} gel(s)` : 'course courte : de l’eau suffit')}</div>
    <p class="small">${rd.gels.length ? `<b>Gels</b> : ${rd.gels.map(g => `${fDur(g.t)} (≈ km ${fNum(g.km, 0)})`).join(' · ')}. ` : ''}${rd.waters.length ? `<b>Boire</b> quelques gorgées aux km ${rd.waters.join(', ')}.` : ''}</p>
    <p class="small">Temps de passage${x.route ? ` (parcours « ${esc(x.route)} », allures selon le dénivelé)` : ' (allure régulière)'} : ${x.splits.filter((s, i) => (i + 1) % 5 === 0 || i === x.splits.length - 1).map(s => `km ${s.km} <b>${fDur(s.cum)}</b>`).join(' · ')}</p>
    <button onclick="printWristband()">${Icons.i('download')} Bracelet d’allures à imprimer</button>
    <p class="muted small note">Chaleur : à fréquence cardiaque égale, ta perte d’allure par °C est mesurée sur tes sorties (Forme et progrès › Analyses) ; sinon estimation générale. Ravitaillement : un gel toutes les 35 min au-delà de 1 h 15 d’effort, quelques gorgées tous les 5 km.</p></div>`;
}
function printWristband() {
  const x = raceDayPlan(C.fitnessAt(runs, Date.now(), P.window)); if (!x) return;
  const rows = []; for (let i = 0; i < x.splits.length; i += 11) rows.push(x.splits.slice(i, i + 11));
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bracelet d'allures</title><style>
    @page{size:A4 landscape;margin:12mm} body{font-family:"Segoe UI",system-ui,sans-serif;margin:0}
    .band{display:flex;border:2px solid #111;border-radius:6px;overflow:hidden;margin:0 0 6mm;width:max-content}
    .band div{width:22mm;padding:2mm 0;text-align:center;border-right:1px solid #999;font-size:9pt}.band div:last-child{border-right:0}
    .band b{display:block;font-size:13pt}.head{font-size:10pt;margin:0 0 3mm}</style></head><body>
    <p class="head"><b>${fKm(x.G.d, x.G.d % 1000 ? 1 : 0)} km en ${fDur(x.rd.total)}</b> — ${fPace(x.rd.pace)} /km${x.temp > 15 ? ` · prévu pour ${x.temp} °C` : ''}${x.rd.gels.length ? ` · gels : ${x.rd.gels.map(g => 'km ' + fNum(g.km, 0)).join(', ')}` : ''}. Découpe chaque bande et scotche-la autour du poignet.</p>
    ${rows.map(r => `<div class="band">${r.map(s => `<div>km ${s.km}<b>${fDur(s.cum)}</b>${fPace(s.pace)}</div>`).join('')}</div>`).join('')}
    </body></html>`;
  exportPdf(html, `Bracelet ${fKm(x.G.d, 0)} km ${isoDate(x.G.date)}.pdf`);
}