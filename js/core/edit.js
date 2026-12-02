/* =============================================================================
   CŒUR — Correction d'une sortie et export
   -----------------------------------------------------------------------------
   CORRECTIONS (l'original est gardé une fois dans a.orig → « Annuler ») :
     • crop      : rogner le début / la fin (montre oubliée en marche)
     • scaleDist : corriger la distance totale (tapis mal calibré)
   EXPORT : GPX (avec GPS) et TCX (tout, y compris tapis), compatibles
   Strava / Garmin Connect / la plupart des logiciels.
   ============================================================================= */
'use strict';
(function (C) {
  const CHANNELS = ['t', 'd', 'hr', 'alt', 'cad', 'lat', 'lon', 'gct', 'vo', 'step', 'pw'];
  const keepOrig = a => {
    if (a.orig) return;
    a.orig = { start: a.start, laps: a.laps.map(l => ({ ...l })) };
    for (const k of CHANNELS) if (a[k]) a.orig[k] = a[k].slice();
  };
  /* Rogner : on garde les points entre les distances d0 et d1 (mètres depuis le départ) */
  C.crop = function (a, d0, d1) {
    const n = a.t.length;
    let i0 = 0; while (i0 < n - 1 && a.d[i0] < d0) i0++;
    let i1 = n - 1; while (i1 > i0 && a.d[i1] > d1) i1--;
    if (i1 - i0 < 10 || a.d[i1] - a.d[i0] < 200) throw new Error('il resterait trop peu de la sortie');
    C.restoreRawHR(a);   // on rogne la FC d'origine (re-nettoyée au recalcul)
    keepOrig(a);
    const t0 = a.t[i0], dd0 = a.d[i0];
    for (const k of CHANNELS) {
      if (!a[k] || !a[k].length) continue;
      const s = a[k].slice(i0, i1 + 1);
      if (k === 't') for (let i = 0; i < s.length; i++) s[i] -= t0;
      if (k === 'd') for (let i = 0; i < s.length; i++) s[i] -= dd0;
      a[k] = s;
    }
    a.start += t0 * 1000;
    const end = a.t[a.t.length - 1] * 1000;
    a.laps = a.laps.map(l => ({ ...l, start: l.start - t0 * 1000 })).filter(l => l.start >= 0 && l.start < end);
    a.devAscent = null; // le dénivelé de la montre portait sur la sortie entière
    a.edited = true; delete a._bbox;
  };
  /* Corriger la distance totale (tous les points proportionnellement) */
  C.scaleDist = function (a, totalM) {
    const cur = a.d[a.d.length - 1] - a.d[0];
    if (!(totalM > 200) || !(cur > 0)) throw new Error('distance invalide');
    keepOrig(a);
    const f = totalM / cur, d = new Float32Array(a.d.length);
    for (let i = 0; i < d.length; i++) d[i] = (a.d[i] - a.d[0]) * f;
    a.d = d;
    a.laps = a.laps.map(l => ({ ...l, dist: l.dist * f }));
    a.edited = true;
  };
  C.undoEdits = function (a) {
    if (!a.orig) return;
    C.restoreRawHR(a);
    for (const [k, v] of Object.entries(a.orig)) a[k] = v;
    delete a.orig; delete a._bbox; a.edited = false;
  };

  /* ------------------------------------------------------------- export */
  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const xmlEsc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  C.toGPX = function (a) {
    if (!a.lat.length) throw new Error('pas de GPS : exporte plutôt en TCX');
    let s = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Analyse Course" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">\n<metadata><time>${iso(a.start)}</time></metadata>\n<trk><name>${xmlEsc(a.name)}</name><type>${a.isRun ? 'running' : 'other'}</type><trkseg>\n`;
    for (let i = 0; i < a.t.length; i++) {
      if (Number.isNaN(a.lat[i])) continue;
      s += `<trkpt lat="${a.lat[i].toFixed(7)}" lon="${a.lon[i].toFixed(7)}">${Number.isNaN(a.alt[i]) ? '' : `<ele>${a.alt[i].toFixed(1)}</ele>`}<time>${iso(a.start + a.t[i] * 1000)}</time>`;
      if (a.hr[i] || a.cad[i]) s += `<extensions><gpxtpx:TrackPointExtension>${a.hr[i] ? `<gpxtpx:hr>${a.hr[i]}</gpxtpx:hr>` : ''}${a.cad[i] ? `<gpxtpx:cad>${a.cad[i]}</gpxtpx:cad>` : ''}</gpxtpx:TrackPointExtension></extensions>`;
      s += '</trkpt>\n';
    }
    return s + '</trkseg></trk>\n</gpx>\n';
  };
  C.toTCX = function (a) {
    const n = a.t.length, dur = a.t[n - 1], dist = a.d[n - 1];
    let hrs = 0, hc = 0, hmax = 0; for (const h of a.hr) if (h) { hrs += h; hc++; hmax = Math.max(hmax, h); }
    let s = `<?xml version="1.0" encoding="UTF-8"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">\n<Activities><Activity Sport="${a.isRun ? 'Running' : 'Other'}"><Id>${iso(a.start)}</Id>\n`;
    s += `<Lap StartTime="${iso(a.start)}"><TotalTimeSeconds>${dur.toFixed(0)}</TotalTimeSeconds><DistanceMeters>${dist.toFixed(1)}</DistanceMeters>`;
    if (hc) s += `<AverageHeartRateBpm><Value>${Math.round(hrs / hc)}</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>${hmax}</Value></MaximumHeartRateBpm>`;
    s += '<Intensity>Active</Intensity><TriggerMethod>Manual</TriggerMethod><Track>\n';
    for (let i = 0; i < n; i++) {
      s += `<Trackpoint><Time>${iso(a.start + a.t[i] * 1000)}</Time>`;
      if (a.lat.length && !Number.isNaN(a.lat[i])) s += `<Position><LatitudeDegrees>${a.lat[i].toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${a.lon[i].toFixed(7)}</LongitudeDegrees></Position>`;
      if (!Number.isNaN(a.alt[i])) s += `<AltitudeMeters>${a.alt[i].toFixed(1)}</AltitudeMeters>`;
      s += `<DistanceMeters>${a.d[i].toFixed(1)}</DistanceMeters>`;
      if (a.hr[i]) s += `<HeartRateBpm><Value>${a.hr[i]}</Value></HeartRateBpm>`;
      if (a.cad[i]) s += `<Extensions><TPX xmlns="http://www.garmin.com/xmlschemas/ActivityExtension/v2"><RunCadence>${a.cad[i]}</RunCadence></TPX></Extensions>`;
      s += '</Trackpoint>\n';
    }
    return s + `</Track></Lap><Notes>${xmlEsc(a.name)}</Notes></Activity></Activities>\n</TrainingCenterDatabase>\n`;
  };
})(Core);
