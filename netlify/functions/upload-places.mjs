// Netlify Function: publish a world's places.json from the map editor.
//
// POST /.netlify/functions/upload-places
//   { world, password, places }
//
// Checks the password, checks every place on the server, then commits
// worlds/<World>/places.json to GitHub. Netlify redeploys, so everyone sees the new map.
// Setup: see netlify/lib/publish.mjs for the environment variables.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, checkWorldExists, commitFiles, readFile, branch, worldFolder,
} from '../lib/publish.mjs';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PLACES = 10000;
const MAX_POINTS = 20000;
const TEXT_FIELDS = { place: 500, type: 200, region: 1000, leader: 10000, alias: 1000, description: 100000 };
// Same rules as the editor: no < > " ` in names and short fields, no < > in descriptions
const BLOCKED_IN_NAMES = /[<>"`]/;
const BLOCKED_IN_TEXT = /[<>]/;

function ring(r, label) {
  if (!Array.isArray(r) || r.length < 3) throw new Error(`${label} needs at least 3 points`);
  if (r.length > MAX_POINTS) throw new Error(`${label} has too many points`);
  return r.map((pt) => {
    if (!Array.isArray(pt) || pt.length !== 2 || !pt.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e6)) {
      throw new Error(`${label} has a point that isn't a pair of numbers`);
    }
    return [pt[0], pt[1]];
  });
}

// Rebuild every place with only the fields the site uses, in a stable order
function cleanPlaces(places) {
  if (!places || typeof places !== 'object' || Array.isArray(places)) throw new Error('Places data must be an object of places');
  const keys = Object.keys(places);
  if (!keys.length) throw new Error('There are no places to publish');
  if (keys.length > MAX_PLACES) throw new Error('Too many places');

  const out = {};
  for (const key of keys) {
    if (key.length > 500) throw new Error('A place name is too long');
    const badKey = key.match(BLOCKED_IN_NAMES);
    if (badKey) throw new Error(`"${key.replace(/[<>"`]/g, '?')}" can't contain ${badKey[0]}`);
    const p = places[key];
    if (!p || typeof p !== 'object') throw new Error(`"${key}" isn't a place`);
    // Keep known fields, in the order they already have; drop anything else
    const clean = {};
    for (const [field, v] of Object.entries(p)) {
      if (field === 'coords') {
        clean.coords = ring(v, `"${key}" shape`);
      } else if (field === 'holes') {
        if (v == null) continue;
        if (!Array.isArray(v)) throw new Error(`"${key}": holes must be a list`);
        const holes = v.map((h, i) => ring(h, `"${key}" hole ${i + 1}`));
        if (holes.length) clean.holes = holes;
      } else if (field in TEXT_FIELDS) {
        if (v == null || v === '') continue;
        if (typeof v !== 'string') throw new Error(`"${key}": ${field} must be text`);
        if (v.length > TEXT_FIELDS[field]) throw new Error(`"${key}": ${field} is too long`);
        const bad = v.match(field === 'description' ? BLOCKED_IN_TEXT : BLOCKED_IN_NAMES);
        if (bad) throw new Error(`"${key}": ${field} can't contain ${bad[0]}`);
        clean[field] = v;
      }
    }
    if (!clean.coords) throw new Error(`"${key}" has no shape`);
    out[key] = clean;
  }
  return out;
}

function summarise(oldPlaces, newPlaces) {
  const before = new Set(Object.keys(oldPlaces || {}));
  const after = Object.keys(newPlaces);
  const added = after.filter(k => !before.has(k)).length;
  const removed = [...before].filter(k => !(k in newPlaces)).length;
  const changed = after.filter(k => before.has(k) && JSON.stringify(oldPlaces[k]) !== JSON.stringify(newPlaces[k])).length;
  return { added, changed, removed };
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, MAX_BYTES);
  if (error) return error;

  const wrong = await checkPassword(input.password);
  if (wrong) return wrong;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });

  let places;
  try {
    places = cleanPlaces(input.places);
  } catch (err) {
    return json(400, { error: err.message });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  // Compare with what's live, cleaned the same way so only real changes count
  let current = {};
  try { current = cleanPlaces(JSON.parse(await readFile(`${worldFolder(world)}places.json`) || '{}')); } catch { current = {}; }
  const diff = summarise(current, places);
  if (!diff.added && !diff.changed && !diff.removed) {
    return json(200, { ok: true, unchanged: true, places: Object.keys(places).length, ...diff });
  }

  const text = JSON.stringify(places, null, 2) + '\n';
  const n = Object.keys(places).length;
  const result = await commitFiles([{ path: `${worldFolder(world)}places.json`, content: text }],
    `Update ${world} places (${n} places: +${diff.added} added, ${diff.changed} changed, -${diff.removed} removed)\n\nPublished from the ${world} map editor.`);
  if (result instanceof Response) return result;

  return json(200, { ok: true, commit: result.sha, url: result.url, branch: branch(), places: n, ...diff });
};
