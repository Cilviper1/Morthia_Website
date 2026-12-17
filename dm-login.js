// DM login, shown in the top corner of every page.
// Visitors see "DM login". After the right password (checked by
// netlify/functions/dm-login.mjs), the corner shows links to the DM pages
// (Editor, Manage regions) on this device until "Log out".
// Only "logged in" is remembered, never the password, and the links are only
// shortcuts: every DM page still needs the password to change anything.
// The DM pages (Editor, Manage regions) send anyone who isn't logged in to the
// world's map (or the Regions page), and so does Log out.
// Needs regions.js on the page.

(() => {
  const KEY = 'dm-login';
  const CHECK_URL = '/.netlify/functions/dm-login';
  const root = new URL('.', document.currentScript.src);   // the site's root folder

  const loggedIn = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  // If the browser won't keep the login (storage blocked), DM pages stay open rather than lock the DM out
  const canRemember = (() => { try { localStorage.setItem('dm-login-test', '1'); localStorage.removeItem('dm-login-test'); return true; } catch { return false; } })();
  const setLoggedIn = (on) => { try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* private mode */ } };

  // The region this page is about, for the Editor link
  function regionKey() {
    const asked = new URLSearchParams(location.search).get('region');
    if (asked && typeof REGIONS === 'object' && REGIONS[asked]) return asked;
    if (typeof REGION_KEY !== 'undefined' && REGION_KEY) return REGION_KEY;
    return typeof DEFAULT_REGION !== 'undefined' ? DEFAULT_REGION : '';
  }

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // ---------- DM-only pages ----------

  const onEditor = /\/editor\//.test(location.pathname);
  const onDmPage = onEditor || /\/manage\//.test(location.pathname);

  // The editor goes to its world's map; Manage regions goes to the Regions page
  function leaveDmPage() {
    const target = onEditor
      ? new URL(`world/index.html?region=${encodeURIComponent(regionKey())}`, root)
      : new URL('index.html', root);
    location.replace(target.href);
  }

  // Same comparison as the editor's Publish (publish.js): only real changes count
  function normalised(places) {
    const out = {};
    for (const k of Object.keys(places || {}).sort()) {
      const p = places[k] || {};
      if (p.hidden) continue;   // hidden places aren't on the public map
      const c = {};
      for (const f of ['place', 'coords', 'holes', 'type', 'region', 'leader', 'alias', 'description']) {
        const v = p[f];
        if (v == null || v === '' || (f === 'holes' && (!Array.isArray(v) || !v.length))) continue;
        c[f] = v;
      }
      out[k] = c;
    }
    return JSON.stringify(out);
  }

  // Does the editor hold changes that aren't on the site yet?
  async function editorHasUnpublished() {
    if (!onEditor || typeof placesData !== 'object' || typeof REGION !== 'object') return false;
    if (window.DMNotes && DMNotes.changed()) return true;
    if (typeof PartyTool !== 'undefined' && PartyTool.unpublished()) return true;
    if (typeof FactionTool !== 'undefined' && FactionTool.unpublished()) return true;
    if (window.DMNotes && DMNotes.unlocked()) {
      const now = {};
      for (const [k, p] of Object.entries(placesData)) if (p.hidden) { const { hidden, ...rest } = p; now[k] = rest; }
      if (normalised(now) !== normalised(DMNotes.hiddenPublished())) return true;
    }
    try {
      const live = await (await fetch(REGION.places, { cache: 'no-cache' })).json();
      return normalised(live) !== normalised(placesData);
    } catch { return true; }   // can't tell: ask, to be safe
  }

  // the editor's world switcher asks the same question before leaving
  if (onEditor) window.editorHasUnpublished = editorHasUnpublished;

  async function logOut() {
    if (onDmPage && await editorHasUnpublished()
      && !confirm("You have changes in the editor that aren't published yet. Log out and lose them?")) return;
    setLoggedIn(false);
    if (onDmPage) leaveDmPage();
    else render();
  }

  // Not logged in on a DM page (a refresh, an old link): go to the map instead
  if (onDmPage && canRemember && !loggedIn()) {
    leaveDmPage();
    return;
  }

  const corner = h('nav', 'dm-corner');
  corner.setAttribute('aria-label', 'DM');
  const header = document.querySelector('header');
  if (!header) return;
  header.append(corner);

  function render() {
    corner.replaceChildren();
    if (!loggedIn()) {
      const b = h('button', 'dm-corner-link', 'DM login');
      b.type = 'button';
      b.addEventListener('click', openLogin);
      corner.append(b);
      return;
    }
    const here = location.pathname;
    const links = [
      ['Editor', new URL(`editor/index.html?region=${encodeURIComponent(regionKey())}`, root), '/editor/'],
      ['Manage regions', new URL('manage/index.html', root), '/manage/'],
    ];
    for (const [label, url, folder] of links) {
      if (here.includes(folder)) continue;   // no link to the page you're on
      const a = h('a', 'dm-corner-link', label);
      a.href = url.href;
      corner.append(a);
    }
    const out = h('button', 'dm-corner-link dm-corner-out', 'Log out');
    out.type = 'button';
    out.addEventListener('click', logOut);
    corner.append(out);
  }

  // ---------- Login dialog ----------

  let dialog = null;
  function openLogin() {
    if (!dialog) {
      dialog = h('dialog', 'site-dialog');
      dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
      document.body.append(dialog);
    }
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const form = h('form', 'publish-form');
    const lab = h('label', 'field');
    lab.append(h('span', null, 'Password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    lab.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', 'Log in');
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit);
    form.append(lab, msg, actions);
    dialog.append(close, h('h2', 'dialog-title', 'DM login'),
      h('p', 'dialog-text', 'For the Dungeon Master: shows the links to the editing pages on this device.'), form);
    dialog.showModal();
    setTimeout(() => pw.focus(), 0);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      msg.hidden = true;
      try {
        const res = await fetch(CHECK_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password: pw.value }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(res.status === 404 ? 'DM login only works on the live site.' : out.error || `Login failed (error ${res.status}).`);
        setLoggedIn(true);
        dialog.close();
        render();
      } catch (err) {
        msg.textContent = err.message === 'Failed to fetch' ? "Couldn't reach the site. Check your connection and try again." : err.message;
        msg.hidden = false;
        submit.disabled = false;
        pw.select();
      }
    });
  }

  // Drawn once the page's own scripts have run, so the Editor link knows the page's region
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
  // Logging in or out in another tab updates this one
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    if (onDmPage && !loggedIn()) leaveDmPage();
    else render();
  });
})();
