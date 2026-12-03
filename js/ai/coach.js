/* =============================================================================
   IA 2/3 — Moteur des tâches IA + compte rendu de sortie + bilan de période
   -----------------------------------------------------------------------------
   Le texte arrive de Python morceau par morceau : aiPhase → aiChunk… → aiDone.
   Une tâche peut demander des outils (discussion) : voir chat.js.
   ============================================================================= */
'use strict';
const AI = { status: null, jobs: {} };
const aiModel = () => P.aiModel || (AI.status && AI.status.default) || '';
let jobSeq = 0;

/* ---------------------------------------------------------------- moteur */
function aiStart({ kind, key, messages, tools = null, label = '', onDone = null, keepText = '' }) {
  const id = `j${Date.now()}_${jobSeq++}`;
  AI.jobs[id] = { id, kind, key, label, text: keepText, phase: 'En attente…', done: false, model: aiModel(), onDone };
  G.api.ai_start(id, aiModel(), messages, tools);
  return id;
}
const jobFor = (kind, key) => Object.values(AI.jobs).find(j => j.kind === kind && j.key === key && !j.done);
function paintJob(j) {
  const el = document.querySelector(`[data-ai="${j.kind}:${j.key}"]`); if (!el) return;
  const t = el.querySelector('.ai-text'); if (t) t.innerHTML = j.text ? md(j.text) : `<p class="muted">${esc(j.phase || '…')}</p>`;
  const ph = el.querySelector('.ai-phase'); if (ph) ph.textContent = j.done ? '' : (j.phase || 'Écriture…');
  if (j.kind === 'chat') { const box = $('#chatLog'); if (box) box.scrollTop = box.scrollHeight; }
}
window.aiPhase = (id, txt) => { const j = AI.jobs[id]; if (!j) return; j.phase = txt || 'Écriture…'; paintJob(j); };
window.aiChunk = (id, txt) => { const j = AI.jobs[id]; if (!j) return; j.text += txt; j.phase = 'Écriture…'; paintJob(j); };
window.aiDone = async (id, st) => {
  const j = AI.jobs[id]; if (!j) return;
  j.done = true; delete AI.jobs[id];
  if (st.error) { toast(`<h3>IA</h3><p class="bad">${esc(st.error)}</p>`, 0); route(); return; }
  if (j.onDone) { await j.onDone(j, st); return; }
  route();
};
const aiStop = id => G.api.ai_stop(id);

/* Encadré commun : texte (en cours ou enregistré) + boutons */
function aiUnavailable() {
  if (!isApp()) return '<p class="muted small">Le coach IA fonctionne dans l’application de bureau (raccourci « Analyse Course »).</p>';
  if (!AI.status) return '<p class="muted small">Vérification de l’IA locale…</p>';
  return AI.status.ok ? '' : `<p class="bad small">${esc(AI.status.error)}</p>`;
}
function aiBox(kind, key, saved, startJs) {
  const j = jobFor(kind, key), un = aiUnavailable();
  let body, actions;
  if (j) { body = j.text ? md(j.text) : `<p class="muted">${esc(j.phase)}</p>`; actions = `<span class="ai-phase muted small">${esc(j.phase || '')}</span><button onclick="aiStop('${j.id}')">Arrêter</button>`; }
  else if (saved) {
    body = md(saved.text);
    actions = `<span class="muted small">${fShort(saved.date)} · ${esc(saved.model || '')}${saved.secs ? ` · ${Math.round(saved.secs)} s` : ''}</span>${un ? '' : `<button onclick="${startJs}">Régénérer</button>`}`;
  } else { body = un || '<p class="muted">Pas encore d’analyse.</p>'; actions = un ? '' : `<button class="primary" onclick="${startJs}">Générer l’analyse</button>`; }
  return `<div data-ai="${kind}:${key}"><div class="ai-text">${body}</div><div class="flex end">${actions}</div></div>`;
}
const saveRec = (j, st) => ({ text: j.text.trim(), date: Date.now(), model: j.model, secs: st.secs });

/* ------------------------------------------------------ compte rendu */
const SYS_RUN = `Tu es un entraîneur de course à pied expérimenté et bienveillant. Tu analyses UNE sortie d'un coureur à partir des données calculées par son logiciel.
Règles :
- Appuie-toi uniquement sur les chiffres et les interprétations fournis (type de séance, répétitions, relief, état de fraîcheur, ressenti) ; n'invente aucune donnée, ne recompte pas et ne réinterprète pas ces éléments. Cite les chiffres utiles. Si une information manque, n'en parle pas.
- Repères : fraîcheur (TSB) entre -10 et -30 = normal pendant un bloc d'entraînement, pas une raison de s'arrêter ; une séance intense est normalement suivie d'un ou deux jours faciles, pas de repos forcé. Un « meilleur passage » dans une séance n'est pas forcément un record de course. Une récupération cardiaque > 25-30 bpm en 60 s est bonne.
- Si le coureur signale une douleur, prends-la au sérieux (adapter, ne pas forcer, consulter si elle persiste).
- Écris en français, tutoie le coureur, sois concret et nuancé. 170 à 280 mots.
- Pas de diagnostic médical.
Structure (titres en gras) :
**En bref** — le type de séance et comment elle s'est passée (2 phrases).
**Points positifs** — 2 à 3 puces.
**Points d'attention** — 1 à 3 puces.
**Pour la suite** — 1 ou 2 conseils précis pour les prochains jours (type de séance, allure ou FC cible).`;
function aiRunCard(a) {
  return `<div class="card ai-card"><h2>${Icons.i('coach')} Analyse du coach <span class="muted small normal">— IA locale, rien ne quitte ton PC</span></h2>
    ${aiBox('run', a.id, a.ai, `aiRunStart('${a.id}')`)}
    <p class="muted small note">Les chiffres viennent de l’appli ; l’IA les commente et peut se tromper dans ses conseils.</p></div>`;
}
function aiRunStart(id) {
  const a = findAct(id); if (!a || jobFor('run', id)) return;
  aiStart({ kind: 'run', key: id, messages: [{ role: 'system', content: SYS_RUN }, { role: 'user', content: Sum.run(a) }],
    onDone: async (j, st) => { if (!st.stopped && j.text.trim()) { a.ai = saveRec(j, st); await saveAct(a); } route(); } });
  route();
}

