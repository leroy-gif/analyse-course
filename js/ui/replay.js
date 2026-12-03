/* =============================================================================
   INTERFACE — Animations sur la carte
   -----------------------------------------------------------------------------
   1. Boucle commune : fait avancer un temps « simulé » (secondes de course) à
      une vitesse ×N, image par image ; s'arrête seule quand la page change.
   2. Rejouer une sortie (façon « Flyby ») : le point avance sur le tracé ; les
      courbes suivent (même canal que le survol lié, Charts.link) ; bandeau
      chrono · distance · allure · FC.
   3. Course contre ton record sur un segment : deux points (ton passage et ton
      record) partent ensemble ; bandeau avec l'écart en mètres.
   ============================================================================= */
'use strict';
const Replay = (() => {
  const SPEEDS = [10, 30, 60, 120];
  let cur = null;                                          // animation en cours

  /* ---------------------------------------------------------- 1. boucle */
  function loop({ total, speed, frame, guard, kind, id, onEnd }) {
    stop();
    const r = { kind, id, speed, paused: false, tau: 0, last: performance.now() };
    const step = now => {
      if (!document.body.contains(guard)) return stop();   // page changée : on arrête
      const dt = Math.min(0.25, (now - r.last) / 1000); r.last = now;
      if (!r.paused) r.tau = Math.min(total, r.tau + dt * r.speed);
      frame(r.tau);
      if (r.tau >= total) { cur = null; if (onEnd) onEnd(); return; }
      r.raf = requestAnimationFrame(step);
    };
    r.raf = requestAnimationFrame(step);
    return (cur = r);
  }
  function stop() { if (cur) { cancelAnimationFrame(cur.raf); cur = null; } }
  /* indice du dernier point dont le temps ≤ tau (tableau croissant) */
  function idxAt(t, tau, from = 0, to = t.length - 1) {
    let lo = from, hi = to;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] - t[from] <= tau) lo = m; else hi = m; }
    return t[hi] - t[from] <= tau ? hi : lo;
  }
  const hudOf = box => box.querySelector('.replay-hud') || (box.insertAdjacentHTML('beforeend', '<div class="replay-hud"></div>'), box.querySelector('.replay-hud'));
  const label = () => `×${cur ? cur.speed : SPEEDS[speedK()]}`;
  const speedK = () => +(sessionStorage.getItem('ac-replay-speed') || 1);
  function buttons(playing) {
    document.querySelectorAll('.replay-btn').forEach(b => { b.textContent = playing ? '⏸ Pause' : '▶ Rejouer'; b.classList.toggle('on', playing); });
    document.querySelectorAll('.replay-speed').forEach(b => { b.textContent = label(); });
  }

  /* ---------------------------------------------------------- 2. rejouer une sortie */
  function play(id) {
    const a = findAct(id), box = document.querySelector('.act-map');
    if (!a || !box) return;
    if (cur && cur.kind === 'act' && cur.id === id) { cur.paused = !cur.paused; return buttons(!cur.paused); }
    const m = a.m, hud = hudOf(box), T = a.t[a.t.length - 1];
    loop({ total: T, speed: SPEEDS[speedK()], guard: box, kind: 'act', id,
      frame: tau => {
        const i = idxAt(a.t, tau), sp = m.mv[i] && m.vs[i] > 1.2 ? m.vs[i] : null;
        Charts.link.emit(a.id, i, 'replay');               // carte + courbes, comme un survol
        hud.innerHTML = `<b>${fDur(tau)}</b><span>${fNum((a.d[i] - a.d[0]) / 1000, 2)} km</span><span>${sp ? fPace(1000 / sp) + ' /km' : '–'}</span>${a.hr[i] ? `<span>♥ ${a.hr[i]}</span>` : ''}`;
      },
      onEnd: () => { hud.innerHTML += ' <span class="ok">· arrivée</span>'; buttons(false); } });
    buttons(true);
  }
  function speed() {
    const k = (speedK() + 1) % SPEEDS.length;
    sessionStorage.setItem('ac-replay-speed', k);
    if (cur) cur.speed = SPEEDS[k];
    buttons(!!cur && !cur.paused);
  }
  /* boutons à placer dans la barre de la carte d'une sortie */
  const controls = id => `<button class="replay-btn" onclick="Replay.play('${id}')" title="Rejouer la sortie sur la carte">▶ Rejouer</button><button class="replay-speed" onclick="Replay.speed()" title="Vitesse de lecture">×${SPEEDS[speedK()]}</button>`;

  /* ---------------------------------------------------------- 3. course contre son record (segment) */
  const COL_ME = '#d9480f', COL_PR = '#e3a008';
  /* position d'un passage e (sortie e.a, indices e.i0..e.i1) après tau secondes */
  function posAt(e, tau) {
    const a = e.a; let j = idxAt(a.t, tau, e.i0, e.i1);
    while (j > e.i0 && Number.isNaN(a.lat[j])) j--;
    return { lat: a.lat[j], lon: a.lon[j], d: a.d[j] - a.d[e.i0] };
  }
  function race(segId) {
    const seg = Segs.all().find(s => s.id === segId), box = document.querySelector('.seg-map');
    if (!seg || !box) return;
    const ef = Segs.efforts(seg); if (ef.length < 2) return;
    const pr = ef[0], vsId = $('#raceVs') && $('#raceVs').value;
    const me = ef.find(e => e.a.id === vsId && e !== pr) || [...ef].sort((x, y) => y.a.start - x.a.start).find(e => e !== pr);
    const mapId = box.querySelector('.map').id, hud = hudOf(box), total = Math.max(pr.time, me.time);
    loop({ total, speed: 5, guard: box, kind: 'race', id: segId,
      frame: tau => {
        const p = posAt(pr, tau), q = posAt(me, tau), gap = Math.round(q.d - p.d);
        Maps.setDots(mapId, [{ lat: p.lat, lon: p.lon, color: COL_PR, label: 'R' }, { lat: q.lat, lon: q.lon, color: COL_ME }]);
        hud.innerHTML = `<b>${fDur(tau)}</b><span><i class="dot" style="background:${COL_ME}"></i>${fShort(me.a.start)}</span><span><i class="dot" style="background:${COL_PR}"></i>record</span>
          <span class="${gap >= 0 ? 'ok' : 'bad'}">${gap === 0 ? 'à égalité' : `${Math.abs(gap)} m ${gap > 0 ? 'devant' : 'derrière'}`}</span>`;
      },
      onEnd: () => { const d = me.time - pr.time; hud.innerHTML += ` <span>· ${d <= 0 ? Icons.i('trophy') + ' nouveau record !' : `record plus rapide de ${fDur(d)}`}</span>`; } });
  }
  return { play, speed, controls, race, stop };
})();
