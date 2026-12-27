// Shared by the Netlify Functions in netlify/functions: the DM's login (password and
// session), GitHub API calls and one-commit publishing.
//
// Netlify environment variables (Site configuration › Environment variables):
//   UPLOAD_PASSWORD  the DM's password (DM login)
//   GITHUB_TOKEN     fine-grained token with "Contents: Read and write" on the repo
//   GITHUB_REPO      e.g. Cilviper1/Morthia_Website
//   GITHUB_BRANCH    the branch Netlify deploys (default: main)
//   SESSION_SECRET   optional: signs DM login sessions. Without it, sessions are signed
//                    with a key made from UPLOAD_PASSWORD and GITHUB_TOKEN.
//
// How the DM is recognised: DM login (dm-login.mjs) checks the password once and hands
// back a signed session that lasts SESSION_DAYS. Every other function takes that session
// (checkAuth). Sessions are never stored on the server: the signature proves the server
// made one, and changing UPLOAD_PASSWORD, GITHUB_TOKEN or SESSION_SECRET ends them all.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { branch, github } from './github.mjs';
import { isLive, rebuildFor, rememberCommit } from './live.mjs';

export { branch, github, readFile } from './github.mjs';

export const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function missingSetup() {
  const { UPLOAD_PASSWORD, GITHUB_TOKEN, GITHUB_REPO } = process.env;
  if (!UPLOAD_PASSWORD || !GITHUB_TOKEN || !GITHUB_REPO) {
    return json(500, { error: 'Uploads are not set up yet: UPLOAD_PASSWORD, GITHUB_TOKEN and GITHUB_REPO must be set in Netlify.' });
  }
  return null;
}

// After a wrong password, that visitor (their IP address) can't try any password
// for 5 minutes. Other visitors aren't affected, so nobody can lock the DM out by
// guessing. The time of each address's last wrong guess is kept in Netlify Blobs,
// so it holds across every function instance; addresses are stored only as a hash.
// If Blobs can't be reached, the check still works, just without the 5-minute wait.
const LOCK_MS = 5 * 60 * 1000;

// The Blobs key for the visitor making this request
function lockKey(req, context) {
  const ip = context?.ip || req?.headers?.get('x-nf-client-connection-ip') || 'unknown';
  return 'wrong-' + createHash('sha256').update(String(ip)).digest('hex').slice(0, 32);
}

function lockStore() {
  try { return getStore({ name: 'upload-password-lock', consistency: 'strong' }); }
  catch (e) { console.warn('Password lock unavailable:', e.message); return null; }
}

function minutes(ms) {
  const m = Math.ceil(ms / 60000);
  return `${m} minute${m === 1 ? '' : 's'}`;
}

// Returns an error Response (wrong password, or still locked), or null if the password is right.
// Pass the function's request and context, so the lock applies to this visitor only.
export async function checkPassword(given, req, context) {
  const store = lockStore();
  const key = lockKey(req, context);
  if (store) {
    let last = null;
    try { last = await store.get(key, { type: 'json' }); }
    catch (e) { console.warn('Password lock unavailable:', e.message); }
    const wait = last && Number.isFinite(last.at) ? last.at + LOCK_MS - Date.now() : 0;
    if (wait > 0) {
      // Locked: the password isn't even checked, so guessing gains nothing
      return new Response(JSON.stringify({
        error: `A wrong password was entered from here recently. Please try again in ${minutes(wait)}.`,
      }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'retry-after': String(Math.ceil(wait / 1000)) },
      });
    }
  }

  const a = createHash('sha256').update(String(given ?? '')).digest();
  const b = createHash('sha256').update(String(process.env.UPLOAD_PASSWORD)).digest();
  if (timingSafeEqual(a, b)) return null;

  let locked = false;
  if (store) {
    try { await store.setJSON(key, { at: Date.now() }); locked = true; }
    catch (e) { console.warn('Password lock unavailable:', e.message); }
  }
  await sleep(1000);
  return json(401, { error: locked ? `Wrong password. You can try again in ${minutes(LOCK_MS)}.` : 'Wrong password' });
}

// ---------- DM sessions ----------

export const SESSION_DAYS = 30;

// The signing key. Made from secrets an outsider can't know, so a session can't be forged,
// and a copied session can't be used to guess the password offline.
function sessionKey() {
  const secret = process.env.SESSION_SECRET
    || `${process.env.UPLOAD_PASSWORD}\n${process.env.GITHUB_TOKEN}`;
  return createHash('sha256').update(`dm-session\n${secret}`).digest();
}

const sign = (payload) => createHmac('sha256', sessionKey()).update(payload).digest('base64url');

