// Pop-up windows visitors can move and resize. Drag the title (or an empty bit of the window)
// to move it, any edge or corner to resize it (one bottom corner shows a grip), and
// double-click the title to put it back as it was. Near an edge of the map or page it snaps
// to it. Works by itself on everything in WINDOWS; nothing to call.
// A window keeps its size and place while the page is open (dialogs go back to normal when
// they close). Until it's put back it has data-sized (and data-resized if its size was changed,
// data-docked while against the right side), so the code that normally sizes it (borders.js,
// factions.js fit(), renderMap.js fitLocationMap) leaves it be, and it gets a "userresize"
// event as it changes.

(() => {
  // selector -> smallest size [width, height], and the corner with the grip (the right one, unless it
  // opens from the right). A window stays inside the map (`within`) or the page.
  const WINDOWS = [
    { sel: '.site-dialog', min: [280, 160] },
    { sel: '.colour-picker', min: [254, 200] },
    { sel: '.palette-panel', min: [250, 200], grip: 'sw' },
    { sel: '.faction-panel, .measure-panel', min: [200, 130], within: '.leaflet-container, .container' },
    { sel: '.location-map-card', min: [230, 200], within: '.container', grip: 'sw' },
    { sel: '.tab-help-pop', min: [160, 80], within: '.sidebar' },
  ];
  const EDGE = 6, CORNER = 18, FINGER = 28;   // how near an edge or corner counts, in pixels
  const SNAP = 10;
  const TITLES = '.dialog-title, .faction-panel-title, .location-map-bar, .tab-help-head, .measure-total';
  const CONTROLS = 'button, a, input, select, textarea, label';
  const ALL = WINDOWS.map((w) => w.sel).join(', ');
  const kindOf = (el) => WINDOWS.find((w) => el.matches(w.sel));
  const root = document.documentElement;
  const sized = new Set();
  let drag = null;

  // Which edges the pointer is on: 'n', 'se', ... or ''. (A dialog's shaded surroundings count
  // as the dialog to the browser, so check the pointer is inside.)
  function edgesAt(el, x, y, touch) {
    const r = el.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return '';
    const bar = el.offsetWidth - el.clientWidth > 4 ? el.offsetWidth - el.clientWidth - 2 : 0;   // its scrollbar
    const corner = touch ? FINGER : CORNER;
    const grip = kindOf(el).grip || 'se', low = y > r.bottom - corner;
    const right = low && x > r.right - corner - bar, left = low && x < r.left + corner;
    if (grip === 'se' ? right : left) return grip;
    if (touch) return '';   // fingers: the corner with the grip only
    const onEdge = x < r.left + EDGE || x > r.right - EDGE || y > r.bottom - EDGE;
    if (onEdge && (left || right)) return left ? 'sw' : 'se';
    return `${y < r.top + EDGE ? 'n' : y > r.bottom - EDGE ? 's' : ''}${x < r.left + EDGE ? 'w' : x > r.right - EDGE ? 'e' : ''}`;
  }
  // Is this where the window is picked up to move it: its title, or an empty bit of the window itself?
  function isHandle(el, e) {
    const title = e.target.closest(TITLES);
    if (title && el.contains(title)) return !e.target.closest(CONTROLS);
    if (e.target !== el || e.pointerType === 'touch') return false;   // (a finger there scrolls)
    const r = el.getBoundingClientRect(), x = e.clientX - r.left - el.clientLeft, y = e.clientY - r.top - el.clientTop;
    return x >= 0 && y >= 0 && x < el.clientWidth && y < el.clientHeight;   // not the scrollbar, nor a dialog's surroundings
  }
  const CURSORS = { move: 'move', n: 'ns', s: 'ns', e: 'ew', w: 'ew', ne: 'nesw', sw: 'nesw', nw: 'nwse', se: 'nwse' };
  function cursor(edges) {
    const want = edges ? `resize-${CURSORS[edges]}` : '';
    for (const c of ['resize-ns', 'resize-ew', 'resize-nesw', 'resize-nwse', 'resize-move']) root.classList.toggle(c, c === want);
  }
  const under = (e) => (e.target.closest ? e.target.closest(ALL) : null);

  // Where it may be: inside the map (or its side panel), or the page
  function boundsOf(el) {
    const kind = kindOf(el), box = kind.within && el.closest(kind.within);
    const r = box ? box.getBoundingClientRect() : { left: 0, top: 0, right: root.clientWidth, bottom: window.innerHeight };
    return { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(root.clientWidth, r.right), bottom: Math.min(window.innerHeight, r.bottom) };
  }

  function put(el, r, setHeight, tallest = Infinity) {
    const s = el.style, b = boundsOf(el);
    s.position = 'fixed';
    s.margin = '0';
    s.boxSizing = 'border-box';
    s.right = s.bottom = 'auto';
    s.maxWidth = 'none';
    s.left = `${r.left}px`;
    s.top = `${r.top}px`;
    s.width = `${r.right - r.left}px`;
    if (setHeight) s.height = `${r.bottom - r.top}px`;
    // as tall as its contents until its height is dragged, but never off the page
    s.maxHeight = s.height ? 'none' : `${Math.min(tallest, b.bottom - r.top)}px`;
    if (getComputedStyle(el).overflowY === 'visible') s.overflow = 'auto';
    el.dataset.sized = '1';
    if (Math.abs(r.right - b.right) < 1) el.dataset.docked = '1'; else delete el.dataset.docked;
    sized.add(el);
    el.dispatchEvent(new Event('userresize', { bubbles: true }));
  }

  // Is it shorter than its contents would make it? (It scrolls, or a part of it does)
  const heldShort = (el) => el.scrollHeight > el.clientHeight + 1 || parseFloat(getComputedStyle(el).maxHeight) <= el.getBoundingClientRect().height + 1;

  // Back to its normal size and place
  function restore(el) {
    sized.delete(el);
    for (const p of ['position', 'margin', 'boxSizing', 'right', 'bottom', 'maxWidth', 'left', 'top', 'width', 'height', 'maxHeight', 'overflow']) el.style[p] = '';
    for (const d of ['sized', 'resized', 'docked']) delete el.dataset[d];
  }

  function start(e, el, edges) {
    e.preventDefault();
    e.stopPropagation();
    const r = el.getBoundingClientRect();
    drag = { el, edges, x: e.clientX, y: e.clientY, from: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, id: e.pointerId, moved: false, scrolls: heldShort(el) };
    root.classList.add('resizing');
    cursor(edges);
  }
  function move(e) {
    if (e.pointerId !== drag.id) return;
    if (e.pointerType === 'mouse' && !e.buttons) { end(e); return; }   // let go outside the browser
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const { el, edges, from } = drag, b = boundsOf(el), [w, h] = kindOf(el).min;
    const r = { ...from };
    const snap = (v, to) => (Math.abs(v - to) <= SNAP ? to : v);
    if (edges === 'move') {
      const W = from.right - from.left, H = from.bottom - from.top;
      const x = Math.max(b.left, Math.min(b.right - W, from.left + dx)), y = Math.max(b.top, Math.min(b.bottom - H, from.top + dy));
      r.left = snap(snap(x, b.left), b.right - W);
      r.top = snap(snap(y, b.top), b.bottom - H);
      r.right = r.left + W;
      r.bottom = r.top + H;
      put(el, r, false, drag.scrolls ? H : Infinity);   // one that scrolls stays the height it is
      return;
    }
    el.dataset.resized = '1';
    if (edges.includes('w')) r.left = Math.max(b.left, Math.min(from.right - w, snap(from.left + dx, b.left)));
    if (edges.includes('n')) r.top = Math.max(b.top, Math.min(from.bottom - h, snap(from.top + dy, b.top)));
    if (edges.includes('e')) {   // no more room that way: it grows the other way instead
      const to = Math.max(from.left + w, snap(from.right + dx, b.right)), over = Math.max(0, to - b.right);
      r.right = to - over;
      r.left = Math.max(b.left, from.left - over);
    }
    if (edges.includes('s')) {
      const to = Math.max(from.top + h, snap(from.bottom + dy, b.bottom)), over = Math.max(0, to - b.bottom);
      r.bottom = to - over;
      r.top = Math.max(b.top, from.top - over);
    }
    put(el, r, /[ns]/.test(edges));
  }
  function end(e) {
    if (e.pointerId !== drag.id) return;
    e.stopPropagation();
    const { moved } = drag;
    drag = null;
    root.classList.remove('resizing');
    cursor('');
    if (!moved) return;
    // letting go isn't a click on whatever is there (which could close the window)
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', eat, true);
    setTimeout(() => window.removeEventListener('click', eat, true), 50);
  }

  // On the window, first of all, so nothing under the edge reacts as well
  window.addEventListener('pointerdown', (e) => {
    const el = !drag && (e.pointerType !== 'mouse' || e.button === 0) && under(e);
    const edges = el && (edgesAt(el, e.clientX, e.clientY, e.pointerType === 'touch') || (isHandle(el, e) ? 'move' : ''));
    if (edges) start(e, el, edges);
  }, true);
  window.addEventListener('pointermove', (e) => {
    if (drag) { move(e); return; }
    if (e.pointerType === 'touch' || e.buttons) return;
    const el = under(e);
    cursor(el ? edgesAt(el, e.clientX, e.clientY) || (isHandle(el, e) ? 'move' : '') : '');
  }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, (e) => { if (drag) end(e); }, true);
  window.addEventListener('dblclick', (e) => {
    const el = under(e), title = el && e.target.closest(TITLES);
    if (!title || e.target.closest(CONTROLS) || !el.dataset.sized) return;
    restore(el);
    window.dispatchEvent(new Event('resize'));   // whatever normally sizes it does so again
  }, true);
  window.addEventListener('mousedown', (e) => { if (drag) { e.preventDefault(); e.stopPropagation(); } }, true);   // no text selection, no map drag
  window.addEventListener('touchstart', (e) => {   // or the finger would scroll the window
    const t = e.touches[0], el = e.touches.length === 1 && under(e);
    if (el && (edgesAt(el, t.clientX, t.clientY, true) || (e.target.closest(TITLES) && !e.target.closest(CONTROLS)))) e.preventDefault();
  }, { capture: true, passive: false });

  // Keep resized windows on the page when it (or the map) changes size
  function keepIn() {
    for (const el of sized) {
      if (!el.isConnected) { sized.delete(el); continue; }
      const r = el.getBoundingClientRect();
      if (!r.width || drag) continue;   // closed: when it opens (below)
      const b = boundsOf(el);
      const w = Math.min(r.width, b.right - b.left), h = Math.min(r.height, b.bottom - b.top);
      const left = el.dataset.docked ? b.right - w : Math.max(b.left, Math.min(b.right - w, r.left)), top = Math.max(b.top, Math.min(b.bottom - h, r.top));
      if (Math.abs(left - r.left) + Math.abs(top - r.top) + Math.abs(w - r.width) + Math.abs(h - r.height) > 1) put(el, { left, top, right: left + w, bottom: top + h }, !!el.style.height, heldShort(el) ? h : Infinity);
    }
  }
  window.addEventListener('resize', keepIn);
  document.addEventListener('transitionend', (e) => { if (e.target.matches?.('.wrapper-home, .workspace')) keepIn(); });
  document.addEventListener('click', () => { if (sized.size) requestAnimationFrame(keepIn); });

  // A dialog is used for many things: it opens at its normal size and place each time
  document.addEventListener('close', (e) => {
    if (sized.has(e.target)) PopUps.after(e.target, () => restore(e.target));   // once it's out of sight (pop-ups.js)
  }, true);
})();
