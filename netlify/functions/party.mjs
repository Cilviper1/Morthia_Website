// The party on a world map: its characters and the groups they travel in, each group
// with a position and the trail it has travelled. Groups can split from a spot and
// merge back. Called by the editor's Party tab (editor/party.js). Public: players see it.
//
// POST JSON: { session, world, party, portraits }
//   party: {
//     groups: [{ id, label, partyName?, nameFrom?, color: "#rrggbb" (its trail), location: [lat, lng] | null,
//                route: [[lat, lng], ...], members: [character id, ...], mergedInto?: group id }],
//     characters: [{ id, name, race, classes: [{ name, level }], description,
//                    link (https, e.g. D&D Beyond), portrait }],
//   }
//   A group with mergedInto has rejoined that group: only its trail stays on the map.
//   portrait: "" | an https:// picture address | "party/<character id>.<ext>" (a file
//   stored with the world, uploaded in this request or earlier).
//   portraits: { <character id>: { data: base64, ext: "jpg" | "png" | "webp" } } (new uploads)
// Writes worlds/<World>/party.json and worlds/<World>/party/<id>.<ext> in one commit,
// and removes portrait files no character uses any more.

import {
  json, missingSetup, checkAuth, readBody, validWorldName, checkWorldExists, readFile, commitFiles, worldFolder, listFiles,
} from '../lib/publish.mjs';

const MAX_POINTS = 5000;        // across every group's trail
const MAX_GROUPS = 20;
const MAX_CHARACTERS = 40;
const MAX_PORTRAIT = 700_000;   // bytes, after decoding
const ID = /^[a-z0-9-]{1,40}$/;
const PORTRAIT_FILE = /^party\/([a-z0-9-]{1,40})\.(jpg|png|webp)$/;

