// The site's colours, as each visitor likes them. A palette button in the header's corner
// (put there by dm-login.js) opens a window with ready-made palettes (styles.js) and, under
// them, the chosen one's seven colours to change. The whole site follows as they're changed.
//
// Loaded in the <head> of every page, so a page is in the visitor's colours before anything is
// drawn: it sets the seven colours of style.css's :root (--header, --tile...), and everything
// else there is made from those. The choice is kept in this browser only ("site-palette":
// { use: "<palette>", mine: { "<palette>": { tile: "#rrggbb", ... } }, saved: { "my-1": { name,
// tile, ... } } }), so changes to one palette are still there after trying another. The save
// button keeps the colours as a palette of the visitor's own, beside the ready-made ones;
// changing its colours later changes it.
//
// The logged-in DM can also publish the changes made to a ready-made palette, for everyone
// (netlify/functions/styles.mjs), add a new one for everyone (Save As), and bring back the colours it had before (styles-history.json).
//
//   SitePalette.button()   the header's button (made once)
// The window needs makeEl, icon and hoverLabel (regions.js) and colour-picker.js, which is
// fetched when it's first opened on a page that doesn't have it already.

window.SitePalette = (() => {
  const PALETTES = structuredClone(window.SITE_STYLES)   // the ready-made ones (styles.js)
    || { sea: { name: 'Original (Coastal Sea)', tile: '#162d35', background: '#4c7176', text: '#ffffff', gold: '#b67c00', edge: '#3a5d65', field: '#233d47' } };
  const COLOURS = [   // the seven, as the window names them
    ['header', 'Header'],   // or 'match': the same as the tiles (the tickbox beside Tiles)
    ['tile', 'Tiles'],
    ['background', 'Background'],
    ['text', 'Text'],
    ['gold', 'Underlines & Dividers'],
    ['edge', 'Header Divider & Outlines'],
    ['field', 'Text Background'],
  ];
  const KEY = 'site-palette';
  const root = document.documentElement;
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  // A palette's colours, tidied, or null if any is missing. (Palettes from before the header had a
  // colour of its own have none: it matches.)
  function clean(p) {
    const out = {};
    for (const [c] of COLOURS) {
      const v = c === 'header' && p?.header == null ? 'match' : p?.[c];
      if (!isHex(v) && !(c === 'header' && v === 'match')) return null;
      out[c] = v.toLowerCase();
    }
    return out;
  }
  const seen = (p) => ({ ...p, header: p.header === 'match' ? p.tile : p.header });   // as they show
  for (const p of Object.values(PALETTES)) p.header = p.header || 'match';
  const PUBLISHED = 'site-styles-published';   // what this DM published, until the live site has it
  const PUBLISH_URL = '/.netlify/functions/styles';
  const base = new URL('.', document.currentScript.src);

  // A style just published takes a minute or two to reach the live site: until then (or for ten
  // minutes at most) the DM's own browser shows it as published
  const same = (a, b) => COLOURS.every(([c]) => a[c] === b[c]);
  const LIVE = structuredClone(PALETTES);
  const ADDED = /^site-\d+$/;   // the styles a DM has added ("Save As")
  const MOST = 12, NAME = 24;    // palettes of their own, and letters in a name
  let waiting = {};              // { "<style>": { at, name, colours, versions } or { at, removed: true } }
  function catchUp() {
    waiting = {};
    for (const key of Object.keys(PALETTES)) delete PALETTES[key];
    Object.assign(PALETTES, structuredClone(LIVE));
    try {
      for (const [key, p] of Object.entries(JSON.parse(localStorage.getItem(PUBLISHED)) || {})) {
        const live = Object.hasOwn(LIVE, key) ? LIVE[key] : null;
        if (!p || !(Date.now() - p.at < 600_000) || !(live || ADDED.test(key))) continue;
        if (p.removed) {
          if (!live) continue;
          delete PALETTES[key];
        } else {
          const colours = clean(p.colours);
          if (!colours || (live ? same(colours, live) : typeof p.name !== 'string')) continue;
          PALETTES[key] = { name: live ? live.name : p.name.slice(0, NAME), ...colours };
        }
        waiting[key] = p;
      }
      holdOn();
    } catch { /* it shows once it's live */ }
  }
  function holdOn() {
    try {
      if (Object.keys(waiting).length) localStorage.setItem(PUBLISHED, JSON.stringify(waiting)); else localStorage.removeItem(PUBLISHED);
    } catch { /* it shows once it's live */ }
  }

  // ---------- What the visitor chose ----------

  let use = 'sea', mine = {}, saved = {};
  function recall() {
    use = 'sea';
    mine = {};
    saved = {};
    try {
      const kept = JSON.parse(localStorage.getItem(KEY)) || {};
      for (const [key, p] of Object.entries(kept.saved || {}).slice(0, MOST)) {
        if (!/^my-\d+$/.test(key) || !p || typeof p.name !== 'string' || !clean(p)) continue;
        saved[key] = { name: p.name.slice(0, NAME), ...clean(p) };
      }
      if (Object.hasOwn({ ...PALETTES, ...saved }, kept.use)) use = kept.use;
      for (const key of Object.keys(PALETTES)) {
        for (const [c] of COLOURS) {
          const hex = kept.mine?.[key]?.[c];
          if (isHex(hex) || (c === 'header' && hex === 'match')) (mine[key] = mine[key] || {})[c] = hex.toLowerCase();
        }
      }
    } catch { /* nothing remembered */ }
  }
  function remember() {
    try {
      if (use === 'sea' && !Object.keys(mine).length && !Object.keys(saved).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ use, mine, saved }));
    } catch { /* this page only */ }
  }
  const coloursOf = (key) => saved[key] || { ...PALETTES[key], ...mine[key] };

  // How light a colour looks, 0 to 1, and how well two can be told apart, 1 to 21 (WCAG)
  function light(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  function apply() {
    const now = seen(coloursOf(use));
    for (const [c] of COLOURS) root.style.setProperty(`--${c}`, now[c]);
    root.toggleAttribute('data-palette', use !== 'sea');   // (style.css: the few colours outside the seven)
    root.toggleAttribute('data-light-tiles', light(now.tile) > 0.3);
  }
  catchUp();
  recall();
  apply();

  // ---------- The button and its window ----------

  let control = null, button = null, panel = null;
  const cards = new Map(), swatches = new Map();
  let publish, past, saveAs, pastList, said;   // the DM's
  let grid, reset, keep, naming, nameBox, match, warning;

  function needPicker() {
    if (typeof ColourPicker !== 'undefined') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('colour-picker.js', base).href;
      s.onload = resolve;
      s.onerror = reject;
      document.head.append(s);
    });
  }

  // A tiny page in a palette's colours: [colour, left, top, width, height] in %, bottom ones first
  const MINI = [['header', 0, 0, 100, 26], ['edge', 0, 26, 100, 3], ['text', 38, 8, 24, 7], ['gold', 38, 18, 24, 4],
    ['tile', 8, 40, 38, 48], ['text', 13, 48, 20, 6], ['gold', 13, 58, 28, 3], ['field', 13, 67, 28, 13],
    ['tile', 54, 40, 38, 48], ['text', 59, 48, 20, 6], ['gold', 59, 58, 28, 3], ['field', 59, 67, 28, 13]];
  function drawMini(el, colours) {
    el.style.background = colours.background;
    el.replaceChildren(...MINI.map(([c, x, y, w, h]) => {
      const i = document.createElement('i');
      i.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%;background:${colours[c]}`;
      return i;
    }));
  }

  // The window shows what's chosen now
  function show() {
    if (!panel) return;
    const now = seen(coloursOf(use));
    const all = { ...PALETTES, ...saved };
    for (const [key, c] of cards) if (!all[key]) { c.box.remove(); cards.delete(key); }
    for (const key of Object.keys(all)) if (!cards.has(key)) addCard(key);
    cards.forEach(({ label }, key) => { label.textContent = all[key].name; });
    cards.forEach(({ card, mini }, key) => {
      drawMini(mini, seen(coloursOf(key)));
      card.classList.toggle('selected', key === use);
      card.setAttribute('aria-pressed', String(key === use));
    });
    swatches.forEach((b, c) => { b.style.background = now[c]; });
    match.checked = coloursOf(use).header === 'match';
    swatches.get('tile').disabled = match.checked;
    reset.hidden = !mine[use];
    showDm();
    keep.disabled = Object.keys(saved).length >= MOST;
    warning.hidden = Math.min(...['header', 'tile', 'background', 'field'].map((c) => contrast(now.text, now[c]))) >= 3;
  }
  // Change some of the chosen palette's colours: { tile: '#rrggbb', ... }
  function change(to) {
    if (saved[use]) Object.assign(saved[use], to);
    else {
      const own = { ...mine[use], ...to };
      for (const c of Object.keys(own)) if (own[c] === PALETTES[use][c]) delete own[c];
      if (Object.keys(own).length) mine[use] = own; else delete mine[use];
    }
    apply();
    show();
  }
  // While they match, the header's colour is the tiles' too
  function set(c, hex) {
    change({ [c === 'header' && coloursOf(use).header === 'match' ? 'tile' : c]: hex.toLowerCase() });
  }
  // The tickbox. Ticked: the tiles take the header's colour. Unticked: each has its own, and the
  // tiles get back the one they had before it was ticked, if they had one.
  const ownTiles = new Map();
  function setMatch(on) {
    const now = seen(coloursOf(use));
    if (on) ownTiles.set(use, now.tile);
    change(on ? { header: 'match', tile: now.header } : { header: now.header, tile: ownTiles.get(use) || now.tile });
    remember();
  }

  function pick(key) { if (key !== use) { say(''); showPast(false); } use = key; apply(); show(); remember(); }

  function addCard(key) {
    const box = makeEl('div', 'palette-card'), card = makeEl('button', 'palette-choice');
    card.type = 'button';
    const mini = makeEl('span', 'palette-mini'), label = makeEl('span', 'palette-name');
    card.append(mini, label);
    card.addEventListener('click', () => pick(key));
    box.append(card);
    let x = null;
    if (saved[key] || ADDED.test(key)) {   // (a DM's added style: only the DM sees its ✕, showDm)
      x = makeEl('button', 'palette-delete', '✕');
      x.type = 'button';
      x.title = 'Delete';
      x.setAttribute('aria-label', `Delete ${(saved[key] || PALETTES[key]).name}`);
      x.addEventListener('click', () => {
        if (!saved[key]) { removeStyle(key); return; }
        if (!confirm(`Delete your palette "${saved[key].name}"?`)) return;
        delete saved[key];
        pick(use === key ? 'sea' : use);
      });
      box.append(x);
    }
    cards.set(key, { box, card, mini, label, x });
    grid.append(box);
  }

  // Save the colours as they are now as a palette of their own. The ready-made one they were
  // made from goes back to its own colours.
  let namingFor = false;   // 'own', or 'site' for the DM's Save As
  function nameIt(what) {
    namingFor = what;
    naming.hidden = !what;
    keep.setAttribute('aria-expanded', String(what === 'own'));
    saveAs.button.setAttribute('aria-expanded', String(what === 'site'));
    nameBox.placeholder = what === 'site' ? 'Name the new style' : 'Name your palette';
    nameBox.setAttribute('aria-label', nameBox.placeholder);
    nameBox.required = what === 'site';
    if (what) { nameBox.value = ''; nameBox.focus(); }
  }
  function save() {
    if (Object.keys(saved).length >= MOST) return;
    const n = 1 + Math.max(0, ...Object.keys(saved).map((k) => Number(k.slice(3))));
    const colours = coloursOf(use), key = `my-${n}`;
    saved[key] = { name: nameBox.value.trim().slice(0, NAME) || `My palette ${n}` };
    for (const [c] of COLOURS) saved[key][c] = colours[c];
    delete mine[use];
    ownTiles.delete(use);
    nameIt(false);
    pick(key);
    cards.get(key).box.scrollIntoView({ block: 'nearest' });
  }

  // ---------- The DM: publishing a ready-made style, and its earlier colours ----------

  const isDm = () => !!window.DMAuth && DMAuth.loggedIn();
  let busy = false;

  function say(text, bad) {
    said.textContent = text;
    said.hidden = !text;
    said.classList.toggle('is-error', !!bad);
  }
  function showDm() {
    const dm = isDm() && !saved[use];
    saveAs.box.hidden = !isDm();
    saveAs.button.disabled = busy;
    cards.forEach(({ x }, key) => { if (x && ADDED.test(key)) x.hidden = !isDm(); });
    if (namingFor === 'site' && !isDm()) nameIt(false);
    publish.box.hidden = past.box.hidden = !dm;
    publish.button.disabled = busy || !mine[use];
    past.button.disabled = busy;
    if (!dm) { showPast(false); return; }
    for (const row of pastList.querySelectorAll('.palette-version')) row.classList.toggle('selected', same(row.colours, coloursOf(use)));
  }

  // Something sent to the site: said as it goes, with the buttons off meanwhile
  async function send(body, done) {
    busy = true;
    showDm();
    say('Publishing…');
    try {
      done(await DMAuth.post(PUBLISH_URL, body));
      holdOn();
      remember();
    } catch (err) {
      say(err?.message || '', true);   // (nothing is said if the login was closed)
    }
    busy = false;
    apply();
    show();
  }

  // Save As: the colours as they are now become a new style, for everyone
  function addStyle(name) {
    const from = use, now = coloursOf(from);
    return send({ action: 'create', name, colours: Object.fromEntries(COLOURS.map(([c]) => [c, now[c]])) }, (done) => {
      PALETTES[done.key] = { name: done.name, ...done.colours };
      waiting[done.key] = { at: Date.now(), name: done.name, colours: done.colours, versions: [] };
      ownTiles.delete(from);
      delete mine[from];   // the style it was made from goes back to its own colours
      nameIt(false);
      pick(done.key);
      say(`Published. Everyone gets ${done.name} in a minute or two.`);
      cards.get(done.key).box.scrollIntoView({ block: 'nearest' });
    });
  }
  function removeStyle(key) {
    const { name } = PALETTES[key];
    if (busy || !confirm(`Remove the style "${name}" for everyone?`)) return;
    send({ action: 'remove', key }, () => {
      delete PALETTES[key];
      delete mine[key];
      waiting[key] = { at: Date.now(), removed: true };
      pick(use === key ? 'sea' : use);
      say(`${name} is removed. It's gone for everyone in a minute or two.`);
    });
  }

  async function publishIt() {
    const key = use, colours = coloursOf(key), name = PALETTES[key].name;
    if (busy || !mine[key]) return;
    if (!confirm(`Publish these colours as "${name}" for everyone?${warning.hidden ? '' : ' Some text may be hard to read in them.'}\n\nThe ones it has now are kept, so you can bring them back.`)) return;
    await send({ key, colours: Object.fromEntries(COLOURS.map(([c]) => [c, colours[c]])) }, (done) => {
      for (const [c] of COLOURS) PALETTES[key][c] = done.colours[c];
      if (mine[key] && same(coloursOf(key), PALETTES[key])) delete mine[key];
      waiting[key] = { at: Date.now(), name, colours: done.colours, versions: done.versions };
      say(`Published. Everyone gets the new ${name} in a minute or two.`);
      if (use === key && !pastList.hidden) showPast(true);
    });
  }

  // The colours it had before, newest first. Choosing one only tries it on; publishing brings it back.
  async function showPast(on) {
    past.button.setAttribute('aria-expanded', String(on));
    pastList.hidden = !on;
    if (!on) return;
    const key = use;
    pastList.replaceChildren(makeEl('div', 'palette-past-note', 'Loading…'));
    let list = waiting[key]?.versions;
    if (!list) {
      try {
        const res = await fetch(new URL('styles-history.json', base), { cache: 'no-cache' });
        if (!res.ok && res.status !== 404) throw new Error();
        list = res.ok ? (await res.json())[key] || [] : [];
      } catch {
        if (key === use) pastList.replaceChildren(makeEl('div', 'palette-past-note', "The earlier versions couldn't be loaded."));
        return;
      }
    }
    if (key !== use || pastList.hidden) return;
    const row = (title, colours) => {
      const b = makeEl('button', 'palette-version');
      b.type = 'button';
      b.colours = colours;
      const dots = makeEl('span', 'palette-dots');
      for (const [c] of COLOURS) { const i = makeEl('i'); i.style.background = seen(colours)[c]; dots.append(i); }
      b.append(dots, makeEl('span', null, title));
      b.addEventListener('click', () => {
        delete mine[key];
        ownTiles.delete(key);
        const own = Object.fromEntries(COLOURS.filter(([c]) => colours[c] !== PALETTES[key][c]).map(([c]) => [c, colours[c]]));
        if (Object.keys(own).length) mine[key] = own;
        say(mine[key] ? 'Only you see this. Publish to bring it back for everyone.' : '');
        pick(key);
      });
      return b;
    };
    const day = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const good = list.filter((v) => v && clean(v.colours)).map((v) => ({ until: v.until, colours: clean(v.colours) }));
    pastList.replaceChildren(row('Now', { ...PALETTES[key] }),
      ...good.map((v, i) => row(`${i ? 'Until' : 'First version, until'} ${day(v.until)}`, v.colours)).reverse(),
      ...(good.length ? [] : [makeEl('div', 'palette-past-note', 'No earlier versions yet.')]));
    showDm();
  }

  // An icon button whose name slides out beside it
  function tool(name, label, onClick) {
    const b = makeEl('button', 'palette-keep'), box = makeEl('span', 'palette-control');
    b.type = 'button';
    b.append(icon(name));
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    box.append(b);
    hoverLabel(b, label, 'left', box);
    return { box, button: b };
  }

  function make() {
    panel = makeEl('div', 'palette-panel');
    panel.id = 'palettePanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Styles & Colours');
    const close = makeEl('button', 'faction-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => { open(false); button.focus({ preventScroll: true }); });

    grid = makeEl('div', 'palette-grid');

    const own = makeEl('div', 'palette-own');
    reset = makeEl('button', 'palette-reset', '↺');
    reset.type = 'button';
    reset.title = "This palette's own colours";
    reset.setAttribute('aria-label', reset.title);
    reset.addEventListener('click', () => { ColourPicker.close(); delete mine[use]; ownTiles.delete(use); apply(); show(); remember(); });
    const keeper = tool('save', 'Save as my own', () => nameIt(namingFor === 'own' ? false : 'own'));
    keep = keeper.button;
    keep.setAttribute('aria-expanded', 'false');
    past = tool('clock', 'Earlier versions', () => showPast(pastList.hidden));
    past.button.setAttribute('aria-expanded', 'false');
    publish = tool('upload', 'Publish for everyone', publishIt);
    saveAs = tool('saveAs', 'Save As, for everyone', () => nameIt(namingFor === 'site' ? false : 'site'));
    saveAs.button.setAttribute('aria-expanded', 'false');
    pastList = makeEl('div', 'palette-past');
    pastList.hidden = true;
    said = makeEl('p', 'palette-said');
    said.hidden = true;
    said.setAttribute('role', 'status');
    const tools = makeEl('span', 'palette-tools');
    tools.append(reset, keeper.box, past.box, publish.box, saveAs.box);
    own.append(makeEl('span', null, 'Make it yours'), tools);

    naming = makeEl('form', 'palette-naming');
    naming.hidden = true;
    nameBox = makeEl('input');
    nameBox.type = 'text';
    nameBox.maxLength = NAME;
    nameBox.autocomplete = 'off';
    const ok = makeEl('button', 'btn btn-primary btn-small', '✓');
    ok.type = 'submit';
    ok.setAttribute('aria-label', 'Save');
    naming.append(nameBox, ok);
    naming.addEventListener('submit', (e) => { e.preventDefault(); if (namingFor !== 'site') save(); else if (!busy && nameBox.value.trim()) addStyle(nameBox.value); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); const b = namingFor === 'site' ? saveAs.button : keep; nameIt(false); b.focus(); } });

    const rows = COLOURS.map(([c, name]) => {
      const row = makeEl('div', 'palette-row');
      const b = ColourPicker.swatch('', name, { get: () => coloursOf(use)[c], onInput: (hex) => set(c, hex), onChange: (hex) => { set(c, hex); remember(); } });
      swatches.set(c, b);
      row.append(b, makeEl('span', null, name));
      if (c === 'tile') {
        const label = makeEl('label', 'palette-match');
        match = makeEl('input');
        match.type = 'checkbox';
        match.addEventListener('change', () => { ColourPicker.close(); setMatch(match.checked); });
        label.append(match, makeEl('span', null, 'Match Header'));
        row.append(label);
      }
      return row;
    });
    warning = makeEl('p', 'palette-warning', 'Some text may be hard to read in these colours.');
    warning.hidden = true;
    panel.append(close, makeEl('div', 'faction-panel-title', 'Styles & Colours'), grid, own, naming, said, pastList, ...rows, warning);
    document.body.append(panel);
  }

  // ✕, Escape, the button or a click anywhere else closes it (the colour picker and any dialog are part of it)
  async function open(on) {
    if (on && !panel) {
      try { await needPicker(); } catch { return; }
      if (!panel) make();
    }
    if (!panel || on === !panel.hidden) return;
    if (on) { nameIt(false); showPast(false); say(''); } else ColourPicker.close();   // (as it was left, until it's open again: it slides shut)
    panel.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    if (on) show();
  }

  function theButton() {
    if (control) return control;
    control = makeEl('span', 'palette-control');
    button = makeEl('button', 'palette-btn');
    button.type = 'button';
    button.append(icon('palette'));
    button.setAttribute('aria-label', 'Styles & Colours');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'palettePanel');
    button.addEventListener('click', () => open(!panel || panel.hidden));
    control.append(button);
    hoverLabel(button, 'Styles & Colours', 'left', control);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
    document.addEventListener('pointerdown', (e) => {
      if (panel && !panel.hidden && !e.target.closest?.('.palette-panel, .palette-btn, .colour-picker, dialog')) open(false);
    }, true);
    window.DMAuth?.onChange(() => show());
    return control;
  }

  // Changed in another tab, or on another page before coming Back to this one
  const again = () => { recall(); apply(); show(); };
  window.addEventListener('storage', (e) => { if (e.key === PUBLISHED) catchUp(); if (e.key === null || e.key === KEY || e.key === PUBLISHED) again(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });

  return { button: theButton };
})();
