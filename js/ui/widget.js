/* =============================================================================
   INTERFACE — Mini-fenêtre du PC (toujours au premier plan)
   -----------------------------------------------------------------------------
   Une petite page autonome (forme du jour, semaine, prochaine séance, niveau,
   objectif) calculée ici puis affichée par Python dans une fenêtre « on_top »
   (analyse_course.py : widget_open / widget_update). Recalculée après chaque
   recalcul des sorties (au plus une fois toutes les 5 s) et toutes les 10 min.
   ============================================================================= */
'use strict';
const Widget = (() => {
  let open = false, timer = null, tick = null;

  const CSS = () => `:root{--a:${getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2a78d6'}}body{margin:0;padding:12px 14px;font:13px/1.4 "Segoe UI",system-ui,sans-serif;color:#0b0b0b;background:#fff;user-select:none}
    h1{font-size:12px;margin:0 0 10px;color:var(--a);letter-spacing:.04em;text-transform:uppercase}
    .row{display:flex;justify-content:space-between;align-items:baseline;padding:7px 0;border-bottom:1px solid #eeede8}
    .k{color:#52514e}.v{font-weight:650;font-size:15px;text-align:right}.n{color:#898781;font-size:11px;text-align:right}
    .big{font-size:30px;font-weight:700}.ok{color:#006300}.warn{color:#b07400}.bad{color:#d03b3b}
    .bar{position:relative;height:8px;background:#f2f1ec;border-radius:4px;margin:4px 0 2px;overflow:hidden}
    .bar i{position:absolute;top:0;bottom:0}.foot{color:#898781;font-size:10px;margin-top:8px}`;

  function html() {
    const now = Date.now(), rd = C.readiness(runs, HEALTH, now), F = C.fitnessAt(runs, now, P.window);
    const col = rd.score >= 70 ? 'ok' : rd.score >= 45 ? 'warn' : 'bad';
    const w0 = C.startOfWeek(now), wk = runs.filter(a => a.start >= w0), km = C.sum(wk.map(a => a.m.dist)) / 1000;
    const goalW = P.volGoals && P.volGoals.week, wr = C.weekLoadRange(runs, now);
    const next = Plan.all().find(p => p.date >= C.isoDate(now) && !Plan.matches().act.get(p.id));
    const pr = F.synth ? C.predictions(F, C.volumeStats(runs, now), undefined, persModel(now)) : [];
    const g = P.goal && P.goal.date > now ? P.goal : null;
    const gp = g ? C.goalProjection(memo('ph:' + g.d, () => C.predictionHistory(runs, g.d, 16, now, P.window)), g, now) : null;
    const row = (k, v, n = '') => `<div class="row"><span class="k">${k}</span><span><div class="v">${v}</div>${n ? `<div class="n">${n}</div>` : ''}</span></div>`;
    return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Analyse Course — mini</title><style>${CSS()}</style></head><body>
      <h1>Analyse Course</h1>
      <div class="row"><span class="k">Forme du jour</span><span class="big ${col}">${rd.score}</span></div>
      ${row('Cette semaine', fNum(km, 1) + ' km' + (goalW ? ` / ${goalW}` : ''), `${wk.length} sortie(s)`)}
      ${wr ? `<div class="bar"><i style="left:${Math.min(100, wr.lo / (wr.hi * 1.25) * 100)}%;width:${(wr.hi - wr.lo) / (wr.hi * 1.25) * 100}%;background:#0ca30c;opacity:.35"></i><i style="left:0;width:${Math.min(100, wr.done / (wr.hi * 1.25) * 100)}%;background:var(--a);top:2px;bottom:2px;border-radius:3px"></i></div>
        <div class="n" style="text-align:left">effort ${Math.round(wr.done)} · zone ${Math.round(wr.lo)}-${Math.round(wr.hi)}</div>` : ''}
      ${next ? row('Prochaine séance', esc(next.w.name), fDate(Date.parse(next.date + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'short' })) : ''}
      ${F.synth ? row('Niveau (VDOT)', fNum(F.synth, 1), pr.length ? `5 km ${fDur(pr[0].synth)} · 10 km ${fDur(pr[1].synth)} · semi ${fDur(pr[2].synth)}` : '') : ''}
      ${g ? row(`Objectif J-${Math.ceil((g.date - now) / C.DAY)}`, fDur(g.t), gp ? `${Math.round(gp.probGoal * 100)} % de chances · projeté ${fDur(gp.atGoal)}` : '') : ''}
      <div class="foot">Mis à jour à ${new Date(now).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div></body></html>`;
  }
  async function show() {
    if (!isApp() || !G.api.widget_open) return;
    const r = await G.api.widget_open(html());
    if (r && r.error) return toast(`<h3>Mini-fenêtre</h3><p class="bad">${esc(r.error)}</p>`, 0);
    open = true;
    clearInterval(tick); tick = setInterval(refresh, 10 * 60000);
  }
  async function refresh() {
    if (!open) return;
    try { open = await G.api.widget_update(html()); } catch (e) { open = false; }
    if (!open) clearInterval(tick);
  }
  const schedule = () => { if (open) { clearTimeout(timer); timer = setTimeout(refresh, 5000); } };
  return { show, refresh, schedule, html };
})();
