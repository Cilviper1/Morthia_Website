// Netlify Function: publish a world's history uploaded from its History page.
//
// POST /.netlify/functions/upload-history
//   { world, password, history, docxBase64? }
//
// Checks the password, checks the history data again on the server, then commits
// worlds/<World>/history.json (and the original Word file) to GitHub in one commit.
// Netlify redeploys from that commit, so everyone sees the new history.
// Setup: see netlify/lib/publish.mjs for the environment variables.

import {
  json, missingSetup, checkPassword, readBody, validWorldName, checkWorldExists, commitFiles, branch, worldFolder,
} from '../lib/publish.mjs';

const ALLOWED_TAGS = new Set(['p', 'strong', 'em', 'b', 'i', 'br', 'ul', 'ol', 'li', 'h4']);
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_DOCX_BYTES = 4 * 1024 * 1024;

function str(v, max, field) {
  if (v == null) return '';
  if (typeof v !== 'string') throw new Error(`${field} must be text`);
  if (v.length > max) throw new Error(`${field} is too long`);
  return v;
}

function safeHtml(v, field) {
  const s = str(v, 200000, field);
  for (const m of s.matchAll(/<\/?\s*([a-zA-Z0-9]+)[^>]*>/g)) {
    if (!ALLOWED_TAGS.has(m[1].toLowerCase())) throw new Error(`${field} contains a <${m[1]}> tag, which isn't allowed`);
    if (/\s[a-z-]+\s*=/i.test(m[0])) throw new Error(`${field} contains HTML attributes, which aren't allowed`);
  }
  return s;
}

// Rebuild the history with only the fields the site uses
function cleanHistory(h, world) {
  if (!h || typeof h !== 'object' || !Array.isArray(h.eras)) throw new Error('History data is missing its eras');
  const title = str(h.title, 300, 'Title');
  const escaped = world.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!new RegExp(`\\b${escaped}\\b`, 'i').test(title)) throw new Error(`The Title must name ${world}`);
  if (h.world && h.world !== world) throw new Error(`This history belongs to ${h.world}, not ${world}`);
  if (!h.eras.length) throw new Error('The history has no eras');
  if (h.eras.length > 200) throw new Error('Too many eras');

  let eventCount = 0;
  const eras = h.eras.map((e, i) => {
    const name = str(e.name, 300, `Era ${i + 1} name`);
    if (!name.trim()) throw new Error(`Era ${i + 1} has no name`);
    const events = (Array.isArray(e.events) ? e.events : []).map((ev, j) => {
      if (++eventCount > 5000) throw new Error('Too many events');
      return {
        id: str(ev.id, 200, 'Event id'),
        year: str(ev.year, 100, 'Event year'),
        title: str(ev.title, 300, 'Event title'),
        body: safeHtml(ev.body, `"${ev.title || `Event ${j + 1}`}"`),
      };
    });
    return {
      id: str(e.id, 200, 'Era id'),
      name,
      span: str(e.span, 200, 'Era dates'),
      summary: safeHtml(e.summary, `"${name}" overview`),
      events,
    };
  });
  return { title, world, eras };
}

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, MAX_JSON_BYTES + MAX_DOCX_BYTES * 1.4);
  if (error) return error;

  const wrong = await checkPassword(input.password, req, context);
  if (wrong) return wrong;

  const world = String(input.world || '');
  if (!validWorldName(world)) return json(400, { error: 'Unknown world' });

  let history;
  try {
    history = cleanHistory(input.history, world);
  } catch (err) {
    return json(400, { error: err.message });
  }
  const historyText = JSON.stringify(history, null, 2) + '\n';
  if (Buffer.byteLength(historyText) > MAX_JSON_BYTES) return json(413, { error: 'The history is too large' });

  let docx = null;
  if (input.docxBase64) {
    docx = String(input.docxBase64);
    if (!/^[A-Za-z0-9+/=]+$/.test(docx)) return json(400, { error: 'The Word file was not sent correctly' });
    if (docx.length * 0.75 > MAX_DOCX_BYTES) return json(413, { error: 'The Word file is too large' });
  }

  const missing = await checkWorldExists(world);
  if (missing) return missing;

  const files = [{ path: `${worldFolder(world)}history.json`, content: historyText }];
  if (docx) files.push({ path: `${worldFolder(world)}History of ${world}.docx`, content: docx, encoding: 'base64' });

  const nEvents = history.eras.reduce((n, e) => n + e.events.length, 0);
  const result = await commitFiles(files,
    `Update ${world} history (${history.eras.length} eras, ${nEvents} events)\n\nUploaded from the ${world} History page.`);
  if (result instanceof Response) return result;

  return json(200, { ok: true, commit: result.sha, url: result.url, branch: branch(), eras: history.eras.length, events: nEvents });
};
