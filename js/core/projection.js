/* =============================================================================
   CŒUR — Projections, charge et santé (sans interface, testé dans Node)
   -----------------------------------------------------------------------------
   1. Projection d'une série (temps prédit, VDOT) vers une date : tendance des
      dernières semaines qui S'ESSOUFFLE (rendements décroissants, constante
      ~4 mois) + bande d'incertitude qui s'élargit avec le temps.
   2. Objectif : date probable d'atteinte, probabilité le jour J, et cette
      probabilité semaine après semaine (avec les données de chaque semaine).
   3. Forme prévue le jour de la course : charge des séances du PLAN simulée
      jusqu'au jour J (CTL / ATL / fraîcheur) + verdict d'affûtage.
   4. Cumul des km de l'année, jour par jour, et projection de fin d'année.
   5. Charge de la semaine : fourchette conseillée (d'après les 3 semaines
      précédentes, comme Strava) ; risque de blessure (charge aiguë / chronique),
      monotonie et contrainte (Foster).
   6. Santé : zone normale (moyenne ± écart-type glissants) de la FC au repos et
      de la VFC ; effet du sommeil sur la sortie du lendemain.
   ============================================================================= */
'use strict';
(function (C) {
  const DAY = C.DAY;

  /* ---------------------------------------------------------- 1. projection d'une série
     pts : [{ t (ms), v }] (une valeur par semaine, v nul = absent) ; renvoie null si trop peu de points.
     tau : jours — la pente actuelle s'amortit en exp(−Δ/tau) (on ne progresse pas en ligne droite). */
  C.projectSeries = function (pts, nowMs, toMs, { tau = 120, maxMonthPct = 0.03 } = {}) {
    const p = pts.filter(x => x.v != null && Number.isFinite(x.v)).slice(-16);
    if (p.length < 4) return null;
    const reg = C.linReg(p.map(x => (x.t - nowMs) / DAY), p.map(x => x.v));
    if (!reg) return null;
    const v0 = reg.a, lim = Math.abs(v0) * maxMonthPct / 30;          // pente plafonnée (par jour)
    const b = C.clamp(reg.b, -lim, lim);
    const at = t => { const d = Math.max(0, (t - nowMs) / DAY); return v0 + b * tau * (1 - Math.exp(-d / tau)); };
    const sigma = t => { const d = Math.max(0, (t - nowMs) / DAY); return Math.sqrt(reg.sd ** 2 + (Math.abs(v0) * 0.006 * d / 30) ** 2); };
    const series = [];
    for (let t = nowMs; t <= toMs + 1; t += 7 * DAY) series.push({ t, v: at(t), sd: sigma(t) });
    return { v0, slopeMonth: b * 30, at, sigma, series, n: p.length, sdFit: reg.sd };
  };

  /* ---------------------------------------------------------- 2. objectif
     hist : C.predictionHistory(runs, goal.d, …) ; goal { d, t (s), date (ms) } */
  C.goalProjection = function (hist, goal, nowMs) {
    const pts = hist.map(h => ({ t: h.day, v: h.time }));
    const pr = C.projectSeries(pts, nowMs, goal.date, { tau: 120 });
    if (!pr) return null;
    const prob = t => C.normCdf((goal.t - pr.at(t)) / pr.sigma(t));     // temps plus bas = mieux
    let reach = null;
    for (let t = nowMs; t <= goal.date + 365 * DAY; t += DAY) if (pr.at(t) <= goal.t) { reach = t; break; }
    // probabilité semaine après semaine : projection refaite avec les seules données de chaque semaine
    const history = [];
    for (let i = 4; i <= pts.length; i++) {
      const sub = pts.slice(0, i), t0 = sub[sub.length - 1].t, p2 = C.projectSeries(sub, t0, goal.date, { tau: 120 });
      if (p2) history.push({ t: t0, prob: C.normCdf((goal.t - p2.at(goal.date)) / p2.sigma(goal.date)) });
    }
    return { ...pr, atGoal: pr.at(goal.date), probGoal: prob(goal.date), reach, history };
  };

  /* ---------------------------------------------------------- 3. forme prévue le jour J
     Charge d'une séance prévue : minutes × charge par minute apprise sur TES sorties
     (footing / seuil), selon l'intensité des cibles d'allure de chaque étape. */
  C.loadRates = function (runs, nowMs) {
    const rec = runs.filter(a => a.start > nowMs - 120 * DAY && a.m && a.m.moving > 600);
    const rate = k => C.median(rec.filter(a => a.m.kind && a.m.kind.key === k).map(a => a.m.load / (a.m.moving / 60)));
    const easy = rate('footing') || C.median(rec.map(a => a.m.load / (a.m.moving / 60))) || 1;
    return { easy, hard: Math.max(rate('seuil') || 0, easy * 1.6) };
  };
  /* w : séance (workout.js) ; thrSpeed : vitesse au seuil (m/s) */
  C.workoutLoad = function (w, rates, thrSpeed, easySpeed = 2.9) {
    let load = 0;
    for (const x of C.workoutSequence(w)) {
      const p = C.stepPlanned(x.step, easySpeed), min = p.dur / 60, t = x.step.target;
      if (x.step.type === 'rest') { load += min * rates.easy * 0.3; continue; }
      if (!t || t.by !== 'pace' || !thrSpeed) { load += min * rates.easy; continue; }
      const r = (t.slow + t.fast) / 2 / thrSpeed;                         // 1 = allure seuil
      const k = r <= 0.9 ? 0 : r >= 1 ? 1 + (r - 1) * 4 : (r - 0.9) / 0.1;
      load += min * (rates.easy + (rates.hard - rates.easy) * k);
    }
    return load;
  };
  /* planned : [{ date 'AAAA-MM-JJ', load }] ; simule CTL (42 j) / ATL (7 j) jusqu'à raceMs */
  C.projectLoad = function (runs, planned, nowMs, raceMs) {
    const past = C.loadSeries(runs, 1, nowMs)[0] || { ctl: 0, atl: 0 };
    const byDay = new Map(); for (const p of planned) byDay.set(p.date, (byDay.get(p.date) || 0) + p.load);
    let ctl = past.ctl, atl = past.atl; const out = [];
    for (let k = C.nextDay(C.dayKey(nowMs)); k <= C.dayKey(raceMs); k = C.nextDay(k)) {
      const L = byDay.get(C.isoDate(k)) || 0, tsb = ctl - atl;           // fraîcheur du matin
      out.push({ day: k, load: L, ctl, atl, tsb });
      ctl += (L - ctl) / 42; atl += (L - atl) / 7;
    }
    const race = out[out.length - 1] || null;
    const verdict = !race ? null : race.tsb < -5 ? ['bad', 'pas assez reposé le jour J : allège les 10 derniers jours']
      : race.tsb < 5 ? ['warn', 'un peu juste : un affûtage un peu plus marqué t’aiderait'] : race.tsb <= 25 ? ['ok', 'fraîcheur idéale le jour J']
      : ['warn', 'très reposé : tu risques de perdre un peu de forme (affûtage trop long)'];
    return { series: out, race, verdict, ctlNow: past.ctl, ctlRace: race ? race.ctl : null };
  };

  /* ---------------------------------------------------------- 4. cumul de l'année */
  C.yearCumulative = function (runs, year, nowMs) {
    const y0 = new Date(year, 0, 1).getTime(), days = Math.round((new Date(year + 1, 0, 1).getTime() - y0) / DAY);
    const km = new Array(days).fill(0);
    for (const a of runs) { const d = new Date(a.start); if (d.getFullYear() === year) km[Math.floor((C.dayKey(a.start) - y0) / DAY + 0.5)] += a.m.dist / 1000; }
    const cum = []; let s = 0; for (const k of km) cum.push(s += k);
    const today = Math.min(days - 1, Math.floor((nowMs - y0) / DAY));
    const last56 = today >= 0 ? cum[today] - (today >= 56 ? cum[today - 56] : 0) : 0;
    const projEnd = today >= 0 && today < days - 1 ? cum[today] + last56 / Math.min(56, today + 1) * (days - 1 - today) : cum[days - 1];
    return { year, cum, today, projEnd, days };
  };

  /* ---------------------------------------------------------- 5. charge de la semaine et risque */
  C.weekLoadRange = function (runs, nowMs) {
    const ws = C.weeklyStats(runs, 4, nowMs), prev = ws.slice(0, 3).map(w => w.load), cur = ws[3];
    const m = C.mean(prev.filter(x => x > 0));
    if (!m) return null;
    const lo = m * 0.8, hi = m * 1.3, done = cur.load;
    const rates = C.loadRates(runs, nowMs), easyKm = rates.easy * 5.5;   // ≈ charge d'un km facile (5:30 /km)
    return { lo, hi, done, prevMean: m, status: done < lo ? 'sous' : done > hi ? 'au-dessus' : 'dans', roomKm: Math.max(0, (hi - done) / easyKm) };
  };
  C.riskSeries = function (runs, days, endMs) {
    const ls = C.loadSeries(runs, days + 28, endMs), out = [];
    for (let i = 28; i < ls.length; i++) {
      const w = ls.slice(i - 6, i + 1).map(d => d.load), acute = C.sum(w), chronic = C.sum(ls.slice(i - 27, i + 1).map(d => d.load)) / 4;
      const sd = C.sd(w), mono = sd > 0 ? C.mean(w) / sd : null;
      out.push({ day: ls[i].day, acwr: chronic > 0 ? acute / chronic : null, monotony: mono, strain: mono != null ? acute * mono : null });
    }
    return out;
  };

  /* ---------------------------------------------------------- 6. santé
     health : { 'AAAA-MM-JJ': { rhr, hrv, sleepSec } } ; zone normale = moyenne ± 1 écart-type des 60 jours d'avant */
  C.healthBands = function (health, key, days, endMs) {
    const all = Object.values(health || {}).filter(h => h[key] != null).sort((a, b) => a.date < b.date ? -1 : 1);
    const from = C.isoDate(endMs - days * DAY), out = [];
    for (const h of all) {
      if (h.date < from) continue;
      const prev = all.filter(x => x.date < h.date && x.date >= C.isoDate(Date.parse(h.date + 'T12:00') - 60 * DAY)).map(x => x[key]);
      const m = prev.length >= 7 ? C.mean(prev) : null, sd = prev.length >= 7 ? C.sd(prev) : null;
      out.push({ date: h.date, v: h[key], lo: m != null ? m - sd : null, hi: m != null ? m + sd : null, out: m != null && Math.abs(h[key] - m) > 1.5 * sd });
    }
    return out;
  };
  /* Allure à FC de référence de chaque sortie, rangée selon le sommeil de la nuit précédente */
  C.sleepEffect = function (runs, health, PV) {
    const ref = C.efficiencyRef(PV), pts = [];
    for (const a of runs) {
      const h = (health || {})[C.isoDate(a.start)]; if (!h || !h.sleepSec || !a.m.effWin || a.m.effWin.length < 5) continue;
      const r = C.linReg(a.m.effWin.map(p => p[0]), a.m.effWin.map(p => p[1]));
      const v = r && r.b > 0 ? r.a + r.b * ref : null;
      if (v > 1.5 && v < 7) pts.push({ h: h.sleepSec / 3600, pace: 1000 / v, a });
    }
    if (pts.length < 8) return { pts, groups: null };
    const all = C.mean(pts.map(p => p.pace));
    const groups = [[0, 6, 'moins de 6 h'], [6, 7, '6 à 7 h'], [7, 8, '7 à 8 h'], [8, 24, '8 h et plus']].map(([lo, hi, l]) => {
      const g = pts.filter(p => p.h >= lo && p.h < hi);
      return { l, n: g.length, diff: g.length >= 2 ? C.mean(g.map(p => p.pace)) - all : null };
    });
    return { pts, groups, ref };
  };
})(Core);
