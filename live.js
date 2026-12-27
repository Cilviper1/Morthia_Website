// The newest version of the map data: places, history, party, factions, encounters and fog.
//
// A publish is saved to GitHub, and shows here on the next page load: every page first asks
// which versions are current (netlify/functions/live.mjs) and then loads exactly those.
// Netlify's own copy of the files, which can be older, is the fallback for when that can't
// be reached, and all there is where nothing can be published (a local preview, or a site
// that isn't set up yet).
//
//   const data = await Live.load(url)        the file's JSON; throws if there's no such file (err.missing)
//   const data = await Live.optional(url)    the same, or null if there's no such file
//   Live.picture(url)                        a portrait's or encounter picture's address
//   Live.file(name)                          the text of a file in the site's root folder that has a
//                                            newer version, or null (the styles: palette.js)
// For the editor and anything else that writes back what it loaded, so mustn't have an old copy:
//   Live.load(url, { latest: true })         checks with GitHub first, and tries harder
//   Live.behind()                            true if it had to make do with Netlify's copy
//
// Loaded in the <head> of every page, before palette.js, so the first question is on its
// way while the rest of the page loads. Uses REGIONS (regions.js) once something is loaded.

window.Live = (() => {
  const URL_ = '/.netlify/functions/live';
  const root = new URL('.', document.currentScript.src);   // the site's root folder
  const PATIENCE = 4000;          // ms to wait for the list before using Netlify's copy
  const TRIES = 3;                // for the editor
  let list = null;                // { files: { path: version }, maps: { world: size } }, once known
  let behind = false;

  const NONE = { files: null };   // there's nothing newer to be had here

  async function ask(latest) {
    const res = await fetch(`${URL_}${latest ? '?latest=1' : ''}`, { cache: 'no-store', signal: AbortSignal.timeout(latest ? 10_000 : PATIENCE) });
    if (res.status === 404 || res.status === 405 || res.status === 501) return NONE;   // no functions here
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const got = await res.json();
    return got && got.files ? got : NONE;
  }
  const note = (promise) => promise.then((l) => { list = l; return l; });

  let first = note(ask(false)).catch(() => null);   // asked for once a page
  let newest = null;                                // the editor's: shared by everything asking at the same moment
  async function askLatest() {
    for (let i = 1; ; i++) {
      try { return await note(ask(true)); } catch (err) {
        if (i >= TRIES) { console.warn('Could not check for the latest version:', err.message); return null; }
        await new Promise((r) => setTimeout(r, i * 1000));
      }
    }
  }
  function latestList() {
    newest = newest || askLatest().finally(() => { newest = null; });
    return newest;
  }

  // "../worlds/Morthia/party.json" -> "worlds/Morthia/party.json", its path in the repo
  function pathOf(url) {
    const { origin, pathname } = new URL(url, location.href);
    return origin === root.origin && pathname.startsWith(root.pathname) ? decodeURIComponent(pathname.slice(root.pathname.length)) : null;
  }
  const worldOf = (path) => path.split('/')[1];
  const address = (path) => `${URL_}?file=${encodeURIComponent(path)}&v=${list.files[path]}`;

  // A world's new map goes live with Netlify's rebuild. Until it does, data already moved to
  // the new map's size would be in the wrong places on the old one
  function fitsMap(l, path) {
    const r = typeof REGIONS === 'object' ? REGIONS[worldOf(path)] : null;
    const size = l.maps?.[worldOf(path)];
    return !r || !size || size === `${r.width}x${r.height}`;
  }

  class Missing extends Error { missing = true; }
  async function json(url, options) {
    const res = await fetch(url, options);
    if (res.status === 404) throw new Missing('There is no such file');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function load(url, { latest = false } = {}) {
    const path = pathOf(url);
    const l = path && await (latest ? latestList() : first);
    if (l && l.files) {
      if (!fitsMap(l, path)) {
        if (latest) return newMapComing();
      } else if (l.files[path]) {
        for (let i = 1; i <= (latest ? TRIES : 1); i++) {
          try { return await json(address(path)); } catch { /* again, or Netlify's copy */ }
        }
      } else if (Object.keys(l.files).some((p) => p.startsWith(`worlds/${worldOf(path)}/`))) {
        throw new Missing('There is no such file');   // the world is there, without this file
      }
    }
    if (latest && l !== NONE) behind = true;
    return json(url, { cache: 'no-cache' });
  }

  async function optional(url, options) {
    try { return await load(url, options); } catch (err) {
      if (!(err instanceof Missing)) console.warn(`Could not load ${url}:`, err.message);
      return null;
    }
  }

  // The editor, opened between a new map being published and going live: come back in a moment
  function newMapComing() {
    if (!document.querySelector('.freshness-notice')) {
      const notice = document.createElement('div');
      notice.className = 'freshness-notice';
      notice.setAttribute('role', 'status');
      notice.textContent = 'This world\'s new map is still going live, which takes a minute or two. The page will reload by itself…';
      (document.querySelector('header') || document.body).append(notice);
      window.PopUps?.show(notice, 'top');
      setTimeout(() => location.reload(), 15_000);
    }
    return new Promise(() => { /* until the page reloads */ });
  }

  function picture(url) {
    const path = list && list.files && pathOf(url);
    return path && list.files[path] ? address(path) : url;
  }

  async function file(name) {
    const l = await first;
    if (!l || !l.files || !l.files[name]) return null;
    const res = await fetch(address(name)).catch(() => null);
    return res && res.ok ? res.text() : null;
  }

  return { load, optional, picture, file, behind: () => behind };
})();
