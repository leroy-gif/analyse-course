/* =============================================================================
   CŒUR — Statistiques, séries, objectifs de volume, trophées, récap annuel
   ============================================================================= */
'use strict';
(function (C) {
  const km = arr => C.sum(arr.map(a => a.m.dist)) / 1000;
  const sumOf = (rs) => ({ n: rs.length, km: km(rs), time: C.sum(rs.map(a => a.m.moving)), ascent: C.sum(rs.map(a => a.m.ascent || 0)),
    longest: Math.max(0, ...rs.map(a => a.m.dist)), load: C.sum(rs.map(a => a.m.load)) });

  /* Totaux par année ou par mois (clé 'AAAA' ou 'AAAA-MM'), du plus récent au plus ancien */
  C.periodTotals = function (runs, by = 'year') {
    const g = new Map();
    for (const a of runs) {
      const d = new Date(a.start), k = by === 'year' ? String(d.getFullYear()) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!g.has(k)) g.set(k, []); g.get(k).push(a);
    }
    return [...g.entries()].sort((x, y) => x[0] < y[0] ? 1 : -1).map(([k, rs]) => ({ key: k, ...sumOf(rs) }));
  };
  C.byKind = function (runs) {
    const g = new Map();
    for (const a of runs) { const k = a.m.kind ? a.m.kind.key : 'footing'; if (!g.has(k)) g.set(k, { key: k, label: a.m.kind ? a.m.kind.label.split(' ')[0] : 'footing', rs: [] }); g.get(k).rs.push(a); }
    return [...g.values()].map(x => ({ key: x.key, ...sumOf(x.rs) })).sort((x, y) => y.km - x.km);
  };

  /* Séries : semaines d'affilée avec ≥ 1 sortie, jours d'affilée */
  C.streaks = function (runs, nowMs = Date.now()) {
    const weeks = new Set(runs.map(a => C.startOfWeek(a.start))), days = new Set(runs.map(a => C.dayKey(a.start)));
    const longestRun = (set, step) => {
      const keys = [...set].sort((x, y) => x - y); let best = 0, cur = 0, prev = null, bestEnd = null;
      for (const k of keys) { cur = prev != null && Math.abs(k - prev - step) < 3 * 3600000 ? cur + 1 : 1; if (cur > best) { best = cur; bestEnd = k; } prev = k; }
      return { best, bestEnd };
    };
    let curW = 0, w = C.startOfWeek(nowMs);
    if (!weeks.has(w)) w = C.startOfWeek(w - C.DAY);           // la semaine en cours peut être encore vide
    while (weeks.has(w)) { curW++; w = C.startOfWeek(w - C.DAY); }
    return { weeks: longestRun(weeks, 7 * C.DAY), days: longestRun(days, C.DAY), currentWeeks: curW };
  };

  /* Objectifs de volume : { week, month, year } en km */
  C.goalProgress = function (runs, goals, nowMs = Date.now()) {
    const out = [];
    const now = new Date(nowMs);
    const periods = {
      week: [C.startOfWeek(nowMs), C.startOfWeek(nowMs) + 7 * C.DAY, 'Cette semaine'],
      month: [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime(), 'Ce mois-ci'],
      year: [new Date(now.getFullYear(), 0, 1).getTime(), new Date(now.getFullYear() + 1, 0, 1).getTime(), `En ${now.getFullYear()}`],
    };
    for (const k of ['week', 'month', 'year']) {
      const target = goals && goals[k]; if (!target) continue;
      const [s, e, label] = periods[k];
      const done = km(runs.filter(a => a.start >= s && a.start < e));
      const frac = C.clamp((nowMs - s) / (e - s), 0, 1);
      out.push({ k, label, target, done, expected: target * frac, projection: frac > 0.05 ? done / frac : null,
        daysLeft: Math.ceil((e - nowMs) / C.DAY), perDayNeeded: Math.max(0, target - done) / Math.max(1, Math.ceil((e - nowMs) / C.DAY)) });
    }
    return out;
  };

  /* Trophées : jalons atteints (avec la date) */
  C.achievements = function (runs) {
    const asc = [...runs].sort((x, y) => x.start - y.start), out = [];
    const add = (icon, title, a, detail) => out.push({ icon, title, date: a ? a.start : null, a, detail, got: !!a });
    let cum = 0, cumUp = 0; const kmMarks = [100, 250, 500, 1000, 2000, 3000, 5000, 10000], upMarks = [1000, 4808, 8849, 20000];
    const kmHit = {}, upHit = {};
    asc.forEach((a, i) => {
      cum += a.m.dist / 1000; cumUp += a.m.ascent || 0;
      for (const m of kmMarks) if (!kmHit[m] && cum >= m) kmHit[m] = a;
      for (const m of upMarks) if (!upHit[m] && cumUp >= m) upHit[m] = a;
    });
    for (const m of kmMarks) add('🏅', `${m.toLocaleString('fr-FR')} km au total`, kmHit[m], kmHit[m] ? '' : `encore ${Math.ceil(m - cum)} km`);
    const upName = { 1000: '1 000 m de dénivelé', 4808: 'Le mont Blanc (4 808 m de D+ cumulé)', 8849: 'L’Everest (8 849 m de D+ cumulé)', 20000: '20 000 m de dénivelé' };
    for (const m of upMarks) add('⛰', upName[m], upHit[m], upHit[m] ? '' : `encore ${Math.ceil(m - cumUp)} m`);
    const firstOver = (dist, label) => add('🎯', `Première sortie de ${label}`, asc.find(a => a.m.dist >= dist * 0.99), '');
    firstOver(10000, '10 km'); firstOver(15000, '15 km'); firstOver(21097.5, 'la distance d’un semi'); firstOver(30000, '30 km'); firstOver(42195, 'la distance d’un marathon');
    for (const n of [10, 50, 100, 250, 500]) add('👟', `${n} sorties`, asc[n - 1] || null, asc[n - 1] ? '' : `encore ${n - asc.length}`);
    const early = asc.filter(a => new Date(a.start).getHours() < 7), late = asc.filter(a => new Date(a.start).getHours() >= 21);
    add('🌅', 'Lève-tôt : 10 sorties avant 7 h', early[9] || null, early.length < 10 ? `${early.length}/10` : '');
    add('🌙', 'Couche-tard : 10 sorties après 21 h', late[9] || null, late.length < 10 ? `${late.length}/10` : '');
    const st = C.streaks(runs);
    for (const w of [4, 12, 26, 52]) add('🔥', `${w} semaines d’affilée avec au moins une sortie`, st.weeks.best >= w ? { start: st.weeks.bestEnd } : null, st.weeks.best >= w ? '' : `record actuel : ${st.weeks.best}`);
    return out;
  };

  /* Récap annuel (« Ton année en course ») */
  C.yearRecap = function (runs, year) {
    const rs = runs.filter(a => new Date(a.start).getFullYear() === year);
    if (!rs.length) return null;
    const prev = runs.filter(a => new Date(a.start).getFullYear() === year - 1);
    const months = Array.from({ length: 12 }, (_, m) => km(rs.filter(a => new Date(a.start).getMonth() === m)));
    const wd = Array(7).fill(0); for (const a of rs) wd[(new Date(a.start).getDay() + 6) % 7]++;
    const hours = Array(24).fill(0); for (const a of rs) hours[new Date(a.start).getHours()]++;
    const weeks = new Map(); for (const a of rs) { const w = C.startOfWeek(a.start); weeks.set(w, (weeks.get(w) || 0) + a.m.dist / 1000); }
    const bigWeek = [...weeks.entries()].sort((x, y) => y[1] - x[1])[0];
    const longest = rs.reduce((x, y) => y.m.dist > x.m.dist ? y : x);
    const before = runs.filter(a => new Date(a.start).getFullYear() < year);
    const prs = [];
    for (const e of C.EFFORT_DISTS) {
      const bestYear = rs.flatMap(a => a.m.efforts.filter(x => x.D === e.d).map(x => ({ x, a }))).sort((p, q) => p.x.dur - q.x.dur)[0];
      if (!bestYear) continue;
      const old = before.flatMap(a => a.m.efforts.filter(x => x.D === e.d).map(x => x.dur));
      prs.push({ l: e.l, dur: bestYear.x.dur, a: bestYear.a, isPR: !old.length || bestYear.x.dur < Math.min(...old) });
    }
    const tot = sumOf(rs), ptot = prev.length ? sumOf(prev) : null;
    const topHour = hours.indexOf(Math.max(...hours));
    return { year, ...tot, days: new Set(rs.map(a => C.dayKey(a.start))).size, months, bestMonth: months.indexOf(Math.max(...months)),
      favDay: wd.indexOf(Math.max(...wd)), favHour: topHour, bigWeek, longest, prs, prev: ptot,
      kinds: C.byKind(rs) };
  };
})(Core);
