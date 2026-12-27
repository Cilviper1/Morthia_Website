// Pop-up windows slide open and shut, like the map's search box. Works by itself on the windows
// in WINDOWS: the code that opens or closes one just sets its `hidden` (or opens or closes the
// <dialog>), and this plays the slide. A closing window counts as closed straight away (nothing in
// it can be clicked or typed in); it only stays in view until it has slid shut. Opened again
// halfway, it turns round from where it is.
//
// Windows that are added to and removed from the page, or shown some other way, say so themselves:
//   PopUps.show(el, from)          just shown: slide it open. from: the side it comes out of
//                                  ('left', 'right', 'top')
//   PopUps.leave(el, done)         closing: slide it shut, then done() (e.g. remove it)
//   PopUps.after(el, fn)           run fn once el has finished closing (now, if it isn't)
// Without motion (the visitor's system setting) windows simply appear and disappear.
// The DM login box has its own fade (style.css .login-dialog).

window.PopUps = (() => {
  const WINDOWS = [   // and the side each comes out of: the one its button is on
    ['.measure-panel, .faction-panel', 'left'],          // Measure, Factions & kingdoms, Map Border
    ['.palette-panel, .palette-clashes, .toolbar-menu, .tab-help-pop, .map-search-results', 'top'],   // Styles & Colours, the editor's ⋯ and !
    ['.site-dialog:not(.login-dialog)', 'dialog'],       // every box in the middle of the page
  ];
  const OPEN_MS = 260, CLOSE_MS = 200, EASE = 'ease';
  const S = 70;   // room for the window's shadow, which would be cut off too
  const SHUT = {
    left: { clipPath: `inset(-${S}px 100% -${S}px 0px)`, opacity: 0.4 },
    right: { clipPath: `inset(-${S}px 0px -${S}px 100%)`, opacity: 0.4 },
    top: { clipPath: `inset(0px -${S}px 100% -${S}px)`, opacity: 0.4 },
    dialog: { translate: '0 -18px', opacity: 0 },
  };
  const OPEN = { clipPath: `inset(-${S}px)`, opacity: 1 }, OPEN_DIALOG = { translate: '0 0', opacity: 1 };

  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate;
  const state = new WeakMap();   // window -> { from, display, slide?: Animation, leaving, after: [fn] }
  const of = (el) => { if (!state.has(el)) state.set(el, { from: 'top', after: [] }); return state.get(el); };

  function settle(el) {   // no longer closing: put back what leave() set, and do what was waiting for it
    const s = of(el);
    if (s.leaving) {
      s.leaving = false;
      el.style.display = '';
      el.inert = false;
      delete el.dataset.leaving;
    }
    s.after.splice(0).forEach((fn) => fn());
  }
  function slide(el, opening) {
    const s = of(el);
    if (s.slide) { s.slide.reverse(); return; }   // turn round
    const shut = SHUT[s.from], open = s.from === 'dialog' ? OPEN_DIALOG : OPEN;
    s.slide = el.animate(opening ? [shut, open] : [open, shut], { duration: opening ? OPEN_MS : CLOSE_MS, easing: EASE, fill: 'both' });
    s.slide.onfinish = () => {
      s.slide.cancel();   // it's as style.css has it from here
      s.slide = null;
      if (s.leaving) settle(el);
    };
    if (opening && s.from === 'dialog') {
      try { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: EASE, pseudoElement: '::backdrop' }); } catch { /* the shade just appears */ }
    }
  }

  function show(el, from) {
    const s = of(el);
    if (from) s.from = from;
    if (s.leaving) settle(el);
    s.display = getComputedStyle(el).display;
    if (still()) { if (s.slide) { s.slide.cancel(); s.slide = null; } return; }
    slide(el, true);
  }
  function leave(el, done) {
    const s = of(el);
    if (s.leaving) { if (done) s.after.push(done); return; }
    if (still() || !el.isConnected) {
      if (s.slide) { s.slide.cancel(); s.slide = null; }
      if (done) done();
      return;
    }
    if (done) s.after.push(done);
    s.leaving = true;
    el.inert = true;
    el.dataset.leaving = '';   // style.css: a closed dialog stays in its place
    el.style.display = s.display && s.display !== 'none' ? s.display : 'block';
    slide(el, false);
  }
  function after(el, fn) {
    const s = state.get(el);
    if (s && s.leaving) s.after.push(fn); else fn();
  }

  // ---------- Windows that open and close by themselves ----------

  const isOpen = (el) => (el.localName === 'dialog' ? el.open : !el.hidden);
  new MutationObserver((records) => {
    const was = new Map();   // before all this: only the first record of each knows
    for (const r of records) {
      const kind = !was.has(r.target) && WINDOWS.find(([sel]) => r.target.matches(sel));
      if (!kind || r.attributeName !== (r.target.localName === 'dialog' ? 'open' : 'hidden')) continue;
      was.set(r.target, (r.attributeName === 'open') === (r.oldValue !== null));
      of(r.target).from = kind[1];
    }
    for (const [el, before] of was) {
      if (!el.isConnected || isOpen(el) === before) continue;
      if (before) leave(el); else show(el);
    }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden', 'open'], attributeOldValue: true });

  return { show, leave, after };
})();
