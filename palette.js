// The site's colours, as each visitor likes them. A palette button in the header's corner
// (put there by dm-login.js) opens a window with ready-made palettes (PALETTES) and, under
// them, the chosen one's six colours to change. The whole site follows as they're changed.
//
// Loaded in the <head> of every page, so a page is in the visitor's colours before anything is
// drawn: it sets the six colours of style.css's :root (--tile, --background...), and everything
// else there is made from those. The choice is kept in this browser only ("site-palette":
// { use: "<palette>", mine: { "<palette>": { tile: "#rrggbb", ... } }, saved: { "my-1": { name,
// tile, ... } } }), so changes to one palette are still there after trying another. The save
// button keeps the colours as a palette of the visitor's own, beside the ready-made ones;
// changing its colours later changes it.
//
//   SitePalette.button()   the header's button (made once)
// The window needs makeEl, icon and hoverLabel (regions.js) and colour-picker.js, which is
// fetched when it's first opened on a page that doesn't have it already.

window.SitePalette = (() => {
  const PALETTES = {
    sea:   { name: 'Original (Coastal Sea)', tile: '#162d35', background: '#4c7176', text: '#ffffff', gold: '#b67c00', edge: '#3a5d65', field: '#233d47' },   // as in style.css
    earth: { name: 'Earthy-Green', tile: '#2f2418', background: '#56704a', text: '#fbf6ea', gold: '#5fa3c7', edge: '#66533a', field: '#433523' },
    fire:  { name: 'Rock and Fire', tile: '#2b1a15', background: '#7a4c3d', text: '#fff5ee', gold: '#e2502c', edge: '#5a3e31', field: '#40261e' },
    sky:   { name: 'Air and Skies', tile: '#e8edf1', background: '#a9cbe2', text: '#1c2f3e', gold: '#2f7fb8', edge: '#94adbe', field: '#d6e0e8' },
    night: { name: 'Night Mode', tile: '#10141a', background: '#1f2732', text: '#d9e0e8', gold: '#7c90d6', edge: '#394555', field: '#1b222c' },
    street: { name: 'City Street Grey', tile: '#2a2c2f', background: '#686c70', text: '#ffffff', gold: '#e2b13a', edge: '#53575c', field: '#3a3d41' },
  };
  const COLOURS = [   // the six, as the window names them
    ['tile', 'Header & Tiles'],
    ['background', 'Background'],
    ['text', 'Text'],
    ['gold', 'Underlines & Dividers'],
    ['edge', 'Header Divider & Outlines'],
    ['field', 'Text Background'],
  ];
  const KEY = 'site-palette';
  const root = document.documentElement;
  const base = new URL('.', document.currentScript.src);

  // ---------- What the visitor chose ----------

  const MOST = 12, NAME = 24;   // palettes of their own, and letters in a name
  let use = 'sea', mine = {}, saved = {};
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  function recall() {
    use = 'sea';
    mine = {};
    saved = {};
    try {
      const kept = JSON.parse(localStorage.getItem(KEY)) || {};
      for (const [key, p] of Object.entries(kept.saved || {}).slice(0, MOST)) {
        if (!/^my-\d+$/.test(key) || !p || typeof p.name !== 'string' || !COLOURS.every(([c]) => isHex(p[c]))) continue;
        saved[key] = { name: p.name.slice(0, NAME) };
        for (const [c] of COLOURS) saved[key][c] = p[c].toLowerCase();
      }
      if (Object.hasOwn({ ...PALETTES, ...saved }, kept.use)) use = kept.use;
      for (const key of Object.keys(PALETTES)) {
        for (const [c] of COLOURS) {
          const hex = kept.mine?.[key]?.[c];
          if (isHex(hex)) (mine[key] = mine[key] || {})[c] = hex.toLowerCase();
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
    const now = coloursOf(use);
    for (const [c] of COLOURS) {
      if (now[c] === PALETTES.sea[c]) root.style.removeProperty(`--${c}`);   // style.css has it
      else root.style.setProperty(`--${c}`, now[c]);
    }
    root.toggleAttribute('data-palette', use !== 'sea');   // (style.css: the few colours outside the six)
    root.toggleAttribute('data-light-tiles', light(now.tile) > 0.3);
  }
  recall();
  apply();

  // ---------- The button and its window ----------

  let control = null, button = null, panel = null;
  const cards = new Map(), swatches = new Map();
  let grid, reset, keep, naming, nameBox, warning;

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
  const MINI = [['tile', 0, 0, 100, 26], ['edge', 0, 26, 100, 3], ['text', 38, 8, 24, 7], ['gold', 38, 18, 24, 4],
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
    const now = coloursOf(use);
    const all = { ...PALETTES, ...saved };
    for (const [key, c] of cards) if (!all[key]) { c.box.remove(); cards.delete(key); }
    for (const key of Object.keys(all)) if (!cards.has(key)) addCard(key);
    cards.forEach(({ label }, key) => { label.textContent = all[key].name; });
    cards.forEach(({ card, mini }, key) => {
      drawMini(mini, coloursOf(key));
      card.classList.toggle('selected', key === use);
      card.setAttribute('aria-pressed', String(key === use));
    });
    swatches.forEach((b, c) => { b.style.background = now[c]; });
    reset.hidden = !mine[use];
    keep.disabled = Object.keys(saved).length >= MOST;
    warning.hidden = Math.min(...['tile', 'background', 'field'].map((c) => contrast(now.text, now[c]))) >= 3;
  }
  function set(c, hex) {   // one of the chosen palette's colours
    if (saved[use]) { saved[use][c] = hex.toLowerCase(); apply(); show(); return; }
    const own = { ...mine[use], [c]: hex.toLowerCase() };
    if (own[c] === PALETTES[use][c]) delete own[c];
    if (Object.keys(own).length) mine[use] = own; else delete mine[use];
    apply();
    show();
  }

  function pick(key) { use = key; apply(); show(); remember(); }

  function addCard(key) {
    const box = makeEl('div', 'palette-card'), card = makeEl('button', 'palette-choice');
    card.type = 'button';
    const mini = makeEl('span', 'palette-mini'), label = makeEl('span', 'palette-name');
    card.append(mini, label);
    card.addEventListener('click', () => pick(key));
    box.append(card);
    if (saved[key]) {
      const x = makeEl('button', 'palette-delete', '✕');
      x.type = 'button';
      x.title = 'Delete';
      x.setAttribute('aria-label', `Delete ${saved[key].name}`);
      x.addEventListener('click', () => {
        if (!confirm(`Delete your palette "${saved[key].name}"?`)) return;
        delete saved[key];
        pick(use === key ? 'sea' : use);
      });
      box.append(x);
    }
    cards.set(key, { box, card, mini, label });
    grid.append(box);
  }

  // Save the colours as they are now as a palette of their own. The ready-made one they were
  // made from goes back to its own colours.
  function nameIt(on) {
    naming.hidden = !on;
    keep.setAttribute('aria-expanded', String(on));
    if (on) { nameBox.value = ''; nameBox.focus(); }
  }
  function save() {
    if (Object.keys(saved).length >= MOST) return;
    const n = 1 + Math.max(0, ...Object.keys(saved).map((k) => Number(k.slice(3))));
    const colours = coloursOf(use), key = `my-${n}`;
    saved[key] = { name: nameBox.value.trim().slice(0, NAME) || `My palette ${n}` };
    for (const [c] of COLOURS) saved[key][c] = colours[c];
    delete mine[use];
    nameIt(false);
    pick(key);
    cards.get(key).box.scrollIntoView({ block: 'nearest' });
  }

  function make() {
    panel = makeEl('div', 'palette-panel');
    panel.id = 'palettePanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Colours');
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
    reset.addEventListener('click', () => { ColourPicker.close(); delete mine[use]; apply(); show(); remember(); });
    keep = makeEl('button', 'palette-keep');
    keep.type = 'button';
    keep.append(icon('save'));
    keep.setAttribute('aria-label', 'Save as my own');
    keep.setAttribute('aria-expanded', 'false');
    keep.addEventListener('click', () => nameIt(naming.hidden));
    const keepBox = makeEl('span', 'palette-control');
    keepBox.append(keep);
    hoverLabel(keep, 'Save as my own', 'left', keepBox);
    const tools = makeEl('span', 'palette-tools');
    tools.append(reset, keepBox);
    own.append(makeEl('span', null, 'Make it yours'), tools);

    naming = makeEl('form', 'palette-naming');
    naming.hidden = true;
    nameBox = makeEl('input');
    nameBox.type = 'text';
    nameBox.maxLength = NAME;
    nameBox.placeholder = 'Name your palette';
    nameBox.autocomplete = 'off';
    nameBox.setAttribute('aria-label', 'Name your palette');
    const ok = makeEl('button', 'btn btn-primary btn-small', '✓');
    ok.type = 'submit';
    ok.setAttribute('aria-label', 'Save');
    naming.append(nameBox, ok);
    naming.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); nameIt(false); keep.focus(); } });

    const rows = COLOURS.map(([c, name]) => {
      const row = makeEl('div', 'palette-row');
      const b = ColourPicker.swatch('', name, { get: () => coloursOf(use)[c], onInput: (hex) => set(c, hex), onChange: (hex) => { set(c, hex); remember(); } });
      swatches.set(c, b);
      row.append(b, makeEl('span', null, name));
      return row;
    });
    warning = makeEl('p', 'palette-warning', 'Some text may be hard to read in these colours.');
    warning.hidden = true;
    panel.append(close, makeEl('div', 'faction-panel-title', 'Colours'), grid, own, naming, ...rows, warning);
    document.body.append(panel);
  }

  // It stays open while the visitor looks round the page; ✕, Escape or the button closes it
  async function open(on) {
    if (on && !panel) {
      try { await needPicker(); } catch { return; }
      if (!panel) make();
    }
    if (!panel || on === !panel.hidden) return;
    if (!on) { ColourPicker.close(); nameIt(false); }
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
    button.setAttribute('aria-label', 'Colours');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'palettePanel');
    button.addEventListener('click', () => open(!panel || panel.hidden));
    control.append(button);
    hoverLabel(button, 'Colours', 'left', control);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
    return control;
  }

  // Changed in another tab, or on another page before coming Back to this one
  const again = () => { recall(); apply(); show(); };
  window.addEventListener('storage', (e) => { if (e.key === null || e.key === KEY) again(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });

  return { button: theButton };
})();