function point(p) {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : null;
}
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const httpsUrl = (v) => {
  try { const u = new URL(v); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};
const plainName = (s) => !/[<>"`]/.test(s);

// The old one-group format ({ label, location, route }) reads as a single group
function normaliseParty(p) {
  if (p && Array.isArray(p.groups)) return { groups: p.groups, characters: Array.isArray(p.characters) ? p.characters : [] };
  if (p && (p.location || (Array.isArray(p.route) && p.route.length))) {
    return { groups: [{ id: 'g-party', label: p.label || 'The party', location: p.location || null, route: p.route || [], members: [] }], characters: [] };
  }
  return { groups: [], characters: [] };
}

function cleanCharacter(c, n, uploads) {
  if (!c || typeof c !== 'object') return `Character ${n} isn't valid`;
  const id = String(c.id ?? '');
  if (!ID.test(id)) return `Character ${n} has a bad id`;
  const name = text(c.name, 60);
  if (!name) return `Character ${n} needs a name`;
  if (!plainName(name)) return `"${name}": names can't contain < > " or \``;
  const race = text(c.race, 40);
  if (!Array.isArray(c.classes || [])) return `"${name}": classes must be a list`;
  const classes = [];
  for (const k of (c.classes || []).slice(0, 4)) {
    const cname = text(k && k.name, 30);
    const level = Number(k && k.level);
    if (!cname && !level) continue;
    if (!cname) return `"${name}" has a class level without a class`;
    if (!Number.isInteger(level) || level < 1 || level > 20) return `"${name}": ${cname}'s level must be 1 to 20`;
    classes.push({ name: cname, level });
  }
  const description = text(c.description, 1500);
  let link = text(c.link, 300);
  if (link && !(link = httpsUrl(link))) return `"${name}": the character sheet link must start with https://`;
  let portrait = text(c.portrait, 500);
  if (portrait) {
    const file = PORTRAIT_FILE.exec(portrait);
    if (file) {
      if (file[1] !== id) return `"${name}": that portrait belongs to another character`;
    } else if (!(portrait = httpsUrl(portrait))) {
      return `"${name}": the portrait must be an uploaded picture or an https:// link`;
    }
  }
  if (uploads[id]) portrait = `party/${id}.${uploads[id].ext}`;
  return { id, name, race, classes, description, link, portrait };
}

// Where a group's name comes from: the party's own name, its one member's name, its
// members' names joined, or a name the DM typed
const NAME_FROM = ['party', 'solo', 'members', 'custom'];

function cleanGroup(g, n) {
  if (!g || typeof g !== 'object') return `Group ${n} isn't valid`;
  const id = String(g.id ?? '');
  if (!ID.test(id)) return `Group ${n} has a bad id`;
  const label = text(g.label, 60) || 'The party';
  if (!plainName(label)) return `"${label}": group names can't contain < > " or \``;
  const location = g.location == null ? null : point(g.location);
  if (g.location != null && !location) return `"${label}": its position isn't a pair of numbers`;
  if (!Array.isArray(g.route || [])) return `"${label}": its trail must be a list of points`;
  const route = (g.route || []).map(point);
  if (route.some((x) => !x)) return `"${label}": its trail has a point that isn't a pair of numbers`;
  if (!Array.isArray(g.members || [])) return `"${label}": its members must be a list`;
  const members = [...new Set((g.members || []).map(String))];
  const color = g.color == null || g.color === '' ? null : String(g.color).toLowerCase();
  if (color !== null && !/^#[0-9a-f]{6}$/.test(color)) return `"${label}": its trail colour must look like #ffd166`;
  const out = { id, label, ...(color ? { color } : {}), location, route, members };
  if (g.mergedInto != null) out.mergedInto = String(g.mergedInto);
  // How the editor names the group (see editor/party.js): the original party's name, kept
  // for when they rejoin, and where the label comes from. Saved only when they differ from
  // the defaults (the label itself, and "party").
  const partyName = text(g.partyName, 60);
  if (partyName && !plainName(partyName)) return `"${label}": party names can't contain < > " or \``;
  if (partyName && partyName !== label) out.partyName = partyName;
  const nameFrom = String(g.nameFrom ?? 'party');
  if (!NAME_FROM.includes(nameFrom)) return `"${label}": unknown kind of group name`;
  if (nameFrom !== 'party') out.nameFrom = nameFrom;
  return out;
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 5_000_000);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
  if (!input.party || typeof input.party !== 'object') return json(400, { error: 'No party was sent' });
  const sent = normaliseParty(input.party);
  if (sent.groups.length > MAX_GROUPS) return json(400, { error: `Up to ${MAX_GROUPS} groups` });
  if (sent.characters.length > MAX_CHARACTERS) return json(400, { error: `Up to ${MAX_CHARACTERS} characters` });

  // New portrait pictures
  const uploads = {};
  const rawUploads = input.portraits && typeof input.portraits === 'object' ? input.portraits : {};
  for (const [id, pic] of Object.entries(rawUploads)) {
    if (!ID.test(id) || !pic || !['jpg', 'png', 'webp'].includes(pic.ext) || typeof pic.data !== 'string') {
      return json(400, { error: 'A portrait picture isn\'t valid' });
    }
    const bytes = Buffer.from(pic.data, 'base64');
    if (!bytes.length || bytes.length > MAX_PORTRAIT) return json(400, { error: 'A portrait picture is too big (up to about 700 KB)' });
    uploads[id] = { ext: pic.ext, data: pic.data };
  }

  const characters = [], charIds = new Set();
  for (const [i, c] of sent.characters.entries()) {
    const out = cleanCharacter(c, i + 1, uploads);
    if (typeof out === 'string') return json(400, { error: out });
    if (charIds.has(out.id)) return json(400, { error: 'Two characters have the same id' });
    charIds.add(out.id);
    characters.push(out);
  }
  for (const id of Object.keys(uploads)) if (!charIds.has(id)) return json(400, { error: 'A portrait was sent for a character that isn\'t in the party' });

  const groups = [], groupIds = new Set(), placed = new Set();
  let points = 0;
  for (const [i, g] of sent.groups.entries()) {
    const out = cleanGroup(g, i + 1);
    if (typeof out === 'string') return json(400, { error: out });
    if (groupIds.has(out.id)) return json(400, { error: 'Two groups have the same id' });
    groupIds.add(out.id);
    points += out.route.length + 1;
    for (const m of out.members) {
      if (!charIds.has(m)) return json(400, { error: `"${out.label}" has a member who isn't in the party` });
      if (out.mergedInto) continue;
      if (placed.has(m)) return json(400, { error: 'A character is in two groups at once' });
      placed.add(m);
    }
    groups.push(out);
  }
  if (points > MAX_POINTS) return json(400, { error: 'The trails are too long' });
  for (const g of groups) {
    if (g.mergedInto && (!groupIds.has(g.mergedInto) || g.mergedInto === g.id)) return json(400, { error: `"${g.label}" rejoined a group that isn't there` });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const folder = worldFolder(world);
  const path = `${folder}party.json`;
  const party = { updated: new Date().toISOString().slice(0, 10), groups, characters };
  const files = [];
  const before = await readFile(path);
  let same = false;
  try {
    const old = before && JSON.parse(before);
    same = !!old && JSON.stringify({ ...old, updated: null }) === JSON.stringify({ ...party, updated: null });
  } catch { /* replace it */ }
  if (!same) files.push({ path, content: JSON.stringify(party, null, 2) + '\n' });
  for (const [id, pic] of Object.entries(uploads)) {
    files.push({ path: `${folder}party/${id}.${pic.ext}`, content: pic.data, encoding: 'base64' });
  }

  // Portrait files no character uses any more (removed characters, replaced pictures, links)
  const used = new Set(characters.map((c) => c.portrait).filter((p) => PORTRAIT_FILE.test(p)).map((p) => folder + p));
  const listing = await listFiles();
  if (listing.error) return listing.error;
  const stale = listing.files.filter((f) => f.path.startsWith(`${folder}party/`) && !used.has(f.path));
  // a stored portrait must exist (uploaded now or before)
  const existing = new Set(listing.files.map((f) => f.path));
  for (const c of characters) {
    const p = PORTRAIT_FILE.test(c.portrait) ? folder + c.portrait : null;
    if (p && !uploads[c.id] && !existing.has(p)) return json(400, { error: `"${c.name}": that portrait picture isn't on the site any more. Choose it again.` });
  }
  files.push(...stale.map((f) => ({ path: f.path, delete: true, mode: f.mode })));

  if (!files.length) return json(200, { ok: true, unchanged: true, party: JSON.parse(before) });
  const where = groups.filter((g) => !g.mergedInto && g.location).length;
  const result = await commitFiles(files, where ? `Move the party (${world})` : `Take the party off the map (${world})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, party });
};
