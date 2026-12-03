/* =============================================================================
   INTERFACE — Rapport mensuel (PDF)
   -----------------------------------------------------------------------------
   Construit une page HTML autonome (thème clair, prête à imprimer), puis :
     • appli de bureau : Python la convertit en vrai PDF (moteur WebView2)
     • navigateur : fenêtre d'impression (« Microsoft Print to PDF »)
   Contenu : chiffres du mois et comparaison, objectif, calendrier, volume par
   semaine, intensité, sorties, records, progression, santé, bilan du coach.
   ============================================================================= */
'use strict';
const REPORT_CSS = `
:root{--page:#fff;--surface:#fcfcfb;--card:#fff;--ink:#0b0b0b;--ink2:#52514e;--muted:#898781;--grid:#e1e0d9;--axis:#c3c2b7;--border:rgba(11,11,11,.12);
--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4;--s7:#6250d6;--z0:#b7d3f6;--z1:#86b6ef;--z2:#5598e7;--z3:#2a78d6;--z4:#1c5cab;--z5:#104281;--good:#006300;--crit:#d03b3b}
@page{size:A4;margin:14mm}
body{font:11pt/1.45 "Segoe UI",system-ui,sans-serif;color:var(--ink);margin:0}
h1{font-size:22pt;margin:0}h2{font-size:13pt;margin:18px 0 8px;border-bottom:2px solid var(--s1);padding-bottom:3px}h3{font-size:11pt;margin:12px 0 4px}
.sub{color:var(--ink2);margin:2px 0 14px}.muted{color:var(--muted)}.small{font-size:9pt}.ok{color:var(--good)}.bad{color:var(--crit)}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.tile{border:1px solid var(--border);border-radius:8px;padding:8px 10px}
.tile .k{color:var(--ink2);font-size:9pt}.tile .v{font-size:15pt;font-weight:650}.tile .n{color:var(--muted);font-size:8.5pt}
table{width:100%;border-collapse:collapse;font-size:9.5pt;font-variant-numeric:tabular-nums}th{text-align:left;color:var(--ink2);border-bottom:1px solid var(--axis);padding:4px 5px}
td{padding:4px 5px;border-bottom:1px solid var(--grid)}.r{text-align:right}tr{page-break-inside:avoid}
svg{width:100%;height:auto}svg text{fill:#898781;font-size:11px;font-family:inherit}
.legend{display:flex;gap:12px;font-size:9pt;color:var(--ink2);margin:4px 0}.sw,.swb{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.cal td{height:42px;vertical-align:top;border:1px solid var(--grid);font-size:8.5pt}.cal .dn{color:var(--muted)}.cal .out{opacity:.35}
.chip{display:block;font-weight:600;border-left:3px solid var(--c);padding-left:3px}
.zbar{display:flex;gap:2px;height:14px;border-radius:4px;overflow:hidden}.zl{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;font-size:8.5pt;color:var(--ink2);margin-top:4px}
.ai p{margin:4px 0}.ai h3{margin:8px 0 2px}.ai ul{margin:2px 0;padding-left:18px}.block{page-break-inside:avoid}
.foot{margin-top:18px;color:var(--muted);font-size:8.5pt;border-top:1px solid var(--grid);padding-top:6px}`;

