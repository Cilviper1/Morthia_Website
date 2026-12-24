// Pages fade in once they're ready, and fade out when a link is followed.
//
// Loaded in the <head> of every page, before anything is drawn, so nothing is seen half
// loaded: it hides everything but the header's bar and the background (style.css,
// "Page fades"), waits for the page's pictures and fonts, then fades it all in together.
// If that takes a while a small ring shows, and after LONGEST the page is shown as it is.
// Without this script (or without JavaScript) pages simply show straight away.
//
//   PageFade.wait(promise)          don't show the page until this settles too (the map
//                                   pages wait for their map picture and the party)
//   PageFade.go(url, { replace })   fade out, then go to a page. Ordinary links to this
//                                   site's own pages do it by themselves (see Links).

window.PageFade = (() => {
  const OUT_MS = 220;        // the fade out; the same as in style.css (.page-out)
  const RING_AFTER = 700;    // show the ring if the page isn't ready by then
  const LONGEST = 5000;      // show the page anyway after this
  const root = document.documentElement;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let shown = false, waiting = 1, leaving = false;   // waiting: 1 for the page itself
  root.classList.add('page-hidden');
  const ring = setTimeout(() => root.classList.add('page-slow'), RING_AFTER);
  const giveUp = setTimeout(show, LONGEST);

  function show() {
    if (shown) return;
    shown = true;
    clearTimeout(ring);
    clearTimeout(giveUp);
    root.classList.remove('page-hidden', 'page-slow');
    if (!leaving) fadeIn();
  }
  // The class goes when the fade is over, so it can't affect how anything is layered afterwards
  function fadeIn() {
    root.classList.add('page-in');
    setTimeout(() => root.classList.remove('page-in'), 600);
  }

  const settle = () => { if (--waiting === 0) show(); };
  function wait(promise) {
    if (shown) return;
    waiting++;
    Promise.resolve(promise).then(settle, settle);
  }
  // the page itself: its files and pictures, then its fonts
  addEventListener('load', () => {
    if (document.fonts) document.fonts.ready.then(settle, settle); else settle();
  });

  // ---------- Leaving ----------
  function go(url, { replace = false } = {}) {
    if (leaving) return;
    leaving = true;
    const leave = () => (replace ? location.replace(url) : location.assign(url));
    if (!shown || still()) { leave(); }   // nothing on screen to fade
    else { root.classList.add('page-out'); setTimeout(leave, OUT_MS); }
    setTimeout(back, 10000);   // still here (the visitor pressed Stop, or the site can't be reached)
  }
  function back() {
    if (!leaving) return;
    leaving = false;
    if (!root.classList.contains('page-out')) return;
    root.classList.remove('page-out');
    fadeIn();
  }
  // The Back button can bring a page back exactly as it was left: faded out
  addEventListener('pageshow', (e) => { if (e.persisted) back(); });

  // ---------- Links ----------
  // Plain clicks on links to this site's own pages. Not new tabs, downloads, jumps within
  // the page, or links a script has already dealt with (place names on the map page).
  addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
    const to = new URL(a.href, location.href);
    if (to.origin !== location.origin) return;
    if (to.hash && to.pathname === location.pathname && to.search === location.search) return;
    e.preventDefault();
    go(to.href);
  });

  return { wait, go };
})();
