/* =============================================================================
   INTERFACE — Chaussures et enregistrement de fichiers
   -----------------------------------------------------------------------------
   Chaussures (localStorage « ac-chaussures ») :
     { id, name, added (date), baseKm (km déjà faits avant l'appli), limit, retired, isDefault }
   Chaque sortie peut porter a.shoe = id. Les nouvelles sorties reçoivent la
   paire par défaut (si elles sont postérieures à son ajout).
   ============================================================================= */
'use strict';
const Gear = {
  all: () => Store.kv.get('ac-chaussures', []),
  save: list => Store.kv.set('ac-chaussures', list),
  get: id => Gear.all().find(s => s.id === id),
  km: s => (s.baseKm || 0) + C.sum(runs.filter(a => a.shoe === s.id).map(a => a.m.dist)) / 1000,
  runsOf: s => runs.filter(a => a.shoe === s.id).length,
  defaultFor: ms => Gear.all().find(s => s.isDefault && !s.retired && s.added <= ms + C.DAY),
  /* paires proches de leur limite d'usure (≥ 90 %) */
  warnings: () => Gear.all().filter(s => !s.retired && s.limit).map(s => ({ s, km: Gear.km(s) })).filter(x => x.km >= x.s.limit * 0.9),
  async assignDefault(list) {
    for (const a of list) {
      if (!a.isRun || a.shoe) continue;
      const s = Gear.defaultFor(a.start); if (s) { a.shoe = s.id; await saveAct(a); }
    }
  },
};
function addShoe() {
  const name = $('#shName').value.trim(); if (!name) return alert('Donne un nom à la paire.');
  const list = Gear.all(), isDefault = $('#shDef').checked || !list.some(s => !s.retired);
  if (isDefault) list.forEach(s => s.isDefault = false);
  list.push({ id: 'g' + Date.now(), name, added: Date.now(), baseKm: parseFloat($('#shBase').value) || 0, limit: parseFloat($('#shLim').value) || 700, retired: false, isDefault });
  Gear.save(list); route();
}
function shoeAction(id, act) {
  const list = Gear.all(), s = list.find(x => x.id === id); if (!s) return;
  if (act === 'default') { list.forEach(x => x.isDefault = x.id === id); s.retired = false; }
  if (act === 'retire') { s.retired = !s.retired; if (s.retired) s.isDefault = false; }
  if (act === 'delete') { if (!confirm(`Supprimer « ${s.name} » ? Les sorties ne seront plus associées à cette paire.`)) return; list.splice(list.indexOf(s), 1); runs.filter(a => a.shoe === id).forEach(a => { delete a.shoe; saveAct(a); }); }
  Gear.save(list); route();
}
async function assignShoeSince(id) {
  const s = Gear.get(id), v = prompt(`Associer « ${s.name} » à toutes les sorties depuis le (AAAA-MM-JJ) :`, isoDate(s.added)); if (!v) return;
  const from = Date.parse(v + 'T00:00:00'); if (!isFinite(from)) return alert('Date invalide.');
  let n = 0; for (const a of runs) if (a.start >= from) { a.shoe = id; await saveAct(a); n++; }
  toast(`<h3>Chaussures</h3><p>${n} sortie(s) associée(s) à « ${esc(s.name)} ».</p>`, 4000); route();
}
async function setShoe(actId, shoeId) { const a = findAct(actId); if (shoeId) a.shoe = shoeId; else delete a.shoe; await saveAct(a); route(); }
function shoesCard() {
  const list = Gear.all();
  return `<div class="card"><h2>Chaussures</h2>
    ${list.length ? `<table><tr><th>Paire</th><th class="r">Kilomètres</th><th style="width:30%">Usure</th><th class="r">Sorties</th><th></th></tr>
    ${list.map(s => { const k = Gear.km(s), pct = s.limit ? Math.min(100, k / s.limit * 100) : 0;
      return `<tr><td>${esc(s.name)}${s.isDefault ? ' <span class="pill">par défaut</span>' : ''}${s.retired ? ' <span class="pill muted">retirée</span>' : ''}</td><td class="r"><b>${fNum(k, 0)}</b> / ${s.limit} km</td>
      <td><div class="gauge"><div style="width:${pct}%;background:${pct >= 100 ? 'var(--crit)' : pct >= 90 ? 'var(--warn)' : 'var(--s1)'}"></div></div></td><td class="r">${Gear.runsOf(s)}</td>
      <td class="small"><button class="link" onclick="shoeAction('${s.id}','default')">par défaut</button><button class="link" onclick="assignShoeSince('${s.id}')">associer…</button><button class="link" onclick="shoeAction('${s.id}','retire')">${s.retired ? 'remettre' : 'retirer'}</button><button class="link" onclick="shoeAction('${s.id}','delete')">✕</button></td></tr>`; }).join('')}</table>` : '<p class="muted">Aucune paire enregistrée.</p>'}
    <div class="form" style="margin-top:12px">
      <label>Nouvelle paire<input id="shName" placeholder="ex. Pegasus 41"></label>
      <label>Km déjà parcourus<input id="shBase" type="number" min="0" value="0"></label>
      <label>Limite d’usure (km)<input id="shLim" type="number" min="100" value="700"></label>
      <label class="check"><input type="checkbox" id="shDef" checked> Paire par défaut des nouvelles sorties</label>
      <button onclick="addShoe()">Ajouter</button>
    </div>
    <p class="muted small note">Une paire s’use en général entre 600 et 800 km (amorti moins bon, risque de blessure).</p></div>`;
}

/* ------------------------------------------------- enregistrer un fichier
   Appli de bureau : boîte « Enregistrer sous » de Windows (les téléchargements
   sont bloqués dans la fenêtre). Navigateur : téléchargement classique. */
async function saveBlob(name, blob) {
  if (isApp()) {
    const r = await G.api.save_file(name, await blobToB64(blob));
    if (r.path) toast(`<h3>Fichier enregistré</h3><p class="small">${esc(r.path)}</p>`, 6000);
    else if (r.error) toast(`<h3>Enregistrement impossible</h3><p class="bad">${esc(r.error)}</p>`, 0);
    return;
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