// A new session: "dm.<expiry time in ms>.<signature>". Returns { session, expires }.
export function createSession(now = Date.now()) {
  const expires = now + SESSION_DAYS * 24 * 60 * 60 * 1000;
  const payload = `dm.${expires}`;
  return { session: `${payload}.${sign(payload)}`, expires };
}

// Is this a session the server made, still in date?
export function validSession(session, now = Date.now()) {
  const m = typeof session === 'string' && session.length < 200 && session.match(/^(dm\.(\d{13}))\.([A-Za-z0-9_-]{43})$/);
  if (!m) return false;
  const a = Buffer.from(sign(m[1])), b = Buffer.from(m[3]);
  return a.length === b.length && timingSafeEqual(a, b) && Number(m[2]) > now;
}

// Who a DM-only function lets in (dmFunction, below). input is the request's JSON: a valid
// input.session lets the DM in. (A password still works too, with the same 5-minute lock
// as DM login, for scripts.) Returns an error Response, or null if it's the DM.
// An out-of-date or unrecognised session gets code "login-expired", so the page can
// ask the DM to log in again and carry on (dm-login.js).
export async function checkAuth(input, req, context) {
  if (input && input.session != null) {
    if (validSession(input.session)) return null;
    return json(401, { error: 'Your DM login has run out. Please log in again.', code: 'login-expired' });
  }
  if (input && input.password != null) return checkPassword(input.password, req, context);
  return json(401, { error: 'Please log in as the DM first.', code: 'login-expired' });
}

export async function readBody(req, maxBytes) {
  const raw = await req.text();
  if (raw.length > maxBytes) return { error: json(413, { error: 'The upload is too large' }) };
  let input;
  try { input = JSON.parse(raw); } catch { return { error: json(400, { error: 'Bad request' }) }; }
  // every function expects an object (so input.world and the like can be read safely)
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: json(400, { error: 'Bad request' }) };
  return { input };
}

// Every function here is made with this. It takes a POST from the logged-in DM and runs
// run(input, world), which replies with a Response. Anyone else, or a bad request, is
// turned away first.
//   world: false       it isn't about one world, so none is looked for in the request
//   auth               who may use it (the default: the logged-in DM)
export function dmFunction(maxBytes, run, { world: aboutWorld = true, auth = checkAuth } = {}) {
  return async (req, context) => {
    if (req.method !== 'POST') return json(405, { error: 'Use POST' });
    const setup = missingSetup();
    if (setup) return setup;

    const { input, error } = await readBody(req, maxBytes);
    if (error) return error;
    const denied = await auth(input, req, context);
    if (denied) return denied;

    if (!aboutWorld) return run(input);
    const world = String(input.world || '');
    if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
    return run(input, world);
  };
}

export function validWorldName(world) {
  return /^[A-Za-z0-9_-]{1,60}$/.test(world);
}

// Everything a world has lives in worlds/<World>/ (see README.md)
export const worldFolder = (world) => `worlds/${world}/`;

// A world's private DM notes, keyed like places.json. Documents/ is never served by the site.
export const notesPath = (world) => `Documents/${world}/dm-notes.json`;
// A world's hidden (undiscovered) places, kept out of the public places.json
export const hiddenPath = (world) => `Documents/${world}/hidden-places.json`;
// A world's hidden (secret) factions, kept out of the public factions.json
export const hiddenFactionsPath = (world) => `Documents/${world}/hidden-factions.json`;
// A world's private DM notes on encounters: { "<encounter id>": "note" }
export const encounterNotesPath = (world) => `Documents/${world}/encounter-notes.json`;

// The world must already exist in the repo: its folder has a places.json.
// Returns an error Response, or null if it exists.
export async function checkWorldExists(world) {
  const res = await github(`/contents/worlds/${encodeURIComponent(world)}/places.json?ref=${encodeURIComponent(branch())}`);
  if (res.ok) return null;
  return json(res.status === 404 ? 400 : 502, {
    error: res.status === 404 ? `There's no world called ${world} on the ${branch()} branch` : 'Could not reach GitHub',
  });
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

// Commit several changes in one commit. Pages show changed map data straight away (live.mjs);
// Netlify only rebuilds the site when something else changed too. Each entry is one of:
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

  const rebuild = files.some((f) => rebuildFor(f.path));
  const commit = await github('/git/commits', {
    method: 'POST',
    body: { message: rebuild ? message : `${message}\n\n[skip netlify]`, tree: newTree.data.sha, parents: [parentSha] },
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
  if (files.some((f) => isLive(f.path))) await rememberCommit(commit.data.sha, newTree.data.sha);
  return { sha: commit.data.sha, url: `https://github.com/${process.env.GITHUB_REPO}/commit/${commit.data.sha}` };
}
