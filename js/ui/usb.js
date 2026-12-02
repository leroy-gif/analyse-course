/* =============================================================================
   INTERFACE — Import depuis la montre branchée en USB (sans compte Garmin)
   -----------------------------------------------------------------------------
   Python copie les nouveaux .fit de la montre (disque ou MTP) dans un dossier
   temporaire (backend/usb.py) ; on les importe ici comme des fichiers.
   ============================================================================= */
'use strict';
async function usbSync(all = false) {
  if (!isApp()) return;
  const btn = $('#btnUsb'); if (btn) btn.disabled = true;
  toast('<h3>Montre USB</h3><p>Recherche de la montre et des nouvelles activités… (laisse la montre branchée)</p>', 0);
  try {
    const known = acts.map(a => a.file).filter(Boolean);
    const last = acts.reduce((m, a) => Math.max(m, a.start), 0);
    const since = all || !last ? '2000-01-01' : isoDate(last - 3 * C.DAY);
    const r = await G.api.usb_scan(known, since);
    if (r.error) { toast(`<h3>Montre USB</h3><p class="bad">${esc(r.error)}</p>`, 0); return; }
    if (!r.devices.length) {
      toast(`<h3>Montre USB</h3><p>Aucune montre trouvée. Branche-la en USB, déverrouille-la si besoin, et vérifie qu’elle apparaît dans l’Explorateur Windows (« Ce PC »). Puis réessaie.</p>`, 0); return;
    }
    if (!r.files.length) { toast(`<h3>Montre USB</h3><p>${esc(r.devices.join(', '))} : aucune nouvelle activité (${r.seen} sur la montre).</p>`, 5000); return; }
    const files = [];
    for (const name of r.files) { const d = await G.api.usb_read(name); if (d.data) files.push({ name, buf: b64ToBuf(d.data) }); }
    const rep = await importFiles(files, { quiet: true });
    await G.api.usb_clean();
    toast(`<h3>Montre USB : terminé</h3><p><b>${rep.ok.length}</b> sortie(s) ajoutée(s)${rep.other.length ? `, ${rep.other.length} autre(s) sport(s)` : ''}${rep.dup.length ? `, ${rep.dup.length} déjà présente(s)` : ''}.</p>
      ${rep.err.length ? `<ul class="small">${rep.err.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, rep.err.length ? 0 : 6000);
  } finally { if (btn) btn.disabled = false; }
}
window.addEventListener('pywebviewready', async () => {
  for (let i = 0; i < 50 && !G.api; i++) await new Promise(r => setTimeout(r, 100));
  const b = $('#btnUsb'); if (b && G.api) b.hidden = false;
});