function buildMonthReport(Y, M) {
  const s = new Date(Y, M, 1).getTime(), e = new Date(Y, M + 1, 1).getTime(), ps = new Date(Y, M - 1, 1).getTime();
  const rs = runs.filter(a => a.start >= s && a.start < e).sort((x, y) => x.start - y.start);
  const prev = runs.filter(a => a.start >= ps && a.start < s);
  const tot = list => ({ n: list.length, km: C.sum(list.map(a => a.m.dist)) / 1000, time: C.sum(list.map(a => a.m.moving)), up: C.sum(list.map(a => a.m.ascent || 0)), load: C.sum(list.map(a => a.m.load)) });
  const T = tot(rs), Tp = tot(prev);
  const diff = (v, p, unit, d = 0) => p ? `${v >= p ? '+' : ''}${fNum(v - p, d)}${unit} vs mois précédent` : '';
  const title = new Date(Y, M, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const end = Math.min(e - 1, Date.now());
  // calendrier
  let cal = '', w = C.startOfWeek(s);
  while (w < e) {
    cal += '<tr>' + Array.from({ length: 7 }, (_, d) => {
      const day = C.dayKey(w + d * C.DAY + 3 * 3600000), dd = new Date(day);
      const list = rs.filter(a => C.dayKey(a.start) === day);
      return `<td class="${dd.getMonth() === M ? '' : 'out'}"><span class="dn">${dd.getDate()}</span>${list.map(a => `<span class="chip" style="--c:${kindColor(a)}">${fKm(a.m.dist, 1)} km</span>`).join('')}</td>`;
    }).join('') + '</tr>';
    w = C.startOfWeek(w + 8 * C.DAY);
  }
  // semaines du mois
  const wk = []; for (let x = C.startOfWeek(s); x < e; x = C.startOfWeek(x + 8 * C.DAY)) wk.push({ s: x, km: C.sum(runs.filter(a => a.start >= x && a.start < x + 7 * C.DAY).map(a => a.m.dist)) / 1000 });
  const z = [0, 0, 0, 0, 0]; for (const a of rs) if (a.m.hasHR) a.m.zones.forEach((v, k) => z[k] += v);
  const F0 = C.fitnessAt(runs, s - 1, P.window), F1 = C.fitnessAt(runs, end, P.window);
  const th0 = C.detectThreshold(runs, PV, s - 1), th1 = C.detectThreshold(runs, PV, end);
  const eff = C.efficiencyTrend(runs, PV, 6, end).points.filter(p => p.pace);
  const pr = F1.synth ? C.predictions(F1, C.volumeStats(runs, end), undefined, persModel(end)) : [];
  const recs = [];
  for (const a of rs) for (const ef of a.m.efforts) {
    if (ef.D < 1000) continue;
    const older = runs.filter(x => x.start < a.start).flatMap(x => x.m.efforts.filter(y => y.D === ef.D).map(y => y.dur));
    if (older.length && ef.dur < Math.min(...older)) recs.push(`${ef.l} en ${fDur(ef.dur)} (${fShort(a.start)})`);
  }
  const hd = Object.values(HEALTH).filter(h => h.date >= isoDate(s) && h.date < isoDate(e));
  const goal = P.volGoals && P.volGoals.month;
  const bil = Object.values(Store.kv.get('ac-bilans', {})).filter(b => b.label && b.label.startsWith('Mois') && b.date >= e && b.date < e + 20 * C.DAY).sort((x, y) => y.date - x.date)[0];
  Charts.reset();
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Rapport ${title}</title><style>${REPORT_CSS}</style></head><body>
  <h1>Rapport de course — ${title}</h1><p class="sub">Généré le ${fDate(Date.now())} par Analyse Course</p>
  <div class="tiles">
    ${tile('Sorties', T.n, diff(T.n, Tp.n, ''))}${tile('Distance', fNum(T.km, 1) + ' km', diff(T.km, Tp.km, ' km', 1))}
    ${tile('Temps', fDurHM(T.time), diff(T.time / 3600, Tp.time / 3600, ' h', 1))}${tile('Dénivelé', Math.round(T.up) + ' m', diff(T.up, Tp.up, ' m'))}
  </div>
  ${goal ? `<p>Objectif du mois : <b>${fNum(T.km, 1)} / ${goal} km</b> ${T.km >= goal ? '<span class="ok">✓ atteint</span>' : `<span class="muted">(${Math.round(T.km / goal * 100)} %)</span>`}.</p>` : ''}
  <div class="block"><h2>Calendrier</h2><table class="cal"><tr>${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => `<th>${d}</th>`).join('')}</tr>${cal}</table></div>
  <div class="block"><h2>Volume par semaine</h2>${Charts.barChart({ labels: wk.map(x => fShort(x.s)), values: wk.map(x => x.km), tips: wk.map(() => ''), h: 150 })}</div>
  ${C.sum(z) ? `<div class="block"><h2>Intensité</h2>${zoneBar(z)}</div>` : ''}
  <div class="block"><h2>Progression</h2><table>
    <tr><th></th><th class="r">Début du mois</th><th class="r">Fin du mois</th></tr>
    <tr><td>Niveau (VDOT)</td><td class="r">${fNum(F0.synth, 1)}</td><td class="r"><b>${fNum(F1.synth, 1)}</b></td></tr>
    <tr><td>Allure au seuil</td><td class="r">${th0 ? fPace(th0.pace) : '–'}</td><td class="r"><b>${th1 ? fPace(th1.pace) : '–'}</b></td></tr>
    <tr><td>FC au seuil</td><td class="r">${th0 && th0.lthr ? th0.lthr + ' bpm' : '–'}</td><td class="r"><b>${th1 && th1.lthr ? th1.lthr + ' bpm' : '–'}</b></td></tr>
    ${eff.length >= 2 ? `<tr><td>Allure à ${C.efficiencyRef(PV)} bpm (efficacité)</td><td class="r">${fPace(eff[0].pace)}</td><td class="r"><b>${fPace(eff[eff.length - 1].pace)}</b></td></tr>` : ''}
  </table>
  ${pr.length ? `<p>Temps prédits en fin de mois : ${pr.map(p => `${p.l} <b>${fDur(p.synth)}</b>`).join(' · ')}.</p>` : ''}
  ${recs.length ? `<p>Meilleurs passages battus : ${recs.join(' · ')}.</p>` : ''}</div>
  ${hd.length ? `<div class="block"><h2>Santé</h2><p>FC au repos moyenne ${fNum(C.mean(hd.map(h => h.rhr).filter(Boolean)), 0)} bpm · VFC moyenne ${fNum(C.mean(hd.map(h => h.hrv).filter(Boolean)), 0)} ms · sommeil moyen ${fNum(C.mean(hd.map(h => h.sleepSec).filter(Boolean)) / 3600, 1)} h (${hd.length} jours).</p></div>` : ''}
  <div class="block"><h2>Sorties du mois</h2><table><tr><th>Date</th><th>Séance</th><th class="r">Distance</th><th class="r">Temps</th><th class="r">Allure</th><th class="r">FC</th><th class="r">D+</th><th class="r">Ressenti</th></tr>
    ${rs.map(a => `<tr><td>${fDate(a.start, { weekday: 'short', day: 'numeric' })}</td><td>${esc(a.m.kind ? a.m.kind.label : '')}</td><td class="r">${fKm(a.m.dist, 1)} km</td><td class="r">${fDur(a.m.moving)}</td><td class="r">${fPace(paceOf(a.m.dist, a.m.moving))}</td><td class="r">${a.m.avgHr ? Math.round(a.m.avgHr) : '–'}</td><td class="r">${a.m.ascent != null ? Math.round(a.m.ascent) : '–'}</td><td class="r">${a.note && a.note.rpe ? a.note.rpe + '/10' : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Aucune sortie.</td></tr>'}</table></div>
  ${bil ? `<div class="block ai"><h2>Bilan du coach</h2>${md(bil.text)}</div>` : ''}
  <p class="foot">Calculs : Analyse Course (VDOT de Daniels, allure ajustée à la pente de Minetti, zones ${zoneMethodLabel()}). Données personnelles, ne quittent pas ton ordinateur.</p>
  </body></html>`;
  Charts.reset();
  return html;
}
const exportMonthReport = (Y, M) => exportPdf(buildMonthReport(Y, M), `Rapport course ${Y}-${String(M + 1).padStart(2, '0')}.pdf`);
/* Page HTML autonome → PDF (PC : vrai fichier ; navigateur / iPhone : fenêtre d'impression) */
async function exportPdf(html, name) {
  if (isApp()) {
    toast('<h3>Rapport</h3><p>Création du PDF…</p>', 0);
    const r = await G.api.report_pdf(html, name);
    if (r.path) toast(`<h3>Rapport enregistré</h3><p class="small">${esc(r.path)}</p>`, 8000);
    else if (r.error) toast(`<h3>Rapport impossible</h3><p class="bad">${esc(r.error)}</p>`, 0);
    else { const t = $('.toast'); if (t) t.remove(); }
    return;
  }
  const w = window.open('', '_blank'); if (!w) return alert('Autorise les fenêtres pour imprimer le rapport.');
  w.document.write(html); w.document.close(); setTimeout(() => w.print(), 400);
}
function reportPicker() {
  const months = [...new Set(runs.map(a => { const d = new Date(a.start); return `${d.getFullYear()}-${d.getMonth()}`; }))]
    .sort((x, y) => { const [a, b] = x.split('-').map(Number), [c, d] = y.split('-').map(Number); return c - a || d - b; });
  if (!months.length) return '';
  return `<div class="card"><h2>Rapport mensuel (PDF)</h2><div class="flex">
    <select id="repM" style="width:auto">${months.map(k => { const [y, m] = k.split('-').map(Number); return `<option value="${k}">${new Date(y, m, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</option>`; }).join('')}</select>
    <button class="primary" onclick="const [y,m]=$('#repM').value.split('-').map(Number);exportMonthReport(y,m)">Créer le PDF</button></div>
    <p class="muted small note">Chiffres du mois, calendrier, volume, intensité, progression (niveau, seuil, efficacité), records, santé, liste des sorties et bilan du coach s’il existe. À imprimer ou envoyer à un entraîneur.</p></div>`;
}
