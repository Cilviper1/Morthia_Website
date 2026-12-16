// Map editor: publish this world's places to the live site (password-protected).
// Compares with the live places.json first, so you see exactly what will change.
// Publishing goes through netlify/functions/upload-places.mjs.
// Uses the editor's REGION_KEY, REGION, placesData, drawnPolygon and toast().

(() => {
  const PUBLISH_URL = '/.netlify/functions/upload-places';
  const dialog = document.getElementById('publishDialog');
  let loadedFileName = null;

  // Remember when places came from "Load places.json" rather than the live site.
  // Listen while the event is still on its way down, before the editor clears the picker.
  document.addEventListener('change', (e) => {
    if (e.target.id === 'fileInput' && e.target.files[0]) loadedFileName = e.target.files[0].name;
  }, true);

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function button(label, cls, onClick) {
    const b = h('button', `btn ${cls || ''}`.trim(), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  function openDialog(...children) {
    dialog.innerHTML = '';
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, ...children);
    if (!dialog.open) dialog.showModal();
  }

  // Same shape the server keeps, so unchanged places compare as unchanged
  function normalise(places) {
    const out = {};
    for (const [k, p] of Object.entries(places || {})) {
      const c = {};
      for (const [f, v] of Object.entries(p || {})) {
        if (f === 'coords') c.coords = v;
        else if (f === 'holes') { if (Array.isArray(v) && v.length) c.holes = v; }
        else if (['place', 'type', 'region', 'leader', 'alias', 'description'].includes(f)) {
          if (v != null && v !== '') c[f] = v;
        }
      }
      out[k] = c;
    }
    return out;
  }

  function diff(live, mine) {
    const a = normalise(live), b = normalise(mine);
    const added = Object.keys(b).filter(k => !(k in a));
    const removed = Object.keys(a).filter(k => !(k in b));
    const changed = Object.keys(b).filter(k => k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    return { added, removed, changed };
  }

  function nameList(keys, max = 8) {
    const shown = keys.slice(0, max).join(', ');
    return keys.length > max ? `${shown} and ${keys.length - max} more` : shown;
  }

  async function start() {
    const title = h('h2', 'dialog-title', `Publish ${REGION.name}'s map`);
    openDialog(title, h('p', 'dialog-text', 'Comparing with the live site…'));

    let live = null;
    try {
      const res = await fetch(REGION.places, { cache: 'no-cache' });
      if (res.ok) live = await res.json();
    } catch { /* compare against nothing */ }

    // Hidden (undiscovered) places are published privately, not on the public map
    const unlocked = !!(window.DMNotes && DMNotes.unlocked());
    const mine = {}, myHidden = {};
    for (const [k, p] of Object.entries(placesData)) {
      if (p.hidden) { const { hidden, ...rest } = p; myHidden[k] = rest; }
      else mine[k] = p;
    }
    const total = Object.keys(placesData).length;
    const d = live ? diff(live, mine) : { added: Object.keys(mine), removed: [], changed: [] };
    let nowHidden = [], revealed = [], hd = { added: [], changed: [], removed: [] };
    if (unlocked) {
      const wasHidden = DMNotes.hiddenPublished();
      hd = diff(wasHidden, myHidden);
      nowHidden = d.removed.filter(k => k in myHidden);       // on the map before, hidden now
      revealed = d.added.filter(k => k in wasHidden);         // hidden before, on the map now
      d.removed = d.removed.filter(k => !nowHidden.includes(k));
      d.added = d.added.filter(k => !revealed.includes(k));
      hd.added = hd.added.filter(k => !nowHidden.includes(k));
      hd.removed = hd.removed.filter(k => !revealed.includes(k));
    }
    const hiddenCount = Object.keys(myHidden).length;

    const list = h('ul', 'check-list');
    const add = (cls, text) => list.append(h('li', cls, text));
    add('pass', `${total} place${total === 1 ? '' : 's'} in this version${hiddenCount ? ` (${hiddenCount} hidden from players)` : ''}`);
    if (!live) add('warn', 'Couldn\'t read the live places to compare, so everything is listed as added.');
    if (d.added.length) add('detail', `Added (${d.added.length}): ${nameList(d.added)}`);
    if (d.changed.length) add('detail', `Changed (${d.changed.length}): ${nameList(d.changed)}`);
    if (revealed.length) add('detail', `Revealed to players (${revealed.length}): ${nameList(revealed)}`);
    if (nowHidden.length) add('detail', `Hidden from players (${nowHidden.length}): ${nameList(nowHidden)}`);
    if (hd.added.length) add('detail', `New hidden places (${hd.added.length}): ${nameList(hd.added)}`);
    if (hd.changed.length) add('detail', `Hidden places changed (${hd.changed.length}): ${nameList(hd.changed)}`);
    if (d.removed.length) add('fail', `Removed (${d.removed.length}): ${nameList(d.removed)}`);
    if (hd.removed.length) add('fail', `Hidden places removed (${hd.removed.length}): ${nameList(hd.removed)}`);
    const removing = d.removed.length + hd.removed.length;
    if (loadedFileName) add('warn', `These places were loaded from "${loadedFileName}". Make sure that file is ${REGION.name}'s.`);
    if (drawnPolygon) add('warn', 'You have a shape open in the form. Only saved places are published — click Save first if you meant to keep it.');
    const notesChanged = window.DMNotes ? DMNotes.changed() : 0;
    if (notesChanged) add('detail', `Private DM notes changed for ${notesChanged} place${notesChanged === 1 ? '' : 's'} (kept off the site)`);
    if (window.DMNotes && !DMNotes.unlocked() && DMNotes.pendingRenames()) {
      add('warn', 'You renamed places with DM Notes hidden. Click "Show DM Notes" before publishing so their notes follow the new names.');
    }

    const nothing = !d.added.length && !d.changed.length && !d.removed.length && !notesChanged
      && !nowHidden.length && !revealed.length && !hd.added.length && !hd.changed.length && !hd.removed.length;
    if (!total || (nothing && live)) {
      const actions = h('div', 'dialog-actions');
      actions.append(button('Close', 'btn-secondary', () => dialog.close()));
      const why = !total ? 'There are no places to publish.' : 'Nothing has changed since the last publish.';
      openDialog(title, list, h('p', 'dialog-text', why), actions);
      return;
    }

    // Password + (if removing) a confirmation tick box
    const form = h('form', 'publish-form');
    let confirm = null;
    if (removing) {
      const lab = h('label', 'confirm-remove');
      confirm = h('input');
      confirm.type = 'checkbox';
      lab.append(confirm, ` Yes, remove ${removing} place${removing === 1 ? '' : 's'} for good`);
      form.append(lab);
    }
    const field = h('label', 'field');
    field.append(h('span', null, 'Upload password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    field.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', 'Publish');
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit, button('Cancel', 'btn-secondary', () => dialog.close()));
    form.append(field, msg, actions);

    const syncSubmit = () => { submit.disabled = confirm ? !confirm.checked : false; };
    if (confirm) confirm.addEventListener('change', syncSubmit);
    syncSubmit();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (confirm && !confirm.checked) return;
      submit.disabled = true;
      submit.textContent = 'Publishing…';
      msg.hidden = true;
      try {
        const res = await fetch(PUBLISH_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            world: REGION_KEY, password: pw.value, places: placesData,
            dmNotes: window.DMNotes ? DMNotes.forPublish() : null, privateIncluded: unlocked,
          }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(out.error || (res.status === 404
            ? 'Publishing isn\'t available here. It works on the Netlify site once uploads are set up.'
            : `Publishing failed (${res.status}).`));
        }
        loadedFileName = null;
        if (window.DMNotes) DMNotes.markPublished();
        await Freshness.markPublished(REGION.places, mine);
        const done = h('h2', 'dialog-title', out.unchanged ? 'Already up to date' : 'Published');
        const text = h('p', 'dialog-text', out.unchanged
          ? `The live site already has these ${out.places} places.`
          : `${REGION.name}'s map is saved: ${out.added} added, ${out.changed} changed, ${out.removed} removed on the public map${out.hiddenChanged ? `, ${out.hiddenChanged} hidden place change${out.hiddenChanged === 1 ? '' : 's'}` : ''}${out.notesChanged ? `, DM notes for ${out.notesChanged} place${out.notesChanged === 1 ? '' : 's'}` : ''}. Netlify is updating the site — everyone will see it in a minute or two. `);
        if (out.url) {
          const a = h('a', null, 'View the change on GitHub');
          a.href = out.url;
          a.target = '_blank';
          a.rel = 'noopener';
          text.append(a);
        }
        const act = h('div', 'dialog-actions');
        act.append(button('Done', 'btn-primary', () => dialog.close()));
        openDialog(done, text, act);
        toast(out.unchanged ? 'Live site already up to date' : `${REGION.name} map published`, 'success');
      } catch (err) {
        msg.textContent = err.message;
        msg.hidden = false;
        submit.textContent = 'Publish';
        syncSubmit();
        pw.select();
      }
    });

    const note = h('p', 'dialog-text', `This replaces ${REGION.name}'s places on the live site for everyone.`);
    openDialog(title, note, list, form);
    (confirm || pw).focus();
  }

  document.getElementById('publishBtn').addEventListener('click', start);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
})();
