// DM fog: areas of a world map covered so players can't see them yet (world/fog.js).
// Called by the editor's Fog tab (editor/fog.js).
//
// POST JSON: { session, world, fogs: [fog, ...] }
//   fog: { id, name, color: "#rrggbb", opacity: 0.1-1, edge: "cloud" | "soft" | "dashed",
//          size: map units (the cloud puffs' size or the blur width),
//          fade?: map units over which it fades in from its border (left out when 0),
//          areas: [ [[lat, lng], ...], ... ] }
// Saved to worlds/<World>/fog.json. It has to be public, since players' browsers draw
// the fog; the names are only labels for the DM and never show on the map.

import {
  json, missingSetup, checkAuth, readBody, validWorldName, checkWorldExists, readFile, commitFiles, worldFolder,
} from '../lib/publish.mjs';

const MAX_FOGS = 100;
const MAX_POINTS = 60000;   // across every area of every fog
const EDGES = ['cloud', 'soft', 'dashed'];

function point(p) {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : null;
}

// Returns a clean fog or an error message
function clean(f, n) {
  if (!f || typeof f !== 'object') return `Fog area ${n} isn't valid`;
  const id = String(f.id ?? '');
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return `Fog area ${n} has a bad id`;
  const name = String(f.name ?? '').trim().slice(0, 60);
  if (!name) return `Fog area ${n} needs a name`;
  if (/[<>"`]/.test(name)) return `"${name}": fog names can't contain < > " or \``;
  const color = String(f.color ?? '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) return `"${name}" needs a colour like #d6dbe0`;
  const opacity = Number(f.opacity);
  if (!Number.isFinite(opacity) || opacity < 0.1 || opacity > 1) return `"${name}": the opacity must be between 10% and 100%`;
  const edge = String(f.edge ?? 'cloud');
  if (!EDGES.includes(edge)) return `"${name}": the edge must be cloud, soft or dashed`;
  const size = Number(f.size);
  if (!Number.isFinite(size) || size < 5 || size > 2000) return `"${name}": the edge size must be between 5 and 2000 map units`;
  const fade = f.fade == null ? 0 : Number(f.fade);
  if (!Number.isFinite(fade) || fade < 0 || fade > 2000) return `"${name}": the fade must be between 0 and 2000 map units`;
  if (!Array.isArray(f.areas)) return `"${name}": its areas must be a list`;
  const areas = [];
  for (const ring of f.areas) {
    if (!Array.isArray(ring) || ring.length < 3) return `"${name}" has an area with fewer than 3 points`;
    const pts = ring.map(point);
    if (pts.some((p) => !p)) return `"${name}" has a point that isn't a pair of numbers`;
    areas.push(pts);
  }
  return { id, name, color, opacity: Math.round(opacity * 100) / 100, edge, size: Math.round(size), ...(Math.round(fade) ? { fade: Math.round(fade) } : {}), areas };
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 4_000_000);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });
  if (!Array.isArray(input.fogs)) return json(400, { error: 'No fog was sent' });
  if (input.fogs.length > MAX_FOGS) return json(400, { error: `Up to ${MAX_FOGS} fog areas per world` });

  const fogs = [], ids = new Set();
  for (const [i, f] of input.fogs.entries()) {
    const out = clean(f, i + 1);
    if (typeof out === 'string') return json(400, { error: out });
    if (ids.has(out.id)) return json(400, { error: 'Two fog areas have the same id' });
    ids.add(out.id);
    fogs.push(out);
  }
  if (fogs.reduce((s, f) => s + f.areas.reduce((t, a) => t + a.length, 0), 0) > MAX_POINTS) {
    return json(400, { error: 'The fog areas have too many points' });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const path = `${worldFolder(world)}fog.json`;
  const before = await readFile(path);
  const text = JSON.stringify({ fogs }, null, 2) + '\n';
  const same = before != null && (() => { try { return JSON.stringify(JSON.parse(before)) === JSON.stringify(JSON.parse(text)); } catch { return false; } })();
  if (same || (before == null && !fogs.length)) return json(200, { ok: true, unchanged: true, fogs: fogs.length });

  const result = await commitFiles([{ path, content: text }], `Update fog (${world})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, fogs: fogs.length });
};
