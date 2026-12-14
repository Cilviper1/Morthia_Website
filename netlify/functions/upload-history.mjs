// Netlify Function: publish a world's history uploaded from its History page.
//
// POST /.netlify/functions/upload-history
//   { world, password, history, docxBase64? }
//
// Checks the password, checks the history data again on the server, then commits
// <World>/history.json (and the original Word file) to GitHub in one commit.
// Netlify redeploys from that commit, so everyone sees the new history.
//
// Netlify environment variables (Site configuration › Environment variables):
//   UPLOAD_PASSWORD  password asked for when publishing
//   GITHUB_TOKEN     fine-grained token with "Contents: Read and write" on the repo
//   GITHUB_REPO      e.g. Cilviper1/Morthia_Website
//   GITHUB_BRANCH    the branch Netlify deploys (default: main)

import { createHash, timingSafeEqual } from 'node:crypto';

const ALLOWED_TAGS = new Set(['p', 'strong', 'em', 'b', 'i', 'br', 'ul', 'ol', 'li', 'h4']);
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_DOCX_BYTES = 4 * 1024 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function passwordOk(given, expected) {
  const a = createHash('sha256').update(String(given ?? '')).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

function str(v, max, field) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new Error(`${field} must be text`);
  if (v.length > max) throw new Error(`${field} is too long`);
  return v;
}

function safeHtml(v, field) {
  const s = str(v, 200000, field);
  for (const m of s.matchAll(/<\/?\s*([a-zA-Z0-9]+)[^>]*>/g)) {
    if (!ALLOWED_TAGS.has(m[1].toLowerCase())) throw new Error(`${field} contains a <${m[1]}> tag, which isn't allowed`);
    if (/\s[a-z-]+\s*=/i.test(m[0])) throw new Error(`${field} contains HTML attributes, which aren't allowed`);
  }
  return s;
}

// Rebuild the history with only the fields the site uses
function cleanHistory(h, world) {
  if (!h || typeof h !== 'object' || !Array.isArray(h.eras)) throw new Error('History data is missing its eras');
  const title = str(h.title, 300, 'Title');
  const escaped = world.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`\\b${escaped}\\b`, 'i').test(title)) throw new Error(`The Title must name ${world}`);
  if (h.world && h.world !== world) throw new Error(`This history belongs to ${h.world}, not ${world}`);
  if (!h.eras.length) throw new Error('The history has no eras');
  if (h.eras.length > 200) throw new Error('Too many eras');

  let eventCount = 0;
  const eras = h.eras.map((e, i) => {
    const name = str(e.name, 300, `Era ${i + 1} name`);
    if (!name.trim()) throw new Error(`Era ${i + 1} has no name`);
    const events = (Array.isArray(e.events) ? e.events : []).map((ev, j) => {
      if (++eventCount > 5000) throw new Error('Too many events');
      return {
        id: str(ev.id, 200, 'Event id'),
        year: str(ev.year, 100, 'Event year'),
        title: str(ev.title, 300, 'Event title'),
        body: safeHtml(ev.body, `"${ev.title || `Event ${j + 1}`}"`),
      };
    });
    return {
      id: str(e.id, 200, 'Era id'),
      name,
      span: str(e.span, 200, 'Era dates'),
      summary: safeHtml(e.summary, `"${name}" overview`),
      events,
    };
  });
  return { title, world, eras };
}

