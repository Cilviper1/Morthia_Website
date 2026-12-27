// The site's colours, as each visitor likes them. A palette button in the header's corner
// (put there by dm-login.js) opens a window with ready-made palettes (styles.js) and, under
// them, the chosen one's eight colours to change. The whole site follows as they're changed.
//
// Loaded in the <head> of every page, so a page is in the visitor's colours before anything is
// drawn: it sets the eight colours of style.css's :root (--header, --tile...), and everything
// else there is made from those. The choice is kept in this browser only ("site-palette":
// { use?: "<palette>", mine: { "<palette>": { tile: "#rrggbb", ... } }, saved: { "my-1": { name,
// tile, ... } } }), so changes to one palette are still there after trying another. The save
// button keeps the colours as a palette of the visitor's own, beside the ready-made ones;
// changing its colours later changes it.
//
// The logged-in DM can also publish the changes made to a ready-made palette, for everyone
// (netlify/functions/styles.mjs), add a new one for everyone (Save As), rename them, put them in
// another order (dragging a card by its handle), choose the one visitors see until they pick
// (its star), and bring back the colours it had before (styles-history.json).
//
//   SitePalette.button()   the header's button (made once)
// The window needs makeEl, icon and hoverLabel (regions.js) and colour-picker.js, which is
// fetched when it's first opened on a page that doesn't have it already.

