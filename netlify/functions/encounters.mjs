// Encounters along the party's trail: combat, social and other events, each posted at a
// spot on a group's trail. Called by the editor's Encounters tab (editor/encounters.js).
// Public: players see them on the world map (world/encounters.js). DM notes on them are
// private.
//
// POST JSON: { session, world, chapters, encounters, pictures, notes, privateIncluded }
//   chapters: [{ id, name }], the sessions or chapters in order. Without it (an editor opened before
//     there were any), the saved ones stay, and each encounter stays in its own.
//   encounters: [{ id, type, title, chapter: a chapter's id (or none), group, location: [lat, lng], players: [character id, ...],
//                  description, picture, enemies: [{ id, name, description, picture }] }]
//     in campaign order: the first is encounter 1 (saved chapter by chapter, the rest last). type: one of TYPES. enemies only for
//     "combat"; picture (a photo of the encounter) only for the other types.
//     picture: "" | an https:// picture address | "encounters/<encounter id>/<slot>.<ext>"
//     (a file stored with the world; slot "photo", or an enemy's id).
//   pictures: { "<encounter id>/<slot>": { data: base64, ext: "jpg" | "png" | "webp" } } (new uploads)
//   notes: { <encounter id>: "private note" }, only when privateIncluded (the editor had
//     the private data loaded); otherwise the saved notes are left as they are.
// Writes worlds/<World>/encounters.json and its pictures, and Documents/<World>/
// encounter-notes.json, in one commit; removes pictures no encounter uses any more.

import {
  json, missingSetup, checkAuth, readBody, validWorldName, checkWorldExists, readFile, commitFiles, worldFolder,
  listFiles, encounterNotesPath,
} from '../lib/publish.mjs';

// The kinds of encounter, in the order the editor offers them
const TYPES = ['combat', 'social', 'exploration', 'hazard', 'rest', 'story'];
const MAX_ENCOUNTERS = 1000;
const MAX_ENEMIES = 20;
const MAX_PICTURE = 900_000;    // bytes, after decoding
const ID = /^[a-z0-9-]{1,40}$/;
const CHAPTER_ID = /^ch-[a-z0-9-]{1,37}$/;
const MAX_CHAPTERS = 300;
const ENEMY_ID = /^e-[a-z0-9-]{1,37}$/;
const PICTURE_FILE = /^encounters\/([a-z0-9-]{1,40})\/([a-z0-9-]{1,40})\.(jpg|png|webp)$/;

