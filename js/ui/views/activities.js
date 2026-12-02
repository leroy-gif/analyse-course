/* =============================================================================
   VUE — Liste des sorties : filtres (texte, type, période, distance,
   chaussures), tri par colonne, course/test, suppression
   ============================================================================= */
'use strict';
const LIST_DEF = { q: '', kind: '', period: '', min: '', max: '', shoe: '', sort: 'date', dir: -1 };
const listState = () => ({ ...LIST_DEF, ...JSON.parse(sessionStorage.getItem('ac-list') || '{}') });
function setList(k, v) {
  const s = listState();
  if (k === 'sort') { s.dir = s.sort === v ? -s.dir : (v === 'name' ? 1 : -1); s.sort = v; } else s[k] = v;
  sessionStorage.setItem('ac-list', JSON.stringify(s)); route();
}
const resetList = () => { sessionStorage.removeItem('ac-list'); route(); };
/* valeur de tri de chaque colonne */
const SORT_KEYS = {
  date: a => a.start, name: a => a.name.toLowerCase(), kind: a => a.m.kind ? a.m.kind.label : '', dist: a => a.m.dist,
  time: a => a.m.moving, pace: a => -(paceOf(a.m.dist, a.m.moving) || 1e9), hr: a => a.m.avgHr || 0, up: a => a.m.ascent || 0, load: a => a.m.load,
};
function filteredActs(s) {
  const q = s.q.toLowerCase(), now = Date.now();
  const from = { '30': now - 30 * C.DAY, '90': now - 90 * C.DAY, '365': now - 365 * C.DAY, year: new Date(new Date().getFullYear(), 0, 1).getTime() }[s.period] || 0;
  return acts.filter(a => {
    if (a.start < from) return false;
    if (s.kind === 'autre' ? a.isRun : s.kind && (!a.isRun || !a.m.kind || a.m.kind.key !== s.kind)) return false;
    if (s.min && a.m.dist < s.min * 1000) return false;
    if (s.max && a.m.dist > s.max * 1000) return false;
    if (s.shoe && a.shoe !== s.shoe) return false;
    return !q || `${a.name} ${fDate(a.start)} ${a.m.kind ? a.m.kind.label : ''}`.toLowerCase().includes(q);
  }).sort((x, y) => { const f = SORT_KEYS[s.sort] || SORT_KEYS.date, a = f(x), b = f(y); return (a < b ? -1 : a > b ? 1 : 0) * s.dir; });
}
function viewList() {
  if (!acts.length) return emptyState();
  const s = listState(), list = filteredActs(s), shoes = Gear.all();
  const th = (k, l, r = true) => `<th class="${r ? 'r ' : ''}sort" onclick="setList('sort','${k}')">${l}${s.sort === k ? (s.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  const sel = (k, opts) => `<select onchange="setList('${k}',this.value)">${opts.map(([v, l]) => `<option value="${v}" ${String(s[k]) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const km = C.sum(list.filter(a => a.isRun).map(a => a.m.dist)) / 1000;
  return `<div class="flex"><h1>Sorties</h1><span class="right"></span>
    <input id="search" style="max-width:260px" placeholder="Rechercher (nom, date, type)…" value="${esc(s.q)}" oninput="searchList(this.value)"></div>
  <div class="filters">
    ${sel('kind', [['', 'Tous les types'], ...Object.entries(KIND_LABEL), ['autre', 'Autres sports']])}
    ${sel('period', [['', 'Toute la période'], ['30', '30 derniers jours'], ['90', '90 derniers jours'], ['365', '12 derniers mois'], ['year', 'Cette année']])}
    <input type="number" min="0" step="1" placeholder="km min" value="${esc(s.min)}" onchange="setList('min',this.value)">
    <input type="number" min="0" step="1" placeholder="km max" value="${esc(s.max)}" onchange="setList('max',this.value)">
    ${shoes.length ? sel('shoe', [['', 'Toutes les chaussures'], ...shoes.map(x => [x.id, x.name])]) : ''}
    ${JSON.stringify(s) !== JSON.stringify(LIST_DEF) ? '<button class="link" onclick="resetList()">réinitialiser</button>' : ''}
  </div>
  <p class="sub">${list.length} activité(s) · ${fNum(km, 1)} km. Coche « Course/test » pour les compétitions et tests à fond : elles deviennent la référence des prédictions.</p>
  <div class="card tight"><table class="acts">
  <tr>${th('date', 'Date', false)}${th('name', 'Nom', false)}${th('kind', 'Type', false)}${th('dist', 'Distance')}${th('time', 'Durée')}${th('pace', 'Allure')}${th('hr', 'FC moy')}${th('up', 'D+')}${th('load', 'Charge')}<th>Course/test</th><th></th></tr>
  ${list.slice(0, 500).map(a => { const m = a.m; return `<tr class="click" onclick="if(!event.target.closest('input,button'))location.hash='#/sortie/${a.id}'">
    <td>${fDate(a.start)}</td><td>${esc(a.name)}${a.isRun ? '' : ` <span class="pill">${esc(a.sportLabel)}</span>`}${a.ai ? ' <span title="Analyse du coach disponible">🤖</span>' : ''}${a.note && a.note.rpe ? ` <span class="muted small" title="Effort ressenti">RPE ${a.note.rpe}</span>` : ''}</td>
    <td class="small">${a.isRun && m.kind ? `<span class="swb" style="background:${kindColor(a)}"></span>${esc(m.kind.label)}` : ''}</td>
    <td class="r">${fKm(m.dist)} km</td><td class="r">${fDur(m.moving)}</td><td class="r">${fPace(paceOf(m.dist, m.moving))}</td>
    <td class="r">${m.avgHr ? Math.round(m.avgHr) : '–'}</td><td class="r">${m.ascent != null ? Math.round(m.ascent) + ' m' : '–'}</td>
    <td class="r">${Math.round(m.load)}</td>
    <td class="c">${a.isRun ? `<input type="checkbox" ${a.isRace ? 'checked' : ''} onchange="setRace('${a.id}',this.checked)">` : ''}</td>
    <td><button class="link" title="Supprimer" onclick="delAct('${a.id}')">✕</button></td></tr>`; }).join('')}
  </table>${list.length > 500 ? `<p class="pad muted small">500 premières affichées sur ${list.length} : affine les filtres.</p>` : ''}</div>`;
}
let searchTimer;
function searchList(v) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { const s = listState(); s.q = v; sessionStorage.setItem('ac-list', JSON.stringify(s)); route();
    const i = $('#search'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
}
async function setRace(id, v) { const a = findAct(id); a.isRace = v; await saveAct(a); recompute(); route(); }
async function delAct(id) {
  const a = findAct(id);
  if (!confirm(`Supprimer « ${a.name} » du ${fDate(a.start)} ? (le fichier d’origine n’est pas touché)`)) return;
  await Store.del(id); acts = acts.filter(x => x.id !== id); recompute(); route();
}
async function renameAct(id) {
  const a = findAct(id), n = prompt('Nouveau nom :', a.name); if (!n) return;
  a.name = n.trim(); await saveAct(a); route();
}
