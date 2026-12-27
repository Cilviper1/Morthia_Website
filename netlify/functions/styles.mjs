// The site's ready-made styles (the colour palettes everyone can choose from, palette.js).
// Called by the Styles & Colours window when the DM publishes changes to one, or adds or removes one.
//
// POST JSON: { session, action?, ... }        colours: { header, headerText, tile, background, text, gold, edge, field }, "#rrggbb" each
//   header and headerText can also be "match" (or left out): the same as tile and text. They're left out of the files then.
//   (no action)       { key, colours }        change a style's colours
//   action "create":  { name, colours }       a new style, for everyone ("Save As"); replies with its key, "site-<n>"
//   action "rename":  { key, name }
//   action "order":   { order: [key, ...] }   the order they're listed in
//   action "default": { key }                 the one visitors see until they choose
//   action "remove":  { key }                 take one of those away again (the six the site came with stay)
//
// The styles are in styles.js. The colours a style had before are never thrown away: they go in
// styles-history.json, { "<key>": [{ until: "<ISO time>", colours }, ...] }, oldest first, which the
// window lists so the DM can bring any of them back (that's another publish, so it's kept too).
// A removed style's last colours are kept there as well, with its name and removed: true.

import { json, missingSetup, checkAuth, readBody, github, branch, commitFiles } from '../lib/publish.mjs';

const MOST = 30, NAME = 24;   // styles in all, and letters in a name
const FILE = 'styles.js', HISTORY = 'styles-history.json';
const COLOURS = ['header', 'headerText', 'tile', 'background', 'text', 'gold', 'edge', 'field'];
const BEGIN = '// BEGIN STYLES\nwindow.SITE_STYLES = ', END = ';\n// END STYLES';

