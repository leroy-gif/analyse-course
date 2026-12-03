/* =============================================================================
   VUE — « Mon profil » (groupe Toi) : la page de profil façon Strava
   -----------------------------------------------------------------------------
   En-tête (initiales, depuis quand tu cours) · cette année / depuis le début ·
   12 dernières semaines · meilleurs efforts (médailles) · trophées obtenus ·
   chaussures en service. Tout vient des calculs existants (stats, records, Gear).
   ============================================================================= */
'use strict';
function viewYou() {
  if (!runs.length) return emptyState();
  const now = Date.now(), Y = new Date(now).getFullYear();
  const name = (G.status && G.status.name) || '';
  const initials = name ? name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() : Icons.kind('footing');
  const first = runs[runs.length - 1];
  const sum = list => ({ n: list.length, km: C.sum(list.map(a => a.m.dist)) / 1000, time: C.sum(list.map(a => a.m.moving)), up: C.sum(list.map(a => a.m.ascent || 0)) });
  const year = sum(runs.filter(a => new Date(a.start).getFullYear() === Y)), all = sum(runs);
  const weeks = C.weeklyStats(runs, 12, now), avg = C.mean(weeks.slice(0, -1).map(w => w.km));
  const best = C.bestCurve(runs, 0, now + 1).filter(r => r.dur);
  const F = C.fitnessAt(runs, now, P.window);
  const trophies = C.achievements(runs).filter(x => x.got).sort((x, y) => (y.date || 0) - (x.date || 0));
  const shoes = Gear.all().filter(s => !s.retired);
  const big = (k, v, u = '') => `<div><b>${v}</b><span>${k}${u ? ` <i>${u}</i>` : ''}</span></div>`;

  return `<div class="you-head card">
      <div class="avatar">${name ? esc(initials) : initials}</div>
      <div><h1>${name ? esc(name) : 'Mon profil de coureur'}</h1>
        <p class="sub" style="margin:0">Coureur depuis ${fDate(first.start, { month: 'long', year: 'numeric' })} · ${all.n} sorties · ${fNum(all.km, 0)} km${F.synth ? ` · niveau VDOT <b>${fNum(F.synth, 1)}</b>` : ''}</p></div>
    </div>
    <div class="grid2">
      <div class="card"><div class="flex"><h2 style="margin:0">${Y}</h2><span class="right"></span><button class="primary" onclick="Stories.open(${Y})">▶ En stories</button></div><div style="height:10px"></div><div class="you-tiles">${big('km', fNum(year.km, 0))}${big('sorties', year.n)}${big('temps', fDurHM(year.time))}${big('m D+', Math.round(year.up).toLocaleString('fr-FR'))}</div></div>
      <div class="card"><h2>Depuis le début</h2><div class="you-tiles">${big('km', fNum(all.km, 0))}${big('sorties', all.n)}${big('temps', fDurHM(all.time))}${big('m D+', Math.round(all.up).toLocaleString('fr-FR'))}</div></div>
    </div>
    <div class="card"><div class="flex"><h2 style="margin:0">12 dernières semaines</h2><span class="right muted small">moyenne ${fNum(avg, 1)} km / semaine</span></div>
      ${Charts.barChart({ labels: weeks.map(w => fShort(w.s)), values: weeks.map(w => w.km), fadeLast: true, color: 'var(--s1)', h: 170,
        tips: weeks.map(w => `<b>Semaine du ${fDate(w.s, { day: 'numeric', month: 'long' })}</b><br>${fNum(w.km, 1)} km · ${w.n} sortie(s) · ${fDurHM(w.time)}`) })}</div>
    <div class="grid2">
      <div class="card tight"><h2 class="pad">Meilleurs efforts</h2>
        <table><tr><th>Distance</th><th class="r">Temps</th><th class="r">Allure</th><th>Date</th></tr>
        ${best.map(r => `<tr class="click" onclick="location.hash='#/sortie/${r.a.id}'"><td>${Icons.medal(1)} ${r.l}</td><td class="r"><b>${fDur(r.dur)}</b></td><td class="r">${fPace(r.pace)} /km</td><td>${fDate(r.a.start, { day: 'numeric', month: 'short', year: 'numeric' })}</td></tr>`).join('')}</table>
        <p class="pad small"><a href="#/progression">Évolution des records ›</a> · <a href="#/predictions">Prédictions ›</a></p></div>
      <div>
        <div class="card"><div class="flex"><h2 style="margin:0">Trophées</h2><span class="right muted small">${trophies.length} obtenu(s)</span></div>
          ${trophies.length ? trophiesGrid(trophies.slice(0, 6)) : `<div class="empty" style="padding:12px"><div class="empty-ic">${Icons.i('trophy')}</div><p class="muted">Pas encore de trophée : le premier arrive vite !</p></div>`}
          <p class="small" style="margin:10px 0 0"><a href="#/stats">Tous les trophées et statistiques ›</a></p></div>
        <div class="card"><div class="flex"><h2 style="margin:0">Chaussures</h2><span class="right"><a class="small" href="#/profil">gérer ›</a></span></div>
          ${shoes.length ? shoes.map(s => { const k = Gear.km(s), pct = s.limit ? Math.min(100, k / s.limit * 100) : 0;
            return `<div class="goal"><div class="flex"><b class="small">${Icons.shoe()} ${esc(s.name)}${s.isDefault ? ' <span class="pill">par défaut</span>' : ''}</b><span class="right small">${fNum(k, 0)} / ${s.limit} km</span></div>
              <div class="gauge"><div style="width:${pct}%;background:${pct >= 100 ? 'var(--crit)' : pct >= 90 ? 'var(--warn)' : 'var(--s1)'}"></div></div></div>`; }).join('')
            : '<p class="muted small">Ajoute tes paires dans <a href="#/profil">Profil et réglages</a> pour suivre leur usure.</p>'}</div>
      </div>
    </div>`;
}
