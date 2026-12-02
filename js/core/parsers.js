/* =============================================================================
   CŒUR 2/5 — Lecture des fichiers (FIT, GPX, TCX) et normalisation
   -----------------------------------------------------------------------------
   Entrée  : contenu brut d'un fichier.
   Sortie  : une « activité » normalisée (tableaux typés, 1 point par mesure) :
             t (s depuis le départ), d (m), hr (bpm, 0 = absent), alt (m, NaN),
             cad, lat/lon, et si la montre les donne : gct (temps de contact au
             sol, ms), vo (oscillation verticale, dixièmes de mm), step (longueur
             de pas, mm), pw (puissance de course, W).
   Aussi : lecture d'un PARCOURS (GPX de course, FIT « course ») pour les
   prédictions sur parcours.
   ============================================================================= */
'use strict';
(function (C) {
  /* ------------------------------------------------------------------ FIT */
  const SIZES = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 8: 4, 9: 8, 10: 1, 11: 2, 12: 4, 13: 1 };
  function fitVal(dv, p, size, bt, le) {
    const t = bt & 0x1f, sz = SIZES[t];
    if (t === 7) {                             // chaîne (noms des séances et des étapes)
      let s = ''; for (let i = 0; i < size; i++) { const c = dv.getUint8(p + i); if (!c) break; s += String.fromCharCode(c); }
      try { s = decodeURIComponent(escape(s)); } catch { /* pas de l'UTF-8 : gardé tel quel */ }
      return s || null;
    }
    if (!sz || size < sz) return null; // chaînes, tableaux, 64 bits : ignorés
    let v;
    switch (t) {
      case 0: case 2: case 13: v = dv.getUint8(p); return v === 0xFF ? null : v;
      case 10: v = dv.getUint8(p); return v === 0 ? null : v;
      case 1: v = dv.getInt8(p); return v === 0x7F ? null : v;
      case 3: v = dv.getInt16(p, le); return v === 0x7FFF ? null : v;
      case 4: v = dv.getUint16(p, le); return v === 0xFFFF ? null : v;
      case 11: v = dv.getUint16(p, le); return v === 0 ? null : v;
      case 5: v = dv.getInt32(p, le); return v === 0x7FFFFFFF ? null : v;
      case 6: v = dv.getUint32(p, le); return v === 0xFFFFFFFF ? null : v;
      case 12: v = dv.getUint32(p, le); return v === 0 ? null : v;
      case 8: v = dv.getFloat32(p, le); return Number.isFinite(v) ? v : null;
      case 9: v = dv.getFloat64(p, le); return Number.isFinite(v) ? v : null;
    }
    return null;
  }
  /* Décode tous les messages utiles. Gère les en-têtes à horodatage compressé,
     les champs développeur (sautés) et plusieurs fichiers FIT mis bout à bout. */
  C.parseFIT = function (buf) {
    const dv = new DataView(buf), n = buf.byteLength;
    const out = { fileType: null, serial: null, created: null, sessions: [], laps: [], records: [],
      workout: null, steps: [], schedule: [] };        // (séances planifiées : voir workout.js)
    let base = 0, files = 0;
    while (base + 12 <= n) {
      const hs = dv.getUint8(base), ds = dv.getUint32(base + 4, true);
      const sig = String.fromCharCode(dv.getUint8(base + 8), dv.getUint8(base + 9), dv.getUint8(base + 10), dv.getUint8(base + 11));
      if (sig !== '.FIT') { if (!files) throw new Error('ce n’est pas un fichier FIT valide'); break; }
      files++;
      let p = base + hs; const end = Math.min(n, base + hs + ds);
      const defs = []; let lastTs = 0;
      while (p < end) {
        const h = dv.getUint8(p++);
        let def, ts = null;
        if (h & 0x80) {                         // horodatage compressé
          def = defs[(h >> 5) & 3];
          const off = h & 0x1f;
          ts = lastTs - (lastTs % 32) + off; if (off < lastTs % 32) ts += 32; lastTs = ts;
        } else if (h & 0x40) {                  // message de définition
          if (p + 5 > end) break;
          const local = h & 0x0f, dev = h & 0x20, le = dv.getUint8(p + 1) === 0;
          const g = dv.getUint16(p + 2, le), nf = dv.getUint8(p + 4); p += 5;
          const fields = [];
          for (let i = 0; i < nf; i++) { fields.push([dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2)]); p += 3; }
          let devSize = 0;
          if (dev) { const nd = dv.getUint8(p++); for (let i = 0; i < nd; i++) { devSize += dv.getUint8(p + 1); p += 3; } }
          defs[local] = { g, le, fields, devSize };
          continue;
        } else def = defs[h & 0x0f];
        if (!def) {                             // fin illisible (fichier tronqué) : on garde ce qui a été lu
          if (out.records.length > 10) { out.truncated = true; break; }
          throw new Error('fichier FIT corrompu');
        }
        const m = {};
        for (const [num, size, bt] of def.fields) { if (p + size > n) break; m[num] = fitVal(dv, p, size, bt, def.le); p += size; }
        p += def.devSize;
        if (ts != null) m[253] = ts; else if (m[253] != null) lastTs = m[253];
        fitMsg(def.g, m, out);
      }
      base += hs + ds + 2;
    }
    return out;
  };
  function fitMsg(g, m, out) {
    const div = (v, k) => v == null ? null : v / k;
    const sc = 180 / 2147483648;
    if (g === 0) { if (m[0] != null && out.fileType == null) { out.fileType = m[0]; out.serial = m[3]; out.created = m[4]; } }
    else if (g === 18) out.sessions.push({ start: m[2], sport: m[5], sub: m[6], elapsed: div(m[7], 1000), timer: div(m[8], 1000), dist: div(m[9], 100), avgHr: m[16], maxHr: m[17], ascent: m[22] });
    else if (g === 19) out.laps.push({ start: m[2], timer: div(m[8], 1000), elapsed: div(m[7], 1000), dist: div(m[9], 100), avgHr: m[15], maxHr: m[16], step: m[71] });
    // séance planifiée (« workout »), ses étapes, et calendrier (« schedule ») — messages 26, 27, 28
    else if (g === 26) out.workout = { sport: m[4], nSteps: m[6], name: m[8] };
    else if (g === 27) out.steps.push({ idx: m[254], name: m[0], dtype: m[1], dval: m[2], ttype: m[3], tval: m[4], lo: m[5], hi: m[6], intensity: m[7] });
    else if (g === 28) out.schedule.push({ serial: m[2], created: m[3], time: m[6] });
    else if (g === 20 && m[253] != null) {
      out.records.push({
        t: m[253] + C.FIT_EPOCH,
        lat: m[0] != null ? m[0] * sc : null, lon: m[1] != null ? m[1] * sc : null,
        alt: m[78] != null ? m[78] / 5 - 500 : (m[2] != null ? m[2] / 5 - 500 : null),
        hr: m[3], cad: m[4], d: div(m[5], 100), pw: m[7],
        vo: div(m[39], 10),          // oscillation verticale (mm)
        gct: div(m[41], 10),         // temps de contact au sol (ms)
        step: div(m[85], 10),        // longueur de pas (mm)
      });
    }
  }
  const FIT_SPORTS = { 0: 'Générique', 1: 'Course à pied', 2: 'Vélo', 4: 'Fitness', 5: 'Natation', 10: 'Entraînement', 11: 'Marche', 12: 'Ski de fond', 13: 'Ski alpin', 15: 'Aviron', 17: 'Randonnée' };
  C.fitToRaw = function (out) {
    if (out.fileType != null && out.fileType !== 4)
      throw new Error(out.fileType === 6 ? 'c’est un parcours, pas une activité enregistrée (importe-le dans Prédictions → Parcours)' :
        out.fileType === 5 ? 'c’est un entraînement planifié, pas une activité enregistrée' : 'ce fichier FIT n’est pas une activité');
    const s = out.sessions[0] || {};
    const isRun = s.sport == null || s.sport === 1;
    return {
      pts: out.records, isRun,
      sportLabel: isRun ? (s.sub === 1 ? 'Course (tapis)' : s.sub === 3 ? 'Trail' : 'Course à pied') : (FIT_SPORTS[s.sport] || 'Autre sport'),
      devAscent: out.sessions.length === 1 ? s.ascent : null,
      // résumé calculé par la montre (sert au contrôle des chiffres, check.js)
      watch: out.sessions.length === 1 ? { dist: s.dist, timer: s.timer, elapsed: s.elapsed, avgHr: s.avgHr, maxHr: s.maxHr, ascent: s.ascent } : null,
      // step : numéro de l'étape de la séance suivie (montre en mode « entraînement ») → prévu / réalisé
      laps: out.laps.filter(l => l.start != null && l.dist != null).map(l => ({ start: l.start + C.FIT_EPOCH, dur: l.timer ?? l.elapsed, dist: l.dist, hr: l.avgHr, step: l.step })),
    };
  };

  /* ---------------------------------------------------------- GPX / TCX */
  const kids = (el, name) => { const r = []; for (const c of el.getElementsByTagName('*')) if (c.localName === name) r.push(c); return r; };
  const kid = (el, name) => { for (const c of el.getElementsByTagName('*')) if (c.localName === name) return c; return null; };
  const kidNum = (el, name) => { const c = kid(el, name); if (!c) return null; const v = parseFloat(c.textContent); return Number.isFinite(v) ? v : null; };
  function xmlDoc(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('fichier XML illisible');
    return doc;
  }
  C.parseGPX = function (text) {
    const doc = xmlDoc(text);
    const trk = kids(doc.documentElement, 'trkpt');
    if (!trk.length) throw new Error(kids(doc.documentElement, 'rtept').length ? 'c’est un parcours, pas une activité (importe-le dans Prédictions → Parcours)' : 'aucun point de trace');
    const pts = [];
    for (const tp of trk) {
      const tEl = kid(tp, 'time'); if (!tEl) continue;
      pts.push({ t: Date.parse(tEl.textContent) / 1000, lat: parseFloat(tp.getAttribute('lat')), lon: parseFloat(tp.getAttribute('lon')),
        alt: kidNum(tp, 'ele'), hr: kidNum(tp, 'hr'), cad: kidNum(tp, 'cad'), d: null });
    }
    if (!pts.length) throw new Error('trace sans horodatage : c’est un parcours, pas une activité (importe-le dans Prédictions → Parcours)');
    const typeEl = kid(doc.documentElement, 'type');
    const type = typeEl ? typeEl.textContent.trim().toLowerCase() : '';
    const isRun = !type || /run|course|^9$|trail|jog/.test(type);
    const nameEl = kid(doc.documentElement, 'name');
    return { pts, isRun, sportLabel: isRun ? 'Course à pied' : (type || 'Autre sport'), laps: [], name: nameEl ? nameEl.textContent.trim() : null };
  };
  C.parseTCX = function (text) {
    const doc = xmlDoc(text);
    const act = kid(doc.documentElement, 'Activity');
    if (!act) throw new Error(kid(doc.documentElement, 'Course') ? 'c’est un parcours, pas une activité' : 'aucune activité dans ce TCX');
    const sport = (act.getAttribute('Sport') || '').toLowerCase();
    const isRun = !sport || sport === 'running';
    const hrOf = el => { const h = kid(el, 'HeartRateBpm') || kid(el, 'AverageHeartRateBpm'); return h ? kidNum(h, 'Value') : null; };
    const pts = [];
    for (const tp of kids(act, 'Trackpoint')) {
      const tEl = kid(tp, 'Time'); if (!tEl) continue;
      pts.push({ t: Date.parse(tEl.textContent) / 1000, lat: kidNum(tp, 'LatitudeDegrees'), lon: kidNum(tp, 'LongitudeDegrees'),
        alt: kidNum(tp, 'AltitudeMeters'), d: kidNum(tp, 'DistanceMeters'), hr: hrOf(tp), cad: kidNum(tp, 'RunCadence') ?? kidNum(tp, 'Cadence') });
    }
    const laps = kids(act, 'Lap').map(l => ({ start: Date.parse(l.getAttribute('StartTime')) / 1000, dur: kidNum(l, 'TotalTimeSeconds'), dist: kidNum(l, 'DistanceMeters'), hr: hrOf(l) }))
      .filter(l => Number.isFinite(l.start) && l.dist != null);
    return { pts, isRun, sportLabel: isRun ? 'Course à pied' : (sport || 'Autre sport'), laps };
  };

  /* ------------------------------------------- normalisation d'une activité */
  const okGps = p => Number.isFinite(p.lat) && Number.isFinite(p.lon) && !(p.lat === 0 && p.lon === 0);
  C.buildActivity = function (raw, fileName) {
    // 1. tri chronologique + fusion des points de même seconde
    const merged = [];
    for (const p of raw.pts.filter(q => Number.isFinite(q.t)).sort((a, b) => a.t - b.t)) {
      const q = merged[merged.length - 1];
      if (q && q.t === p.t) { for (const k in p) if (p[k] != null && !Number.isNaN(p[k])) q[k] = p[k]; }
      else merged.push({ ...p });
    }
    const pts = merged, n = pts.length;
    if (n < 10) throw new Error('trop peu de points enregistrés');
    const has = (f, frac = 0.5) => pts.filter(f).length > n * frac;
    const hasD = has(p => p.d != null), hasGps = has(okGps);
    if (!hasD && !hasGps) throw new Error('ni distance ni GPS dans ce fichier');
    const hasDyn = { gct: has(p => p.gct > 0, 0.3), vo: has(p => p.vo > 0, 0.3), step: has(p => p.step > 0, 0.3), pw: has(p => p.pw > 0, 0.3) };

    // 2. tableaux typés
    const t0 = pts[0].t;
    const A = {
      t: new Float32Array(n), d: new Float32Array(n), hr: new Uint8Array(n), alt: new Float32Array(n), cad: new Uint16Array(n),
      lat: new Float32Array(hasGps ? n : 0), lon: new Float32Array(hasGps ? n : 0),
      gct: new Uint16Array(hasDyn.gct ? n : 0), vo: new Uint16Array(hasDyn.vo ? n : 0), step: new Uint16Array(hasDyn.step ? n : 0),
      pw: new Uint16Array(hasDyn.pw ? n : 0),                                  // puissance de course (W)
    };
    let lastD = 0, lastG = null;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      A.t[i] = p.t - t0;
      if (hasD) { lastD = Math.max(lastD, p.d != null ? p.d : lastD); A.d[i] = lastD; }
      else {                                   // distance recalculée depuis le GPS
        if (okGps(p)) {
          if (lastG) {
            const seg = C.haversine(lastG.lat, lastG.lon, p.lat, p.lon), dt = p.t - lastG.t;
            if (dt > 0 && seg / dt < 12) lastD += seg; // saut GPS ignoré
          }
          lastG = p;
        }
        A.d[i] = lastD;
      }
      A.hr[i] = p.hr > 0 && p.hr < 256 ? Math.round(p.hr) : 0;
      A.alt[i] = Number.isFinite(p.alt) ? p.alt : NaN;
      A.cad[i] = p.cad > 0 ? Math.round(p.cad) : 0;
      if (hasGps) { A.lat[i] = okGps(p) ? p.lat : NaN; A.lon[i] = okGps(p) ? p.lon : NaN; }
      if (hasDyn.gct) A.gct[i] = p.gct > 0 ? Math.round(p.gct) : 0;
      if (hasDyn.vo) A.vo[i] = p.vo > 0 ? Math.round(p.vo * 10) : 0;      // stocké en dixièmes de mm
      if (hasDyn.step) A.step[i] = p.step > 0 ? Math.round(p.step) : 0;
      if (hasDyn.pw) A.pw[i] = p.pw > 0 && p.pw < 2000 ? Math.round(p.pw) : 0;
    }
    if (A.d[n - 1] < 200) throw new Error('distance trop courte (< 200 m)');
    const start = t0 * 1000;
    const base = (fileName || '').replace(/\.(fit|gpx|tcx)(\.gz)?$/i, '');
    return {
      id: 'a' + Math.round(start / 60000), start, file: fileName,
      name: raw.name || base || 'Sortie', isRun: raw.isRun, sportLabel: raw.sportLabel, isRace: false,
      ...A,
      laps: (raw.laps || []).map(l => ({ start: l.start * 1000 - start, dur: l.dur, dist: l.dist, hr: l.hr, ...(l.step != null ? { step: l.step } : {}) })),
      devAscent: raw.devAscent ?? null,
      watch: raw.watch || null,
    };
  };

  /* ------------------------------------------------------------- parcours
     Un parcours = une ligne (lat, lon, altitude) sans temps. Accepte : GPX
     (trk ou rte), FIT « course » et même une activité (on n'en garde que le
     tracé). Sortie : points tous les ~20 m { d, ele, lat, lon }. */
  C.parseRoute = function (name, buf) {
    const low = name.toLowerCase();
    let pts = [], title = name.replace(/\.(gpx|fit|tcx)$/i, '');
    if (low.endsWith('.fit')) {
      const out = C.parseFIT(buf);
      pts = out.records.filter(okGps).map(r => ({ lat: r.lat, lon: r.lon, ele: r.alt }));
    } else {
      const doc = xmlDoc(new TextDecoder().decode(buf).replace(/^﻿/, '').trimStart());
      let els = kids(doc.documentElement, 'trkpt');
      if (!els.length) els = kids(doc.documentElement, 'rtept');
      if (els.length) {
        pts = els.map(e => ({ lat: parseFloat(e.getAttribute('lat')), lon: parseFloat(e.getAttribute('lon')), ele: kidNum(e, 'ele') }));
        const nm = kid(doc.documentElement, 'name'); if (nm && nm.textContent.trim()) title = nm.textContent.trim();
      } else {
        pts = kids(doc.documentElement, 'Trackpoint').map(e => ({ lat: kidNum(e, 'LatitudeDegrees'), lon: kidNum(e, 'LongitudeDegrees'), ele: kidNum(e, 'AltitudeMeters') }));
      }
    }
    return C.routeResample(title, pts);
  };
  /* Points { lat, lon, ele } → parcours ré-échantillonné tous les 20 m (fichier importé ou tracé sur la carte) */
  C.routeResample = function (title, pts) {
    pts = pts.filter(okGps);
    if (pts.length < 2) throw new Error('aucun tracé GPS dans ce fichier');
    // distance cumulée puis ré-échantillonnage tous les 20 m
    const dist = [0];
    for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + C.haversine(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon));
    const total = dist[dist.length - 1];
    if (total < 500) throw new Error('parcours trop court');
    const hasEle = pts.filter(p => Number.isFinite(p.ele)).length > pts.length * 0.8;
    if (hasEle) { // trous d'altitude bouchés avec la dernière valeur connue
      let last = pts.find(p => Number.isFinite(p.ele)).ele;
      for (const p of pts) { if (Number.isFinite(p.ele)) last = p.ele; else p.ele = last; }
    }
    const out = []; let j = 0;
    const at = s => {
      while (j + 1 < pts.length - 1 && dist[j + 1] < s) j++;
      const k = dist[j + 1] > dist[j] ? (s - dist[j]) / (dist[j + 1] - dist[j]) : 0;
      const lerp = f => pts[j][f] + (pts[j + 1][f] - pts[j][f]) * C.clamp(k, 0, 1);
      out.push({ d: s, ele: hasEle ? lerp('ele') : 0, lat: lerp('lat'), lon: lerp('lon') });
    };
    for (let s = 0; s < total; s += 20) at(s);
    at(total); // dernier point exactement à l'arrivée (sinon jusqu'à 20 m oubliés)
    return { name: title, total, hasEle, pts: out };
  };
})(Core);
