// Checking what the editor sends, shared by the publishing functions: every value is
// rebuilt from scratch, so nothing unexpected can reach the site's files.

export const ID = /^[a-z0-9-]{1,40}$/;

// A point on the map, [lat, lng], rounded to 2 decimals; null if it isn't one
export function point(p) {
  return Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)
    ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100] : null;
}

export const text = (v, max) => String(v ?? '').trim().slice(0, max);

// An https:// address, tidied; null if it isn't one
export const httpsUrl = (v) => {
  try { const u = new URL(v); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
};

// Names go into pages and file names, so these characters are kept out
export const plainName = (s) => !/[<>"`]/.test(s);

// The areas of a faction or fog, each a ring of 3 or more points -> the clean list, or an
// error message. name: what they belong to, for the message
export function cleanAreas(list, name) {
  if (!Array.isArray(list)) return `"${name}": its areas must be a list`;
  const areas = [];
  for (const ring of list) {
    if (!Array.isArray(ring) || ring.length < 3) return `"${name}" has an area with fewer than 3 points`;
    const pts = ring.map(point);
    if (pts.some((p) => !p)) return `"${name}" has a point that isn't a pair of numbers`;
    areas.push(pts);
  }
  return areas;
}
export const countPoints = (list) => list.reduce((s, x) => s + x.areas.reduce((t, a) => t + a.length, 0), 0);

// Does a saved file (its text, or null) already hold exactly this?
export function sameJson(saved, value) {
  if (saved == null) return false;
  try { return JSON.stringify(JSON.parse(saved)) === JSON.stringify(value); } catch { return false; }
}
