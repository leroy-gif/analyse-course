/* =============================================================================
   VUE — Calendrier d'entraînement : mois (Journal en cercles / Détail en
   étiquettes, semaines du lundi au dimanche) ou ANNÉE en carrés (une case par jour)
   ============================================================================= */
'use strict';
/* Couleur par type de séance (palette catégorielle, ordre fixe) */
const KIND_COL = { footing: 'var(--s1)', longue: 'var(--s3)', seuil: 'var(--s4)', fractionne: 'var(--s2)', course: 'var(--s5)', acceleration: 'var(--s7)' };
const KIND_LABEL = { footing: 'Footing', longue: 'Sortie longue', seuil: 'Tempo / seuil', fractionne: 'Fractionné', course: 'Course / test', acceleration: 'Accélérations' };
const kindColor = a => a.isRun ? KIND_COL[a.m.kind ? a.m.kind.key : 'footing'] : 'var(--muted)';

/* ------------------------------------------------------------- année en carrés (une case par jour)
   Couleur selon les km du jour (4 niveaux, par quartiles de tes journées), comme le
   calendrier de contributions de GitHub. Clic → sortie du jour. */
function yearGrid(Y) {
  const byDay = new Map();
  for (const a of runs) if (new Date(a.start).getFullYear() === Y) { const k = C.dayKey(a.start); const x = byDay.get(k) || { km: 0, list: [] }; x.km += a.m.dist / 1000; x.list.push(a); byDay.set(k, x); }
  const kms = [...byDay.values()].map(x => x.km).sort((p, q) => p - q), q = f => kms.length ? kms[Math.floor((kms.length - 1) * f)] : 0;
  const level = km => !km ? 0 : km <= q(0.25) ? 1 : km <= q(0.5) ? 2 : km <= q(0.75) ? 3 : 4;
  const first = C.startOfWeek(new Date(Y, 0, 1).getTime()), end = new Date(Y + 1, 0, 1).getTime(), today = C.dayKey(Date.now());
  let cols = '', months = '', w = 0;
  for (let ws = first; ws < end; ws = C.startOfWeek(ws + 8 * C.DAY), w++) {
    let cells = '';
    for (let d = 0; d < 7; d++) {
      const day = C.dayKey(ws + d * C.DAY + 3 * 3600000), dt = new Date(day);
      if (dt.getFullYear() !== Y) { cells += '<i class="yc out"></i>'; continue; }
      if (dt.getDate() === 1) months += `<span style="grid-column:${w + 1}">${MONTHS[dt.getMonth()]}</span>`;   // nom du mois au-dessus de la semaine du 1er
      const x = byDay.get(day), lv = level(x && x.km);
      const tip = `<b>${fDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</b><br>${x ? x.list.map(a => `${esc(a.name)} · ${fKm(a.m.dist, 1)} km`).join('<br>') : 'repos'}`;
      cells += `<i class="yc l${lv}${day === today ? ' today' : ''}" data-tip="${esc(tip)}"${x ? ` onclick="location.hash='#/sortie/${x.list[0].id}'"` : ''}></i>`;
    }
    cols += `<div class="ycol">${cells}</div>`;
  }
  const st = C.streaks(runs.filter(a => new Date(a.start).getFullYear() === Y));
  return `<div class="card"><div class="flex"><h2 style="margin:0">${Y} jour par jour</h2><span class="right muted small">${byDay.size} jours de course · ${fNum(C.sum(kms), 0)} km · plus longue série : ${st.days.best} jour(s)</span></div>
    <div class="yeargrid"><div class="ymonths" style="grid-template-columns:repeat(${w},1fr)">${months}</div><div class="ydays">L<br><br>M<br><br>V<br><br>D</div><div class="ycols">${cols}</div></div>
    <div class="flex small muted" style="justify-content:flex-end;gap:4px;margin-top:8px">moins <i class="yc l0"></i><i class="yc l1"></i><i class="yc l2"></i><i class="yc l3"></i><i class="yc l4"></i> plus</div></div>`;
}
function viewYear() {
  const years = [...new Set(runs.map(a => new Date(a.start).getFullYear()))].sort((x, y) => y - x);
  const Y = +(sessionStorage.getItem('ac-calyear') || years[0] || new Date().getFullYear());
  return `<div class="flex"><h1>Calendrier</h1><span class="range" style="margin-left:12px">${calModes('annee')}</span><span class="right"></span>
      <select style="width:auto" onchange="sessionStorage.setItem('ac-calyear',this.value);route()">${years.map(y => `<option ${y === Y ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
    <p class="sub">Une case par jour : plus elle est foncée, plus tu as couru ce jour-là.</p>
    ${yearGrid(Y)}`;
}
const calModes = mode => [['journal', 'Journal'], ['detail', 'Détail'], ['annee', 'Année']].map(([k, l]) => `<button class="${mode === k ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-calmode','${k}');route()">${l}</button>`).join('');

function viewCalendar() {
  if (!acts.length && !Plan.all().length) return emptyState();
  if (sessionStorage.getItem('ac-calmode') === 'annee' && runs.length) return viewYear();
  const now = new Date(), cur = sessionStorage.getItem('ac-cal') || `${now.getFullYear()}-${now.getMonth()}`;
  const [Y, M] = cur.split('-').map(Number);
  const first = new Date(Y, M, 1), last = new Date(Y, M + 1, 0);
  const gridStart = C.startOfWeek(first.getTime());
  const byDay = new Map(); for (const a of acts) { const k = C.dayKey(a.start); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(a); }
  const monthRuns = runs.filter(a => a.start >= first.getTime() && a.start < new Date(Y, M + 1, 1).getTime());
  const nav = d => { const x = new Date(Y, M + d, 1); return `${x.getFullYear()}-${x.getMonth()}`; };
  // « Journal » : un cercle par jour, taille selon la distance ; « Détail » : une étiquette par sortie
  const mode = sessionStorage.getItem('ac-calmode') || 'journal';
  const maxDay = Math.max(5, ...[...byDay.values()].map(l => C.sum(l.map(a => a.m.dist)) / 1000));
  const tipOf = a => `<b>${esc(a.name)}</b><br>${a.isRun && a.m.kind ? esc(a.m.kind.label) + '<br>' : ''}${fKm(a.m.dist, 1)} km · ${fDur(a.m.moving)} · ${fPace(paceOf(a.m.dist, a.m.moving))} /km`;
  // séances prévues (onglet Plan) pas encore réalisées : étiquette en pointillés
  const PM = Plan.matches(), planned = new Map();
  for (const p of Plan.all()) if (!PM.act.get(p.id)) { if (!planned.has(p.date)) planned.set(p.date, []); planned.get(p.date).push(p); }
  const planChip = p => `<div class="chip plan-chip" onclick="location.hash='#/plan'" data-tip="${esc(`<b>Prévu : ${esc(p.w.name)}</b><br>≈ ${fDurHM(C.workoutSummary(p.w, PM.o).dur)}`)}">${esc(p.w.name)}</div>`;
  let rows = '', w = gridStart;
  while (w <= last.getTime()) {
    let cells = '', wkKm = 0, wkTime = 0;
    for (let d = 0; d < 7; d++) {
      const day = C.dayKey(w + d * C.DAY + 3 * 3600000), dd = new Date(day), inMonth = dd.getMonth() === M;
      const list = (byDay.get(day) || []).sort((x, y) => x.start - y.start);
      for (const a of list) if (a.isRun) { wkKm += a.m.dist / 1000; wkTime += a.m.moving; }
      let inner;
      if (mode === 'journal') {
        const km = C.sum(list.map(a => a.m.dist)) / 1000, size = km ? Math.round(18 + 46 * Math.sqrt(km / maxDay)) : 0, a0 = list.sort((x, y) => y.m.dist - x.m.dist)[0];
        inner = km ? `<div class="dot" style="width:${size}px;height:${size}px;background:${kindColor(a0)}" onclick="location.hash='#/sortie/${a0.id}'" data-tip="${esc(list.map(tipOf).join('<hr>'))}">${size >= 34 ? fNum(km, km < 10 ? 1 : 0) : ''}</div>` : '';
      } else inner = list.map(a => `<div class="chip" style="--c:${kindColor(a)}" onclick="location.hash='#/sortie/${a.id}'" data-tip="${esc(tipOf(a))}">${fKm(a.m.dist, 1)} km</div>`).join('');
      inner += (planned.get(C.isoDate(day)) || []).map(planChip).join('');
      cells += `<td class="cal${mode === 'journal' ? ' j' : ''}${inMonth ? '' : ' out'}${day === C.dayKey(Date.now()) ? ' today' : ''}"><div class="dn">${dd.getDate()}</div>${inner}</td>`;
    }
    rows += `<tr>${cells}<td class="cal wk"><b>${fNum(wkKm, 1)} km</b><br><span class="muted small">${wkTime ? fDurHM(wkTime) : ''}</span></td></tr>`;
    w = C.startOfWeek(w + 8 * C.DAY);
  }
  const used = [...new Set(monthRuns.map(a => a.m.kind ? a.m.kind.key : 'footing'))];
  return `<div class="flex"><h1>Calendrier</h1><span class="range" style="margin-left:12px">${calModes(mode)}</span><span class="right"></span>
      <button onclick="sessionStorage.setItem('ac-cal','${nav(-1)}');route()">‹</button>
      <b style="min-width:150px;text-align:center">${first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</b>
      <button onclick="sessionStorage.setItem('ac-cal','${nav(1)}');route()">›</button>
      <button onclick="sessionStorage.removeItem('ac-cal');route()">Aujourd’hui</button></div>
    <p class="sub">${monthRuns.length} sortie(s) · ${fNum(C.sum(monthRuns.map(a => a.m.dist)) / 1000, 1)} km · ${fDurHM(C.sum(monthRuns.map(a => a.m.moving)))} · D+ ${Math.round(C.sum(monthRuns.map(a => a.m.ascent || 0)))} m</p>
    <div class="card tight"><table class="caltab"><tr>${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => `<th>${d}</th>`).join('')}<th>Semaine</th></tr>${rows}</table>
    ${used.length ? `<div class="legend pad" style="margin-top:10px">${used.map(k => `<span><span class="swb" style="background:${KIND_COL[k]}"></span>${KIND_LABEL[k]}</span>`).join('')}</div>` : ''}</div>`;
}
