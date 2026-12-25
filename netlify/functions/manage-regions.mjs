// Manage regions: add a region, rename it, give it a new map, or delete it.
// Called by manage/index.html. Everything is published to GitHub in one commit,
// and Netlify redeploys the site from there.
//
// POST JSON: { session, action, ... }
//   action "create":  { name, image, thumb }
//   action "rename":  { from, to }
//   action "map":     { name, image, thumb, rescale }   new map picture for a region
//   action "delete":  { name, confirm }                 confirm must equal name
//   action "scale":   { name, scale }                   the map's scale (null removes it):
//                     { distance, unit: "miles" | "km", mapUnits } - distance per mapUnits
//   action "picture": { upload, index, count, ext, data }   one piece of a picture (sent before
//                     "create" or "map", in order); the last one replies { sha }, the picture on GitHub
// image / thumb (and small / medium, the map's lighter copies, if it has them):
//   { sha (or data, base64), ext: "webp" | "jpg" | "png", width, height }
//
// A region is one folder, worlds/<Region>/ (places, history, map and landing
// pictures, locations/ and its Word history), plus its entry in regions.js.
// Uses the same Netlify environment variables as the other upload functions.

import { getStore } from '@netlify/blobs';
import {
  github, json, missingSetup, checkAuth, readBody, validWorldName, readFile, listFiles, commitFiles, worldFolder, notesPath, hiddenPath, hiddenFactionsPath, encounterNotesPath,
} from '../lib/publish.mjs';

const MAX_BODY = 6_000_000;   // Netlify refuses requests over 6 MB anyway
const REGIONS_FILE = 'regions.js';
const BEGIN = '// BEGIN REGION DATA\n';
const END = '// END REGION DATA';

// ---------- regions.js ----------

function readRegions(text) {
  const a = text ? text.indexOf(BEGIN) : -1;
  const b = a < 0 ? -1 : text.indexOf(END, a);
  if (b < 0) return null;
  const m = text.slice(a + BEGIN.length, b).trim().match(/^const REGION_DATA = ([\s\S]*);$/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    if (!data || typeof data.regions !== 'object' || Array.isArray(data.regions)) return null;
    return data;
  } catch { return null; }
}

function writeRegions(text, data) {
  const a = text.indexOf(BEGIN) + BEGIN.length;
  const b = text.indexOf(END, a);
  return text.slice(0, a) + 'const REGION_DATA = ' + JSON.stringify(data, null, 2) + ';\n' + text.slice(b);
}

// Rebuild the region list in the same order, with one entry renamed / replaced / removed
function remap(regions, key, newKey, value) {
  const out = {};
  for (const [k, v] of Object.entries(regions)) {
    if (k !== key) out[k] = v;
    else if (newKey) out[newKey] = value ?? v;
  }
  return out;
}

// ---------- Pictures ----------