function point(p) {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : null;
}
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const httpsUrl = (v) => {
  try { const u = new URL(v); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};
const plainName = (s) => !/[<>"`]/.test(s);

// A picture field: an uploaded file of this encounter and slot, or an https:// link.
// Returns the cleaned value, or an error message.
function cleanPicture(value, encId, slot, uploads, label) {
  const key = `${encId}/${slot}`;
  if (uploads[key]) return `encounters/${key}.${uploads[key].ext}`;
  let pic = text(value, 500);
  if (!pic) return '';
  const file = PICTURE_FILE.exec(pic);
  if (file) {
    if (file[1] !== encId || file[2] !== slot) return { error: `${label}: that picture belongs to another encounter` };
    return pic;
  }
  if (!(pic = httpsUrl(pic))) return { error: `${label}: a picture must be uploaded or an https:// link` };
  return pic;
}

// Returns the cleaned encounter, or an error message
function cleanEncounter(e, n, uploads) {
  if (!e || typeof e !== 'object') return `Encounter ${n} isn't valid`;
  const id = String(e.id ?? '');
  if (!ID.test(id)) return `Encounter ${n} has a bad id`;
  const label = `Encounter ${n}`;
  const type = String(e.type ?? '');
  if (!TYPES.includes(type)) return `${label}: unknown type`;
  const title = text(e.title, 120);
  if (!plainName(title)) return `${label}: titles can't contain < > " or \``;
  const group = String(e.group ?? '');
  if (!ID.test(group)) return `${label}: choose the group it happened to`;
  const location = point(e.location);
  if (!location) return `${label}: it needs a spot on the map`;
  if (!Array.isArray(e.players || [])) return `${label}: players must be a list`;
  const players = [...new Set((e.players || []).map(String))];
  if (players.some((p) => !ID.test(p)) || players.length > 40) return `${label}: a player isn't valid`;
  const description = text(e.description, 20000);
  const out = { id, type, title, group, location, players, description };

  if (type === 'combat') {
    if (!Array.isArray(e.enemies || [])) return `${label}: enemies must be a list`;
    if ((e.enemies || []).length > MAX_ENEMIES) return `${label}: up to ${MAX_ENEMIES} enemies`;
    const enemies = [], ids = new Set();
    for (const [i, x] of (e.enemies || []).entries()) {
      if (!x || typeof x !== 'object') return `${label}: enemy ${i + 1} isn't valid`;
      const eid = String(x.id ?? '');
      if (!ENEMY_ID.test(eid) || ids.has(eid)) return `${label}: enemy ${i + 1} has a bad id`;
      ids.add(eid);
      const name = text(x.name, 80);
      const desc = text(x.description, 3000);
      if (!plainName(name)) return `${label}: enemy names can't contain < > " or \``;
      const picture = cleanPicture(x.picture, id, eid, uploads, `${label}, ${name || `enemy ${i + 1}`}`);
      if (typeof picture !== 'string') return picture.error;
      if (!name && !desc && !picture) continue;   // an empty row
      if (!name) return `${label}: enemy ${i + 1} needs a name`;
      enemies.push({ id: eid, name, description: desc, picture });
    }
    out.enemies = enemies;
  } else {
    const picture = cleanPicture(e.picture, id, 'photo', uploads, label);
    if (typeof picture !== 'string') return picture.error;
    out.picture = picture;
  }
  return out;
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 5_500_000);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
  if (!Array.isArray(input.encounters)) return json(400, { error: 'No encounters were sent' });
  if (input.encounters.length > MAX_ENCOUNTERS) return json(400, { error: `Up to ${MAX_ENCOUNTERS} encounters` });

  // New pictures
  const uploads = {};
  const rawUploads = input.pictures && typeof input.pictures === 'object' ? input.pictures : {};
  for (const [key, pic] of Object.entries(rawUploads)) {
    const [encId, slot, extra] = key.split('/');
    if (extra !== undefined || !ID.test(encId || '') || !(slot === 'photo' || ENEMY_ID.test(slot || ''))
      || !pic || !['jpg', 'png', 'webp'].includes(pic.ext) || typeof pic.data !== 'string') {
      return json(400, { error: "An encounter picture isn't valid" });
    }
    const bytes = Buffer.from(pic.data, 'base64');
    if (!bytes.length || bytes.length > MAX_PICTURE) return json(400, { error: 'An encounter picture is too big (up to about 900 KB)' });
    uploads[key] = { ext: pic.ext, data: pic.data };
  }

  let chapters = null;
  if (input.chapters != null) {
    if (!Array.isArray(input.chapters) || input.chapters.length > MAX_CHAPTERS) return json(400, { error: `Up to ${MAX_CHAPTERS} sessions or chapters` });
    chapters = [];
    for (const c of input.chapters) {
      const id = String(c?.id ?? ''), name = text(c?.name, 80);
      if (!CHAPTER_ID.test(id) || chapters.some((x) => x.id === id)) return json(400, { error: "A session or chapter isn't valid" });
      if (!name) return json(400, { error: 'Give every session or chapter a name' });
      if (!plainName(name)) return json(400, { error: 'Session and chapter names can\'t contain < > " or `' });
      chapters.push({ id, name });
    }
  }

  let encounters = [];
  const ids = new Set();
  for (const [i, e] of input.encounters.entries()) {
    const out = cleanEncounter(e, i + 1, uploads);
    if (typeof out === 'string') return json(400, { error: out });
    if (ids.has(out.id)) return json(400, { error: 'Two encounters have the same id' });
    ids.add(out.id);
    if (chapters?.some((c) => c.id === e.chapter)) out.chapter = e.chapter;
    encounters.push(out);
  }
  // every uploaded picture must be used by what was sent
  const usedSlots = new Set(encounters.flatMap((e) => [e.picture, ...(e.enemies || []).map((x) => x.picture)])
    .map((p) => PICTURE_FILE.exec(p || '')).filter(Boolean).map((m) => `${m[1]}/${m[2]}`));
  for (const key of Object.keys(uploads)) {
    if (!usedSlots.has(key)) return json(400, { error: "A picture was sent for an encounter that isn't in the list" });
  }

  // Private notes, when the editor had them
  const privateIncluded = input.privateIncluded === true;
  let notes = null;
  if (privateIncluded) {
    if (input.notes != null && (typeof input.notes !== 'object' || Array.isArray(input.notes))) return json(400, { error: "The DM notes couldn't be read" });
    notes = {};
    for (const [id, v] of Object.entries(input.notes || {})) {
      if (!ids.has(id) || typeof v !== 'string') continue;   // notes of deleted encounters go
      const t = v.replace(/\s+$/, '').slice(0, 20000);
      if (t.trim()) notes[id] = t;
    }
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const folder = worldFolder(world);
  const path = `${folder}encounters.json`;
  const files = [];
  const before = await readFile(path);
  if (!chapters) {
    let saved = null;
    try { saved = JSON.parse(before); } catch { /* none */ }
    chapters = Array.isArray(saved?.chapters) ? saved.chapters : [];
    for (const e of encounters) {
      const was = saved?.encounters?.find?.((x) => x && x.id === e.id)?.chapter;
      if (chapters.some((c) => c.id === was)) e.chapter = was;
    }
  }
  encounters = [...chapters.flatMap((c) => encounters.filter((e) => e.chapter === c.id)), ...encounters.filter((e) => !e.chapter)];
  const doc = chapters.length ? { chapters, encounters } : { encounters };
  let same = false;
  try { same = !!before && JSON.stringify(JSON.parse(before)) === JSON.stringify(doc); } catch { /* replace it */ }
  if (!same) files.push({ path, content: JSON.stringify(doc, null, 2) + '\n' });
  for (const [key, pic] of Object.entries(uploads)) {
    files.push({ path: `${folder}encounters/${key}.${pic.ext}`, content: pic.data, encoding: 'base64' });
  }
  let notesChanged = false;
  if (notes) {
    const old = await readFile(encounterNotesPath(world));
    let oldNotes = {};
    try { oldNotes = old ? JSON.parse(old) : {}; } catch { /* replace it */ }
    notesChanged = JSON.stringify(oldNotes) !== JSON.stringify(notes);
    if (notesChanged) files.push({ path: encounterNotesPath(world), content: JSON.stringify(notes, null, 2) + '\n' });
  }

  // Pictures no encounter uses any more (removed encounters or enemies, replaced pictures, links)
  const listing = await listFiles();
  if (listing.error) return listing.error;
  const used = new Set(encounters.flatMap((e) => [e.picture, ...(e.enemies || []).map((x) => x.picture)])
    .filter((p) => PICTURE_FILE.test(p || '')).map((p) => folder + p));
  const existing = new Set(listing.files.map((f) => f.path));
  for (const p of used) {
    const key = p.slice(folder.length + 'encounters/'.length).replace(/\.(jpg|png|webp)$/, '');
    if (!uploads[key] && !existing.has(p)) return json(400, { error: "A picture isn't on the site any more. Choose it again." });
  }
  const stale = listing.files.filter((f) => f.path.startsWith(`${folder}encounters/`) && !used.has(f.path));
  files.push(...stale.map((f) => ({ path: f.path, delete: true, mode: f.mode })));

  if (!files.length) return json(200, { ok: true, unchanged: true });
  const message = !same || Object.keys(uploads).length || stale.length
    ? `Update encounters (${world}): ${encounters.length} encounter${encounters.length === 1 ? '' : 's'}`
    : `Update encounter DM notes (${world})`;
  const result = await commitFiles(files, message + (notesChanged && message.startsWith('Update encounters') ? '\n\nPrivate DM notes updated too.' : ''));
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, count: encounters.length, notesChanged });
};
