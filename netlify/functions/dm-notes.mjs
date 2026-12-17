// Private DM data: hand a world's DM notes and hidden (undiscovered) places to the
// editor, for the right password only. Called by editor/dm-notes.js when the DM
// unlocks them. Saving goes through upload-places.mjs ("Publish to site").
//
// POST JSON: { password, world }
//   ->  { ok, notes: { "<place key>": "note", ... }, hidden: { "<place key>": place, ... },
//         factions: [ hidden faction, ... ] }
//
// All three live in Documents/<World>/ (dm-notes.json, hidden-places.json, hidden-factions.json), which the site
// never serves (netlify.toml), so this password check is the only way to read them.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, checkWorldExists, readFile, notesPath, hiddenPath, hiddenFactionsPath,
} from '../lib/publish.mjs';

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 10_000);
  if (error) return error;
  const denied = await checkPassword(input.password, req, context);
  if (denied) return denied;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const read = async (path, what) => {
    const text = await readFile(path);
    if (!text) return {};
    try { return JSON.parse(text); } catch { throw new Error(`Couldn't read the ${what} file`); }
  };
  try {
    const notes = await read(notesPath(world), 'DM notes');
    const hidden = await read(hiddenPath(world), 'hidden places');
    const secret = await read(hiddenFactionsPath(world), 'hidden factions');
    const factions = Array.isArray(secret.factions) ? secret.factions : [];
    return json(200, { ok: true, notes, hidden, factions });
  } catch (err) {
    return json(502, { error: err.message });
  }
};
