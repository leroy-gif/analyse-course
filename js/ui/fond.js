/* =============================================================================
   INTERFACE — Passage en ARRIÈRE-PLAN (fenêtre invisible, tâche planifiée)
   -----------------------------------------------------------------------------
   Lancé par « analyse_course.py --arriere-plan » (backend/fond.py), page ouverte
   avec « #fond » (constante FOND, store.js). Étapes :
     1. attendre l'API Python et le démarrage normal (synchro Garmin + santé,
        faits par garmin.js comme à l'ouverture de l'appli) ;
     2. déposer les fichiers iPhone (données chiffrées + carnet PDF) ;
     3. signaler la fin à Python, qui ferme la fenêtre.
   Ni IA (coach.js), ni accès téléphone (phone.js) dans ce mode.
   ============================================================================= */
'use strict';
const Fond = (() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function waitFor(cond, maxMs) { for (let t = 0; t < maxMs && !cond(); t += 250) await sleep(250); return cond(); }
  async function run() {
    const res = { garmin: false, iphone: false, runs: 0 };
    try {
      // 1. démarrage normal (Garmin : jusqu'à 8 min pour un gros rattrapage)
      if (!await waitFor(() => G.api, 30000)) throw new Error('API Python absente');
      res.garmin = await waitFor(() => G.startupDone, 8 * 60000);
      await IPhoneBook.ready();
      // 2. fichiers iPhone (toujours, même sans nouvelle sortie : la date « données du … » reste juste)
      const st = IPhoneBook.status();
      if (st && st.configured) { await IPhoneBook.publish(false); res.iphone = !(IPhoneBook.status() || {}).error; }
      res.runs = runs.length;
      res.garminConnected = !!(G.status && G.status.connected);
    } catch (e) { res.error = String(e.message || e); }
    // 3. fin : Python ferme la fenêtre
    try { await G.api.background_done(res); } catch { /* fenêtre déjà fermée */ }
  }
  if (FOND) window.addEventListener('pywebviewready', () => setTimeout(run, 0));
  return { run };
})();