const DEFAULT = /^window\.SITE_DEFAULT_STYLE = "([^"]*)";$/m;
const CAN_MATCH = ['header', 'headerText'];
const forFile = (colours) => Object.fromEntries(Object.entries(colours).filter(([, v]) => v !== 'match'));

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

  const { action } = input;
  if (action != null && !['create', 'remove', 'order', 'default', 'rename'].includes(action)) return json(400, { error: 'Unknown action' });
  if (action === 'order') {
    if (!Array.isArray(input.order) || !input.order.length || input.order.length > 200 || !input.order.every((k) => typeof k === 'string')) return json(400, { error: 'No order was sent' });
    // any not mentioned (added since that window was opened) stay at the end; any that are gone are passed over
    const order = [...new Set([...input.order.filter((k) => Object.hasOwn(styles, k)), ...Object.keys(styles)])];
    if (order.join() === Object.keys(styles).join()) return json(200, { ok: true, unchanged: true, order });
    const sorted = Object.fromEntries(order.map((k) => [k, styles[k]]));
    const result = await commitFiles([{ path: FILE, content: text.slice(0, a + BEGIN.length) + JSON.stringify(sorted, null, 2) + text.slice(b) }], 'Update the order of the styles');
    if (result instanceof Response) return result;
    return json(200, { ok: true, commit: result.url, order });
  }
  let key = String(input.key ?? '');
  if (action !== 'create' && !Object.hasOwn(styles, key)) return json(400, { error: "There's no such style" });
  const isDefault = key === (text.match(DEFAULT)?.[1] ?? 'sea');
  if (action === 'default') {
    if (isDefault) return json(200, { ok: true, unchanged: true, key });
    if (!DEFAULT.test(text)) return json(502, { error: 'Could not read the default style (styles.js) on GitHub' });
    const result = await commitFiles([{ path: FILE, content: text.replace(DEFAULT, () => `window.SITE_DEFAULT_STYLE = "${key}";`) }], `Default style (${styles[key].name})`);
    if (result instanceof Response) return result;
    return json(200, { ok: true, commit: result.url, key });
  }
  if (action === 'remove' && !/^site-\d+$/.test(key)) return json(400, { error: "The site's own styles can't be removed" });
  if (action === 'remove' && isDefault) return json(400, { error: "That's the site's default style. Make another one the default first." });
  const colours = {};
  for (const c of action === 'remove' || action === 'rename' ? [] : COLOURS) {
    const hex = input.colours?.[c];
    if (CAN_MATCH.includes(c) && (hex == null || hex === 'match')) { colours[c] = 'match'; continue; }
    if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return json(400, { error: 'Every colour must be like #162d35' });
    colours[c] = hex.toLowerCase();
  }
  let name = '';
  if (action === 'create' || action === 'rename') {
    name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
    if (!name) return json(400, { error: 'Give the style a name' });
    if (name.length > NAME) return json(400, { error: `Names can be up to ${NAME} letters` });
    if (/[<>"`]/.test(name)) return json(400, { error: 'Names can\'t contain < > " or `' });
    if (Object.entries(styles).some(([k, s]) => !(action === 'rename' && k === key) && s.name.toLowerCase() === name.toLowerCase())) return json(400, { error: `There's already a style called ${name}` });
    if (action === 'create' && Object.keys(styles).length >= MOST) return json(400, { error: `Up to ${MOST} styles` });
  }
  if (action === 'rename') {
    const old = styles[key].name;
    if (old === name) return json(200, { ok: true, unchanged: true, key, name });
    styles[key].name = name;
    const result = await commitFiles([{ path: FILE, content: text.slice(0, a + BEGIN.length) + JSON.stringify(styles, null, 2) + text.slice(b) }], `Rename style (${old} to ${name})`);
    if (result instanceof Response) return result;
    return json(200, { ok: true, commit: result.url, key, name });
  }

  const kept = await read(HISTORY);
  if (kept instanceof Response) return kept;
  let history = {};
  if (kept != null) {
    try { history = JSON.parse(kept); } catch { history = null; }
    if (!history || typeof history !== 'object' || Array.isArray(history)) return json(502, { error: 'Could not read the earlier styles (styles-history.json) on GitHub' });
  }

  const save = (message) => commitFiles([
    { path: FILE, content: text.slice(0, a + BEGIN.length) + JSON.stringify(styles, null, 2) + text.slice(b) },
    { path: HISTORY, content: JSON.stringify(history, null, 2) + '\n' },
  ], message);

  if (action === 'create') {
    // a number never used before, so nobody's own changes to a removed style turn up on this one
    key = `site-${1 + Math.max(0, ...[...Object.keys(styles), ...Object.keys(history)].map((k) => Number(k.match(/^site-(\d+)$/)?.[1] || 0)))}`;
    styles[key] = { name, ...forFile(colours) };
    const result = await save(`Add style (${name})`);
    if (result instanceof Response) return result;
    return json(200, { ok: true, commit: result.url, key, name, colours, versions: [] });
  }

  const was = Object.fromEntries(COLOURS.map((c) => [c, styles[key][c] ?? (CAN_MATCH.includes(c) ? 'match' : undefined)]));
  const versions = Array.isArray(history[key]) ? history[key] : [];
  if (action === 'remove') {
    ({ name } = styles[key]);
    versions.push({ until: new Date().toISOString(), colours: forFile(was), name, removed: true });
    history[key] = versions;
    delete styles[key];
    const result = await save(`Remove style (${name})`);
    if (result instanceof Response) return result;
    return json(200, { ok: true, commit: result.url });
  }

  if (COLOURS.every((c) => was[c] === colours[c])) return json(200, { ok: true, unchanged: true, colours, versions });

  versions.push({ until: new Date().toISOString(), colours: forFile(was) });
  history[key] = versions;
  styles[key] = { name: styles[key].name, ...forFile(colours) };
  const result = await save(`Update style (${styles[key].name})`);
  if (result instanceof Response) return result;
  return json(200, { ok: true, commit: result.url, colours, versions });
};