/* ------------------------------------------------------ bilan */
const SYS_BILAN = `Tu es un entraîneur de course à pied expérimenté et bienveillant. Tu fais le bilan d'une période d'entraînement à partir des données calculées par le logiciel du coureur.
Règles :
- Appuie-toi uniquement sur les chiffres et les interprétations fournis (types de séance, alertes, état de fraîcheur, efficacité) ; n'invente rien et ne recompte pas. Cite les chiffres utiles.
- Repères : environ 80 % du temps en endurance facile ; hausse de volume de 10 % par semaine au plus ; une semaine plus légère toutes les 3 ou 4 semaines ; fraîcheur (TSB) entre -10 et -30 = normal pendant un bloc, on vise un TSB positif seulement avant une course. Un « meilleur passage » pendant un entraînement n'est pas un record de course.
- Si des douleurs sont signalées, mets-les en avant.
- Écris en français, tutoie le coureur, sois concret. 250 à 400 mots. Pas de diagnostic médical.
Structure (titres en gras) :
**En bref** — 2 ou 3 phrases.
**Volume et régularité**
**Intensité** — répartition facile / intense, adaptée ou non.
**Forme et fatigue** — charge, fraîcheur, alertes, santé si disponible.
**Progression** — efficacité aérobie, VDOT, prédictions, objectif s'il y en a un.
**La suite** — 3 à 5 recommandations concrètes pour la ou les semaines suivantes (volume visé, séances clés avec allures ou FC).`;
const bilanKey = o => `${o.k}:${isoDate(o.s)}`;
function aiBilanStart(k, auto = false) {
  const o = Sum.periods().find(x => x.k === k), key = bilanKey(o);
  if (jobFor('bilan', key)) return;
  aiStart({ kind: 'bilan', key, label: `${o.l} (du ${fShort(o.s)})`,
    messages: [{ role: 'system', content: SYS_BILAN }, { role: 'user', content: Sum.period(o) }],
    onDone: (j, st) => {
      if (!st.stopped && j.text.trim()) {
        const b = Store.kv.get('ac-bilans', {}); b[key] = { ...saveRec(j, st), label: j.label }; Store.kv.set('ac-bilans', b);
        if (auto) toast('<h3>Bilan de la semaine prêt</h3><p>Ton coach a fait le point sur ta semaine. <a href="#/coach" onclick="sessionStorage.setItem(\'ac-per\',\'pweek\')">Le lire</a></p>', 0);
      }
      route();
    } });
  route();
}

/* Démarrage : état de l'IA locale */
window.addEventListener('pywebviewready', async () => {
  for (let i = 0; i < 50 && !G.api; i++) await new Promise(r => setTimeout(r, 100));
  if (!G.api || FOND) return;            // arrière-plan : ne pas démarrer Ollama
  AI.status = await G.api.ai_status(); route();
  setTimeout(aiWeeklyAuto, 20000);       // laisse l'appli finir de démarrer (synchro Garmin…)
});

/* Bilan automatique de la semaine écoulée : une fois par semaine, à l'ouverture de l'appli,
   s'il y a eu des sorties et que le bilan n'existe pas encore (réglage « P.coachAuto »). */
function aiWeeklyAuto() {
  if (P.coachAuto === false || FOND || !AI.status || !AI.status.ok || Object.keys(AI.jobs).length) return;
  const o = Sum.periods().find(x => x.k === 'pweek'), key = bilanKey(o);
  if (Store.kv.get('ac-bilans', {})[key] || !runs.some(a => a.start >= o.s && a.start <= o.e)) return;
  aiBilanStart('pweek', true);
}
/* Accueil : le dernier bilan de la semaine (début du texte) */
function weekBilanCard() {
  const o = Sum.periods().find(x => x.k === 'pweek'), b = Store.kv.get('ac-bilans', {})[bilanKey(o)];
  if (!b) return '';
  const first = (b.text.split(/\n\s*\n/).find(p => p.replace(/\*\*[^*]+\*\*/g, '').trim().length > 30) || b.text).replace(/\*\*[^*]+\*\*\s*[—-]?\s*/g, '');
  return `<div class="card side click-card" onclick="sessionStorage.setItem('ac-per','pweek');location.hash='#/coach'"><h2>${Icons.i('coach')} Bilan de la semaine</h2>
    <p class="small" style="margin:0">${esc(first.slice(0, 260))}${first.length > 260 ? '…' : ''}</p><p class="small" style="margin:6px 0 0"><a>Lire le bilan ›</a></p></div>`;
}
