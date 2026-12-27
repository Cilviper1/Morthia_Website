// What's current: a list of the map data on GitHub, so pages can show a publish straight
// away instead of waiting for Netlify to rebuild the site (functions/live.mjs, live.js).
//
// The list is kept in Netlify Blobs: { commit, at, regions, maps, files }
//   files: { "worlds/Morthia/party.json": "<its sha>", ... }   only what isLive() allows
//   maps:  { "Morthia": "8192x6144", ... }                     the size of map the data is for
//   regions: regions.js's sha, which maps came from
// Every publish writes it anew (rememberCommit). Changes pushed to GitHub any other way are
// noticed within FRESH_MS, so it can never stay wrong for long. GitHub is the only place the
// data itself is kept.

import { getStore } from '@netlify/blobs';
import { branch, github } from './github.mjs';
import { readRegions } from './regions.mjs';

const FRESH_MS = 60_000;     // then GitHub is asked whether anything has changed
const HURRY_MS = 5_000;      // the same, for the editor (it asks for the very latest)

// Only these are ever listed or handed out. Everything else in the repo, Documents/ above
// all, stays private: nothing outside this list may be added without checking it's public.
const DATA = /^worlds\/[A-Za-z0-9_-]{1,60}\/(places|history|party|factions|encounters|fog)\.json$/;
const PICTURE = /^worlds\/[A-Za-z0-9_-]{1,60}\/(party|encounters\/[a-z0-9-]{1,40})\/[a-z0-9-]{1,40}\.(jpg|png|webp)$/;
const STYLES = ['styles.js', 'styles-history.json'];

export const isLive = (path) => DATA.test(path) || PICTURE.test(path) || STYLES.includes(path);
// Does a change to this file need the site rebuilt? Not map data (always read through the
// list) or private files (never on the site). The styles do: pages draw with styles.js first.
export const rebuildFor = (path) => !DATA.test(path) && !PICTURE.test(path) && !path.startsWith('Documents/');

const KEY = 'index';
const store = () => getStore({ name: 'live', consistency: 'strong' });

// The sizes of the maps, from regions.js's region list
const mapSizes = (text) => Object.fromEntries(Object.entries(readRegions(text)?.regions || {}).map(([name, r]) => [name, `${r.width}x${r.height}`]));

// Make the list for a commit's files (before: the last one). null if GitHub can't be read
async function listFor(commit, treeSha, before) {
  const tree = await github(`/git/trees/${treeSha}?recursive=1`);
  if (!tree.ok || tree.data.truncated) return null;
  const files = {};
  let regions = null;
  for (const f of tree.data.tree) {
    if (f.type !== 'blob') continue;
    if (f.path === 'regions.js') regions = f.sha;
    if (isLive(f.path)) files[f.path] = f.sha;
  }
  let { maps } = before || {};
  if (!maps || before.regions !== regions) {
    const text = regions && await github(`/git/blobs/${regions}`, { raw: true });
    if (!text || !text.ok) return null;
    maps = mapSizes(text.text);
  }
  return { commit, at: Date.now(), regions, maps, files };
}

// After a publish. If this fails the publish still stands: the list catches up by itself
export async function rememberCommit(commit, treeSha) {
  try {
    const kept = await store().get(KEY, { type: 'json' });
    const list = await listFor(commit, treeSha, kept);
    if (list) await store().setJSON(KEY, list);
  } catch (e) { console.warn('Live list not updated:', e.message); }
}

// The list as it stands, checked with GitHub if it's old. null if there's none to be had
export async function currentList(hurry = false) {
  const kept = await store().get(KEY, { type: 'json' });
  const age = kept ? Date.now() - kept.at : Infinity;
  if (age < (hurry ? HURRY_MS : FRESH_MS)) return kept;
  try {
    const ref = await github(`/git/ref/heads/${encodeURIComponent(branch())}`);
    if (!ref.ok) return kept;
    const { sha } = ref.data.object;
    let list = kept && kept.commit === sha ? { ...kept, at: Date.now() } : null;
    if (!list) {
      const commit = await github(`/git/commits/${sha}`);
      list = commit.ok ? await listFor(sha, commit.data.tree.sha, kept) : null;
    }
    if (!list) return kept;
    // something published while this was looking is newer
    const now = await store().get(KEY, { type: 'json' });
    if (now && now.at > (kept ? kept.at : 0) && now.commit !== list.commit) return now;
    await store().setJSON(KEY, list);
    return list;
  } catch (e) {
    console.warn('Live list not checked:', e.message);
    return kept;
  }
}
