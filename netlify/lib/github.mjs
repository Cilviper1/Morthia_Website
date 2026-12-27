// Talking to GitHub, where the site's files are kept (see publish.mjs for the settings).

export const branch = () => process.env.GITHUB_BRANCH || 'main';

// One call to GitHub's API: { ok, status, data }. With raw, a file's own text ({ text });
// with bytes, its bytes ({ bytes }), for pictures.
export async function github(path, { method = 'GET', body, raw = false, bytes = false } = {}) {
  const res = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: raw || bytes ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'morthia-site-upload',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (bytes) return { ok: res.ok, status: res.status, bytes: res.ok ? await res.arrayBuffer() : null };
  if (raw) return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : null };
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

// Read a text file from the branch (null if missing)
export async function readFile(path) {
  const res = await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch())}`, { raw: true });
  return res.ok ? res.text : null;
}
