// Manage regions: add a region, rename it, give it a new map, or delete it.
// Called by manage/index.html. Everything is published to GitHub in one commit,
// and Netlify redeploys the site from there.
//
// POST JSON: { password, action, ... }
//   action "create":  { name, image, thumb }
//   action "rename":  { from, to }
//   action "map":     { name, image, thumb, rescale }   new map picture for a region
//   action "delete":  { name, confirm }                 confirm must equal name
// image / thumb: { data (base64), ext: "webp" | "jpg" | "png", width, height }
//
// Uses the same Netlify environment variables as the other upload functions.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, readFile, listFiles, commitFiles,
} from '../lib/publish.mjs';

const MAX_BODY = 6_000_000;   // Netlify refuses requests over 6 MB anyway
const REGIONS_FILE = 'regions.js';
const BEGIN = '// BEGIN REGION DATA\n';
const END = '// END REGION DATA';

// Placed in a new region's folder so <Region>/ opens its map, like the first two regions
const FOLDER_REDIRECT = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Opening the map…</title>
  <link rel="icon" type="image/png" href="../images/favicon.png" />
  <script>
    // This page has moved to world/index.html, which is shared by every region.
    // The region is this folder's name, so the link still works if the region is renamed.
    (function () {
      var parts = location.pathname.split('/');
      var region = decodeURIComponent(parts[parts.length - 2] || '');
      var query = '?region=' + encodeURIComponent(region);
      location.replace('../world/index.html' + query + location.hash);
    })();
  </script>
</head>
<body>
  <p><a href="../index.html">Choose a region</a></p>
</body>
</html>
`;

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

// Returns { ext, width, height, data } or an error string
function checkPicture(p, what) {
  if (!p || typeof p !== 'object') return `The ${what} is missing`;
  if (!MAGIC[p.ext]) return `The ${what} must be a WebP, JPEG or PNG picture`;
  if (typeof p.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(p.data)) return `The ${what} could not be read`;
  if (!MAGIC[p.ext](Buffer.from(p.data.slice(0, 64), 'base64'))) return `The ${what} isn't a ${p.ext.toUpperCase()} picture`;
  for (const d of ['width', 'height']) {
    if (!Number.isInteger(p[d]) || p[d] < 1 || p[d] > 30000) return `The ${what}'s size could not be read`;
  }
  return { ext: p.ext, width: p.width, height: p.height, data: p.data };
}

function pictureFiles(name, image, thumb) {
  const stamp = Date.now().toString(36);   // a new file name each time, so browsers never show an old copy
  const imageName = `${name}-map-${stamp}.${image.ext}`;
  const thumbName = `${name}-thumb-${stamp}.${thumb.ext}`;
  return {
    imageName, thumbName,
    files: [
      { path: `images/${imageName}`, content: image.data, encoding: 'base64' },
      { path: `images/${thumbName}`, content: thumb.data, encoding: 'base64' },
    ],
  };
}

