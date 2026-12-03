/* =============================================================================
   VUE — Segments personnels : liste, classement, suggestions de côtes
   -----------------------------------------------------------------------------
   Segments stockés dans « ac-segments ». Les passages sont recalculés à la
   demande et mis en cache jusqu'au prochain recalcul des sorties.
   ============================================================================= */
'use strict';
const Segs = {
  _cache: new Map(), _gen: -1,
  all: () => Store.kv.get('ac-segments', []),
  save: list => { Store.kv.set('ac-segments', list); Segs._cache.clear(); },
  efforts(seg) {
    if (Segs._gen !== recomputeGen) { Segs._cache.clear(); Segs._gen = recomputeGen; }
    if (!Segs._cache.has(seg.id)) Segs._cache.set(seg.id, C.segmentEfforts(seg, runs));
    return Segs._cache.get(seg.id);
  },
  /* passages de cette sortie sur tous les segments, avec le rang */
  inActivity(a) {
    const out = [];
    for (const s of Segs.all()) {
      const p = C.matchSegment(s, a); if (!p.length) continue;
      const best = p.reduce((x, y) => y.time < x.time ? y : x), all = Segs.efforts(s);
      out.push({ s, p: best, rank: all.findIndex(e => e.a === a) + 1, total: all.length, pr: all[0] && all[0].a === a });
    }
    return out;
  },
};
function addSegment(seg) { const list = Segs.all(); list.push(seg); Segs.save(list); sessionStorage.setItem('ac-seg', seg.id); }
function addSuggested(k) {
  const sug = SEG_SUGG[k]; if (!sug) return;
  const name = prompt('Nom du segment :', `Côte de ${Math.round(sug.len)} m à ${fNum(sug.grade * 100, 1)} %`); if (!name) return;
  addSegment(C.segmentFromActivity(sug.from, sug.d0, sug.d1, name)); location.hash = '#/segments'; route();
}
function createSegment(actId) {
  const a = findAct(actId), d0 = parseFloat($('#sgA').value) * 1000, d1 = parseFloat($('#sgB').value) * 1000;
  try { addSegment(C.segmentFromActivity(a, d0, d1, $('#sgN').value.trim() || null)); location.hash = '#/segments'; }
  catch (e) { alert('Impossible : ' + e.message); }
}
function segAction(id, act) {
  const list = Segs.all(), s = list.find(x => x.id === id); if (!s) return;
  if (act === 'rename') { const n = prompt('Nouveau nom :', s.name); if (!n) return; s.name = n.trim(); }
  if (act === 'delete') { if (!confirm(`Supprimer le segment « ${s.name} » ?`)) return; list.splice(list.indexOf(s), 1); }
  Segs.save(list); route();
}
let SEG_SUGG = [];
function viewSegments() {
  if (!runs.length) return emptyState();
  const list = Segs.all();
  const selId = sessionStorage.getItem('ac-seg'), sel = list.find(s => s.id === selId) || list[0];
  SEG_SUGG = C.suggestClimbs(runs, list);
  let detail = '';
  if (sel) {
    const ef = Segs.efforts(sel), pr = ef[0];
    const byDate = [...ef].sort((x, y) => x.a.start - y.a.start);
    detail = `<div class="card"><div class="flex"><h2 style="margin:0">${esc(sel.name)}</h2><span class="right"></span>
        <button class="link" onclick="segAction('${sel.id}','rename')">renommer</button><button class="link" onclick="segAction('${sel.id}','delete')">supprimer</button></div>
      <p class="muted">${fKm(sel.len, 2)} km${sel.grade != null ? ` · pente moyenne ${fNum(sel.grade * 100, 1)} %` : ''}${sel.up ? ` · +${sel.up} m` : ''} · ${ef.length} passage(s)</p>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
        <div><div class="seg-map act-map">${Maps.view({ tracks: [{ lat: sel.pts.map(p => p[0]), lon: sel.pts.map(p => p[1]) }], h: 260 })}</div>
          ${ef.length >= 2 ? `<div class="flex" style="margin-top:8px"><select id="raceVs" style="width:auto;max-width:230px">${[...ef].sort((x, y) => y.a.start - x.a.start).filter(e => e !== pr).map(e => `<option value="${e.a.id}">${fShort(e.a.start)} · ${fDur(e.time)}</option>`).join('')}</select>
            <button class="primary" onclick="Replay.race('${sel.id}')">▶ Course contre ton record</button></div>` : ''}</div>
        <div>${pr ? `<div class="tiles">${tile('Record', fDur(pr.time), `${fPace(pr.pace)} /km · ${fShort(pr.a.start)}`)}${tile('Dernier passage', fDur(byDate[byDate.length - 1].time), fShort(byDate[byDate.length - 1].a.start))}</div>` : '<p class="muted">Aucun passage trouvé.</p>'}
          ${byDate.length >= 2 ? Charts.lineChart({ xs: byDate.map(e => e.a.start), series: [{ ys: byDate.map(e => e.time), color: 'var(--s1)', label: 'Temps', fmt: fDur }], invert: true, yFmt: fDur, xFmt: fShort, tipX: x => fDate(x), dots: true, h: 170 }) : ''}
          ${segHrChart(byDate)}</div>
      </div>
      ${ef.length ? `<table><tr><th>#</th><th>Date</th><th class="r">Temps</th><th class="r">Allure</th><th class="r">FC moy</th><th>Sortie</th></tr>
        ${ef.slice(0, 25).map((e, k) => `<tr class="click" onclick="location.hash='#/sortie/${e.a.id}'"><td>${k === 0 ? Icons.i('trophy') : k + 1}</td><td>${fDate(e.a.start)}</td><td class="r"><b>${fDur(e.time)}</b></td><td class="r">${fPace(e.pace)}</td><td class="r">${e.hr ? Math.round(e.hr) : '–'}</td><td>${esc(e.a.name)}</td></tr>`).join('')}</table>` : ''}
    </div>`;
  }
  return `<h1>Segments</h1><p class="sub">Tes portions de parcours favorites, avec ton classement contre toi-même.</p>
    ${!list.length ? emptyBox(Icons.i('trophy'), 'Pas encore de segment', 'Crée-en un depuis la page d’une sortie (onglet Segments), ou ajoute une des côtes repérées automatiquement ci-dessous.') : ''}
    ${list.length ? `<div class="card tight"><table><tr><th>Segment</th><th class="r">Longueur</th><th class="r">Pente</th><th class="r">Passages</th><th class="r">Record</th><th class="r">Dernier</th></tr>
      ${list.map(s => { const ef = Segs.efforts(s), last = ef.length ? ef.reduce((x, y) => y.a.start > x.a.start ? y : x) : null;
        return `<tr class="click${sel && s.id === sel.id ? ' sel' : ''}" onclick="sessionStorage.setItem('ac-seg','${s.id}');route()"><td>${esc(s.name)}</td><td class="r">${fKm(s.len, 2)} km</td><td class="r">${s.grade != null ? fNum(s.grade * 100, 1) + ' %' : '–'}</td>
          <td class="r">${ef.length}</td><td class="r"><b>${ef.length ? fDur(ef[0].time) : '–'}</b></td><td class="r">${last ? fDur(last.time) + ' · ' + fShort(last.a.start) : '–'}</td></tr>`; }).join('')}</table></div>` : ''}
    ${detail}
    <div class="card"><h2>Côtes repérées automatiquement</h2>
      ${SEG_SUGG.length ? `<table><tr><th>Côte</th><th class="r">Longueur</th><th class="r">Dénivelé</th><th class="r">Pente</th><th class="r">Montée dans</th><th></th></tr>
        ${SEG_SUGG.map((s, k) => `<tr><td>Près de « ${esc(s.from.name)} » (km ${fNum(s.d0 / 1000, 1)})</td><td class="r">${Math.round(s.len)} m</td><td class="r">+${Math.round(s.gain)} m</td><td class="r">${fNum(s.grade * 100, 1)} %</td><td class="r">${s.count} sorties</td><td><button onclick="addSuggested(${k})">Ajouter</button></td></tr>`).join('')}</table>`
        : '<p class="muted">Aucune côte (pente ≥ 3 % sur ≥ 300 m) parcourue dans au moins deux sorties, ou elles sont déjà toutes enregistrées.</p>'}
    </div>`;
}