const MAGIC = {
  webp: (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.length > 8 && b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n',
};

const goodSize = (p) => ['width', 'height'].every((d) => Number.isInteger(p[d]) && p[d] >= 1 && p[d] <= 30000);

// A picture too big for one request comes in pieces, kept in Netlify Blobs until the last one
// arrives; then they're joined and put on GitHub, ready for "create" or "map" to use by its sha.
// Each piece has a fixed key, so pieces of an upload that was given up are simply written over.
// Pieces are base64 of a multiple of 3 bytes each, so they join up as they are.
const MAX_PIECES = 6;
async function addPiece({ upload, index, count, ext, data }) {
  if (typeof upload !== 'string' || !/^[a-z0-9]{8,40}$/.test(upload) || !MAGIC[ext]
    || !Number.isInteger(count) || count < 1 || count > MAX_PIECES || !Number.isInteger(index) || index < 0 || index >= count
    || typeof data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(data) || (index < count - 1 && (data.endsWith('=') || data.length % 4))) {
    return json(400, { error: 'The picture could not be read' });
  }
  if (index === 0 && !MAGIC[ext](Buffer.from(data.slice(0, 64), 'base64'))) return json(400, { error: `That isn't a ${ext.toUpperCase()} picture` });
  let whole = data;
  if (count > 1) {
    try {
      const store = getStore({ name: 'map-upload', consistency: 'strong' });
      if (index < count - 1) {
        await store.setJSON(`piece-${index}`, { upload, data });
        return json(200, { ok: true });
      }
      const pieces = [];
      for (let i = 0; i < index; i++) {
        const piece = await store.get(`piece-${i}`, { type: 'json' });
        if (!piece || piece.upload !== upload) return json(409, { error: 'Part of the picture went missing on the way. Please try again.' });
        pieces.push(piece.data);
      }
      whole = pieces.join('') + data;
      for (let i = 0; i < index; i++) await store.delete(`piece-${i}`).catch(() => {});
    } catch (e) {
      console.warn('Map upload pieces:', e.message);
      return json(502, { error: "The picture couldn't be stored on its way to GitHub. Please try again." });
    }
  }
  const blob = await github('/git/blobs', { method: 'POST', body: { content: whole, encoding: 'base64' } });
  if (!blob.ok) return json(502, { error: 'Could not save the picture to GitHub. Please try again.' });
  return json(200, { ok: true, sha: blob.data.sha });
}

// Returns { ext, width, height, data or sha } or an error string
function checkPicture(p, what) {
  if (!p || typeof p !== 'object') return `The ${what} is missing`;
  if (!MAGIC[p.ext]) return `The ${what} must be a WebP, JPEG or PNG picture`;
  if (typeof p.sha === 'string' && /^[0-9a-f]{40}$/.test(p.sha)) {   // sent already, in pieces (addPiece)
    if (!goodSize(p)) return `The ${what}'s size could not be read`;
    return { ext: p.ext, width: p.width, height: p.height, sha: p.sha };
  }
  if (typeof p.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(p.data)) return `The ${what} could not be read`;
  if (!MAGIC[p.ext](Buffer.from(p.data.slice(0, 64), 'base64'))) return `The ${what} isn't a ${p.ext.toUpperCase()} picture`;
  if (!goodSize(p)) return `The ${what}'s size could not be read`;
  return { ext: p.ext, width: p.width, height: p.height, data: p.data };
}

// The pictures sent with "create" and "map" -> { entry: their names for regions.js, files, image } or an error string
function pictureFiles(name, input) {
  const stamp = Date.now().toString(36);   // a new file name each time, so browsers never show an old copy
  const entry = {}, files = [];
  let image;
  for (const [key, what, label] of [['image', 'map', 'map'], ['thumb', 'landing-page picture', 'thumb'], ['small', "map's small copy", 'small'], ['medium', "map's medium copy", 'medium']]) {
    if (input[key] == null && (key === 'small' || key === 'medium')) continue;
    const p = checkPicture(input[key], what);
    if (typeof p === 'string') return p;
    if (key === 'image') image = p;
    entry[key] = `${name}-${label}-${stamp}.${p.ext}`;
    const path = worldFolder(name) + entry[key];
    files.push(p.sha ? { path, sha: p.sha } : { path, content: p.data, encoding: 'base64' });
  }
  return { entry, files, image };
}

// A region's old map and landing pictures (and the map's lighter size) that its new entry no longer uses
function replacedPictures(name, before, after, files) {
  const used = new Set([after.image, after.thumb, after.small, after.medium].filter(Boolean));
  const gone = new Set([before.image, before.thumb, before.small, before.medium].filter(f => f && !used.has(f)).map(f => worldFolder(name) + f));
  return files.filter(f => gone.has(f.path));
}

// ---------- Place shapes ----------

function scalePoints(value, sy, sx) {
  if (!Array.isArray(value)) return value;
  if (value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
    return [Math.round(value[0] * sy * 100) / 100, Math.round(value[1] * sx * 100) / 100];
  }
  return value.map(v => scalePoints(v, sy, sx));
}

// ---------- Names ----------

// folders: names of the folders already in worlds/
function nameProblem(name, regions, folders, except) {
  if (!validWorldName(name)) return 'Region names can only use letters, numbers, - and _ (no spaces), up to 60 characters';
  const lower = name.toLowerCase();
  const taken = [...Object.keys(regions), ...folders].some(n => n.toLowerCase() === lower && n !== except);
  if (taken) return `The name "${name}" is already used by a region`;
  return null;
}

// ---------- Handler ----------

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, MAX_BODY);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  if (input.action === 'picture') return addPiece(input);

  const regionsText = await readFile(REGIONS_FILE);
  const data = readRegions(regionsText);
  if (!data) return json(502, { error: 'Could not read the region list (regions.js) on GitHub' });
  const listing = await listFiles();
  if (listing.error) return listing.error;
  const allFiles = listing.files;
  const filesUnder = (prefix) => allFiles.filter(f => f.path.startsWith(prefix));
  const folders = new Set(filesUnder('worlds/').map(f => f.path.split('/')[1]));
  const regions = data.regions;

  let changes = [];
  let message;
  let next = { ...data };

  if (input.action === 'create') {
    const name = String(input.name ?? '').trim();
    const problem = nameProblem(name, regions, folders);
    if (problem) return json(400, { error: problem });
    const pics = pictureFiles(name, input);
    if (typeof pics === 'string') return json(400, { error: pics });
    const { image } = pics;
    next.regions = { ...regions, [name]: { ...pics.entry, height: image.height, width: image.width } };
    changes = [
      ...pics.files,
      { path: `${worldFolder(name)}places.json`, content: '{}\n' },
      { path: `${worldFolder(name)}history.json`, content: JSON.stringify({ title: `History of ${name}`, world: name, eras: [] }, null, 2) + '\n' },
    ];
    // PLANNED: a starter "History of <Region>.docx" (the Word template the History page
    // reads), so a new region's DM can download it and fill it in
    message = `Add region ${name}`;

  } else if (input.action === 'rename') {
    const from = String(input.from ?? '');
    const to = String(input.to ?? '').trim();
    if (!regions[from]) return json(400, { error: `There's no region called ${from}` });
    if (from === to) return json(400, { error: 'That is already its name' });
    const problem = nameProblem(to, regions, folders, from);
    if (problem) return json(400, { error: problem });

    // Move the region's folder. Its Word history is named after it, so that is renamed too.
    const prefix = worldFolder(from);
    for (const f of filesUnder(prefix)) {
      let rest = f.path.slice(prefix.length);
      if (rest === `History of ${from}.docx`) rest = `History of ${to}.docx`;
      const path = worldFolder(to) + rest;
      changes.push({ path: f.path, delete: true, mode: f.mode });
      if (rest === 'history.json') {
        // The History page only shows a history labelled for its own world, so relabel it.
        // Its title follows too, if it still says "History of <old name>".
        const text = await readFile(f.path);
        let history = null;
        try { history = JSON.parse(text); } catch { /* leave it as it is */ }
        if (history && typeof history === 'object' && (history.world === from || history.title === `History of ${from}`)) {
          if (history.world === from) history.world = to;
          if (history.title === `History of ${from}`) history.title = `History of ${to}`;
          changes.push({ path, content: JSON.stringify(history, null, 2) + '\n' });
          continue;
        }
      }
      changes.push({ path, sha: f.sha, mode: f.mode });
    }
    // Its private files (Documents/<Region>/: DM notes, hidden places) move with it
    for (const f of filesUnder(`Documents/${from}/`)) {
      changes.push({ path: f.path, delete: true, mode: f.mode });
      changes.push({ path: `Documents/${to}/` + f.path.slice(`Documents/${from}/`.length), sha: f.sha, mode: f.mode });
    }
    next.regions = remap(regions, from, to);
    if (data.default === from) next.default = to;
    message = `Rename region ${from} to ${to}`;

  } else if (input.action === 'map') {
    const name = String(input.name ?? '');
    const old = regions[name];
    if (!old) return json(400, { error: `There's no region called ${name}` });
    const pics = pictureFiles(name, input);
    if (typeof pics === 'string') return json(400, { error: pics });
    const { image } = pics;
    const { small, medium, ...rest } = old;   // the old map's lighter copies no longer match
    const region = { ...rest, ...pics.entry };
    changes = [...pics.files];
    if (input.rescale === true && (image.height !== old.height || image.width !== old.width)) {
      // Stretch every place shape from the old map size to the new one: the public
      // places and the hidden (undiscovered) ones in Documents/<Region>/
      const sy = image.height / old.height;
      const sx = image.width / old.width;
      for (const [path, required] of [[`${worldFolder(name)}places.json`, true], [hiddenPath(name), false]]) {
        const text = await readFile(path);
        if (!text && !required) continue;   // no hidden places
        let places = null;
        try { places = JSON.parse(text); } catch { /* checked below */ }
        if (!places || typeof places !== 'object' || Array.isArray(places)) {
          return json(502, { error: `Could not read ${name}'s ${required ? 'places' : 'hidden places'} from GitHub` });
        }
        for (const place of Object.values(places)) {
          if (place && place.coords) place.coords = scalePoints(place.coords, sy, sx);
          if (place && place.holes) place.holes = scalePoints(place.holes, sy, sx);
        }
        changes.push({ path, content: JSON.stringify(places, null, 2) + '\n' });
      }
      // the party's position and trail move with the places
      const partyText = await readFile(`${worldFolder(name)}party.json`);
      if (partyText) {
        try {
          const party = JSON.parse(partyText);
          // every group's position and trail (older files: one party with location and route)
          for (const g of Array.isArray(party.groups) ? party.groups : [party]) {
            if (g.location) g.location = scalePoints(g.location, sy, sx);
            if (Array.isArray(g.route)) g.route = scalePoints(g.route, sy, sx);
          }
          changes.push({ path: `${worldFolder(name)}party.json`, content: JSON.stringify(party, null, 2) + '\n' });
        } catch { /* leave it */ }
      }
      // encounters' spots on the trails
      const encText = await readFile(`${worldFolder(name)}encounters.json`);
      if (encText) {
        try {
          const doc = JSON.parse(encText);
          if (Array.isArray(doc.encounters)) {
            for (const e of doc.encounters) if (e && e.location) e.location = scalePoints(e.location, sy, sx);
            changes.push({ path: `${worldFolder(name)}encounters.json`, content: JSON.stringify(doc, null, 2) + '\n' });
          }
        } catch { /* leave it */ }
      }
      // faction territories too, the public ones and the secret ones
      for (const path of [`${worldFolder(name)}factions.json`, hiddenFactionsPath(name)]) {
        const text = await readFile(path);
        if (!text) continue;
        try {
          const doc = JSON.parse(text);
          if (!Array.isArray(doc.factions)) continue;
          for (const f of doc.factions) if (Array.isArray(f.areas)) f.areas = scalePoints(f.areas, sy, sx);
          changes.push({ path, content: JSON.stringify(doc, null, 2) + '\n' });
        } catch { /* leave it */ }
      }
      // and the DM's fog
      const fogText = await readFile(`${worldFolder(name)}fog.json`);
      if (fogText) {
        try {
          const doc = JSON.parse(fogText);
          if (Array.isArray(doc.fogs)) {
            for (const f of doc.fogs) if (Array.isArray(f.areas)) f.areas = scalePoints(f.areas, sy, sx);
            changes.push({ path: `${worldFolder(name)}fog.json`, content: JSON.stringify(doc, null, 2) + '\n' });
          }
        } catch { /* leave it */ }
      }
      region.height = image.height;
      region.width = image.width;
      // the scale is in map units, which just changed size
      if (old.scale) region.scale = { ...old.scale, mapUnits: Math.round(old.scale.mapUnits * (sx + sy) / 2 * 1000) / 1000 };
    }
    for (const f of replacedPictures(name, old, region, allFiles)) {
      changes.push({ path: f.path, delete: true, mode: f.mode });
    }
    next.regions = remap(regions, name, name, region);
    message = `New map for ${name}`;

  } else if (input.action === 'scale') {
    const name = String(input.name ?? '');
    if (!regions[name]) return json(400, { error: `There's no region called ${name}` });
    const region = { ...regions[name] };
    const sc = input.scale;
    if (sc === null) {
      delete region.scale;
    } else {
      const ok = sc && typeof sc === 'object'
        && Number.isFinite(sc.distance) && sc.distance > 0 && sc.distance < 1e7
        && Number.isFinite(sc.mapUnits) && sc.mapUnits > 0 && sc.mapUnits < 1e7
        && ['miles', 'km'].includes(sc.unit);
      if (!ok) return json(400, { error: 'The scale needs a distance above 0, miles or km, and two points apart on the map' });
      region.scale = { distance: sc.distance, unit: sc.unit, mapUnits: Math.round(sc.mapUnits * 1000) / 1000 };
    }
    next.regions = remap(regions, name, name, region);
    message = sc === null ? `Remove map scale for ${name}` : `Set map scale for ${name}: ${region.scale.distance} ${region.scale.unit}`;

  } else if (input.action === 'delete') {
    const name = String(input.name ?? '');
    if (!regions[name]) return json(400, { error: `There's no region called ${name}` });
    if (input.confirm !== name) return json(400, { error: 'Type the region name exactly to confirm' });
    if (Object.keys(regions).length < 2) return json(400, { error: "The last region can't be deleted" });
    // The region's folder goes. Its Word history is kept in Documents/<Region>/,
    // which the site doesn't serve (netlify.toml). Its party portraits and location
    // maps go with the folder (they're in the git history if ever needed).
    for (const f of filesUnder(worldFolder(name))) {
      changes.push({ path: f.path, delete: true, mode: f.mode });
      if (f.path === `${worldFolder(name)}History of ${name}.docx`) {
        changes.push({ path: `Documents/${name}/History of ${name}.docx`, sha: f.sha, mode: f.mode });
      }
    }
    // Its private data (DM notes, hidden places, secret factions, encounter notes) is archived in a dated
    // folder, so a new region given the same name later starts with none of it
    const archive = `Documents/${name}/Deleted ${new Date().toISOString().slice(0, 10)}/`;
    for (const path of [notesPath(name), hiddenPath(name), hiddenFactionsPath(name), encounterNotesPath(name)]) {
      const f = allFiles.find((x) => x.path === path);
      if (!f) continue;
      changes.push({ path: f.path, delete: true, mode: f.mode });
      changes.push({ path: archive + f.path.split('/').pop(), sha: f.sha, mode: f.mode });
    }
    next.regions = remap(regions, name, null);
    if (!next.regions[data.default]) next.default = Object.keys(next.regions)[0];
    message = `Delete region ${name}`;

  } else {
    return json(400, { error: 'Unknown action' });
  }

  changes.push({ path: REGIONS_FILE, content: writeRegions(regionsText, next) });

  const result = await commitFiles(changes, message);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, regions: next });
};
