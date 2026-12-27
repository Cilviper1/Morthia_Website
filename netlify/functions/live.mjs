// The newest map data, for everyone, straight from GitHub: a publish shows on the next page
// load, without waiting for Netlify to rebuild the site. Called by live.js on every page.
//
//   GET /.netlify/functions/live             { files: { "<path>": "<sha>" }, maps: { "<World>": "<w>x<h>" } }
//                                            (files: null if publishing isn't set up)
//   GET ...?latest=1                         the same, checked with GitHub just now (the editor)
//   GET ...?file=<path>&v=<sha>              one of those files. A version never changes, so
//                                            browsers and Netlify keep it: it's only asked for once
//
// Only public files are ever listed (isLive, netlify/lib/live.mjs), and only listed files
// are handed out, so nothing private in the repo can be asked for.

import { json, github } from '../lib/publish.mjs';
import { currentList } from '../lib/live.mjs';

const TYPES = { json: 'application/json', js: 'text/javascript', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export default async (req) => {
  if (req.method !== 'GET') return json(405, { error: 'Use GET' });
  if (!process.env.GITHUB_TOKEN || !process.env.GITHUB_REPO) return json(200, { files: null });
  const ask = new URL(req.url).searchParams;

  let list = null;
  try { list = await currentList(ask.has('latest')); } catch (e) { console.warn('Live list unavailable:', e.message); }
  if (!list) return json(503, { error: 'Not available right now' });

  const path = ask.get('file');
  if (path == null) return json(200, { files: list.files, maps: list.maps });

  if (!Object.hasOwn(list.files, path)) return json(404, { error: 'No such file' });
  const sha = list.files[path];
  const file = await github(`/git/blobs/${sha}`, { bytes: true });
  if (!file.ok) return json(503, { error: 'Not available right now' });
  const kept = ask.get('v') === sha;   // asked for by its version: it can be kept for good
  return new Response(file.bytes, {
    headers: {
      'content-type': TYPES[path.split('.').pop()],
      'x-content-type-options': 'nosniff',
      'cache-control': kept ? 'public, max-age=31536000, immutable' : 'no-store',
      ...(kept ? { 'netlify-cdn-cache-control': 'public, durable, max-age=31536000, immutable', 'netlify-vary': 'query=file|v|latest' } : {}),
    },
  });
};
