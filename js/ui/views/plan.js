/* =============================================================================
   VUE — Plan d'entraînement : semaines, prévu / réalisé, envoi à la montre
   (logique : js/ui/plan.js ; calculs : js/core/workout.js)
   ============================================================================= */
'use strict';
const PLAN_STATE = {
  faite: ['✓ faite', 'ok'], partielle: ['≈ en partie', 'warn'], manquee: ['✗ manquée', 'bad'],
  aujourdhui: ['● aujourd’hui', ''], avenir: ['à venir', 'muted'],
};

function viewPlan() {
  const list = Plan.all(), M = Plan.matches(), today = C.isoDate(Date.now());
  setTimeout(Plan.refreshLaps, 0);              // tours des anciennes sorties relus chez Garmin (détail étape par étape)
  const app = isApp(), garmin = app && G.status && G.status.connected;
  const head = `<div class="flex"><h1>Plan d’entraînement</h1><span class="right"></span>
    ${app ? `<button onclick="$('#planIn').click()">Importer des séances (.fit)</button>
    <button onclick="$('#planDir').click()">Importer un dossier</button>
    <button class="primary" onclick="Plan.edit()">+ Nouvelle séance</button>` : ''}
    <input type="file" id="planIn" accept=".fit" multiple hidden onchange="Plan.importFiles(this.files);this.value=''">
    <input type="file" id="planDir" webkitdirectory multiple hidden onchange="Plan.importFiles(this.files);this.value=''"></div>`;
  if (!list.length) return `${head}<div class="card"><p>Ajoute tes séances prévues : l’appli les compare ensuite à ce que tu as vraiment couru (étape par étape quand la séance a été suivie sur la montre) et peut les envoyer sur ta montre.</p>
    <ul><li><b>Importer un dossier</b> : un dossier de séances .fit (par exemple ton plan semi, dossier <code>Semaines</code> : les 26 semaines d’un coup, dates prises dans les calendriers).</li>
      <li><b>Importer des séances</b> : quelques fichiers .fit de séances (Garmin Connect, autre appli…).</li>
      <li><b>+ Nouvelle séance</b> : la créer ici (échauffement, répétitions, cibles d’allure ou de FC).</li>
      <li><b>Générer un plan</b> : un plan complet vers ta course (phases, allures de ton niveau).${app ? ' <button class="primary" onclick="PlanTools.generator()">Générer un plan…</button>' : ''}</li></ul></div>`;

  // ---- semaines affichées : 3 passées → 3 à venir (ou tout le plan)
  const showAll = sessionStorage.getItem('ac-plan-all') === '1';
  const wk0 = C.startOfWeek(Date.now()), weekOf = d => C.startOfWeek(Date.parse(d + 'T12:00'));
  const weeks = new Map();
  for (const p of list) {
    const w = weekOf(p.date);
    if (!showAll && (w < wk0 - 3 * 7 * C.DAY || w > wk0 + 3 * 7 * C.DAY)) continue;
    if (!weeks.has(w)) weeks.set(w, []); weeks.get(w).push(p);
  }

  // ---- en-tête chiffré : semaine en cours, respect sur 4 semaines, prochaine séance, Garmin
  const est = p => C.workoutSummary(p.w, M.o);
  const cur = list.filter(p => weekOf(p.date) === wk0);
  const curDone = cur.filter(p => M.act.get(p.id));
  const past = list.filter(p => p.date < today && Date.parse(p.date) > Date.now() - 28 * C.DAY);
  const scores = past.map(p => (M.cmp.get(p.id) || { score: 0 }).score ?? 100);
  const next = list.find(p => p.date >= today && !M.act.get(p.id));
  const stale = list.filter(p => p.garmin && p.garmin.stale).length, sent = list.filter(p => p.garmin && !p.garmin.stale && p.date >= today).length;
  const tiles = `<div class="tiles">
    ${tile('Cette semaine', `${curDone.length} / ${cur.length}`, `séances faites · prévu ${fNum(C.sum(cur.map(p => est(p).dist)) / 1000, 0)} km, fait ${fNum(C.sum(curDone.map(p => M.act.get(p.id).m.dist)) / 1000, 0)} km`)}
    ${tile('Respect (4 semaines)', scores.length ? Math.round(C.mean(scores)) + ' %' : '–', scores.length ? `${scores.filter(s => s >= 80).length} séance(s) bien faite(s) sur ${scores.length}` : 'pas encore de séance passée')}
    ${tile('Prochaine séance', next ? esc(next.w.name) : '–', next ? `${fDate(Date.parse(next.date + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'short' })} · ≈ ${fDurHM(est(next).dur)}` : '')}
    ${app ? tile('Sur la montre (Garmin)', `${sent}`, stale ? `<span class="warn">${stale} à renvoyer (modifiée)</span>` : garmin ? 'séances à venir déjà envoyées' : 'Garmin non connecté') : ''}
  </div>`;

  // ---- une carte par semaine
  const blocks = [...weeks.entries()].sort((x, y) => x[0] - y[0]).map(([w, ps]) => {
    const planned = C.sum(ps.map(p => est(p).dist)), done = C.sum(ps.map(p => M.act.get(p.id)).filter(Boolean).map(a => a.m.dist));
    const ids = JSON.stringify(ps.filter(p => p.date >= today).map(p => p.id)).replace(/"/g, '&quot;');
    const future = ps.some(p => p.date >= today);
    const rows = ps.map(p => planRow(p, M, est(p), app, garmin)).join('');
    return `<div class="card tight${w === wk0 ? ' plan-now' : ''}"><div class="flex pad"><h2 style="margin:0">Semaine du ${fDate(w, { day: 'numeric', month: 'long' })}</h2>
        <span class="muted small">prévu ${fNum(planned / 1000, 1)} km · fait ${fNum(done / 1000, 1)} km · ${ps.filter(p => M.act.get(p.id)).length}/${ps.length} séance(s)</span><span class="right"></span>
        ${app && future ? `${garmin ? `<button onclick="Plan.sendGarmin(${ids})" title="Place les séances à venir dans ton calendrier Garmin Connect">${Icons.i('watch')} Envoyer à Garmin</button>` : ''}
        <button onclick="Plan.sendUsb(${ids})" title="Montre branchée en USB : copie dans GARMIN\\NewFiles">USB</button>` : ''}</div>
      <table class="plan">${rows}</table></div>`;
  }).join('');
  const more = list.length > [...weeks.values()].flat().length || showAll
    ? `<p><button class="link" onclick="sessionStorage.setItem('ac-plan-all','${showAll ? '0' : '1'}');route()">${showAll ? 'Seulement les semaines proches' : `Tout le plan (${list.length} séances)`}</button></p>` : '';
  return `${head}${tiles}${PlanTools.card()}${blocks || emptyBox(Icons.i('target'), 'Aucune séance ces semaines-ci', 'Les séances plus lointaines sont dans « Tout le plan ».')}${more}
    <p class="muted small note">Prévu / réalisé : la séance est associée à ta sortie du même jour. Le détail étape par étape demande que la séance ait été lancée depuis la montre (chaque étape = un tour). « Envoyer à Garmin » place la séance dans ton calendrier Garmin Connect : la montre la reçoit à sa prochaine synchronisation.</p>`;
}

function planRow(p, M, est, app, garmin) {
  const a = M.act.get(p.id), cmp = M.cmp.get(p.id), st = C.planState(p.date, cmp || null, C.isoDate(Date.now()));
  const [label, cls] = PLAN_STATE[st];
  const day = fDate(Date.parse(p.date + 'T12:00'), { weekday: 'short', day: 'numeric' });
  const g = p.garmin, gTxt = Icons.i('watch') + (!g ? '' : g.stale ? ' ↻' : ' ✓');
  return `<tr class="${st === 'aujourdhui' ? 'today' : ''}"><td class="nowrap">${day}</td>
    <td><details><summary><b>${esc(p.w.name)}</b> <span class="muted small">≈ ${fDurHM(est.dur)} · ${fNum(est.dist / 1000, 1)} km</span></summary>
      ${Plan.stepsHtml(p.w)}${cmp ? Plan.compareHtml(p, cmp) : ''}</details></td>
    <td class="nowrap"><span class="${cls}">${label}${cmp && cmp.score != null ? ` ${cmp.score} %` : ''}</span>${a ? `<br><a class="small" href="#/sortie/${a.id}">${fKm(a.m.dist, 1)} km · ${fDur(a.m.moving)}</a>` : ''}</td>
    ${app ? `<td class="r nowrap">${garmin && !a ? `<button class="link" title="${!g ? 'Envoyer au calendrier Garmin' : g.stale ? 'Modifiée : renvoyer' : 'Déjà envoyée (renvoyer)'}" onclick="Plan.sendGarmin(['${p.id}'])">${gTxt}</button>` : ''}
      <button class="link" title="Fichier .fit" onclick="Plan.download('${p.id}')">${Icons.i('download')}</button><button class="link" title="Modifier" onclick="Plan.edit('${p.id}')">${Icons.i('pencil')}</button><button class="link" title="Supprimer" onclick="Plan.remove('${p.id}')">${Icons.i('trash')}</button></td>` : ''}</tr>`;
}
