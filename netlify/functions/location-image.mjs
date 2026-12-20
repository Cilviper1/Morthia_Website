// Location maps: add, replace or remove the map picture of one place.
// Called by the editor (editor/location-images.js). Each change is one commit.
//
// POST JSON: { session, world, place, action, image }
//   action "upload": image = { ext: "webp" | "jpg" | "png" | "gif", data (base64) }
//   action "remove"
//
// Pictures are named exactly like the place (see worlds/README.md) and kept in
// worlds/<World>/locations/, which only that world reads. A picture of the place
// with another file type is removed at the same time.
//
// Known gap: worlds/ is public, so a hidden place's location map can be opened by anyone
// who guesses its address. PLANNED: keep hidden places' pictures in Documents/<World>/
// and move them into worlds/ when the place is revealed.

import {
  json, missingSetup, checkAuth, readBody, validWorldName, checkWorldExists, listFiles, commitFiles, worldFolder,
} from '../lib/publish.mjs';

const MAX_BODY = 6_000_000;   // Netlify refuses requests over 6 MB anyway
// The same types the map pages look for (renderMap.js)
const TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'PNG', 'JPG', 'JPEG', 'WEBP'];

const MAGIC = {
  webp: (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.length > 8 && b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n',
  gif: (b) => b.length > 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6)),
};

// A place name has to work as a file name
function nameProblem(place) {
  if (typeof place !== 'string' || !place.trim()) return 'The place has no name';
  if (place.length > 200) return 'The place name is too long';
  if (place !== place.trim()) return "The place name can't start or end with a space";
  if (/[/\\<>"`]|[\x00-\x1f\x7f]/.test(place)) return "Place names containing / \\ < > \" or ` can't have a map picture";
  if (place.startsWith('.')) return "Place names starting with . can't have a map picture";
  return null;
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, MAX_BODY);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  const { world, place, action } = input;
  if (typeof world !== 'string' || !validWorldName(world)) return json(400, { error: 'Unknown world' });
  const badName = nameProblem(place);
  if (badName) return json(400, { error: badName });
  if (action !== 'upload' && action !== 'remove') return json(400, { error: 'Unknown action' });

  let image = null;
  if (action === 'upload') {
    image = input.image;
    if (!image || !MAGIC[image.ext]) return json(400, { error: 'The map must be a WebP, JPEG, PNG or GIF picture' });
    if (typeof image.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(image.data)) return json(400, { error: 'The picture could not be read' });
    if (!MAGIC[image.ext](Buffer.from(image.data.slice(0, 64), 'base64'))) return json(400, { error: `That isn't a ${image.ext.toUpperCase()} picture` });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;
  const listing = await listFiles();
  if (listing.error) return listing.error;

  // The pictures this world shows for the place now
  const dir = `${worldFolder(world)}locations/`;
  const shownPaths = new Set(TYPES.map((ext) => `${dir}${place}.${ext}`));
  const current = listing.files.filter((f) => shownPaths.has(f.path));

  const target = image ? `${dir}${place}.${image.ext}` : null;
  const changes = current
    .filter((f) => f.path !== target)
    .map((f) => ({ path: f.path, delete: true, mode: f.mode }));

  let message;
  if (image) {
    changes.push({ path: target, content: image.data, encoding: 'base64' });
    message = `${current.length ? 'Replace' : 'Add'} location map for ${place} (${world})`;
  } else {
    if (!current.length) return json(404, { error: `${place} has no map picture to remove` });
    message = `Remove location map for ${place} (${world})`;
  }

  const result = await commitFiles(changes, message);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, path: target, removed: changes.filter((c) => c.delete).map((c) => c.path) });
};