// Pictures of the old region list that no region uses any more
function unusedPictures(before, after, files) {
  const used = new Set(Object.values(after).flatMap(r => [r.image, r.thumb]));
  const old = new Set(Object.values(before).flatMap(r => [r.image, r.thumb]));
  return files.filter(f => f.path.startsWith('images/') && old.has(f.path.slice(7)) && !used.has(f.path.slice(7)));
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

function nameProblem(name, regions, top, except) {
  if (!validWorldName(name)) return 'Region names can only use letters, numbers, - and _ (no spaces), up to 60 characters';
  const lower = name.toLowerCase();
  const taken = [...Object.keys(regions), ...top].some(n => n.toLowerCase() === lower && n !== except);
  if (taken) return `The name "${name}" is already used by a region or a folder of the site`;
  return null;
}

// ---------- Handler ----------

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, MAX_BODY);
  if (error) return error;
  const denied = await checkPassword(input.password);
  if (denied) return denied;

  const regionsText = await readFile(REGIONS_FILE);
  const data = readRegions(regionsText);
  if (!data) return json(502, { error: 'Could not read the region list (regions.js) on GitHub' });
  const listing = await listFiles();
  if (listing.error) return listing.error;
  const { files: allFiles, top } = listing;
  const filesUnder = (prefix) => allFiles.filter(f => f.path.startsWith(prefix));
  const regions = data.regions;

  let changes = [];
  let message;
  let next = { ...data };

  if (input.action === 'create') {
    const name = String(input.name ?? '').trim();
    const problem = nameProblem(name, regions, top);
    if (problem) return json(400, { error: problem });
    const image = checkPicture(input.image, 'map');
    if (typeof image === 'string') return json(400, { error: image });
    const thumb = checkPicture(input.thumb, 'landing-page picture');
    if (typeof thumb === 'string') return json(400, { error: thumb });

    const pics = pictureFiles(name, image, thumb);
    next.regions = { ...regions, [name]: { image: pics.imageName, thumb: pics.thumbName, height: image.height, width: image.width } };
    changes = [
      ...pics.files,
      { path: `${name}/places.json`, content: '{}\n' },
      { path: `${name}/history.json`, content: JSON.stringify({ title: `History of ${name}`, world: name, eras: [] }, null, 2) + '\n' },
      { path: `${name}/index.html`, content: FOLDER_REDIRECT },
    ];
    message = `Add region ${name}`;

  } else if (input.action === 'rename') {
    const from = String(input.from ?? '');
    const to = String(input.to ?? '').trim();
    if (!regions[from]) return json(400, { error: `There's no region called ${from}` });
    if (from === to) return json(400, { error: 'That is already its name' });
    const problem = nameProblem(to, regions, top, from);
    if (problem) return json(400, { error: problem });

    // Move the region's folder, its location maps and its documents
    for (const folder of ['', 'Location_images/', 'Documents/']) {
      const prefix = `${folder}${from}/`;
      for (const f of filesUnder(prefix)) {
        const path = `${folder}${to}/` + f.path.slice(prefix.length);
        changes.push({ path: f.path, delete: true, mode: f.mode });
        if (f.path === `${from}/history.json`) {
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
    }
    next.regions = remap(regions, from, to);
    if (data.default === from) next.default = to;
    message = `Rename region ${from} to ${to}`;

  } else if (input.action === 'map') {
    const name = String(input.name ?? '');
    const old = regions[name];
    if (!old) return json(400, { error: `There's no region called ${name}` });
    const image = checkPicture(input.image, 'map');
    if (typeof image === 'string') return json(400, { error: image });
    const thumb = checkPicture(input.thumb, 'landing-page picture');
    if (typeof thumb === 'string') return json(400, { error: thumb });

    const pics = pictureFiles(name, image, thumb);
    const region = { ...old, image: pics.imageName, thumb: pics.thumbName };
    changes = [...pics.files];
    if (input.rescale === true && (image.height !== old.height || image.width !== old.width)) {
      // Stretch every place shape from the old map size to the new one
      const text = await readFile(`${name}/places.json`);
      let places;
      try { places = JSON.parse(text); } catch { return json(502, { error: `Could not read ${name}'s places from GitHub` }); }
      const sy = image.height / old.height;
      const sx = image.width / old.width;
      for (const place of Object.values(places)) {
        if (place && place.coords) place.coords = scalePoints(place.coords, sy, sx);
        if (place && place.holes) place.holes = scalePoints(place.holes, sy, sx);
      }
      changes.push({ path: `${name}/places.json`, content: JSON.stringify(places, null, 2) + '\n' });
      region.height = image.height;
      region.width = image.width;
    }
    next.regions = remap(regions, name, name, region);
    message = `New map for ${name}`;

  } else if (input.action === 'delete') {
    const name = String(input.name ?? '');
    if (!regions[name]) return json(400, { error: `There's no region called ${name}` });
    if (input.confirm !== name) return json(400, { error: 'Type the region name exactly to confirm' });
    if (Object.keys(regions).length < 2) return json(400, { error: "The last region can't be deleted" });
    // The region's folder and location maps go; its Documents/ notes are kept
    for (const f of [...filesUnder(`${name}/`), ...filesUnder(`Location_images/${name}/`)]) {
      changes.push({ path: f.path, delete: true, mode: f.mode });
    }
    next.regions = remap(regions, name, null);
    if (!next.regions[data.default]) next.default = Object.keys(next.regions)[0];
    message = `Delete region ${name}`;

  } else {
    return json(400, { error: 'Unknown action' });
  }

  for (const f of unusedPictures(regions, next.regions, allFiles)) {
    changes.push({ path: f.path, delete: true, mode: f.mode });
  }
  changes.push({ path: REGIONS_FILE, content: writeRegions(regionsText, next) });

  const result = await commitFiles(changes, message);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, regions: next });
};
