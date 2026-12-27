// Factions and kingdoms: coloured areas of influence that players can turn on and off
// on a world map (world/factions.js). Called by the editor's Factions tab (editor/factions.js).
//
// POST JSON: { session, world, factions: [faction, ...], privateIncluded }
//   faction: { id, name, color: "#rrggbb", edge: "dashed" | "soft", hidden, areas: [ [[lat, lng], ...], ... ] }
//   (edge: a dashed border, or a soft blur; saved only when soft, with blur: its width in map units)
//   privateIncluded: the editor had the private data loaded, so the hidden
//   factions it sends are the whole set. Otherwise the secret ones already saved are kept.
// Public factions go to worlds/<World>/factions.json, in the DM's order; hidden (secret)
// ones to Documents/<World>/hidden-factions.json, which the site never serves
// (netlify.toml), each with position: its place in the whole list.

import {
  json, dmFunction, worldFolder, hiddenFactionsPath, checkWorldExists, readFile, commitFiles,
} from '../lib/publish.mjs';
import { ID, text, plainName, cleanAreas, countPoints, sameJson } from '../lib/clean.mjs';

const MAX_FACTIONS = 100;
const MAX_POINTS = 60000;   // across every area of every faction

// Returns { faction, hidden } or an error message
function clean(f, n) {
  if (!f || typeof f !== 'object') return `Faction ${n} isn't valid`;
  const id = String(f.id ?? '');
  if (!ID.test(id)) return `Faction ${n} has a bad id`;
  const name = text(f.name, 60);
  if (!name) return `Faction ${n} needs a name`;
  if (!plainName(name)) return `"${name}": faction names can't contain < > " or \``;
  const color = String(f.color ?? '').toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) return `"${name}" needs a colour like #c0392b`;
  const edge = f.edge == null || f.edge === 'dashed' ? null : f.edge;
  if (edge !== null && edge !== 'soft') return `"${name}": the edge must be dashed or soft`;
  let blur = null;
  if (edge && f.blur != null) {
    blur = Number(f.blur);
    if (!Number.isFinite(blur) || blur < 1 || blur > 5000) return `"${name}": the blur width must be between 1 and 5000 map units`;
    blur = Math.round(blur);
  }
  const areas = cleanAreas(f.areas, name);
  if (typeof areas === 'string') return areas;
  return { faction: { id, name, color, ...(edge ? { edge } : {}), ...(blur ? { blur } : {}), areas }, hidden: f.hidden === true };
}

async function readList(path) {
  const text = await readFile(path);
  if (!text) return { list: [], text: null };
  try {
    const doc = JSON.parse(text);
    return { list: Array.isArray(doc.factions) ? doc.factions : [], text };
  } catch { return { list: [], text }; }
}

export default dmFunction(4_000_000, async (input, world) => {
  if (!Array.isArray(input.factions)) return json(400, { error: 'No factions were sent' });
  if (input.factions.length > MAX_FACTIONS) return json(400, { error: `Up to ${MAX_FACTIONS} factions per world` });

  const pub = [], hid = [], ids = new Set();
  for (const [i, f] of input.factions.entries()) {
    const out = clean(f, i + 1);
    if (typeof out === 'string') return json(400, { error: out });
    if (ids.has(out.faction.id)) return json(400, { error: 'Two factions have the same id' });
    ids.add(out.faction.id);
    // a secret faction remembers its place in the whole list (public ones keep theirs by
    // their order in factions.json), so the editor shows them in the DM's order
    if (out.hidden) hid.push({ ...out.faction, position: i });
    else pub.push(out.faction);
  }
  const privateIncluded = input.privateIncluded === true;
  if (hid.length && !privateIncluded) {
    return json(400, { error: 'Your private data has to load in the editor before secret factions can be published' });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const publicPath = `${worldFolder(world)}factions.json`;
  const secretPath = hiddenFactionsPath(world);
  const before = await readList(publicPath);
  const beforeSecret = await readList(secretPath);
  // Without the private data, keep the secret factions already saved (except any now made public)
  const secret = privateIncluded ? hid : beforeSecret.list.filter((f) => f && !ids.has(f.id));
  if (countPoints(pub) + countPoints(hid) > MAX_POINTS) return json(400, { error: 'The faction areas have too many points' });

  const files = [];
  for (const [path, saved, list] of [[publicPath, before.text, pub], [secretPath, beforeSecret.text, secret]]) {
    if (sameJson(saved, { factions: list }) || (saved == null && !list.length)) continue;
    files.push({ path, content: JSON.stringify({ factions: list }, null, 2) + '\n' });
  }
  if (!files.length) return json(200, { ok: true, unchanged: true, factions: pub.length, hidden: secret.length });

  const result = await commitFiles(files, `Update factions (${world})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, factions: pub.length, hidden: secret.length });
});
