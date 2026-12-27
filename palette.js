// The site's colours, as each visitor likes them. A palette button in the header's corner
// (put there by dm-login.js) opens a window with ready-made palettes (PALETTES) and, under
// them, the chosen one's six colours to change. The whole site follows as they're changed.
//
// Loaded in the <head> of every page, so a page is in the visitor's colours before anything is
// drawn: it sets the six colours of style.css's :root (--tile, --background...), and everything
// else there is made from those. The choice is kept in this browser only ("site-palette":
// { use: "<palette>", mine: { "<palette>": { tile: "#rrggbb", ... } } }), so changes to one
// palette are still there after trying another.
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

  let use = 'sea', mine = {};
  function recall() {
    use = 'sea';
    mine = {};
    try {
      const kept = JSON.parse(localStorage.getItem(KEY)) || {};
      if (Object.hasOwn(PALETTES, kept.use)) use = kept.use;
      for (const key of Object.keys(PALETTES)) {
        for (const [c] of COLOURS) {
          const hex = kept.mine?.[key]?.[c];
          if (/^#[0-9a-f]{6}$/i.test(hex || '')) (mine[key] = mine[key] || {})[c] = hex.toLowerCase();
        }
      }
    } catch { /* nothing remembered */ }
  }
  function remember() {
    try {
      if (use === 'sea' && !Object.keys(mine).length) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ use, mine }));
    } catch { /* this page only */ }
  }
  const coloursOf = (key) => ({ ...PALETTES[key], ...mine[key] });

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
  let reset, warning;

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
    cards.forEach(({ card, mini }, key) => {
      drawMini(mini, coloursOf(key));
      card.classList.toggle('selected', key === use);
      card.setAttribute('aria-pressed', String(key === use));
    });
    swatches.forEach((b, c) => { b.style.background = now[c]; });
    reset.hidden = !mine[use];
    warning.hidden = Math.min(...['tile', 'background', 'field'].map((c) => contrast(now.text, now[c]))) >= 3;
  }
  function set(c, hex) {   // one of the chosen palette's colours
    const own = { ...mine[use], [c]: hex.toLowerCase() };
    if (own[c] === PALETTES[use][c]) delete own[c];
    if (Object.keys(own).length) mine[use] = own; else delete mine[use];
    apply();
    show();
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

    const grid = makeEl('div', 'palette-grid');
    for (const [key, p] of Object.entries(PALETTES)) {
      const card = makeEl('button', 'palette-choice');
      card.type = 'button';
      const mini = makeEl('span', 'palette-mini');
      card.append(mini, makeEl('span', null, p.name));
      card.addEventListener('click', () => { use = key; apply(); show(); remember(); });
      cards.set(key, { card, mini });
      grid.append(card);
    }

    const own = makeEl('div', 'palette-own');
    reset = makeEl('button', 'palette-reset', '↺');
    reset.type = 'button';
    reset.title = "This palette's own colours";
    reset.setAttribute('aria-label', reset.title);
    reset.addEventListener('click', () => { ColourPicker.close(); delete mine[use]; apply(); show(); remember(); });
    own.append(makeEl('span', null, 'Make it yours'), reset);

    const rows = COLOURS.map(([c, name]) => {
      const row = makeEl('div', 'palette-row');
      const b = ColourPicker.swatch('', name, { get: () => coloursOf(use)[c], onInput: (hex) => set(c, hex), onChange: (hex) => { set(c, hex); remember(); } });
      swatches.set(c, b);
      row.append(b, makeEl('span', null, name));
      return row;
    });
    warning = makeEl('p', 'palette-warning', 'Some text may be hard to read in these colours.');
    warning.hidden = true;
    panel.append(close, makeEl('div', 'faction-panel-title', 'Colours'), grid, own, ...rows, warning);
    document.body.append(panel);
  }

  // It stays open while the visitor looks round the page; ✕, Escape or the button closes it
  async function open(on) {
    if (on && !panel) {
      try { await needPicker(); } catch { return; }
      if (!panel) make();
    }
    if (!panel || on === !panel.hidden) return;
    if (!on) ColourPicker.close();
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
