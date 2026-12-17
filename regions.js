// The list of map regions. Every page reads this file.
//
// Regions are added, renamed, given a new map or deleted on the
// Manage regions page (manage/), which rewrites only the block between the
// BEGIN and END lines below. That block must stay plain JSON.
//   image / thumb   file names in the region's folder (the map, and the landing-page picture)
//   height / width  the map's coordinate size; place shapes are drawn in it
//   scale           optional: { distance, unit: "miles" | "km", mapUnits } - "distance" is
//                   mapUnits apart on the map. Set from the editor's "Map scale" button.
// Everything a region has lives in its own folder, worlds/<Region>/:
//   places.json, history.json, the map and landing picture, locations/ (location
//   maps) and "History of <Region>.docx" (the Word history).

// BEGIN REGION DATA
const REGION_DATA = {
  "default": "Morthia",
  "regions": {
    "Morthia": {
      "image": "Morthia-Web-Official.jpg",
      "thumb": "Morthia-thumb.webp",
      "height": 6144,
      "width": 8192,
      "scale": {
        "distance": 300,
        "unit": "miles",
        "mapUnits": 359.001
      }
    },
    "Askeris": {
      "image": "Askeris-main.jpg",
      "thumb": "Askeris-thumb.webp",
      "height": 6144,
      "width": 8192,
      "scale": {
        "distance": 360,
        "unit": "miles",
        "mapUnits": 305.08
      }
    }
  }
};
// END REGION DATA

// Paths below are relative to a page one folder down (world/, explore/, ...).
const REGIONS = {};
for (const [key, r] of Object.entries(REGION_DATA.regions)) {
  const k = encodeURIComponent(key);
  const folder = `../worlds/${k}/`;
  REGIONS[key] = {
    name: key,
    folder,
    image: folder + encodeURIComponent(r.image),
    thumb: folder + encodeURIComponent(r.thumb),
    height: r.height,
    width: r.width,
    scale: r.scale || null,
    places: `${folder}places.json`,
    history: `${folder}history.json`,
    locations: `${folder}locations/`,
    party: `${folder}party.json`,
    factions: `${folder}factions.json`,
    wordHistory: `${folder}History%20of%20${k}.docx`,
    home: `../world/index.html?region=${k}`,
  };
}

const DEFAULT_REGION = REGIONS[REGION_DATA.default] ? REGION_DATA.default : Object.keys(REGIONS)[0];

// Which region a page is for: ?region=Askeris in its link, then the page
// you came from, then the fallback (the default region unless a page says otherwise).
function pickRegionKey(fallback = DEFAULT_REGION) {
  const fromUrl = new URLSearchParams(location.search).get('region');
  if (fromUrl && REGIONS[fromUrl]) return fromUrl;
  try {
    const ref = new URL(document.referrer);
    const fromRef = new URLSearchParams(ref.search).get('region')
      || decodeURIComponent(ref.pathname.split('/').slice(-2, -1)[0] || '');
    if (fromRef && REGIONS[fromRef]) return fromRef;
  } catch { /* no referrer */ }
  return fallback;
}

// A place's shape for L.polygon(): the outline, plus any cut-out holes.
// Places store holes separately ("holes": [[[lat, lng], ...], ...]) so
// anything that only reads "coords" keeps working.
function placeRings(info) {
  return Array.isArray(info.holes) && info.holes.length
    ? [info.coords, ...info.holes]
    : info.coords;
}

// Turn a description into paragraphs: a blank line starts a new paragraph,
// a single line break stays a line break. Text only, never HTML.
function descriptionParagraphs(text) {
  const frag = document.createDocumentFragment();
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean)
    .forEach(p => {
      const el = document.createElement('p');
      el.textContent = p;
      el.style.whiteSpace = 'pre-line';
      frag.append(el);
    });
  return frag;
}

// ---------- Links to one place ----------
// world/index.html?region=Morthia&place=Carran opens Carran on Morthia's map.
// (For pages one folder down: world/, explore/, ...)
function placeLink(regionKey, placeKey) {
  return new URL(`../world/index.html?region=${encodeURIComponent(regionKey)}&place=${encodeURIComponent(placeKey)}`, location.href).href;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the old way */ }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;opacity:0';
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch { return false; }
}

// A "Copy link" button for one place. iconOnly: just 🔗 (a square button; the words are its tooltip)
function copyLinkButton(regionKey, placeKey, className = 'btn btn-secondary btn-small', { iconOnly = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `${className} copy-link-btn${iconOnly ? ' icon-only' : ''}`;
  const label = (copied) => (iconOnly ? (copied ? '✓' : '🔗') : (copied ? '✓ Link copied' : '🔗 Copy link'));
  btn.textContent = label(false);
  btn.title = 'Copy a link that opens this place on the map';
  btn.setAttribute('aria-label', 'Copy link to this place');
  btn.addEventListener('click', async () => {
    const url = placeLink(regionKey, placeKey);
    if (await copyText(url)) {
      btn.textContent = label(true);
      btn.title = 'Link copied';
      setTimeout(() => { btn.textContent = label(false); btn.title = 'Copy a link that opens this place on the map'; }, 2000);
    } else {
      window.prompt('Copy this link:', url);
    }
  });
  return btn;
}

// ---------- Linked lore ----------
// Place names (and aliases) mentioned in a description or history text become links
// to that place on the map. Only the first mention of each place in a passage is
// linked, and a place never links to itself. Only public places are ever known here.

// places: { key: place } -> an index for linkPlaceNames, or null if there's nothing to link
function placeNameIndex(places) {
  const byName = new Map();
  for (const [key, p] of Object.entries(places || {})) {
    for (const name of [p && p.place || key, p && p.alias]) {
      const n = typeof name === 'string' ? name.trim() : '';
      if (n.length >= 3 && !byName.has(n)) byName.set(n, key);
    }
  }
  if (!byName.size) return null;
  const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escape);   // longest first
  return { byName, regex: new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu') };
}

// Turn mentions inside root into links. onOpen(key), if given, opens the place on this page
// (a normal click); otherwise, or with Ctrl/Cmd, the link opens the world map.
function linkPlaceNames(root, index, { regionKey, skipKey = null, onOpen = null } = {}) {
  if (!root || !index) return;
  const linked = new Set(skipKey != null ? [skipKey] : []);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement && n.parentElement.closest('a, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue;
    const frag = document.createDocumentFragment();
    let last = 0, changed = false, m;
    index.regex.lastIndex = 0;
    while ((m = index.regex.exec(text))) {
      const key = index.byName.get(m[0]);
      if (linked.has(key)) continue;
      linked.add(key);
      frag.append(text.slice(last, m.index));
      const a = document.createElement('a');
      a.className = 'lore-link';
      a.textContent = m[0];
      a.href = placeLink(regionKey, key);
      a.title = `Show ${m[0]} on the map`;
      if (onOpen) {
        a.addEventListener('click', (e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;   // new tab: follow the link
          e.preventDefault();
          onOpen(key);
        });
      }
      frag.append(a);
      last = m.index + m[0].length;
      changed = true;
    }
    if (changed) {
      frag.append(text.slice(last));
      node.replaceWith(frag);
    }
  }
}
