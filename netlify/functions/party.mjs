// The party's position and the trail they've travelled, shown on a world map.
// Called by the editor's Party tab (editor/party.js). Public: players see it.
//
// POST JSON: { password, world, party }
//   party: { label, location: [lat, lng] | null, route: [[lat, lng], ...] }
// Writes worlds/<World>/party.json in one commit.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, checkWorldExists, readFile, commitFiles, worldFolder,
} from '../lib/publish.mjs';

const MAX_POINTS = 5000;

function point(p) {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : null;
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 500_000);
  if (error) return error;
  const denied = await checkPassword(input.password, req, context);
  if (denied) return denied;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
  const p = input.party;
  if (!p || typeof p !== 'object') return json(400, { error: 'No party position was sent' });

  const label = String(p.label ?? 'The party').trim().slice(0, 60) || 'The party';
  if (/[<>"`]/.test(label)) return json(400, { error: 'The party name can\'t contain < > " or `' });
  const location = p.location == null ? null : point(p.location);
  if (p.location != null && !location) return json(400, { error: "The party's position isn't a pair of numbers" });
  if (!Array.isArray(p.route || [])) return json(400, { error: 'The trail must be a list of points' });
  const route = (p.route || []).map(point);
  if (route.some((x) => !x)) return json(400, { error: 'The trail has a point that isn\'t a pair of numbers' });
  if (route.length > MAX_POINTS) return json(400, { error: 'The trail is too long' });

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const party = { label, location, route, updated: new Date().toISOString().slice(0, 10) };
  const path = `${worldFolder(world)}party.json`;
  const before = await readFile(path);
  try {
    const old = before && JSON.parse(before);
    if (old && JSON.stringify({ ...old, updated: null }) === JSON.stringify({ ...party, updated: null })) {
      return json(200, { ok: true, unchanged: true, party: old });
    }
  } catch { /* replace it */ }

  const result = await commitFiles([{ path, content: JSON.stringify(party, null, 2) + '\n' }],
    location ? `Move the party (${world})` : `Take the party off the map (${world})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, party });
};
