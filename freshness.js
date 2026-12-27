// After you publish places or history from this browser, Netlify takes a minute or two
// to redeploy. Until then the live site still serves the old file. This helper makes
// pages in this browser wait for the published version instead of loading old data.
//
//   await Freshness.markPublished(url, data)   // right after a successful publish
//   const data = await Freshness.load(url)     // instead of fetch(url) + res.json()
//
// The mark is a fingerprint (SHA-256) of the data as the server will keep it, stored in
// localStorage per file. Needs regions.js (normalisePlaces).
//
// PLANNED: the party, factions and encounters files (editor Party / Factions / Encounters
// tabs) could use this too,
// so reopening the editor straight after publishing them shows the new version. That
// needs the server to send back exactly what it saved, since it tidies those files.

const Freshness = (() => {
  const PREFIX = 'morthia-published:';
  const MAX_WAIT_MS = 10 * 60 * 1000;   // give up after 10 minutes
  const POLL_MS = 5000;

  const keyFor = (url) => PREFIX + new URL(url, location.href).pathname;

  // What the server keeps of the data, so a fingerprint matches the live file
  function normalise(data) {
    // places.json: { key: { place, coords, ... } } -> drop empty / unknown fields
    if (data && typeof data === 'object' && !Array.isArray(data) && !('eras' in data)) {
      return normalisePlaces(data);
    }
    // history.json: keep only what the server keeps
    if (data && Array.isArray(data.eras)) {
      return {
        title: data.title || '',
        eras: data.eras.map(e => ({
          id: e.id || '', name: e.name || '', span: e.span || '', summary: e.summary || '',
          events: (e.events || []).map(ev => ({ id: ev.id || '', year: ev.year || '', title: ev.title || '', body: ev.body || '' })),
        })),
      };
    }
    return data;
  }

  // JSON with sorted keys, so field order doesn't matter
  function canonical(v) {
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v);
  }

  async function digest(data) {
    const bytes = new TextEncoder().encode(canonical(normalise(data)));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function readMark(url) {
    try { return JSON.parse(localStorage.getItem(keyFor(url)) || 'null'); } catch { return null; }
  }
  function clearMark(url) {
    try { localStorage.removeItem(keyFor(url)); } catch { /* storage unavailable */ }
  }

  async function markPublished(url, data) {
    try {
      localStorage.setItem(keyFor(url), JSON.stringify({ hash: await digest(data), at: Date.now() }));
    } catch { /* storage unavailable: pages just load normally */ }
  }

  async function fetchJson(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // ---------- the waiting notice ----------
  let notice = null;
  function showNotice(text) {
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'freshness-notice';
      notice.setAttribute('role', 'status');
      (document.querySelector('header') || document.body).append(notice);
      window.PopUps?.show(notice, 'top');
    }
    notice.textContent = text;
  }
  function hideNotice() {
    if (!notice) return;
    const done = notice;
    notice = null;
    if (window.PopUps) PopUps.leave(done, () => done.remove()); else done.remove();
  }

  // Loads url fresh. If this browser just published to it, waits until the live
  // file matches what was published (or 10 minutes pass).
  async function load(url) {
    let data = await fetchJson(url);
    const mark = readMark(url);
    if (!mark) return data;
    if (Date.now() - mark.at > MAX_WAIT_MS) { clearMark(url); return data; }

    while (await digest(data) !== mark.hash) {
      const left = MAX_WAIT_MS - (Date.now() - mark.at);
      if (left <= 0) {
        clearMark(url);
        showNotice('Your latest publish is taking unusually long to go live. Showing the current version.');
        setTimeout(hideNotice, 8000);
        return data;
      }
      showNotice('Waiting for your latest publish to go live — this usually takes a minute or two…');
      await new Promise(r => setTimeout(r, POLL_MS));
      try { data = await fetchJson(url); } catch { /* keep waiting */ }
    }
    clearMark(url);
    hideNotice();
    return data;
  }

  return { load, markPublished, digest };
})();
