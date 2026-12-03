/* =============================================================================
   VUE — Coach : discussion avec les données + bilans de période
   ============================================================================= */
'use strict';
function viewCoach() {
  if (!runs.length) return emptyState();
  const opts = Sum.periods();
  const sel = opts.find(o => o.k === (sessionStorage.getItem('ac-per') || 'pweek')) || opts[2];
  const key = bilanKey(sel), saved = Store.kv.get('ac-bilans', {});
  const older = Object.entries(saved).filter(([k]) => k !== key).sort((x, y) => y[1].date - x[1].date).slice(0, 8);
  return `<h1>Coach</h1><p class="sub">IA locale (Ollama) : rien ne quitte ton PC. Elle s’appuie sur les calculs de l’appli et peut se tromper dans ses conseils.</p>
    ${Chat.view()}
    <div class="card ai-card"><h2>Bilan d’une période</h2>
      <div class="flex" style="margin-bottom:12px">${opts.map(o => `<button class="${o.k === sel.k ? 'primary' : ''}" onclick="sessionStorage.setItem('ac-per','${o.k}');route()">${o.l}</button>`).join('')}</div>
      <p class="muted small">${sel.l} : du ${fDate(sel.s, { day: 'numeric', month: 'long' })} au ${fDate(Math.min(sel.e, Date.now()), { day: 'numeric', month: 'long' })}</p>
      ${aiBox('bilan', key, saved[key], `aiBilanStart('${sel.k}')`)}
      ${isApp() ? `<label class="check small"><input type="checkbox" ${P.coachAuto !== false ? 'checked' : ''} onchange="P.coachAuto=this.checked;saveP()"> Faire automatiquement le bilan de la semaine écoulée (une fois par semaine, à l’ouverture de l’appli)</label>` : ''}
      <details><summary class="muted small">Voir les données envoyées à l’IA</summary><pre class="small pre">${esc(Sum.period(sel))}</pre></details>
    </div>
    ${older.length ? `<div class="card"><h2>Bilans précédents</h2>${older.map(([k, b]) => `<details><summary>${esc(b.label || k)} — ${fShort(b.date)}</summary><div class="ai-text">${md(b.text)}</div></details>`).join('')}</div>` : ''}`;
}
