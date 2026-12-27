// DM login, shown in the top corner of every page, and the one way every DM action
// reaches the server (window.DMAuth).
//
// Visitors see "DM login" there, and "Make my own site!" (how to make your own copy of the site:
// make-your-own/) in the corner opposite, top left. The DM enters the password once; the server
// (netlify/functions/dm-login.mjs) checks it and hands back a signed session that lasts
// 30 days. Only that session is kept in this browser (localStorage "dm-session"), never
// the password. While it's in date the corner shows the DM's links (Editor, Manage
// regions) and Log out, and every DM action sends it instead of a password.
// If the server says the session has run out, the login box opens again and the action
// carries on once the DM has logged in (no work is lost).
//
// DM-only pages (Editor, Manage regions) send anyone who isn't logged in to the world's
// map (or the Regions page), and so does Log out.
//
// window.DMAuth:
//   loggedIn()                  true while this browser holds an in-date session
//   post(url, body)             POST body + the session to a Netlify Function; resolves
//                               with its JSON reply, or throws an Error with a message
//                               for the DM (logging in again first if needed)
//   actionForm(options)         the standard form inside a DM dialog: fields, an error
//                               line and a submit button that runs an action (see below)
//   openDialog(dialog, ...content)   fill a DM dialog (a ✕ comes first) and open it
//   newDialog()                 an empty one, added to the page
//   button(label, cls, onClick) a button for one
//   onChange(fn)                fn() runs whenever the DM logs in or out (in any tab)
//   login(text)                 open the login box; resolves when logged in, rejects if closed
//
// Needs regions.js on the page (for the region in the Editor link, and makeEl).
//
// PLANNED: more than one DM login (player-specific or co-DM accounts) would need named
// accounts on the server; today there is a single DM password.

