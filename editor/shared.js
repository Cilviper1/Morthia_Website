// Map editor: small parts its tabs share. Loaded before them.
//
//   newId('g')                 a new id, like "g-lx2k9a1b"
//   roundPoint(pt)             [lat, lng] to 2 decimals, from [lat, lng] or { lat, lng }
//   groundDistance(units)      a width in map units as "about 12 miles", if the map has a scale
//   smallButton(label, cls, fn, icon)
//   field(label, input)        a labelled field
//   textInput(value, max, placeholder, onInput)
//   tickBox(label, ticked)     { row, tick }
//   onTab(name, fn)            fn(open) whenever that tab opens or closes; returns isOpen()
//   behind()                   true (and says so) if this page isn't showing the latest version
//   confirmPublish(options)    the "Publish ...?" box of the Party, Factions, Encounters and Fog tabs
//
// Uses the editor's REGION, and makeEl / iconLabel (regions.js) and DMAuth (dm-login.js).

const EditorKit = (() => {
  const h = makeEl;

  const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  const to2 = (n) => Math.round(n * 100) / 100;
  const roundPoint = (pt) => (Array.isArray(pt) ? [to2(pt[0]), to2(pt[1])] : [to2(pt.lat), to2(pt.lng)]);

  function groundDistance(units) {
    const sc = REGION.scale;
    if (!sc || !(sc.distance > 0) || !(sc.mapUnits > 0)) return `${units} map units`;
    const d = (units * sc.distance) / sc.mapUnits;
    return `about ${d >= 10 ? Math.round(d) : d.toFixed(1)} ${sc.unit === 'km' ? 'km' : 'miles'}`;
  }

  function smallButton(label, cls, fn, icon) {
    const b = h('button', `btn ${cls || 'btn-secondary'} btn-small`);
    b.type = 'button';
    if (icon) iconLabel(b, icon, label); else b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }

  // One input, select or text box: a <label>, so clicking the name focuses it. Several
  // controls (pictures, ticks, enemies): a plain box, so a click on its empty space doesn't
  // press the first of them.
  function field(label, input) {
    const single = /^(INPUT|SELECT|TEXTAREA)$/.test(input.tagName);
    const box = h(single ? 'label' : 'div', 'party-field');
    box.append(h('span', 'party-field-label', label), input);
    return box;
  }

  function textInput(value, max, placeholder, onInput) {
    const i = h('input');
    i.type = 'text';
    i.maxLength = max;
    i.value = value;
    i.placeholder = placeholder;
    i.addEventListener('input', () => onInput(i.value));
    return i;
  }

  function tickBox(label, ticked) {
    const row = h('label', 'confirm-remove');
    const tick = h('input');
    tick.type = 'checkbox';
    tick.checked = !!ticked;
    row.append(tick, ` ${label}`);
    return { row, tick };
  }

  // A tab can also close when a place opens for editing, so this watches the tab itself
  function onTab(name, fn) {
    const panel = document.getElementById(`tab-${name}`);
    const isOpen = () => panel.classList.contains('active');
    let was = isOpen();
    new MutationObserver(() => {
      if (isOpen() === was) return;
      was = isOpen();
      fn(was);
    }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    return isOpen;
  }

  // If the newest version couldn't be loaded (live.js), publishing could undo what's in it:
  // says so, and it isn't offered
  function behind() {
    if (Live.behind()) toast("The latest version of this world couldn't be loaded, so publishing now could undo it. Reload the page and try again.", 'error');
    return Live.behind();
  }

  // title and text: what the box says. fields, check: as in DMAuth.actionForm. action() publishes
  // and gives the server's reply. Afterwards done(reply) tidies up, and said (text, or a
  // function that gives it) is shown.
  let dialog = null;
  function confirmPublish({ title, text, fields, check, action, done, said }) {
    if (behind()) return;
    dialog = dialog || DMAuth.newDialog();
    const { form, submit } = DMAuth.actionForm({
      label: 'Publish',
      fields,
      check,
      action,
      onDone: (out) => {
        done?.(out);
        dialog.close();
        toast(typeof said === 'function' ? said(out) : out.unchanged ? 'The map already shows this' : said, 'success');
      },
    });
    DMAuth.openDialog(dialog, h('h2', 'dialog-title', title), h('p', 'dialog-text', text), form);
    setTimeout(() => submit.focus(), 0);
  }

  return { newId, roundPoint, groundDistance, smallButton, field, textInput, tickBox, onTab, behind, confirmPublish };
})();
