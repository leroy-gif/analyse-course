/* =============================================================================
   CŒUR — Séances planifiées (« workouts ») : modèle, fichiers .fit, Garmin
   Connect, et comparaison PRÉVU / RÉALISÉ
   -----------------------------------------------------------------------------
   1. Modèle d'une séance (indépendant de la montre) :
        { name, steps: [ÉTAPE | RÉPÉTITION] }
        ÉTAPE       { type: 'warmup'|'run'|'recovery'|'rest'|'cooldown', name?,
                      end: { by: 'time'|'dist'|'open', v },     v en s ou en m
                      target: null
                            | { by: 'pace', slow, fast }         vitesses en m/s
                            | { by: 'hr', lo, hi }               bpm
                            | { by: 'hrzone' | 'speedzone', zone } }
        RÉPÉTITION  { type: 'repeat', times, steps: [...] }
   2. Lecture d'une séance .fit (message 27 « workout_step ») et d'un calendrier
      .fit (message 28 « schedule ») — fichiers lus par C.parseFIT.
   3. Écriture d'une séance .fit (pour la montre, par USB) et d'un calendrier.
   4. Conversion au format de Garmin Connect (envoi au calendrier → montre).
   5. Estimations : durée, distance, déroulé étape par étape (répétitions dépliées).
   6. Prévu / réalisé : étapes de la séance ↔ tours (laps) de la sortie.
   ============================================================================= */