async function github(path, { method = 'GET', body } = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'morthia-history-upload',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });

  const { UPLOAD_PASSWORD, GITHUB_TOKEN, GITHUB_REPO } = process.env;
  const branch = process.env.GITHUB_BRANCH || 'main';
  if (!UPLOAD_PASSWORD || !GITHUB_TOKEN || !GITHUB_REPO) {
    return json(500, { error: 'Uploads are not set up yet: UPLOAD_PASSWORD, GITHUB_TOKEN and GITHUB_REPO must be set in Netlify.' });
  }

  const raw = await req.text();
  if (raw.length > MAX_JSON_BYTES + MAX_DOCX_BYTES * 1.4) return json(413, { error: 'The upload is too large' });
  let input;
  try { input = JSON.parse(raw); } catch { return json(400, { error: 'Bad request' }); }

  if (!passwordOk(input.password, UPLOAD_PASSWORD)) {
    await sleep(1000); // slow down guessing
    return json(401, { error: 'Wrong upload password' });
  }

  const world = String(input.world || '');
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(world)) return json(400, { error: 'Unknown world' });

  let history;
  try {
    history = cleanHistory(input.history, world);
  } catch (err) {
    return json(400, { error: err.message });
  }
  const historyText = JSON.stringify(history, null, 2) + '\n';
  if (Buffer.byteLength(historyText) > MAX_JSON_BYTES) return json(413, { error: 'The history is too large' });

  let docx = null;
  if (input.docxBase64) {
    docx = String(input.docxBase64);
    if (!/^[A-Za-z0-9+/=]+$/.test(docx)) return json(400, { error: 'The Word file was not sent correctly' });
    if (docx.length * 0.75 > MAX_DOCX_BYTES) return json(413, { error: 'The Word file is too large' });
  }

  // The world must already exist in the repo (its folder has a places.json)
  const exists = await github(`/contents/${encodeURIComponent(world)}/places.json?ref=${encodeURIComponent(branch)}`);
  if (!exists.ok) {
    return json(exists.status === 404 ? 400 : 502, {
      error: exists.status === 404 ? `There's no world called ${world} on the ${branch} branch` : 'Could not reach GitHub',
    });
  }

  // One commit with history.json (+ the original .docx)
  const ref = await github(`/git/ref/heads/${encodeURIComponent(branch)}`);
  if (!ref.ok) return json(502, { error: `Could not read the ${branch} branch on GitHub` });
  const parentSha = ref.data.object.sha;
  const parent = await github(`/git/commits/${parentSha}`);
  if (!parent.ok) return json(502, { error: 'Could not read the latest commit on GitHub' });

  const tree = [];
  const blob = await github('/git/blobs', { method: 'POST', body: { content: historyText, encoding: 'utf-8' } });
  if (!blob.ok) return json(502, { error: 'Could not save history.json to GitHub' });
  tree.push({ path: `${world}/history.json`, mode: '100644', type: 'blob', sha: blob.data.sha });

  if (docx) {
    const docBlob = await github('/git/blobs', { method: 'POST', body: { content: docx, encoding: 'base64' } });
    if (!docBlob.ok) return json(502, { error: 'Could not save the Word file to GitHub' });
    tree.push({ path: `Documents/${world}/History of ${world}.docx`, mode: '100644', type: 'blob', sha: docBlob.data.sha });
  }

  const newTree = await github('/git/trees', { method: 'POST', body: { base_tree: parent.data.tree.sha, tree } });
  if (!newTree.ok) return json(502, { error: 'Could not prepare the GitHub commit' });

  const nEvents = history.eras.reduce((n, e) => n + e.events.length, 0);
  const commit = await github('/git/commits', {
    method: 'POST',
    body: {
      message: `Update ${world} history (${history.eras.length} eras, ${nEvents} events)\n\nUploaded from the ${world} History page.`,
      tree: newTree.data.sha,
      parents: [parentSha],
    },
  });
  if (!commit.ok) return json(502, { error: 'Could not create the GitHub commit' });

  const update = await github(`/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: 'PATCH',
    body: { sha: commit.data.sha, force: false },
  });
  if (!update.ok) {
    return json(update.status === 422 ? 409 : 502, {
      error: update.status === 422
        ? 'Someone else changed the site at the same moment. Please publish again.'
        : 'Could not update the branch on GitHub',
    });
  }

  return json(200, {
    ok: true,
    commit: commit.data.sha,
    url: `https://github.com/${GITHUB_REPO}/commit/${commit.data.sha}`,
    branch,
    eras: history.eras.length,
    events: nEvents,
  });
};
