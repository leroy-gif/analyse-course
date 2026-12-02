/* =============================================================================
   VUE — Calendrier d'entraînement (mois, semaines du lundi au dimanche)
   ============================================================================= */
'use strict';
/* Couleur par type de séance (palette catégorielle, ordre fixe) */
const KIND_COL = { footing: 'var(--s1)', longue: 'var(--s3)', seuil: 'var(--s4)', fractionne: 'var(--s2)', course: 'var(--s5)', acceleration: 'var(--s7)' };
const KIND_LABEL = { footing: 'Footing', longue: 'Sortie longue', seuil: 'Tempo / seuil', fractionne: 'Fractionné', course: 'Course / test', acceleration: 'Accélérations' };
const kindColor = a => a.isRun ? KIND_COL[a.m.kind ? a.m.kind.key : 'footing'] : 'var(--muted)';

function viewCalendar() {
  if (!acts.length && !Plan.all().length) return emptyState();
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
  return `<div class="flex"><h1>Calendrier</h1><span class="range" style="margin-left:12px">${[['journal', 'Journal'], ['detail', 'Détail']].map(([k, l]) => `<button class="${mode === k ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-calmode','${k}');route()">${l}</button>`).join('')}</span><span class="right"></span>
      <button onclick="sessionStorage.setItem('ac-cal','${nav(-1)}');route()">‹</button>
      <b style="min-width:150px;text-align:center">${first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</b>
      <button onclick="sessionStorage.setItem('ac-cal','${nav(1)}');route()">›</button>
      <button onclick="sessionStorage.removeItem('ac-cal');route()">Aujourd’hui</button></div>
    <p class="sub">${monthRuns.length} sortie(s) · ${fNum(C.sum(monthRuns.map(a => a.m.dist)) / 1000, 1)} km · ${fDurHM(C.sum(monthRuns.map(a => a.m.moving)))} · D+ ${Math.round(C.sum(monthRuns.map(a => a.m.ascent || 0)))} m</p>
    <div class="card tight"><table class="caltab"><tr>${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => `<th>${d}</th>`).join('')}<th>Semaine</th></tr>${rows}</table>
    ${used.length ? `<div class="legend pad" style="margin-top:10px">${used.map(k => `<span><span class="swb" style="background:${KIND_COL[k]}"></span>${KIND_LABEL[k]}</span>`).join('')}</div>` : ''}</div>`;
}