'use strict';
(function (C) {
  const NONE32 = 0xFFFFFFFF;
  const LABELS = { warmup: 'Échauffement', run: 'Course', recovery: 'Récupération', rest: 'Repos', cooldown: 'Retour au calme', repeat: 'Répéter' };
  C.STEP_LABELS = LABELS;

  /* ---------------------------------------------------------- 2. lecture .fit */
  const FIT_INTENSITY = { 0: 'run', 1: 'rest', 2: 'warmup', 3: 'cooldown', 4: 'recovery', 5: 'run', 6: 'run' };
  function fitTarget(s) {
    const range = (a, b) => a != null && b != null && a !== NONE32 && b !== NONE32;
    if (s.ttype === 0) {                                   // vitesse / allure (mm/s)
      if (s.tval) return { by: 'speedzone', zone: s.tval };
      if (!range(s.lo, s.hi)) return null;
      const a = s.lo / 1000, b = s.hi / 1000;
      return { by: 'pace', slow: Math.min(a, b), fast: Math.max(a, b) };
    }
    if (s.ttype === 1) {                                   // fréquence cardiaque
      if (s.tval) return { by: 'hrzone', zone: s.tval };
      if (!range(s.lo, s.hi)) return null;
      return s.lo > 100 ? { by: 'hr', lo: s.lo - 100, hi: s.hi - 100 } : { by: 'hrpct', lo: s.lo, hi: s.hi };   // > 100 : bpm + 100, sinon % de FC max
    }
    return null;                                           // libre, cadence, puissance… : sans cible
  }
  function fitEnd(s) {
    if (s.dtype === 0 && s.dval) return { by: 'time', v: s.dval / 1000 };
    if (s.dtype === 1 && s.dval) return { by: 'dist', v: s.dval / 100 };
    return { by: 'open', v: 0 };                           // « jusqu'au bouton Lap », FC, calories…
  }
  /* out = C.parseFIT(fichier d'une séance) → modèle */
  C.workoutFromFIT = function (out, fileName = '') {
    if (out.fileType !== 5 || !out.steps.length) throw new Error('ce fichier n’est pas une séance planifiée (.fit « workout »)');
    const flat = [...out.steps].sort((a, b) => (a.idx ?? 0) - (b.idx ?? 0));
    const items = [];                                      // [{ start: indice .fit, step }]
    flat.forEach((s, i) => {
      if (s.dtype === 6) {                                 // « répéter depuis l'étape dval, tval fois »
        const from = s.dval ?? 0, k = items.findIndex(it => it.start >= from);
        const inner = k < 0 ? [] : items.splice(k);
        if (inner.length) items.push({ start: inner[0].start, step: { type: 'repeat', times: Math.max(1, s.tval || 1), steps: inner.map(it => it.step) } });
        return;
      }
      items.push({ start: i, step: { type: FIT_INTENSITY[s.intensity] || 'run', ...(s.name ? { name: s.name } : {}), end: fitEnd(s), target: fitTarget(s) } });
    });
    const base = fileName.replace(/\.fit$/i, '');
    return { name: (out.workout && out.workout.name) || base || 'Séance', steps: items.map(it => it.step), serial: out.serial ?? null, created: out.created ?? null };
  };
  /* out = C.parseFIT(fichier calendrier) → [{ serial, created, date 'AAAA-MM-JJ' }] */
  C.scheduleFromFIT = function (out) {
    if (out.fileType !== 7) throw new Error('ce fichier n’est pas un calendrier de séances');
    return out.schedule.filter(s => s.time != null).map(s => {
      const d = new Date((s.time + C.FIT_EPOCH) * 1000);       // date « locale » codée en secondes depuis 1989
      return { serial: s.serial, created: s.created, date: d.toISOString().slice(0, 10) };
    });
  };
  /* Date écrite dans le nom du fichier (« 2026-12-03_Je_…fit ») */
  C.dateInName = name => { const m = /(20\d\d)-(\d\d)-(\d\d)/.exec(name || ''); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };

  /* ---------------------------------------------------------- 3. écriture .fit
     Même format que les fichiers déjà acceptés par la montre (FIT 2.0, profil 21.40). */
  const CRC_T = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
  function crc(bytes, c = 0) {
    for (const b of bytes) {
      let t = CRC_T[c & 0xF]; c = (c >> 4) & 0x0FFF; c = c ^ t ^ CRC_T[b & 0xF];
      t = CRC_T[c & 0xF]; c = (c >> 4) & 0x0FFF; c = c ^ t ^ CRC_T[(b >> 4) & 0xF];
    }
    return c;
  }
  class Bytes {                                            // petit tampon d'écriture (petit-boutiste)
    constructor() { this.a = []; }
    u8(...v) { for (const x of v) this.a.push(x & 0xFF); return this; }
    u16(v) { return this.u8(v, v >> 8); }
    u32(v) { return this.u8(v, v >>> 8, v >>> 16, v >>> 24); }
    str(s, n) { const t = C.asciiName(s); for (let i = 0; i < n; i++) this.u8(i < t.length && i < n - 1 ? t.charCodeAt(i) : 0); return this; }
    raw(b) { for (const x of b) this.a.push(x); return this; }
  }
  /* La montre n'affiche que l'ASCII : « Récup » → « Recup » */
  C.asciiName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
  function fitFile(body) {
    const h = new Bytes().u8(14, 0x20).u16(2140).u32(body.length).raw([0x2E, 0x46, 0x49, 0x54]);
    h.u16(crc(h.a));
    const all = [...h.a, ...body], c = crc(all);
    return new Uint8Array([...all, c & 0xFF, c >> 8]).buffer;
  }
  function fileId(b, type, serial, created) {
    b.u8(0x40, 0, 0).u16(0).u8(5, 0, 1, 0, 1, 2, 132, 2, 2, 132, 3, 4, 140, 4, 4, 134);   // définition
    b.u8(0x00, type).u16(1).u16(0).u32(serial).u32(created);                                 // données
  }
  const INTENSITY_FIT = { run: 0, rest: 1, warmup: 2, cooldown: 3, recovery: 4 };
  /* Liste « à plat » des étapes au format .fit (répétitions = étape « répéter depuis… ») */
  function flatten(steps, out = []) {
    for (const s of steps) {
      if (s.type === 'repeat') {
        const from = out.length; flatten(s.steps, out);
        out.push({ repeat: true, from, times: s.times });
      } else out.push({ step: s });
    }
    return out;
  }
  C.workoutToFIT = function (w, { serial = 1, created = 0 } = {}) {
    const b = new Bytes(), flat = flatten(w.steps);
    fileId(b, 5, serial, created);
    b.u8(0x41, 0, 0).u16(26).u8(3, 4, 1, 0, 6, 2, 132, 8, 24, 7);                              // « workout »
    b.u8(0x01, 1).u16(flat.length).str(w.name, 24);
    b.u8(0x42, 0, 0).u16(27).u8(9, 254, 2, 132, 0, 16, 7, 1, 1, 0, 2, 4, 134, 3, 1, 0, 4, 4, 134, 5, 4, 134, 6, 4, 134, 7, 1, 0);   // « workout_step »
    flat.forEach((f, i) => {
      let name = '', dtype, dval, ttype = 2, tval = NONE32, lo = NONE32, hi = NONE32, inten = 0xFF;
      if (f.repeat) { dtype = 6; dval = f.from; tval = f.times; }
      else {
        const s = f.step, e = s.end || { by: 'open' }, t = s.target;
        name = s.name || '';
        if (e.by === 'time') { dtype = 0; dval = Math.round(e.v * 1000); }
        else if (e.by === 'dist') { dtype = 1; dval = Math.round(e.v * 100); }
        else { dtype = 5; dval = NONE32; }
        if (t && t.by === 'pace') { ttype = 0; tval = 0; lo = Math.round(t.slow * 1000); hi = Math.round(t.fast * 1000); }
        else if (t && t.by === 'hr') { ttype = 1; tval = 0; lo = Math.round(t.lo) + 100; hi = Math.round(t.hi) + 100; }
        else if (t && t.by === 'hrpct') { ttype = 1; tval = 0; lo = Math.round(t.lo); hi = Math.round(t.hi); }
        else if (t && (t.by === 'hrzone' || t.by === 'speedzone')) { ttype = t.by === 'hrzone' ? 1 : 0; tval = t.zone; }
        inten = INTENSITY_FIT[s.type] ?? 0;
      }
      b.u8(0x02).u16(i).str(name, 16).u8(dtype).u32(dval).u8(ttype).u32(tval).u32(lo).u32(hi).u8(inten);
    });
    return fitFile(b.a);
  };
  /* Calendrier de la montre : entries = [{ serial, created, date 'AAAA-MM-JJ' }] */
  C.scheduleToFIT = function (entries, { serial = 1, created = 0 } = {}) {
    const b = new Bytes();
    fileId(b, 7, serial, created);
    b.u8(0x41, 0, 0).u16(28).u8(7, 0, 2, 132, 1, 2, 132, 2, 4, 140, 3, 4, 134, 4, 1, 0, 5, 1, 0, 6, 4, 134);
    for (const e of entries) {
      const days = Math.round((Date.parse(e.date + 'T00:00:00Z') / 1000 - C.FIT_EPOCH) / 86400);
      b.u8(0x01).u16(1).u16(0).u32(e.serial).u32(e.created).u8(0, 0).u32(days * 86400);
    }
    return fitFile(b.a);
  };

  /* Parcours pour la montre (fichier FIT « course », type 6) : la montre le guide (Navigation →
     Parcours) avec le profil d'altitude. pts = [{ lat, lon, ele?, d (m, cumulée) }] ;
     pace = allure du partenaire virtuel (s/km) qui sert à horodater les points. */
  const semi = deg => Math.round(deg * 2147483648 / 180);
  C.routeToCourseFIT = function (name, pts, { pace = 330, created = 0, serial = 1 } = {}) {
    if (!pts || pts.length < 2) throw new Error('parcours vide');
    const b = new Bytes(), t0 = created || Math.round(Date.now() / 1000 - C.FIT_EPOCH);
    const hasEle = pts.some(p => Number.isFinite(p.ele) && p.ele !== 0);
    const tAt = p => t0 + Math.round(p.d / 1000 * pace);
    const first = pts[0], last = pts[pts.length - 1], total = last.d;
    let up = 0, down = 0;
    for (let i = 1; i < pts.length; i++) { const dz = (pts[i].ele || 0) - (pts[i - 1].ele || 0); if (dz > 0) up += dz; else down -= dz; }
    fileId(b, 6, serial, t0);
    b.u8(0x41, 0, 0).u16(31).u8(2, 4, 1, 0, 5, 32, 7);                                          // « course » : sport, nom
    b.u8(0x01, 1).str(name || 'Parcours', 32);
    b.u8(0x42, 0, 0).u16(19).u8(11, 253, 4, 134, 2, 4, 134, 3, 4, 133, 4, 4, 133, 5, 4, 133, 6, 4, 133, 7, 4, 134, 8, 4, 134, 9, 4, 134, 21, 2, 132, 22, 2, 132);   // « lap »
    const dur = tAt(last) - t0;
    b.u8(0x02).u32(tAt(last)).u32(t0).u32(semi(first.lat)).u32(semi(first.lon)).u32(semi(last.lat)).u32(semi(last.lon))
      .u32(dur * 1000).u32(dur * 1000).u32(Math.round(total * 100)).u16(hasEle ? Math.round(up) : 0xFFFF).u16(hasEle ? Math.round(down) : 0xFFFF);
    b.u8(0x43, 0, 0).u16(21).u8(4, 253, 4, 134, 0, 1, 0, 1, 1, 0, 4, 1, 2);                    // « event » : départ / arrivée
    b.u8(0x03).u32(t0).u8(0, 0, 0);
    b.u8(0x44, 0, 0).u16(20).u8(hasEle ? 5 : 4, 253, 4, 134, 0, 4, 133, 1, 4, 133, 5, 4, 134, ...(hasEle ? [2, 2, 132] : []));   // « record »
    for (const p of pts) {
      b.u8(0x04).u32(tAt(p)).u32(semi(p.lat)).u32(semi(p.lon)).u32(Math.round(p.d * 100));
      if (hasEle) b.u16(C.clamp(Math.round(((p.ele || 0) + 500) * 5), 0, 0xFFFE));
    }
    b.u8(0x03).u32(tAt(last)).u8(0, 4, 0);
    return fitFile(b.a);
  };

  /* ---------------------------------------------------------- 4. Garmin Connect (JSON) */
  const GC_STEP = { warmup: [1, 'warmup'], cooldown: [2, 'cooldown'], run: [3, 'interval'], recovery: [4, 'recovery'], rest: [5, 'rest'] };
  C.workoutToGarmin = function (w, opts = {}) {
    let order = 0, group = 0;
    const conv = (s, child) => {
      order++;
      if (s.type === 'repeat') {
        const id = ++group, me = order;
        return { type: 'RepeatGroupDTO', stepOrder: me, childStepId: id, numberOfIterations: s.times, smartRepeat: false,
          stepType: { stepTypeId: 6, stepTypeKey: 'repeat', displayOrder: 6 },
          endCondition: { conditionTypeId: 7, conditionTypeKey: 'iterations', displayOrder: 7, displayable: false },
          endConditionValue: s.times, workoutSteps: s.steps.map(x => conv(x, id)) };
      }
      const [stId, stKey] = GC_STEP[s.type] || GC_STEP.run, e = s.end || { by: 'open' }, t = s.target;
      const end = e.by === 'time' ? [2, 'time'] : e.by === 'dist' ? [3, 'distance'] : [1, 'lap.button'];
      const step = { type: 'ExecutableStepDTO', stepOrder: order, ...(child ? { childStepId: child } : {}),
        stepType: { stepTypeId: stId, stepTypeKey: stKey, displayOrder: stId },
        endCondition: { conditionTypeId: end[0], conditionTypeKey: end[1], displayOrder: end[0], displayable: true },
        ...(e.by !== 'open' ? { endConditionValue: e.v } : {}),
        targetType: { workoutTargetTypeId: 1, workoutTargetTypeKey: 'no.target', displayOrder: 1 },
        ...(s.name ? { description: s.name } : {}) };
      if (t && t.by === 'pace') Object.assign(step, { targetType: { workoutTargetTypeId: 6, workoutTargetTypeKey: 'pace.zone', displayOrder: 6 }, targetValueOne: t.slow, targetValueTwo: t.fast });
      else if (t && t.by === 'hr') Object.assign(step, { targetType: { workoutTargetTypeId: 4, workoutTargetTypeKey: 'heart.rate.zone', displayOrder: 4 }, targetValueOne: t.lo, targetValueTwo: t.hi });
      else if (t && t.by === 'hrpct' && opts.fcmax) Object.assign(step, { targetType: { workoutTargetTypeId: 4, workoutTargetTypeKey: 'heart.rate.zone', displayOrder: 4 }, targetValueOne: Math.round(t.lo / 100 * opts.fcmax), targetValueTwo: Math.round(t.hi / 100 * opts.fcmax) });
      else if (t && t.by === 'hrzone') Object.assign(step, { targetType: { workoutTargetTypeId: 4, workoutTargetTypeKey: 'heart.rate.zone', displayOrder: 4 }, zoneNumber: t.zone });
      return step;
    };
    const sum = C.workoutSummary(w, opts);
    const sport = { sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 };
    return { workoutName: C.asciiName(w.name).slice(0, 80) || 'Seance', sportType: sport,
      estimatedDurationInSecs: Math.round(sum.dur), estimatedDistanceInMeters: Math.round(sum.dist),
      workoutSegments: [{ segmentOrder: 1, sportType: sport, workoutSteps: w.steps.map(s => conv(s, null)) }],
      description: 'Analyse Course' };
  };

  /* ---------------------------------------------------------- 5. déroulé et estimations
     Déroulé : étapes exécutées dans l'ordre (répétitions dépliées), chacune avec son
     numéro .fit (fit) — le même que celui écrit par la montre dans les tours. */
  C.workoutSequence = function (w) {
    const seq = [];
    let idx = 0;
    const walk = steps => {
      for (const s of steps) {
        if (s.type === 'repeat') {
          const mark = seq.length;
          walk(s.steps);                                   // 1re fois : attribue les numéros
          const once = seq.slice(mark);
          once.forEach(x => { x.rep = 1; x.of = s.times; });
          for (let k = 2; k <= s.times; k++) for (const x of once) seq.push({ ...x, rep: k });
          idx++;                                           // l'étape « répéter » a elle aussi un numéro
        } else seq.push({ step: s, fit: idx++ });
      }
    };
    walk(w.steps);
    return seq;
  };
  /* vitesse prévue d'une étape (m/s) : milieu de la cible d'allure, sinon allure facile */
  const stepSpeed = (s, easy) => s.target && s.target.by === 'pace' ? (s.target.slow + s.target.fast) / 2 : s.type === 'rest' ? 0 : easy;
  C.stepPlanned = function (s, easy = 2.9) {
    const v = stepSpeed(s, easy), e = s.end || { by: 'open' };
    if (e.by === 'time') return { dur: e.v, dist: e.v * v };
    if (e.by === 'dist') return { dur: v ? e.v / v : 0, dist: e.v };
    return { dur: 0, dist: 0 };
  };
  /* Durée et distance estimées. opts.easy : vitesse « facile » (m/s) pour les étapes sans cible d'allure */
  C.workoutSummary = function (w, opts = {}) {
    let dur = 0, dist = 0, open = 0;
    for (const x of C.workoutSequence(w)) {
      const p = C.stepPlanned(x.step, opts.easy || 2.9);
      dur += p.dur; dist += p.dist; if ((x.step.end || {}).by === 'open') open++;
    }
    return { dur, dist, open, steps: C.workoutSequence(w).length };
  };

  /* ---------------------------------------------------------- 6. prévu / réalisé
     Les tours de la sortie sont associés aux étapes :
       a) par le numéro d'étape écrit par la montre (tour.step) ;
       b) sinon, un tour par étape si les nombres concordent (± un dernier tour) ;
       c) sinon, seulement la comparaison globale (durée, distance).
     Pour chaque étape : réalisée (durée/distance) et cible respectée (allure / FC). */
  const TOL_PACE = 0.03, TOL_HR = 3;
  function judgeTarget(t, speed, hr, fcmax) {
    if (!t) return null;
    if (t.by === 'pace') {
      if (!speed) return null;
      return speed > t.fast * (1 + TOL_PACE) ? 'vite' : speed < t.slow * (1 - TOL_PACE) ? 'lent' : 'ok';
    }
    let lo = null, hi = null;
    if (t.by === 'hr') { lo = t.lo; hi = t.hi; }
    else if (t.by === 'hrpct' && fcmax) { lo = t.lo / 100 * fcmax; hi = t.hi / 100 * fcmax; }
    if (lo == null || !hr) return null;
    return hr > hi + TOL_HR ? 'haut' : hr < lo - TOL_HR ? 'bas' : 'ok';
  }
  function lapsForSequence(seq, laps) {
    if (!laps || !laps.length) return null;
    if (laps.filter(l => l.step != null).length >= laps.length * 0.8) {     // a) numéros d'étape
      // Tours pris dans l'ordre (ceux sans numéro sont ignorés) ; une étape passée → null.
      // Une étape peut couvrir PLUSIEURS tours (tour auto au km, bouton Lap) : on regroupe les tours
      // de même numéro ; dans une répétition, on s'arrête quand la durée / distance prévue est atteinte
      // (le tour suivant au même numéro est alors le passage suivant : récupération sautée).
      const L = laps.filter(l => l.step != null), out = []; let p = 0;
      seq.forEach(x => {
        const e = x.step.end || { by: 'open' }, got = [];
        let dur = 0, dist = 0;
        while (p < L.length && L[p].step === x.fit) {
          got.push(L[p]); dur += L[p].dur || 0; dist += L[p].dist || 0; p++;
          if (x.of && ((e.by === 'time' && dur >= e.v * 0.97) || (e.by === 'dist' && dist >= e.v * 0.97))) break;
        }
        out.push(got.length ? merge(got) : null);
      });
      return out;
    }
    if (laps.length === seq.length || (laps.length === seq.length + 1 && laps[laps.length - 1].dur < 120)) return seq.map((_, i) => laps[i]);   // b)
    return null;                                                             // c)
  }
  function merge(ls) {
    if (ls.length === 1) return ls[0];
    const dur = ls.reduce((s, l) => s + (l.dur || 0), 0), dist = ls.reduce((s, l) => s + (l.dist || 0), 0);
    const hr = dur ? ls.reduce((s, l) => s + (l.hr || 0) * (l.dur || 0), 0) / dur : null;
    return { start: ls[0].start, dur, dist, hr: hr || null };
  }
  /* w : séance ; a : sortie analysée (a.laps, a.m) ; opts { easy, fcmax } */
  C.compareWorkout = function (w, a, opts = {}) {
    const seq = C.workoutSequence(w), easy = opts.easy || 2.9;
    const plan = C.workoutSummary(w, opts);
    const done = { dur: a.m ? a.m.moving : null, dist: a.m ? a.m.dist : null };
    const matched = lapsForSequence(seq, a.laps);
    let steps = null, score = null;
    if (matched) {
      let wsum = 0, ssum = 0;
      steps = seq.map((x, i) => {
        const l = matched[i], p = C.stepPlanned(x.step, easy), e = x.step.end || { by: 'open' };
        // poids = durée prévue ; échauffement et retour au calme comptent pour moitié (le cœur de la séance d'abord)
        const weight = Math.max(30, p.dur || 60) * (x.step.type === 'warmup' || x.step.type === 'cooldown' ? 0.5 : 1);
        if (!l) { wsum += weight; return { ...x, planned: p, lap: null, completion: 0, verdict: null, score: 0 }; }
        const speed = l.dur > 0 ? l.dist / l.dur : null;
        const completion = e.by === 'time' ? l.dur / e.v : e.by === 'dist' ? l.dist / e.v : 1;
        const verdict = judgeTarget(x.step.target, speed, l.hr, opts.fcmax);
        const sc = completion < 0.9 ? Math.max(0, completion) * 0.5 : verdict && verdict !== 'ok' ? 0.5 : 1;
        wsum += weight; ssum += weight * sc;
        return { ...x, planned: p, lap: { dur: l.dur, dist: l.dist, hr: l.hr, speed }, completion, verdict, score: sc };
      });
      score = wsum ? Math.round(ssum / wsum * 100) : null;
    }
    if (score == null && plan.dur && done.dur) {                             // sans détail : durée réalisée / prévue
      const r = done.dur / plan.dur;
      score = Math.round(C.clamp(r > 1 ? 2 - r : r, 0, 1) * 100);
    }
    return { plan, done, steps, score, perStep: !!steps };
  };

  /* Associe chaque séance prévue à une sortie :
       1er passage : sortie du MÊME jour la plus proche en durée ;
       2e passage  : séance restée seule ↔ sortie restée seule la VEILLE ou le LENDEMAIN
                     (séance déplacée), si sa durée est comparable (50 à 150 %).
     plans : [{ id, date, w }] ; acts : sorties (start, m.moving, isRun) → Map id → sortie */
  C.matchPlans = function (plans, acts, opts = {}) {
    const byDay = new Map();
    for (const a of acts) if (a.isRun !== false && a.m) { const k = C.isoDate(a.start); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(a); }
    const used = new Set(), out = new Map(), sorted = [...plans].sort((x, y) => x.date.localeCompare(y.date));
    const want = new Map(sorted.map(p => [p.id, C.workoutSummary(p.w, opts).dur || 0]));
    const shift = (iso, d) => C.isoDate(Date.parse(iso + 'T12:00:00') + d * C.DAY);
    const pick = (p, days, ratioOk) => {
      const cand = days.flatMap(d => byDay.get(d) || []).filter(a => !used.has(a.id) && ratioOk(a));
      if (!cand.length) return;
      const w = want.get(p.id);
      cand.sort((x, y) => Math.abs(x.m.moving - w) - Math.abs(y.m.moving - w));
      used.add(cand[0].id); out.set(p.id, cand[0]);
    };
    for (const p of sorted) pick(p, [p.date], () => true);
    const planned = new Set(plans.map(p => p.date));
    for (const p of sorted) {
      if (out.has(p.id)) continue;
      const w = want.get(p.id);
      // jour voisin sans séance prévue à lui (sinon la sortie est celle de ce jour-là)
      pick(p, [shift(p.date, -1), shift(p.date, 1)].filter(d => !planned.has(d)), a => w > 0 && a.m.moving > w * 0.5 && a.m.moving < w * 1.5);
    }
    return out;
  };
  /* État d'une séance prévue : 'faite' | 'partielle' | 'manquee' | 'aujourdhui' | 'avenir' */
  C.planState = function (date, cmp, todayIso) {
    if (cmp) return cmp.score == null || cmp.score >= 80 ? 'faite' : 'partielle';
    return date < todayIso ? 'manquee' : date === todayIso ? 'aujourdhui' : 'avenir';
  };
})(Core);
