// Map editor: the DM's private data - DM notes for each place, hidden (undiscovered)
// places and secret factions. They live in Documents/<World>/ (dm-notes.json,
// hidden-places.json, hidden-factions.json), which the site never serves.
//
// They load by themselves when the editor opens: only the logged-in DM can be on this
// page, and netlify/functions/dm-notes.mjs hands them over for the DM's session
// (DMAuth, dm-login.js). If that fails (offline, or a local copy of the site), "Load
// private data" appears in the map's ⋯ menu (with a dot on ⋯), and the DM Notes box offers
// to try again. Notes are edited like any
// other field (Save) and published with the places ("Publish places", publish.js ->
// upload-places.mjs). Hidden places join placesData with hidden: true while the editor
// is open; secret factions go to the Factions tab (factions.js) and encounter notes to the
// Encounters tab (encounters.js), which publish them themselves.
// Uses the editor's REGION, REGION_KEY, placesData, editingKey, renderAllLayers(),
// renderPlacesList() and toast().
//
// window.DMNotes:
//   show(key)            put a place's note in the form (null: empty)
//   save(oldKey, key)    keep the form's note for a place being saved
//   remove(key)          drop a deleted or overwritten place's note
//   changed()            how many places' notes differ from the site
//   unlocked()           the private data is loaded
//   forPublish()         every note, for Publish (null until loaded)
//   markPublished()      after a publish: what's here is now what the site has
//   hiddenPublished()    the hidden places as the site has them
//   mergeHidden()        put the hidden places into placesData (after places (re)load)

(() => {
  const READ_URL = '/.netlify/functions/dm-notes';
  const el = (id) => document.getElementById(id);
  const locked = el('dmNotesLocked');
  const lockedText = el('dmNotesLockedText');
  const open = el('dmNotesOpen');
  const field = el('fieldDmNotes');
  const toolbarBtn = el('unlockPrivateBtn');
  const retryBtn = el('dmNotesUnlockBtn');

  let notes = null;      // { key: text } once loaded
  let published = {};    // what the site has, to count changes
  let hiddenLoaded = {}; // the hidden places as published: { key: place }
  let loading = false;

  let shown = '';        // the note as it was shown, to tell whether it's been typed in
  function show(key) {
    if (!notes) return;
    field.value = key != null ? notes[key] || '' : '';
    shown = field.value;
  }

  // Called by the editor's Save: the note goes with the place. A place keeps its key when
  // it's renamed (so links to it keep working), so oldKey and key differ only for a new
  // place (oldKey null).
  function save(oldKey, key) {
    if (!notes) return;
    if (oldKey != null && oldKey !== key) {
      if (notes[oldKey] != null) notes[key] = notes[oldKey];
      delete notes[oldKey];
    }
    const text = field.value;
    if (text.trim()) notes[key] = text;
    else delete notes[key];
  }

  // Called when places are deleted or overwritten
  function remove(key) {
    if (notes) delete notes[key];
  }

  function changed() {
    if (!notes) return 0;
    const norm = (v) => (v || '').replace(/\s+$/, '');
    const keys = new Set([...Object.keys(published), ...Object.keys(notes)]);
    return [...keys].filter((k) => norm(published[k]) !== norm(notes[k])).length;
  }

  // ---------- Loading ----------

  // The toolbar button says where things stand: loading, loaded, or "try again"
  function setButton(state) {
    toolbarBtn.hidden = state !== 'failed';   // shown only to try again
    toolbarBtn.classList.toggle('needs-attention', state === 'failed');   // the dot on ⋯
    toolbarBtn.classList.toggle('unlocked', state === 'loaded');
    toolbarBtn.disabled = state !== 'failed';
    if (state === 'loading') iconLabel(toolbarBtn, 'lock', 'Loading private data…');
    else if (state === 'loaded') iconLabel(toolbarBtn, 'unlock', 'Private data shown');
    else iconLabel(toolbarBtn, 'lock', 'Load private data');
    toolbarBtn.title = state === 'failed'
      ? "Your hidden places and DM notes couldn't be loaded. Click to try again."
      : 'Hidden places, secret factions and DM notes: only you can see these';
    retryBtn.hidden = state !== 'failed';
    lockedText.textContent = state === 'failed'
      ? "Your DM notes couldn't be loaded, so they can't be changed right now."
      : 'Loading your DM notes…';
  }

  async function load() {
    if (notes || loading) return;
    loading = true;
    setButton('loading');
    try {
      const out = await DMAuth.post(READ_URL, { world: REGION_KEY });
      unlock(out.notes || {}, out.hidden || {});
      if (typeof FactionTool !== 'undefined') FactionTool.unlockHidden(out.factions || []);   // secret factions (factions.js)
      if (typeof EncounterTool !== 'undefined') EncounterTool.unlockNotes(out.encounterNotes || {});   // encounter notes (encounters.js)
    } catch (err) {
      setButton('failed');
      toast(`Private data not loaded: ${err.message}`, 'error');
    } finally {
      loading = false;
    }
  }
  toolbarBtn.addEventListener('click', load);
  retryBtn.addEventListener('click', load);

  // Put the hidden places into the editor (again after the places reload)
  function mergeHidden() {
    if (!notes) return;
    for (const [k, p] of Object.entries(hiddenLoaded)) {
      if (!(k in placesData)) placesData[k] = { ...p, hidden: true };
    }
    renderAllLayers();
    renderPlacesList(el('searchInput').value);
  }

  function unlock(loaded, hidden) {
    published = { ...loaded };
    notes = { ...loaded };
    hiddenLoaded = JSON.parse(JSON.stringify(hidden));
    locked.hidden = true;
    open.hidden = false;
    el('fieldHidden').disabled = false;
    el('fieldHiddenHint').hidden = true;
    setButton('loaded');
    const n = Object.keys(notes).length, hc = Object.keys(hiddenLoaded).length;
    toolbarBtn.title = `${hc} hidden place${hc === 1 ? '' : 's'}, ${n} with DM notes: only you can see these`;
    mergeHidden();
    show(editingKey);
  }

  window.DMNotes = {
    show, save, remove, changed,
    typed: () => !!notes && field.value !== shown,   // changed in the form, not saved yet
    unlocked: () => !!notes,
    forPublish: () => (notes ? { ...notes } : null),
    markPublished: () => {
      if (!notes) return;
      published = { ...notes };
      hiddenLoaded = {};
      for (const [k, p] of Object.entries(placesData)) {
        if (p.hidden) { const { hidden, ...rest } = p; hiddenLoaded[k] = JSON.parse(JSON.stringify(rest)); }
      }
    },
    hiddenPublished: () => JSON.parse(JSON.stringify(hiddenLoaded)),
    mergeHidden,
  };

  // Load as soon as the editor opens (after the other tools have set themselves up)
  setButton('loading');
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(load, 0));
  else setTimeout(load, 0);
})();
