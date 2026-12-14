// Shared by the upload functions in netlify/functions:
// password check, GitHub API calls and one-commit publishing.
//
// Netlify environment variables (Site configuration › Environment variables):
//   UPLOAD_PASSWORD  password asked for when publishing
//   GITHUB_TOKEN     fine-grained token with "Contents: Read and write" on the repo
//   GITHUB_REPO      e.g. Cilviper1/Morthia_Website
//   GITHUB_BRANCH    the branch Netlify deploys (default: main)

import { createHash, timingSafeEqual } from 'node:crypto';

export const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export const branch = () => process.env.GITHUB_BRANCH || 'main';

export function missingSetup() {
  const { UPLOAD_PASSWORD, GITHUB_TOKEN, GITHUB_REPO } = process.env;
  if (!UPLOAD_PASSWORD || !GITHUB_TOKEN || !GITHUB_REPO) {
    return json(500, { error: 'Uploads are not set up yet: UPLOAD_PASSWORD, GITHUB_TOKEN and GITHUB_REPO must be set in Netlify.' });
  }
  return null;
}

// Returns a 401 Response for a wrong password (after a pause), or null if it's right
export async function checkPassword(given) {
  const a = createHash('sha256').update(String(given ?? '')).digest();
  const b = createHash('sha256').update(String(process.env.UPLOAD_PASSWORD)).digest();
  if (timingSafeEqual(a, b)) return null;
  await sleep(1000); // slow down guessing
  return json(401, { error: 'Wrong upload password' });
}

export async function readBody(req, maxBytes) {
  const raw = await req.text();
  if (raw.length > maxBytes) return { error: json(413, { error: 'The upload is too large' }) };
  try { return { input: JSON.parse(raw) }; } catch { return { error: json(400, { error: 'Bad request' }) }; }
}

export async function github(path, { method = 'GET', body, raw = false } = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'morthia-site-upload',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : null };
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

export function validWorldName(world) {
  return /^[A-Za-z0-9_-]{1,60}$/.test(world);
}

// The world must already exist in the repo: its folder has a places.json.
// Returns an error Response, or null if it exists.
export async function checkWorldExists(world) {
  const res = await github(`/contents/${encodeURIComponent(world)}/places.json?ref=${encodeURIComponent(branch())}`);
  if (res.ok) return null;
  return json(res.status === 404 ? 400 : 502, {
    error: res.status === 404 ? `There's no world called ${world} on the ${branch()} branch` : 'Could not reach GitHub',
  });
}

// Read a text file from the branch (null if missing)
export async function readFile(path) {
  const res = await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch())}`, { raw: true });
  return res.ok ? res.text : null;
}

// Every file on the branch: { files: [{ path, sha, mode }], top: Set of top-level names },
// or { error: Response }.
export async function listFiles() {
  const b = branch();
  const ref = await github(`/git/ref/heads/${encodeURIComponent(b)}`);
  if (!ref.ok) return { error: json(502, { error: `Could not read the ${b} branch on GitHub` }) };
  const commit = await github(`/git/commits/${ref.data.object.sha}`);
  if (!commit.ok) return { error: json(502, { error: 'Could not read the latest commit on GitHub' }) };
  const tree = await github(`/git/trees/${commit.data.tree.sha}?recursive=1`);
  if (!tree.ok || tree.data.truncated) return { error: json(502, { error: 'Could not list the files on GitHub' }) };
  return {
    files: tree.data.tree.filter(e => e.type === 'blob').map(({ path, sha, mode }) => ({ path, sha, mode })),
    top: new Set(tree.data.tree.filter(e => !e.path.includes('/')).map(e => e.path)),
  };
}

// Commit several changes in one commit. Each entry is one of:
//   { path, content, encoding: 'utf-8' | 'base64' }   write a file
//   { path, sha, mode }                                put an existing file here (a move)
//   { path, delete: true, mode }                       remove a file
// Returns a Response (error) or { sha, url }.
export async function commitFiles(files, message) {
  const b = branch();
  const ref = await github(`/git/ref/heads/${encodeURIComponent(b)}`);
  if (!ref.ok) return json(502, { error: `Could not read the ${b} branch on GitHub` });
  const parentSha = ref.data.object.sha;
  const parent = await github(`/git/commits/${parentSha}`);
  if (!parent.ok) return json(502, { error: 'Could not read the latest commit on GitHub' });

  const tree = [];
  for (const f of files) {
    if (f.delete) { tree.push({ path: f.path, mode: f.mode || '100644', type: 'blob', sha: null }); continue; }
    if (f.sha) { tree.push({ path: f.path, mode: f.mode || '100644', type: 'blob', sha: f.sha }); continue; }
    const blob = await github('/git/blobs', { method: 'POST', body: { content: f.content, encoding: f.encoding || 'utf-8' } });
    if (!blob.ok) return json(502, { error: `Could not save ${f.path} to GitHub` });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.data.sha });
  }

  const newTree = await github('/git/trees', { method: 'POST', body: { base_tree: parent.data.tree.sha, tree } });
  if (!newTree.ok) return json(502, { error: 'Could not prepare the GitHub commit' });

  const commit = await github('/git/commits', {
    method: 'POST',
    body: { message, tree: newTree.data.sha, parents: [parentSha] },
  });
  if (!commit.ok) return json(502, { error: 'Could not create the GitHub commit' });

  const update = await github(`/git/refs/heads/${encodeURIComponent(b)}`, {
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
  return { sha: commit.data.sha, url: `https://github.com/${process.env.GITHUB_REPO}/commit/${commit.data.sha}` };
}
