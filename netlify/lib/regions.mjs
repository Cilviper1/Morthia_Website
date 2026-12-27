// The list of worlds inside regions.js: reading it, and writing it back.

const BEGIN = '// BEGIN REGION DATA\n';
const END = '// END REGION DATA';

export function readRegions(text) {
  const a = text ? text.indexOf(BEGIN) : -1;
  const b = a < 0 ? -1 : text.indexOf(END, a);
  if (b < 0) return null;
  const m = text.slice(a + BEGIN.length, b).trim().match(/^const REGION_DATA = ([\s\S]*);$/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    if (!data || typeof data.regions !== 'object' || Array.isArray(data.regions)) return null;
    return data;
  } catch { return null; }
}

export function writeRegions(text, data) {
  const a = text.indexOf(BEGIN) + BEGIN.length;
  const b = text.indexOf(END, a);
  return text.slice(0, a) + 'const REGION_DATA = ' + JSON.stringify(data, null, 2) + ';\n' + text.slice(b);
}
