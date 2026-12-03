/* =============================================================================
   IA 3/3 — Discussion avec tes données
   -----------------------------------------------------------------------------
   L'IA reçoit un résumé de l'état actuel et peut APPELER DES OUTILS pour aller
   chercher des chiffres précis (sorties d'une période, détail d'une sortie,
   bilan, progression, records, santé). Les outils sont exécutés ici, dans la
   page, avec les calculs de l'appli : l'IA ne devine pas les nombres.
   Boucle : question → (outils → réponses des outils)* → réponse finale.
   ============================================================================= */
'use strict';
const Chat = (() => {
  const MAX_ROUNDS = 4;
  const history = () => Store.kv.get('ac-chat', []);
  const saveHistory = h => Store.kv.set('ac-chat', h.slice(-30));

  /* ------------------------------------------------------- outils */
  const parseD = (s, def) => { const t = Date.parse(String(s || '').slice(0, 10) + 'T00:00:00'); return Number.isFinite(t) ? t : def; };
  /* Le modèle se trompe parfois d'année (constaté : « 2025-11-16 » le 1/12/2026).
     Une période sans aucune sortie qui en contiendrait un an plus tard est décalée d'un an. */
  const plusYear = ms => { const d = new Date(ms); d.setFullYear(d.getFullYear() + 1); return d.getTime(); };
  function range(a, defDays) {
    let s = parseD(a.depuis, Date.now() - defDays * C.DAY), e = parseD(a.jusqu_a, Date.now()) + C.DAY - 1, note = '';
    const has = (x, y) => runs.some(r => r.start >= x && r.start <= y);
    if (!has(s, e) && plusYear(s) <= Date.now() && has(plusYear(s), plusYear(e))) {
      s = plusYear(s); e = plusYear(e); note = ` (dates corrigées : du ${isoDate(s)} au ${isoDate(e)})`;
    }
    return { s, e, note };
  }
  function dayOf(a) {
    let d = C.dayKey(parseD(a.date, Date.now()));
    if (!runs.some(r => C.dayKey(r.start) === d) && plusYear(d) <= Date.now()) d = C.dayKey(plusYear(d));
    return d;
  }
  const TOOLS = [
    { name: 'lister_sorties', description: 'Liste des sorties de course entre deux dates (type de séance, distance, allure, FC, charge, ressenti).',
      params: { depuis: 'date AAAA-MM-JJ', jusqu_a: 'date AAAA-MM-JJ (incluse)' },
      run: a => { const { s, e, note } = range(a, 28);
        const rs = runs.filter(x => x.start >= s && x.start <= e).sort((x, y) => x.start - y.start);
        return rs.length ? `${rs.length} sortie(s), ${fNum(C.sum(rs.map(x => x.m.dist)) / 1000, 1)} km au total${note} :\n` + rs.slice(-40).map(x => '- ' + Sum.runLine(x)).join('\n') : 'Aucune sortie sur cette période.'; } },
    { name: 'detail_sortie', description: 'Analyse chiffrée complète d’une sortie (répétitions, zones, dérive, foulée, contexte). Donne la date ; si plusieurs sorties ce jour-là, la plus longue.',
      params: { date: 'date AAAA-MM-JJ' },
      run: a => { const d = dayOf(a); const rs = runs.filter(x => C.dayKey(x.start) === d).sort((x, y) => y.m.dist - x.m.dist);
        return rs.length ? Sum.run(rs[0]) : 'Aucune sortie ce jour-là.'; } },
    { name: 'bilan_periode', description: 'Bilan chiffré d’une période : volume, intensité, charge, alertes, VDOT, prédictions, efficacité.',
      params: { depuis: 'date AAAA-MM-JJ', jusqu_a: 'date AAAA-MM-JJ (incluse)' },
      run: a => { const { s, e, note } = range(a, 28); return (note ? `Note${note}.\n` : '') + Sum.period({ l: 'période demandée', s, e }); } },
    { name: 'progression', description: 'Évolution sur les 16 dernières semaines : allure à FC égale (efficacité aérobie), VDOT et temps prédit sur l’objectif ou le semi.',
      params: {},
      run: () => { const now = Date.now(), eff = C.efficiencyTrend(runs, PV, 16, now), d = P.goal ? P.goal.d : 21097.5;
        const ph = C.predictionHistory(runs, d, 16, now, P.window);
        return `Allure à ${eff.ref} bpm par semaine : ` + eff.points.filter(p => p.pace).map(p => `${fShort(p.week)} ${fPace(p.pace)}`).join(', ') +
          `\nVDOT et temps prédit sur ${fKm(d, 1)} km : ` + ph.filter(p => p.time).map(p => `${fShort(p.day)} VDOT ${fNum(p.vdot, 1)} → ${fDur(p.time)}`).join(', '); } },
    { name: 'records', description: 'Meilleurs passages chronométrés (400 m → marathon) : de tous les temps, des 90 derniers jours et des 90 jours d’avant.',
      params: {},
      run: () => { const now = Date.now(), c = [C.bestCurve(runs, 0, now + 1), C.bestCurve(runs, now - 90 * C.DAY, now + 1), C.bestCurve(runs, now - 180 * C.DAY, now - 90 * C.DAY)];
        return c[0].filter(r => r.dur).map((r, k) => `${r.l} : record ${fDur(r.dur)} (${fShort(r.a.start)}), 90 derniers jours ${fDur(c[1][k].dur)}, 90 jours d’avant ${fDur(c[2][k].dur)}`).join('\n') + '\n(passages à l’intérieur des sorties, entraînements compris)'; } },
    { name: 'statistiques', description: 'Totaux par année et par mois (km, sorties, temps, dénivelé), séries de semaines, objectifs de volume, trophées obtenus.',
      params: { annee: 'année AAAA (ex. 2026)' },
      run: a => { const y = parseInt(a.annee) || new Date().getFullYear(), r = C.yearRecap(runs, y), st = C.streaks(runs), gp = C.goalProgress(runs, P.volGoals);
        const yrs = C.periodTotals(runs, 'year').map(x => `${x.key} : ${x.n} sorties, ${fNum(x.km, 0)} km, ${fDurHM(x.time)}, D+ ${Math.round(x.ascent)} m`).join('\n');
        return `Par année :\n${yrs}\n` + (r ? `En ${y} par mois (km) : ${r.months.map((k, i) => `${MONTHS[i]} ${fNum(k, 0)}`).join(', ')} ; plus longue sortie ${fKm(r.longest.m.dist, 1)} km ; plus grosse semaine ${fNum(r.bigWeek[1], 1)} km.\n` : `Aucune sortie en ${y}.\n`) +
          `Séries : ${st.currentWeeks} semaines d’affilée en cours, record ${st.weeks.best}.\n` + (gp.length ? 'Objectifs : ' + gp.map(g => `${g.label} ${fNum(g.done, 1)}/${g.target} km`).join(' ; ') + '\n' : '') +
          'Trophées : ' + C.achievements(runs).filter(x => x.got).map(x => x.title).join(', '); } },
    { name: 'segments', description: 'Segments personnels (portions de parcours) : record, nombre de passages, derniers temps.',
      params: {},
      run: () => { const list = Segs.all(); if (!list.length) return 'Aucun segment enregistré.';
        return list.map(s => { const ef = Segs.efforts(s), last = [...ef].sort((x, y) => y.a.start - x.a.start).slice(0, 3);
          return `« ${s.name} » (${fKm(s.len, 2)} km${s.grade != null ? ', ' + fNum(s.grade * 100, 1) + ' %' : ''}) : ${ef.length} passages, record ${ef.length ? fDur(ef[0].time) + ' le ' + fShort(ef[0].a.start) : '–'}, derniers : ${last.map(e => fDur(e.time) + ' (' + fShort(e.a.start) + ')').join(', ')}`; }).join('\n'); } },
    { name: 'sante', description: 'FC au repos, VFC et sommeil des derniers jours (si la montre Garmin est synchronisée), et forme du jour.',
      params: { jours: 'nombre de jours (ex. 14)' },
      run: a => { const n = C.clamp(parseInt(a.jours) || 14, 1, 90), from = isoDate(Date.now() - n * C.DAY);
        const days = Object.values(HEALTH).filter(h => h.date >= from).sort((x, y) => x.date < y.date ? -1 : 1);
        const rd = C.readiness(runs, HEALTH, Date.now());
        return (days.length ? days.map(h => `${h.date} : FC repos ${h.rhr ?? '–'}, VFC ${h.hrv ?? '–'} ms, sommeil ${h.sleepSec ? fNum(h.sleepSec / 3600, 1) + ' h' : '–'}${h.sleepScore ? ' (score ' + h.sleepScore + ')' : ''}`).join('\n') : 'Pas de données de santé.') +
          `\nForme du jour : ${rd.score}/100, ${rd.verdict}${rd.why.length ? ' (' + rd.why.join(' ; ') + ')' : ''}.`; } },
  ];
  const toolDefs = TOOLS.map(t => ({ type: 'function', function: { name: t.name, description: t.description,
    parameters: { type: 'object', properties: Object.fromEntries(Object.entries(t.params).map(([k, d]) => [k, { type: 'string', description: d }])), required: Object.keys(t.params) } } }));
  function runTool(call) {
    const f = call.function || {}, t = TOOLS.find(x => x.name === f.name);
    if (!t) return `Outil inconnu : ${f.name}`;
    let args = f.arguments || {}; if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
    try { return t.run(args); } catch (e) { return `Erreur de l’outil : ${e.message}`; }
  }
  const toolLabel = call => { const f = call.function || {}, a = typeof f.arguments === 'object' ? f.arguments : {};
    return ({ lister_sorties: 'sorties', detail_sortie: 'détail de sortie', bilan_periode: 'bilan', progression: 'progression', records: 'records', statistiques: 'statistiques', segments: 'segments', sante: 'santé' }[f.name] || f.name) + (a.date || a.depuis ? ` (${a.date || a.depuis + ' → ' + (a.jusqu_a || '…')})` : ''); };

  const SYS = () => `Tu es l'entraîneur de course à pied personnel du coureur et tu discutes avec lui de son entraînement, en français, en le tutoyant.
Tu as accès à ses données via des outils : utilise-les dès qu'une question demande des chiffres précis (période, sortie, progression, records, santé) au lieu de deviner. Les dates sont au format AAAA-MM-JJ. Nous sommes le ${isoDate(Date.now())} : l'année en cours est ${new Date().getFullYear()} (« novembre » sans précision = le dernier mois de novembre passé).
Règles : n'invente aucun chiffre ; cite ceux qui viennent de l'appli ; réponds de façon concise et concrète (en général 80 à 250 mots) ; pas de diagnostic médical (conseille de consulter en cas de douleur qui dure).

Situation actuelle (calculée par l'appli) :
${Sum.now()}`;

  /* ------------------------------------------------------- envoi */
  function send(text) {
    text = (text || '').trim(); if (!text || jobFor('chat', 'live')) return;
    const h = history(); h.push({ role: 'user', content: text }); saveHistory(h);
    const msgs = [{ role: 'system', content: SYS() }, ...h.slice(-10).map(m => ({ role: m.role, content: m.content }))];
    step(msgs, 0, []); route();
  }
  function step(msgs, round, used) {
    aiStart({ kind: 'chat', key: 'live', messages: msgs, tools: round < MAX_ROUNDS ? toolDefs : null,
      onDone: (j, st) => {
        const calls = st.tool_calls || [];
        if (calls.length && !st.stopped) {
          msgs.push({ role: 'assistant', content: j.text, tool_calls: calls });
          for (const c of calls) { const name = c.function && c.function.name; // « tool_name » (Ollama récent) et « name » (anciennes versions)
            msgs.push({ role: 'tool', content: runTool(c), tool_name: name, name }); used.push(toolLabel(c)); }
          step(msgs, round + 1, used);
          const nj = jobFor('chat', 'live'); if (nj) { nj.phase = 'Consultation : ' + used.join(', ') + '…'; paintJob(nj); }
          return;
        }
        if (j.text.trim()) { const h = history(); h.push({ role: 'assistant', content: j.text.trim(), tools: used, model: j.model }); saveHistory(h); }
        route();
      } });
  }
  function clear() { if (confirm('Effacer la discussion ?')) { saveHistory([]); route(); } }

  /* ------------------------------------------------------- affichage */
  function view() {
    const h = history(), j = jobFor('chat', 'live'), un = aiUnavailable();
    const bubble = m => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.content) : md(m.content)}${m.tools && m.tools.length ? `<div class="muted small">données consultées : ${esc(m.tools.join(', '))}</div>` : ''}</div>`;
    const ideas = ['Est-ce que je progresse en endurance ?', 'Comment s’est passée ma dernière séance de fractionné ?', 'Suis-je prêt pour mon objectif ?', 'Que faire cette semaine ?', 'Ma charge d’entraînement est-elle raisonnable ?'];
    return `<div class="card"><div class="flex"><h2 style="margin:0">${Icons.i('coach')} Discuter avec le coach</h2><span class="right"></span>${h.length ? '<button class="link" onclick="Chat.clear()">effacer</button>' : ''}</div>
      <div id="chatLog" class="chatlog">${h.map(bubble).join('')}
        ${j ? `<div class="msg assistant" data-ai="chat:live"><div class="ai-text">${j.text ? md(j.text) : `<p class="muted">${esc(j.phase)}</p>`}</div><div class="flex end"><span class="ai-phase muted small">${esc(j.phase || '')}</span><button onclick="aiStop('${j.id}')">Arrêter</button></div></div>` : ''}
        ${!h.length && !j ? `<p class="muted">Pose une question sur ton entraînement. Le coach consulte tes données (sorties, progression, records, santé) avant de répondre.</p>
          <div class="flex">${ideas.map(q => `<button class="chip" onclick="Chat.send(this.textContent)">${esc(q)}</button>`).join('')}</div>` : ''}
      </div>
      ${un || `<div class="flex chatin"><input id="chatIn" placeholder="Ta question…" onkeydown="if(event.key==='Enter')Chat.send(this.value)" ${j ? 'disabled' : ''}><button class="primary" onclick="Chat.send($('#chatIn').value)" ${j ? 'disabled' : ''}>Envoyer</button></div>`}
    </div>`;
  }
  return { send, clear, view, TOOLS, runTool };
})();
