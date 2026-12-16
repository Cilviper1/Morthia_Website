// Private DM notes: hand a world's notes to the editor, for the right password only.
// Called by editor/dm-notes.js when the DM unlocks the notes. Saving them goes
// through upload-places.mjs ("Publish to site"), in the same commit as the places.
//
// POST JSON: { password, world }  ->  { ok, notes: { "<place key>": "note", ... } }
//
// The notes are in Documents/<World>/dm-notes.json, which the site never serves
// (netlify.toml), so this password check is the only way to read them.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, checkWorldExists, readFile, notesPath,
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

  const text = await readFile(notesPath(world));
  let notes = {};
  if (text) {
    try { notes = JSON.parse(text); } catch { return json(502, { error: "Couldn't read the DM notes file" }); }
  }
  return json(200, { ok: true, notes });
};