window.SitePalette = (() => {
  const PALETTES = structuredClone(window.SITE_STYLES)   // the ready-made ones (styles.js)
    || { sea: { name: 'Original (Coastal Sea)', tile: '#162d35', background: '#4c7176', text: '#ffffff', gold: '#b67c00', edge: '#3a5d65', field: '#233d47' } };
  const COLOURS = [   // the eight, as the window names them
    ['header', 'Header'],
    ['headerText', 'Header Text'],
    ['tile', 'Tiles'],
    ['background', 'Background'],
    ['text', 'Text'],
    ['gold', 'Underlines & Dividers'],
    ['edge', 'Header Divider & Outlines'],
    ['field', 'Text Background'],
  ];
  const KEY = 'site-palette';
  // These can be 'match' instead of a colour: the same as another one (the tickboxes)
  const MATCHES = { header: 'tile', headerText: 'text' };
  const cssName = (c) => `--${c.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}`;   // headerText: --header-text
  const root = document.documentElement;
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  // A palette's colours, tidied, or null if any is missing. (Palettes from before the header and
  // its text had colours of their own have none: they match.)
  function clean(p) {
    const out = {};
    for (const [c] of COLOURS) {
      const v = MATCHES[c] && p?.[c] == null ? 'match' : p?.[c];
      if (!isHex(v) && !(MATCHES[c] && v === 'match')) return null;
      out[c] = v.toLowerCase();
    }
    return out;
  }
  function seen(p) {   // as they show
    const out = { ...p };
    for (const [c, other] of Object.entries(MATCHES)) if (p[c] === 'match') out[c] = p[other];
    return out;
  }
  for (const p of Object.values(PALETTES)) for (const c of Object.keys(MATCHES)) p[c] = p[c] || 'match';
  const PUBLISHED = 'site-styles-published';   // what this DM published, until the live site has it
  const PUBLISH_URL = '/.netlify/functions/styles';
  const base = new URL('.', document.currentScript.src);

  // A style just published takes a minute or two to reach the live site: until then (or for ten
  // minutes at most) the DM's own browser shows it as published
  const same = (a, b) => COLOURS.every(([c]) => a[c] === b[c]);
  const LIVE = structuredClone(PALETTES);
  const ADDED = /^site-\d+$/;   // the styles a DM has added ("Save As")
  const MOST = 12, NAME = 24;    // palettes of their own, and letters in a name
  let waiting = {};              // { "<style>": { at, name, colours, versions } or { at, removed: true }, _order: { at, order }, _default: { at, key }, _names: { "<style>": { at, name } } }
  const LIVE_DEFAULT = Object.hasOwn(LIVE, window.SITE_DEFAULT_STYLE ?? '') ? window.SITE_DEFAULT_STYLE : Object.keys(LIVE)[0];
  let siteDefault = LIVE_DEFAULT;   // the style visitors see until they choose one
  function sortStyles(order) {   // put PALETTES in this order; any not in it stay at the end
    const all = { ...PALETTES };
    for (const key of Object.keys(all)) delete PALETTES[key];
    for (const key of new Set([...order, ...Object.keys(all)])) if (Object.hasOwn(all, key)) PALETTES[key] = all[key];
  }
  function catchUp() {
    waiting = {};
    siteDefault = LIVE_DEFAULT;
    for (const key of Object.keys(PALETTES)) delete PALETTES[key];
    Object.assign(PALETTES, structuredClone(LIVE));
    try {
      const kept = JSON.parse(localStorage.getItem(PUBLISHED)) || {};
      for (const [key, p] of Object.entries(kept)) {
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
      for (const [key, n] of Object.entries(kept._names || {})) {
        if (!n || !(Date.now() - n.at < 600_000) || typeof n.name !== 'string' || !Object.hasOwn(PALETTES, key) || (Object.hasOwn(LIVE, key) && LIVE[key].name === n.name)) continue;
        PALETTES[key].name = n.name.slice(0, NAME);
        (waiting._names = waiting._names || {})[key] = n;
      }
      const o = kept._order;
      if (o && Date.now() - o.at < 600_000 && Array.isArray(o.order) && o.order.join() !== Object.keys(LIVE).join()) {
        sortStyles(o.order);
        waiting._order = o;
      }
      const d = kept._default;
      if (d && Date.now() - d.at < 600_000 && typeof d.key === 'string' && d.key !== LIVE_DEFAULT && Object.hasOwn(PALETTES, d.key)) {
        siteDefault = d.key;
        waiting._default = d;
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

  let use = siteDefault, mine = {}, saved = {};
  let chosen = false;   // did they pick it (or change its colours)? If not, they follow the site's default
  let draft = null;   // the DM's new order for the ready-made ones, until it's published: [key, ...]
  function recall() {
    use = siteDefault;
    chosen = false;
    mine = {};
    saved = {};
    draft = null;
    try {
      const kept = JSON.parse(localStorage.getItem(KEY)) || {};
      if (Array.isArray(kept.order)) draft = kept.order.filter((k) => Object.hasOwn(PALETTES, k));
      for (const [key, p] of Object.entries(kept.saved || {}).slice(0, MOST)) {
        if (!/^my-\d+$/.test(key) || !p || typeof p.name !== 'string' || !clean(p)) continue;
        saved[key] = { name: p.name.slice(0, NAME), ...clean(p) };
      }
      if (Object.hasOwn({ ...PALETTES, ...saved }, kept.use)) { use = kept.use; chosen = true; }
      for (const key of Object.keys(PALETTES)) {
        for (const [c] of COLOURS) {
          const hex = kept.mine?.[key]?.[c];
          if (isHex(hex) || (MATCHES[c] && hex === 'match')) (mine[key] = mine[key] || {})[c] = hex.toLowerCase();
        }
      }
    } catch { /* nothing remembered */ }
  }
  function remember() {
    try {
      if (!chosen && !Object.keys(mine).length && !Object.keys(saved).length && !draft) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ ...(chosen ? { use } : {}), mine, saved, ...(draft ? { order: draft } : {}) }));
    } catch { /* this page only */ }
  }
  const coloursOf = (key) => saved[key] || { ...PALETTES[key], ...mine[key] };

  // How light a colour looks, 0 to 1, and how well two can be told apart, 1 to 21 (WCAG)
  function light(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  const LIGHT = 0.3;   // tiles lighter than this get the darker signal colours (style.css data-light-tiles)
  function apply() {
    const now = seen(coloursOf(use));
    for (const [c] of COLOURS) root.style.setProperty(cssName(c), now[c]);
    root.toggleAttribute('data-palette', use !== 'sea');   // (style.css: the few colours outside the eight)
    root.toggleAttribute('data-light-tiles', light(now.tile) > LIGHT);
  }
  catchUp();
  recall();
  apply();

  // ---------- The button and its window ----------

  let control = null, button = null, panel = null;
  const cards = new Map(), swatches = new Map();
  let publish, past, saveAs, rename, pastList, said, orderBar, orderIt;   // the DM's
  let grid, reset, keep, naming, nameBox, warning, why, clashes;
  const ticks = new Map();   // the tickboxes: { tile (match the header), headerText (match the text) }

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
  const MINI = [['header', 0, 0, 100, 26], ['edge', 0, 26, 100, 3], ['headerText', 38, 8, 24, 7], ['gold', 38, 18, 24, 4],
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
    cards.forEach(({ label, x, grip }, key) => {
      const { name } = all[key];
      label.textContent = name;
      x?.setAttribute('aria-label', `Delete ${name}`);
      grip.setAttribute('aria-label', `Move ${name}: drag, or use the arrow keys`);
    });
    sortCards();
    cards.forEach(({ card, mini }, key) => {
      drawMini(mini, seen(coloursOf(key)));
      card.classList.toggle('selected', key === use);
      card.setAttribute('aria-pressed', String(key === use));
    });
    swatches.forEach((b, c) => { b.style.background = now[c]; });
    const own = coloursOf(use);
    ticks.get('tile').checked = own.header === 'match';
    ticks.get('headerText').checked = own.headerText === 'match';
    ticks.forEach((t, c) => { swatches.get(c).disabled = t.checked; });
    reset.hidden = !mine[use];
    showDm();
    keep.disabled = Object.keys(saved).length >= MOST;
    showClashes(now);
  }
  // Text too close to what's behind it: a note, whose ? lists which
  const READABLE = 4;   // the least contrast, of 21 (WCAG asks 3 for large text, 4.5 for small)
  const ON = [['headerText', 'header'], ['text', 'tile'], ['text', 'background'], ['text', 'field']];   // [text, what it's on]
  function showClashes(now) {
    const bad = ON.map(([a, b]) => [a, b, contrast(now[a], now[b])]).filter(([, , n]) => n < READABLE);
    warning.hidden = !bad.length;
    if (!bad.length) { showWhy(false); return; }   // (the list keeps its last words while it slides shut)
    // The note must be readable whatever they chose: black or white where its own colour isn't
    const clear = (on) => (contrast('#000000', on) > contrast('#ffffff', on) ? '#000000' : '#ffffff');
    const usual = light(now.tile) > LIGHT ? '#8a5200' : '#ffd166';   // style.css --attention
    warning.style.color = contrast(usual, now.tile) < READABLE ? clear(now.tile) : '';
    clashes.style.color = clear(now.field);
    const names = Object.fromEntries(COLOURS);
    clashes.replaceChildren(...bad.map(([a, b, n]) => {
      const row = makeEl('div', 'palette-clash'), sample = makeEl('span', 'palette-sample', 'Aa');
      sample.style.color = now[a];
      sample.style.background = now[b];
      row.append(sample, makeEl('span', null, `${names[a]} on ${names[b]}`), makeEl('span', 'palette-score', (Math.floor(n * 10) / 10).toFixed(1)));
      return row;
    }), makeEl('div', 'palette-past-note', `Contrast, from 1 to 21. Aim for ${READABLE} or more.`));
  }
  function showWhy(on) {
    clashes.hidden = !on;
    why.setAttribute('aria-expanded', String(on));
    if (on) clashes.scrollIntoView({ block: 'nearest' });
  }
  // Change some of the chosen palette's colours: { tile: '#rrggbb', ... }
  function change(to) {
    chosen = true;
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
  // The tickboxes. Ticked: the tiles take the header's colour, or the header's text the other
  // text's. Unticked: each has its own, and gets back the one it had before it was ticked, if any.
  const apart = new Map();   // palette -> { tile, headerText }: those colours
  function setMatch(c, on) {
    const now = seen(coloursOf(use)), had = apart.get(use) || {};
    if (on) apart.set(use, { ...had, [c]: now[c] });
    const own = had[c] || now[c];
    if (c === 'tile') change(on ? { header: 'match', tile: now.header } : { header: now.header, tile: own });
    else change({ headerText: on ? 'match' : own });
    remember();
  }

  function pick(key) { if (key !== use) { say(''); showPast(false); if (namingFor === 'rename') nameIt(false); } use = key; chosen = true; apply(); show(); remember(); }
  function gone(key) {   // a style was deleted: whoever was using it is back to the site's default
    if (use === key) { say(''); showPast(false); use = siteDefault; chosen = false; }
    apply();
    show();
    remember();
  }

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
      x.addEventListener('click', () => {
        if (!saved[key]) { removeStyle(key); return; }
        if (!confirm(`Delete your palette "${saved[key].name}"?`)) return;
        delete saved[key];
        gone(key);
      });
      box.append(x);
    }
    const grip = gripFor(key, box);
    box.append(grip);
    let star = null;
    if (!saved[key]) {   // the DM's: which one visitors see until they pick
      star = makeEl('button', 'palette-star');
      star.type = 'button';
      star.append(icon('star'));
      star.addEventListener('click', () => makeDefault(key));
      box.append(star);
    }
    cards.set(key, { box, card, mini, label, x, grip, star });
    grid.append(box);
  }

  // ---------- The order of the cards: the DM drags one by its handle ----------
  // The ready-made ones come first, then the DM's own. Moving a ready-made one is only seen here
  // until it's published; the DM's own ones are only ever seen here, so they just stay put.

  const siteOrder = () => [...new Set([...(isDm() && draft ? draft : []), ...Object.keys(PALETTES)])].filter((k) => Object.hasOwn(PALETTES, k));
  let dragging = null;
  function sortCards() {
    if (dragging) return;
    const want = [...siteOrder(), ...Object.keys(saved)].map((key) => cards.get(key).box);
    if (want.some((box, i) => grid.children[i] !== box)) grid.append(...want);
  }
  // The cards one can change places with: the ready-made ones, or the DM's own
  const groupOf = (key) => [...cards].filter(([k]) => !!saved[k] === !!saved[key]).map(([k, c]) => [k, c.box])
    .sort(([, a], [, b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  function keepOrder(key) {   // as the cards are now
    const order = groupOf(key).map(([k]) => k);
    if (saved[key]) saved = Object.fromEntries(order.map((k) => [k, saved[k]]));
    else {
      draft = order.join() === Object.keys(PALETTES).join() ? null : order;
      say('');
    }
    remember();
    show();
  }
  // Move a card to where another one is; those between slide along
  function place(box, to, group) {
    const from = group.map(([, b]) => [b, b.getBoundingClientRect()]);
    const forward = box.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING;
    to[forward ? 'after' : 'before'](box);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [b, was] of from) {
      const now = b.getBoundingClientRect(), dx = was.left - now.left, dy = was.top - now.top;
      if (b !== box && (dx || dy)) b.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease' });
    }
  }
  function gripFor(key, box) {
    const g = makeEl('button', 'palette-grip', '⠿');
    g.type = 'button';
    g.hidden = !isDm();
    g.title = 'Drag to move';
    g.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!step || dragging) return;
      e.preventDefault();
      const group = groupOf(key), to = group[group.findIndex(([k]) => k === key) + step];
      if (!to) return;
      place(box, to[1], group);
      keepOrder(key);
      g.focus();
      box.scrollIntoView({ block: 'nearest' });
    });
    g.addEventListener('pointerdown', (e) => { if (e.button === 0 && !dragging) drag(e, key, box, g); });
    return g;
  }
  function drag(e, key, box, g) {
    e.preventDefault();
    const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const before = [...grid.children];
    let x = e.clientX, y = e.clientY, frame = 0;
    dragging = key;
    box.classList.add('dragging');
    try { g.setPointerCapture(e.pointerId); } catch { /* the window's listeners below still follow it */ }

    // each frame: scroll near the top and bottom of the window, change places with the card under the pointer, follow it
    function follow() {
      const p = panel.getBoundingClientRect(), group = groupOf(key);
      if (y < p.top + 36) panel.scrollTop -= 7; else if (y > p.bottom - 36) panel.scrollTop += 7;
      const over = group.find(([k, b]) => {
        if (k === key || b.getAnimations().length) return false;
        const q = b.getBoundingClientRect();
        return x >= q.left && x <= q.right && y >= q.top && y <= q.bottom;
      });
      box.style.transform = '';
      if (over) place(box, over[1], group);
      const at = box.getBoundingClientRect();
      box.style.transform = `translate(${x - dx - at.left}px, ${y - dy - at.top}px)`;
      frame = requestAnimationFrame(follow);
    }
    const move = (ev) => { if (ev.pointerId === e.pointerId) { x = ev.clientX; y = ev.clientY; } };
    function end(put) {
      cancelAnimationFrame(frame);
      for (const [t, fn] of on) window.removeEventListener(t, fn, true);
      const was = box.getBoundingClientRect();
      box.style.transform = '';
      if (!put) grid.append(...before);
      const now = box.getBoundingClientRect();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) box.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease' });
      box.classList.remove('dragging');
      dragging = null;
      if (put) keepOrder(key); else show();
    }
    const on = [['pointermove', move],
      ['pointerup', (ev) => { if (ev.pointerId === e.pointerId) end(true); }],
      ['pointercancel', (ev) => { if (ev.pointerId === e.pointerId) end(false); }],
      ['keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); end(false); } }]];   // puts it back
    for (const [t, fn] of on) window.addEventListener(t, fn, true);
    frame = requestAnimationFrame(follow);
  }
  function publishOrder() {
    if (busy || !draft) return;
    send({ action: 'order', order: siteOrder() }, (done) => {
      sortStyles(done.order);
      draft = null;
      waiting._order = { at: Date.now(), order: done.order };
      say('Published. Everyone gets the new order in a minute or two.');
    });
  }

  // Save the colours as they are now as a palette of their own. The ready-made one they were
  // made from goes back to its own colours.
  let namingFor = false;   // 'own', or for the DM 'site' (Save As) or 'rename'
  function nameIt(what) {
    namingFor = what;
    naming.hidden = !what;
    keep.setAttribute('aria-expanded', String(what === 'own'));
    saveAs.button.setAttribute('aria-expanded', String(what === 'site'));
    rename.button.setAttribute('aria-expanded', String(what === 'rename'));
    nameBox.placeholder = { site: 'Name the new style', rename: 'New name' }[what] || 'Name your palette';
    nameBox.setAttribute('aria-label', nameBox.placeholder);
    nameBox.required = what === 'site' || what === 'rename';
    if (what) { nameBox.value = what === 'rename' ? PALETTES[use].name : ''; nameBox.focus(); nameBox.select(); }
  }
  function save() {
    if (Object.keys(saved).length >= MOST) return;
    const n = 1 + Math.max(0, ...Object.keys(saved).map((k) => Number(k.slice(3))));
    const colours = coloursOf(use), key = `my-${n}`;
    saved[key] = { name: nameBox.value.trim().slice(0, NAME) || `My palette ${n}` };
    for (const [c] of COLOURS) saved[key][c] = colours[c];
    delete mine[use];
    apart.delete(use);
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
    cards.forEach(({ x }, key) => { if (x && ADDED.test(key)) x.hidden = !isDm() || key === siteDefault; });
    if (namingFor === 'site' && !isDm()) nameIt(false);
    cards.forEach(({ grip }) => { grip.hidden = !isDm(); });
    cards.forEach(({ star }, key) => {
      if (!star) return;
      const on = key === siteDefault;
      star.hidden = !isDm();
      star.disabled = busy;
      star.classList.toggle('on', on);
      star.title = on ? 'The site default: what visitors see until they choose' : 'Make this the site default';
      star.setAttribute('aria-label', `${PALETTES[key].name}: ${star.title}`);
      star.setAttribute('aria-pressed', String(on));
    });
    orderBar.hidden = !isDm() || !draft;
    orderIt.button.disabled = busy;
    publish.box.hidden = past.box.hidden = rename.box.hidden = !dm;
    rename.button.disabled = busy;
    if (namingFor === 'rename' && !dm) nameIt(false);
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
      apart.delete(from);
      delete mine[from];   // the style it was made from goes back to its own colours
      nameIt(false);
      pick(done.key);
      say(`Published. Everyone gets ${done.name} in a minute or two.`);
      cards.get(done.key).box.scrollIntoView({ block: 'nearest' });
    });
  }
  function renameIt(to) {
    const key = use, old = PALETTES[key].name;
    if (to.trim() === old) { nameIt(false); return; }
    send({ action: 'rename', key, name: to }, ({ name }) => {
      PALETTES[key].name = name;
      (waiting._names = waiting._names || {})[key] = { at: Date.now(), name };
      nameIt(false);
      say(`Published. ${old} is called ${name} for everyone in a minute or two.`);
    });
  }
  function makeDefault(key) {
    const { name } = PALETTES[key];
    if (busy || key === siteDefault) return;
    if (!confirm(`Make "${name}" the site's default?\n\nEveryone who hasn't picked a style sees it, new visitors included.`)) return;
    send({ action: 'default', key }, () => {
      siteDefault = key;
      waiting._default = { at: Date.now(), key };
      if (!chosen) use = key;
      say(`Published. ${name} is the default for everyone in a minute or two.`);
    });
  }
  function removeStyle(key) {
    const { name } = PALETTES[key];
    if (busy || !confirm(`Remove the style "${name}" for everyone?`)) return;
    send({ action: 'remove', key }, () => {
      delete PALETTES[key];
      delete mine[key];
      waiting[key] = { at: Date.now(), removed: true };
      gone(key);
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
        apart.delete(key);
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

  // An icon button whose name slides out over it (there's no room beside it: the window's edge would cut it off)
  function tool(name, label, onClick) {
    const b = makeEl('button', 'palette-keep'), box = makeEl('span', 'palette-control');
    b.type = 'button';
    b.append(icon(name));
    b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    box.append(b);
    hoverLabel(b, label, 'left', box);
    const tip = box.lastChild;
    const aim = () => {   // clear of the window's left edge, and under the button if there's no room above
      const p = panel.getBoundingClientRect();
      tip.style.right = '';
      const cut = p.left + 8 - tip.getBoundingClientRect().left;
      if (cut > 0) tip.style.right = `${-cut}px`;
      tip.classList.toggle('below', b.getBoundingClientRect().top - p.top < tip.offsetHeight + 8);
    };
    b.addEventListener('mouseenter', aim);
    b.addEventListener('focus', aim);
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

    orderBar = makeEl('div', 'palette-order');
    orderBar.hidden = true;
    const undo = makeEl('button', 'palette-reset', '↺');
    undo.type = 'button';
    undo.title = 'Back to the published order';
    undo.setAttribute('aria-label', undo.title);
    undo.addEventListener('click', () => { draft = null; remember(); show(); });
    orderIt = tool('upload', 'Publish this order', publishOrder);
    orderBar.append(makeEl('span', null, 'New order: only you see it'), undo, orderIt.box);

    const own = makeEl('div', 'palette-own');
    reset = makeEl('button', 'palette-reset', '↺');
    reset.type = 'button';
    reset.title = "This palette's own colours";
    reset.setAttribute('aria-label', reset.title);
    reset.addEventListener('click', () => { ColourPicker.close(); delete mine[use]; apart.delete(use); apply(); show(); remember(); });
    const keeper = tool('save', 'Save as my own', () => nameIt(namingFor === 'own' ? false : 'own'));
    keep = keeper.button;
    keep.setAttribute('aria-expanded', 'false');
    past = tool('clock', 'Earlier versions', () => showPast(pastList.hidden));
    past.button.setAttribute('aria-expanded', 'false');
    publish = tool('upload', 'Publish for everyone', publishIt);
    saveAs = tool('saveAs', 'Save As, for everyone', () => nameIt(namingFor === 'site' ? false : 'site'));
    saveAs.button.setAttribute('aria-expanded', 'false');
    rename = tool('pencil', 'Rename for everyone', () => nameIt(namingFor === 'rename' ? false : 'rename'));
    rename.button.setAttribute('aria-expanded', 'false');
    pastList = makeEl('div', 'palette-past');
    pastList.hidden = true;
    said = makeEl('p', 'palette-said');
    said.hidden = true;
    said.setAttribute('role', 'status');
    const tools = makeEl('span', 'palette-tools');
    tools.append(reset, keeper.box, rename.box, past.box, publish.box, saveAs.box);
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
    naming.addEventListener('submit', (e) => { e.preventDefault(); if (namingFor === 'own') save(); else if (!busy && nameBox.value.trim()) (namingFor === 'rename' ? renameIt : addStyle)(nameBox.value); });
    nameBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); const b = { site: saveAs.button, rename: rename.button }[namingFor] || keep; nameIt(false); b.focus(); } });

    const rows = COLOURS.map(([c, name]) => {
      const row = makeEl('div', 'palette-row');
      const b = ColourPicker.swatch('', name, { get: () => coloursOf(use)[c], onInput: (hex) => set(c, hex), onChange: (hex) => { set(c, hex); remember(); } });
      swatches.set(c, b);
      row.append(b, makeEl('span', null, name));
      const words = { tile: 'Match Header', headerText: 'Match Text' }[c];
      if (words) {
        const label = makeEl('label', 'palette-match');
        const tick = makeEl('input');
        tick.type = 'checkbox';
        tick.addEventListener('change', () => { ColourPicker.close(); setMatch(c, tick.checked); });
        ticks.set(c, tick);
        label.append(tick, makeEl('span', null, words));
        row.append(label);
      }
      return row;
    });
    warning = makeEl('div', 'palette-warning');
    why = makeEl('button', 'palette-why', '?');
    why.type = 'button';
    why.title = 'Which colours?';
    why.setAttribute('aria-label', why.title);
    why.setAttribute('aria-expanded', 'false');
    why.addEventListener('click', () => showWhy(clashes.hidden));
    clashes = makeEl('div', 'palette-clashes');
    clashes.hidden = true;
    warning.append(makeEl('span', null, 'Some text may be hard to read in these colours.'), why);
    warning.hidden = true;
    panel.append(close, makeEl('div', 'faction-panel-title', 'Styles & Colours'), grid, orderBar, own, naming, said, pastList, ...rows, warning, clashes);
    document.body.append(panel);
  }

  // ✕, Escape, the button or a click anywhere else closes it (the colour picker and any dialog are part of it)
  async function open(on) {
    if (on && !panel) {
      try { await needPicker(); } catch { return; }
      if (!panel) make();
    }
    if (!panel || on === !panel.hidden) return;
    if (on) { showWhy(false); nameIt(false); showPast(false); say(''); } else ColourPicker.close();   // (as it was left, until it's open again: it slides shut)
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
