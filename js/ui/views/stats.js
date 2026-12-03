/* =============================================================================
   VUE — Statistiques : ton année en course, totaux, séries, trophées
   + carte de chaleur (page à part, groupe « Cartes »)
   ============================================================================= */
'use strict';
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
function viewStats() {
  if (!runs.length) return emptyState();
  const years = [...new Set(runs.map(a => new Date(a.start).getFullYear()))].sort((x, y) => y - x);
  const Y = +(sessionStorage.getItem('ac-year') || years[0]);
  const r = C.yearRecap(runs, Y) || C.yearRecap(runs, years[0]);
  const st = C.streaks(runs), ach = C.achievements(runs), totals = C.periodTotals(runs, 'year');
  const cmp = (v, p, unit = '', d = 0) => p ? `<span class="${v >= p ? 'ok' : 'muted'}">${v >= p ? '+' : ''}${fNum(v - p, d)}${unit} vs ${r.year - 1}</span>` : '';
  return `<div class="flex"><h1>Statistiques</h1><span class="right"></span>
      <button class="primary" onclick="Stories.open(${r.year})">▶ Mon année en stories</button>
      <select style="width:auto" onchange="sessionStorage.setItem('ac-year',this.value);route()">${years.map(y => `<option ${y === r.year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
    <p class="sub">Ton année ${r.year} en course.</p>
    <div class="card recap">
      <div class="tiles">
        ${tile('Distance', fNum(r.km, 0) + ' km', cmp(r.km, r.prev && r.prev.km, ' km'))}
        ${tile('Sorties', r.n, `${r.days} jours de course ${r.prev ? '· ' + cmp(r.n, r.prev.n) : ''}`)}
        ${tile('Temps de course', fDurHM(r.time), r.prev ? cmp(r.time / 3600, r.prev.time / 3600, ' h') : '')}
        ${tile('Dénivelé', Math.round(r.ascent).toLocaleString('fr-FR') + ' m', `≈ ${fNum(r.ascent / 8849, 1)} × l’Everest`)}
        ${tile('Plus longue sortie', fKm(r.longest.m.dist, 1) + ' km', fShort(r.longest.start))}
        ${tile('Plus grosse semaine', fNum(r.bigWeek[1], 1) + ' km', 'semaine du ' + fShort(r.bigWeek[0]))}
      </div>
      <p>Ton mois le plus chargé : <b>${MONTHS[r.bestMonth]}</b> (${fNum(r.months[r.bestMonth], 0)} km). Tu cours surtout le <b>${WEEKDAYS[r.favDay]}</b>, le plus souvent vers <b>${r.favHour} h</b>.
        ${r.km >= 100 ? `Soit l’équivalent de ${r.km >= 775 ? `<b>${fNum(r.km / 775, 1)} Paris-Marseille</b>` : `<b>${fNum(r.km / 42.195, 0)} marathons</b>`}.` : ''}</p>
      ${Charts.barChart({ labels: MONTHS, values: r.months, tips: r.months.map((v, k) => `<b>${MONTHS[k]} ${r.year}</b><br>${fNum(v, 1)} km`), h: 170 })}
      ${r.prs.length ? `<h3>Meilleurs passages de l’année</h3><table class="small"><tr><th>Distance</th><th class="r">Temps</th><th>Date</th><th></th></tr>
        ${r.prs.map(p => `<tr class="click" onclick="location.hash='#/sortie/${p.a.id}'"><td>${p.l}</td><td class="r"><b>${fDur(p.dur)}</b></td><td>${fDate(p.a.start)}</td><td>${p.isPR ? '<span class="pill">record</span>' : ''}</td></tr>`).join('')}</table>` : ''}
    </div>
    <div class="grid2">
      <div class="card tight"><h2 class="pad">Par type de séance (${r.year})</h2><table><tr><th>Type</th><th class="r">Sorties</th><th class="r">Km</th><th class="r">Temps</th></tr>
        ${r.kinds.map(k => `<tr><td><span class="swb" style="background:${KIND_COL[k.key] || 'var(--muted)'}"></span>${KIND_LABEL[k.key] || k.key}</td><td class="r">${k.n}</td><td class="r">${fNum(k.km, 0)}</td><td class="r">${fDurHM(k.time)}</td></tr>`).join('')}</table></div>
      <div class="card tight"><h2 class="pad">Toutes les années</h2><table><tr><th>Année</th><th class="r">Sorties</th><th class="r">Km</th><th class="r">D+</th><th class="r">Plus longue</th></tr>
        ${totals.map(t => `<tr><td>${t.key}</td><td class="r">${t.n}</td><td class="r"><b>${fNum(t.km, 0)}</b></td><td class="r">${Math.round(t.ascent)} m</td><td class="r">${fKm(t.longest, 1)} km</td></tr>`).join('')}</table>
        <p class="pad small">Série en cours : <b>${st.currentWeeks} semaine(s)</b> d’affilée avec au moins une sortie · record : <b>${st.weeks.best} semaines</b> · plus longue série de jours consécutifs : <b>${st.days.best}</b>.</p></div>
    </div>
    ${habitsCard()}
    ${reportPicker()}
    <div class="card"><h2>Trophées <span class="muted small normal">${ach.filter(x => x.got).length} / ${ach.length}</span></h2>
      ${trophiesGrid(ach)}</div>`;
}
const trophiesGrid = ach => `<div class="trophies">${ach.map(x => `<div class="trophy${x.got ? '' : ' locked'}"${x.a && x.a.id ? ` onclick="location.hash='#/sortie/${x.a.id}'"` : ''}><span class="tr-ic">${Icons.trophy(x.icon)}</span><div><b>${esc(x.title)}</b><br><span class="muted small">${x.got ? (x.date ? fDate(x.date, { day: 'numeric', month: 'short', year: 'numeric' }) : '') : esc(x.detail)}</span></div></div>`).join('')}</div>`;

/* ------------------------------------------------------------- carte de chaleur (groupe Cartes) */
function viewHeat() {
  if (!runs.length) return emptyState();
  const years = [...new Set(runs.map(a => new Date(a.start).getFullYear()))].sort((x, y) => y - x);
  const PERIODS = [['90', '90 jours'], ...years.slice(0, 3).map(y => [String(y), String(y)]), ['all', 'Tout']];
  const k = PERIODS.some(p => p[0] === sessionStorage.getItem('ac-heat')) ? sessionStorage.getItem('ac-heat') : 'all';
  const list = k === 'all' ? runs : k === '90' ? runs.filter(a => a.start > Date.now() - 90 * C.DAY) : runs.filter(a => String(new Date(a.start).getFullYear()) === k);
  const heat = Maps.heatTracks(list);
  return `<div class="flex"><h1>Carte de chaleur</h1><span class="right"></span>
      <span class="range">${PERIODS.map(([v, l]) => `<button class="${v === k ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-heat','${v}');route()">${l}</button>`).join('')}</span></div>
    <p class="sub">${heat.count || 0} sortie(s) autour de ta zone principale. Plus un chemin est lumineux, plus tu y passes souvent.${P.mapStyle === 'off' ? ' Active le fond de carte dans Profil et réglages pour voir les rues.' : ''}</p>
    ${heat.tracks.length ? `<div class="card tight">${Maps.view({ tracks: heat.tracks, heat: true, h: 620, bounds: heat.bounds })}</div>` : emptyBox(Icons.i('mountain'), 'Pas de sortie avec GPS sur cette période', 'Choisis une autre période ci-dessus.')}`;
}