(() => {
  const KEY = 'dm-session';          // { session, expires } as JSON
  const OLD_KEY = 'dm-login';        // the old "logged in" flag (no session): cleared
  const LOGIN_URL = '/.netlify/functions/dm-login';
  const root = new URL('.', document.currentScript.src);   // the site's root folder
  const h = makeEl;

  // ---------- The session in this browser ----------

  function stored() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
  }
  const session = () => {
    const s = stored();
    return s && typeof s.session === 'string' && s.expires > Date.now() ? s.session : null;
  };
  const loggedIn = () => !!session();
  // If the browser won't keep the login (storage blocked), DM pages stay open rather than lock the DM out
  const canRemember = (() => {
    try { localStorage.setItem('dm-login-test', '1'); localStorage.removeItem('dm-login-test'); return true; } catch { return false; }
  })();
  let memory = null;   // the session, when the browser won't store it (private mode)
  function keep(s) {
    memory = s;
    try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* kept in memory only */ }
    changed();
  }
  const current = () => session() || (memory && memory.expires > Date.now() ? memory.session : null);
  try { localStorage.removeItem(OLD_KEY); } catch { /* nothing to clear */ }

  const listeners = new Set();
  function changed() { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }

  // ---------- Talking to the server ----------

  // POST to a DM-only function with the session. Throws an Error whose message is
  // ready to show the DM.
  async function post(url, body, retried = false) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, session: current() }),
      });
    } catch {
      throw new Error("Couldn't reach the site. Check your connection and try again.");
    }
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 && out.code === 'login-expired' && !retried) {
      keep(null);
      await login('Your DM login has run out. Log in again and this will carry on.');
      return post(url, body, true);
    }
    if (!res.ok) {
      if (res.status === 404) throw new Error("This only works on the live site, once it's set up in Netlify.");
      if (res.status === 413) throw new Error('That is too large to upload.');
      throw new Error(out.error || `Something went wrong (error ${res.status}).`);
    }
    return out;
  }

  // ---------- DM dialogs ----------

  function newDialog(cls = '') {
    const dialog = h('dialog', `site-dialog ${cls}`.trim());
    document.body.append(dialog);
    return dialog;
  }
  function fillDialog(dialog, onClose, ...content) {
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', onClose);
    dialog.replaceChildren(close, ...content);
    if (!dialog.open) dialog.showModal();
  }
  const openDialog = (dialog, ...content) => fillDialog(dialog, () => dialog.close(), ...content);
  function button(label, cls, onClick) {
    const b = h('button', `btn ${cls || ''}`.trim(), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  // The form inside a DM dialog: optional fields, an error line, a submit button and
  // (with onCancel) a Cancel button. On submit: check() may return a problem to show;
  // then action() runs (usually a post()) and onDone(result) after it succeeds.
  // Errors from either are shown in the form. canSubmit() (optional) keeps the button
  // off until it's true; call refresh() when what it depends on changes.
  //   const { form, refresh } = DMAuth.actionForm({ label: 'Publish', action, onDone })
  function actionForm({ label, busyLabel = 'Publishing…', fields = [], onCancel, check, canSubmit, action, onDone }) {
    const form = h('form', 'publish-form');
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    msg.setAttribute('role', 'alert');
    const submit = h('button', 'btn btn-primary', label);
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit);
    if (onCancel) {
      actions.append(button('Cancel', 'btn-secondary', onCancel));
    }
    form.append(...fields, msg, actions);
    let busy = false;
    const refresh = () => { submit.disabled = busy || (canSubmit ? !canSubmit() : false); };
    const fail = (text) => { msg.textContent = text; msg.hidden = false; };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy || (canSubmit && !canSubmit())) return;
      const problem = check ? check() : null;
      if (problem) { fail(problem); return; }
      busy = true;
      refresh();
      submit.textContent = busyLabel;
      msg.hidden = true;
      try {
        const result = await action();
        await onDone?.(result);
      } catch (err) {
        fail(err.message);
      } finally {
        busy = false;
        submit.textContent = label;
        refresh();
      }
    });
    refresh();
    return { form, submit, refresh };
  }

  // ---------- Login box ----------

  let dialog = null;
  let waiting = [];   // login() calls waiting for this box: [{ resolve, reject }]

  function login(text = 'For the Dungeon Master: log in once on this device to edit and publish.') {
    return new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      openLogin(text);
    });
  }

  // The box fades out before it closes (style.css .login-dialog.closing; the same time there)
  const FADE_MS = 200;
  let closing = 0;
  function closeLogin() {
    if (closing || !dialog.open) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { dialog.close(); return; }
    dialog.classList.add('closing');
    dialog.inert = true;   // no more typing or clicking in it
    closing = setTimeout(() => { stopClosing(); dialog.close(); }, FADE_MS);
  }
  function stopClosing() {
    clearTimeout(closing);
    closing = 0;
    dialog.classList.remove('closing');
    dialog.inert = false;
  }

  function openLogin(text) {
    if (!dialog) {
      dialog = newDialog('login-dialog');
      dialog.addEventListener('click', (e) => { if (e.target === dialog) closeLogin(); });
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); closeLogin(); });   // Esc
      // closed without logging in: anything waiting gives up
      dialog.addEventListener('close', () => {
        const left = waiting;
        waiting = [];
        if (!loggedIn() && !current()) left.forEach((w) => w.reject(new Error('Not logged in, so nothing was changed.')));
      });
    }
    stopClosing();   // asked for again while it was fading out
    const lab = h('label', 'field');
    lab.append(h('span', null, 'Password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    lab.append(pw);
    const { form } = actionForm({
      label: 'Log in',
      busyLabel: 'Logging in…',
      fields: [lab],
      action: async () => {
        let res;
        try {
          res = await fetch(LOGIN_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ password: pw.value }),
          });
        } catch {
          throw new Error("Couldn't reach the site. Check your connection and try again.");
        }
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          pw.select();
          throw new Error(res.status === 404 ? 'DM login only works on the live site.' : out.error || `Login failed (error ${res.status}).`);
        }
        return out;
      },
      onDone: (out) => {
        keep({ session: out.session, expires: out.expires });
        const done = waiting;
        waiting = [];
        closeLogin();
        done.forEach((w) => w.resolve());
      },
    });
    fillDialog(dialog, closeLogin, h('h2', 'dialog-title', 'DM login'), h('p', 'dialog-text', text), form);
    setTimeout(() => pw.focus(), 0);
  }

  window.DMAuth = {
    loggedIn: () => !!current(),
    post,
    actionForm,
    newDialog,
    openDialog,
    button,
    login,
    onChange: (fn) => listeners.add(fn),
  };

  // ---------- DM-only pages ----------

  // The region this page is about, for the Editor link
  function regionKey() {
    const asked = new URLSearchParams(location.search).get('region');
    if (asked && typeof REGIONS === 'object' && REGIONS[asked]) return asked;
    if (typeof REGION_KEY !== 'undefined' && REGION_KEY) return REGION_KEY;
    return typeof DEFAULT_REGION !== 'undefined' ? DEFAULT_REGION : '';
  }

  const onEditor = /\/editor\//.test(location.pathname);
  const onDmPage = onEditor || /\/manage\//.test(location.pathname);

  // A DM-only world's page (regions.js dmOnly): the world its link asks for is one
  const askedWorld = typeof REGIONS === 'object' ? REGIONS[new URLSearchParams(location.search).get('region')] : null;
  const onDmOnlyWorld = !!(askedWorld && askedWorld.dmOnly);
  const loggedInAtLoad = loggedIn();
  const leaveFor = (url) => { if (window.PageFade) PageFade.go(url, { replace: true }); else location.replace(url); };   // page-fade.js
  const leaveDmOnlyWorld = () => leaveFor(new URL('index.html', root).href);
  // Its link opened by someone not logged in shows no such world: once they log in, show it
  listeners.add(() => { if (onDmOnlyWorld && !onDmPage && !loggedInAtLoad && loggedIn()) location.reload(); });

  // The editor goes to its world's map; Manage regions (and a DM-only world) goes to the Regions page
  function leaveDmPage() {
    const target = onEditor && !onDmOnlyWorld
      ? new URL(`world/index.html?region=${encodeURIComponent(regionKey())}`, root)
      : new URL('index.html', root);
    leaveFor(target.href);
  }

  // Does the editor hold changes that aren't on the site yet? Each editor tool answers
  // for itself; places are compared with the live file (normalisePlaces, regions.js).
  async function editorHasUnpublished() {
    if (!onEditor || typeof placesData !== 'object' || typeof REGION !== 'object') return false;
    if (window.DMNotes && DMNotes.changed()) return true;
    if (typeof PartyTool !== 'undefined' && PartyTool.unpublished()) return true;
    if (typeof FactionTool !== 'undefined' && FactionTool.unpublished()) return true;
    if (typeof EncounterTool !== 'undefined' && EncounterTool.unpublished()) return true;
    if (typeof FogTool !== 'undefined' && FogTool.unpublished()) return true;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (window.DMNotes && DMNotes.unlocked()) {
      const now = {};
      for (const [k, p] of Object.entries(placesData)) if (p.hidden) now[k] = p;
      if (!same(normalisePlaces(now), normalisePlaces(DMNotes.hiddenPublished()))) return true;
    }
    try {
      const live = await Live.load(REGION.places, { latest: true });
      return !same(normalisePlaces(live, { skipHidden: true }), normalisePlaces(placesData, { skipHidden: true }));
    } catch { return true; }   // can't tell: ask, to be safe
  }

  // the editor's world switcher asks the same question before leaving
  if (onEditor) window.editorHasUnpublished = editorHasUnpublished;

  async function logOut() {
    if (onDmPage && await editorHasUnpublished()
      && !confirm("You have changes in the editor that aren't published yet. Log out and lose them?")) return;
    keep(null);
    if (onDmPage) leaveDmPage();
    else if (onDmOnlyWorld) leaveDmOnlyWorld();
  }

  // Not logged in on a DM page (a refresh, an old link, a session that ran out): go to the map instead
  if (onDmPage && canRemember && !loggedIn()) {
    leaveDmPage();
    return;
  }

  // ---------- The corner of the header ----------

  const corner = h('nav', 'dm-corner');
  corner.setAttribute('aria-label', 'DM');

  // The Styles & Colours button (palette.js), beside the login
  const palette = () => (window.SitePalette ? [SitePalette.button()] : []);

  function render() {
    corner.replaceChildren();
    corner.classList.toggle('dm-corner-guest', !DMAuth.loggedIn());
    if (!DMAuth.loggedIn()) {
      const b = h('button', 'dm-corner-link', 'DM login');
      b.type = 'button';
      b.addEventListener('click', () => login().catch(() => { /* closed */ }));
      // ...and in the opposite corner, top left, how to make your own copy of the site (make-your-own/)
      const own = h('a', 'dm-corner-link dm-corner-own', 'Make my own site!');
      own.href = new URL('make-your-own/index.html', root).href;
      if (location.pathname.includes('/make-your-own/')) own.setAttribute('aria-current', 'page');
      const right = h('span', 'dm-corner-right');
      right.append(b, ...palette());
      corner.append(own, right);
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
    corner.append(out, ...palette());
  }
  listeners.add(render);

  // Drawn once the page's own scripts have run, so the Editor link knows the page's region
  function start() {
    const header = document.querySelector('header');
    if (header) { header.append(corner); render(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  // Logging in or out in another tab updates this one
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    if (onDmPage && canRemember && !loggedIn()) leaveDmPage();
    else if (onDmOnlyWorld && !loggedIn()) leaveDmOnlyWorld();
    else changed();
  });
  // A session that runs out while a page is open: the corner goes back to "DM login"
  setInterval(() => { if (!DMAuth.loggedIn() && corner.querySelector('.dm-corner-out')) changed(); }, 60_000);
})();
