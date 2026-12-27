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

import { json, dmFunction, worldFolder, checkWorldExists, readFile, commitFiles } from '../lib/publish.mjs';
import { ID, text, plainName, cleanAreas, countPoints, sameJson } from '../lib/clean.mjs';

const MAX_FOGS = 100;
const MAX_POINTS = 60000;   // across every area of every fog
const EDGES = ['cloud', 'soft', 'dashed'];

// Returns a clean fog or an error message
function clean(f, n) {
  if (!f || typeof f !== 'object') return `Fog area ${n} isn't valid`;
  const id = String(f.id ?? '');
  if (!ID.test(id)) return `Fog area ${n} has a bad id`;
  const name = text(f.name, 60);
  if (!name) return `Fog area ${n} needs a name`;
  if (!plainName(name)) return `"${name}": fog names can't contain < > " or \``;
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
  const areas = cleanAreas(f.areas, name);
  if (typeof areas === 'string') return areas;
  return { id, name, color, opacity: Math.round(opacity * 100) / 100, edge, size: Math.round(size), ...(Math.round(fade) ? { fade: Math.round(fade) } : {}), areas };
}

export default dmFunction(4_000_000, async (input, world) => {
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
  if (countPoints(fogs) > MAX_POINTS) {
    return json(400, { error: 'The fog areas have too many points' });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const path = `${worldFolder(world)}fog.json`;
  const before = await readFile(path);
  if (sameJson(before, { fogs }) || (before == null && !fogs.length)) return json(200, { ok: true, unchanged: true, fogs: fogs.length });

  const result = await commitFiles([{ path, content: JSON.stringify({ fogs }, null, 2) + '\n' }], `Update fog (${world})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, fogs: fogs.length });
});
