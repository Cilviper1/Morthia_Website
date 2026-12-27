// The site's ready-made styles (the colour palettes everyone can choose from, palette.js).
// Called by the Styles & Colours window when the DM publishes changes to one.
//
// POST JSON: { session, key, colours: { tile, background, text, gold, edge, field } }   ("#rrggbb" each)
//
// The styles are in styles.js. The colours a style had before are never thrown away: they go in
// styles-history.json, { "<key>": [{ until: "<ISO time>", colours }, ...] }, oldest first, which the
// window lists so the DM can bring any of them back (that's another publish, so it's kept too).

import { json, missingSetup, checkAuth, readBody, github, branch, commitFiles } from '../lib/publish.mjs';

const FILE = 'styles.js', HISTORY = 'styles-history.json';
const COLOURS = ['tile', 'background', 'text', 'gold', 'edge', 'field'];
const BEGIN = '// BEGIN STYLES\nwindow.SITE_STYLES = ', END = ';\n// END STYLES';

// A file's text, null if there's no such file, or an error Response (so a hiccup at GitHub can't be
// mistaken for an empty history, and wipe it)
async function read(path) {
  const res = await github(`/contents/${path}?ref=${encodeURIComponent(branch())}`, { raw: true });
  if (res.ok) return res.text;
  return res.status === 404 ? null : json(502, { error: 'Could not read the styles from GitHub. Please try again.' });
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 20_000);
  if (error) return error;
  const denied = await checkAuth(input, req, context);
  if (denied) return denied;

  const text = await read(FILE);
  if (text instanceof Response) return text;
  const a = text ? text.indexOf(BEGIN) : -1, b = a < 0 ? -1 : text.indexOf(END, a);
  let styles = null;
  try { styles = JSON.parse(text.slice(a + BEGIN.length, b)); } catch { /* checked below */ }
  if (b < 0 || !styles) return json(502, { error: 'Could not read the styles (styles.js) on GitHub' });

  const key = String(input.key ?? '');
  if (!Object.hasOwn(styles, key)) return json(400, { error: "There's no such style" });
  const colours = {};
  for (const c of COLOURS) {
    const hex = input.colours?.[c];
    if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return json(400, { error: 'Every colour must be like #162d35' });
    colours[c] = hex.toLowerCase();
  }
  const was = Object.fromEntries(COLOURS.map((c) => [c, styles[key][c]]));

  const kept = await read(HISTORY);
  if (kept instanceof Response) return kept;
  let history = {};
  if (kept != null) {
    try { history = JSON.parse(kept); } catch { history = null; }
    if (!history || typeof history !== 'object' || Array.isArray(history)) return json(502, { error: 'Could not read the earlier styles (styles-history.json) on GitHub' });
  }
  const versions = Array.isArray(history[key]) ? history[key] : [];
  if (COLOURS.every((c) => was[c] === colours[c])) return json(200, { ok: true, unchanged: true, colours, versions });

  versions.push({ until: new Date().toISOString(), colours: was });
  history[key] = versions;
  styles[key] = { name: styles[key].name, ...colours };
  const result = await commitFiles([
    { path: FILE, content: text.slice(0, a + BEGIN.length) + JSON.stringify(styles, null, 2) + text.slice(b) },
    { path: HISTORY, content: JSON.stringify(history, null, 2) + '\n' },
  ], `Update style (${styles[key].name})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, colours, versions });
};
