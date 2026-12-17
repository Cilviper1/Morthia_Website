// Map editor: the DM's private data - DM notes for each place, and hidden
// (undiscovered) places. Both live in Documents/<World>/ (dm-notes.json,
// hidden-places.json), which the site never serves. They're read through
// netlify/functions/dm-notes.mjs once the DM unlocks them with the upload password
// ("Unlock private data" or "Show DM Notes"), edited like any other field (Save),
// and published with the places ("Publish to site", publish.js -> upload-places.mjs).
// Hidden places join placesData with hidden: true while the editor is open.
// Uses the editor's REGION_KEY, placesData, renderAllLayers(), renderPlacesList() and toast().

(() => {
  const READ_URL = '/.netlify/functions/dm-notes';
  const el = (id) => document.getElementById(id);
  const locked = el('dmNotesLocked');
  const open = el('dmNotesOpen');
  const field = el('fieldDmNotes');
  const dialog = el('dmNotesDialog');

  let notes = null;      // { key: text } once unlocked
  let published = {};    // what the site has, to count changes
  let hiddenLoaded = {}; // the hidden places as published: { key: place }
  // Places renamed before the notes were unlocked: old key -> new key.
  // Applied when the notes are unlocked, so a note follows its place.
  const renames = new Map();

  function show(key) {
    if (!notes) return;
    field.value = key != null ? notes[key] || '' : '';
  }

  // Called by the editor's Save: the note goes with the place, under its (new) key
  function save(oldKey, newKey) {
    if (oldKey != null && oldKey !== newKey) {
      if (notes) {
        if (notes[oldKey] != null) notes[newKey] = notes[oldKey];
        delete notes[oldKey];
      } else {
        // follow earlier renames of the same place
        const from = [...renames].find(([, to]) => to === oldKey)?.[0] ?? oldKey;
        renames.delete(from);
        if (from !== newKey) renames.set(from, newKey);
      }
    }
    if (!notes) return;
    const text = field.value;
    if (text.trim()) notes[newKey] = text;
    else delete notes[newKey];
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

  // ---------- Unlocking ----------

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function openUnlock() {
    if (notes) return;
    dialog.innerHTML = '';
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const form = h('form', 'publish-form');
    const lab = h('label', 'field');
    lab.append(h('span', null, 'Upload password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    lab.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', 'Show DM Notes');
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit);
    form.append(lab, msg, actions);
    dialog.append(close, h('h2', 'dialog-title', `${REGION.name}'s private data`),
      h('p', 'dialog-text', 'Enter the upload password to show your hidden places and DM notes in the editor.'), form);
    dialog.showModal();
    setTimeout(() => pw.focus(), 0);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      msg.hidden = true;
      try {
        const res = await fetch(READ_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password: pw.value, world: REGION_KEY }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || `Couldn't open the private data (error ${res.status}).`);
        unlock(out.notes || {}, out.hidden || {});
        if (typeof FactionTool !== 'undefined') FactionTool.unlockHidden(out.factions || []);   // secret factions (factions.js)
        dialog.close();
      } catch (err) {
        msg.textContent = err.message === 'Failed to fetch' ? "Couldn't reach the site. Check your connection and try again." : err.message;
        msg.hidden = false;
        submit.disabled = false;
      }
    });
  }
  el('dmNotesUnlockBtn').addEventListener('click', openUnlock);
  el('unlockPrivateBtn').addEventListener('click', openUnlock);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  // Put the hidden places into the editor (again after the places reload)
  function mergeHidden() {
    if (!notes) return;
    for (const [k, p] of Object.entries(hiddenLoaded)) {
      if (!(k in placesData)) placesData[k] = { ...p, hidden: true };
    }
    renderAllLayers();
    renderPlacesList(document.getElementById('searchInput').value);
  }

  function unlock(loaded, hidden) {
    published = { ...loaded };
    notes = { ...loaded };
    hiddenLoaded = JSON.parse(JSON.stringify(hidden));
    for (const [from, to] of renames) {
      if (notes[from] != null) { notes[to] = notes[from]; delete notes[from]; }
    }
    renames.clear();
    locked.hidden = true;
    open.hidden = false;
    el('fieldHidden').disabled = false;
    el('fieldHiddenHint').hidden = true;
    const btn = el('unlockPrivateBtn');
    iconLabel(btn, 'unlock', 'Private data shown');
    btn.classList.add('unlocked');
    btn.disabled = true;
    mergeHidden();
    show(editingKey);
    const n = Object.keys(notes).length, hc = Object.keys(hiddenLoaded).length;
    toast(`Private data shown: ${hc} hidden place${hc === 1 ? '' : 's'}, ${n} with DM notes`, 'success');
  }

  window.DMNotes = {
    show, save, remove, changed,
    unlocked: () => !!notes,
    pendingRenames: () => renames.size,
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
})();
