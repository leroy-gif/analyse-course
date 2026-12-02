/* =============================================================================
   CŒUR — Nettoyage de la fréquence cardiaque (capteur optique au poignet)
   -----------------------------------------------------------------------------
   Le capteur au poignet produit deux défauts connus :
     • des PICS isolés (mauvais contact, lumière) ;
     • en début de sortie, un « ACCROCHAGE À LA CADENCE » : le capteur lit le
       balancement du bras (≈ la cadence, 160-180) au lieu du pouls.
   C.cleanHR(a, raw) → { hr, spikes, lockSec }
     1. valeurs impossibles (< 35 ou > 225 bpm)          → absentes
     2. pic : écart > 20 bpm avec la médiane sur ±10 s    → remplacé par la médiane
     3. accrochage : dans les 10 premières minutes, FC ≈ cadence (±4) pendant
        ≥ 20 s, nettement au-dessus de la FC des minutes 10-20 (+15) sans courir
        plus vite                                          → absentes (pas inventées)
   La FC d'origine n'est jamais modifiée : elle reste dans a.hr en base
   (voir C.applyHRClean et Store.strip).
   ============================================================================= */
'use strict';
(function (C) {
  const MIN_HR = 35, MAX_HR = 225;
  const SPIKE_BPM = 20, SPIKE_HALF = 10;                     // pic : écart et demi-fenêtre (s)
  const LOCK_UNTIL = 600, LOCK_TOL = 4, LOCK_MIN = 20, LOCK_ABOVE = 15;

  /* Médiane glissante (fenêtre ±half secondes) des valeurs non nulles */
  function rollingMedian(t, v, half) {
    const n = v.length, out = new Float32Array(n), win = [];
    let lo = 0, hi = -1;
    for (let i = 0; i < n; i++) {
      while (hi + 1 < n && t[hi + 1] - t[i] <= half) hi++;
      while (t[i] - t[lo] > half) lo++;
      win.length = 0;
      for (let q = lo; q <= hi; q++) if (v[q]) win.push(v[q]);
      if (win.length < 5) { out[i] = NaN; continue; }        // trop peu de points pour juger
      win.sort((x, y) => x - y);
      out[i] = win[win.length >> 1];
    }
    return out;
  }
  const medianOf = arr => { const s = arr.filter(x => x > 0).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

  C.cleanHR = function (a, raw = a.hr) {
    const { t, d } = a, n = raw.length, hr = new Uint8Array(n);
    let spikes = 0, lockSec = 0;
    // 1. hors limites
    for (let i = 0; i < n; i++) {
      const v = raw[i];
      if (v >= MIN_HR && v <= MAX_HR) hr[i] = v; else if (v) spikes++;
    }
    // 2. pics isolés (médiane calculée sur la série avant correction : pas d'effet boule de neige)
    const med = rollingMedian(t, hr, SPIKE_HALF);
    for (let i = 0; i < n; i++) {
      if (hr[i] && Number.isFinite(med[i]) && Math.abs(hr[i] - med[i]) > SPIKE_BPM) { hr[i] = Math.round(med[i]); spikes++; }
    }
    // 3. accrochage à la cadence en début de sortie
    const cad = a.cad && a.cad.length === n ? a.cad : null;
    if (cad && n && t[n - 1] >= 20 * 60) {
      const cadMed = medianOf(Array.from(cad));
      const k = cadMed != null && cadMed < 120 ? 2 : 1;             // FIT : cadence par jambe → ×2
      const ref = [], idx = (s) => { let i = 0; while (i < n - 1 && t[i] < s) i++; return i; };
      const r0 = idx(600), r1 = idx(1200);
      for (let i = r0; i <= r1; i++) if (hr[i]) ref.push(hr[i]);
      const refHr = medianOf(ref), vRef = t[r1] > t[r0] ? (d[r1] - d[r0]) / (t[r1] - t[r0]) : null;
      if (refHr && vRef) {
        let s = -1, last = -1;
        const close = (i0, i1) => {                              // bloc [i0, i1] suspect
          const dur = t[i1] - t[i0], v = dur > 0 ? (d[i1] - d[i0]) / dur : 0;
          if (dur >= LOCK_MIN && v <= vRef * 1.1) { for (let q = i0; q <= i1; q++) hr[q] = 0; lockSec += dur; }
        };
        for (let i = 0; i < n && t[i] < LOCK_UNTIL; i++) {
          const c = cad[i] * k;
          const bad = hr[i] && c && Math.abs(hr[i] - c) <= LOCK_TOL && hr[i] > refHr + LOCK_ABOVE;
          if (bad) { if (s < 0 || t[i] - t[last] > 5) { if (s >= 0) close(s, last); s = i; } last = i; }
        }
        if (s >= 0) close(s, last);
      }
    }
    return { hr, spikes, lockSec: Math.round(lockSec) };
  };

  /* Applique (ou retire) le nettoyage sur une activité chargée.
     a._hrRaw garde la FC d'origine ; Store.strip remet celle-ci en base. */
  C.applyHRClean = function (a, on) {
    if (a._hrRaw && a._hrOn === on) return;          // déjà fait (le recalcul est fréquent)
    if (!a._hrRaw) a._hrRaw = a.hr;
    a._hrOn = on;
    if (!on || !a._hrRaw.length) { a.hr = a._hrRaw; a._hrFix = null; return; }
    const r = C.cleanHR(a, a._hrRaw);
    a.hr = r.hr;
    a._hrFix = r.spikes || r.lockSec ? { spikes: r.spikes, lockSec: r.lockSec } : null;
  };
  /* Avant une correction (rogner…) : on revient à la FC d'origine, qui sera re-nettoyée ensuite */
  C.restoreRawHR = function (a) { if (a._hrRaw) { a.hr = a._hrRaw; delete a._hrRaw; delete a._hrFix; delete a._hrOn; } };
})(Core);
