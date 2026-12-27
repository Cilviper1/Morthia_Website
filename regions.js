// The list of map regions. Every page reads this file.
//
// Regions are added, renamed, given a new map or deleted on the
// Manage regions page (manage/), which rewrites only the block between the
// BEGIN and END lines below. That block must stay plain JSON.
//   image / thumb   file names in the region's folder (the map, and the landing-page picture)
//   small / medium  optional: the map at 2048 and 4096 pixels wide, shown when zoomed out (addMapPicture)
//   height / width  the map's coordinate size; place shapes are drawn in it
//   dmOnly          optional: true = only the logged-in DM sees the world on the site (worldShown).
//                   It isn't secret: its files are still public to anyone who knows their address.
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
      "image": "Morthia-map-my3e5p2f.webp",
      "thumb": "Morthia-thumb-my3e5p2f.webp",
      "height": 6144,
      "width": 8192,
      "scale": {
        "distance": 300,
        "unit": "miles",
        "mapUnits": 359.001
      },
      "small": "Morthia-small-my3e5p2f.webp",
      "medium": "Morthia-medium-my3e5p2f.webp"
    },
    "Askeris": {
      "image": "Askeris-main.webp",
      "thumb": "Askeris-thumb.webp",
      "small": "Askeris-small.webp",
      "medium": "Askeris-medium.webp",
      "height": 6144,
      "width": 8192,
      "scale": {
        "distance": 360,
        "unit": "miles",
        "mapUnits": 305.08
      }
    },
    "Eldmere": {
      "image": "Eldmere-map.jpg",
      "thumb": "Eldmere-thumb.webp",
      "height": 2400,
      "width": 3200,
      "scale": {
        "distance": 25,
        "unit": "miles",
        "mapUnits": 200
      },
      "dmOnly": true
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
    small: r.small ? folder + encodeURIComponent(r.small) : null,
    medium: r.medium ? folder + encodeURIComponent(r.medium) : null,
    height: r.height,
    width: r.width,
    scale: r.scale || null,
    dmOnly: r.dmOnly === true,
    places: `${folder}places.json`,
    history: `${folder}history.json`,
    locations: `${folder}locations/`,
    party: `${folder}party.json`,
    factions: `${folder}factions.json`,
    encounters: `${folder}encounters.json`,
    fog: `${folder}fog.json`,
    wordHistory: `${folder}History%20of%20${k}.docx`,
    home: `../world/index.html?region=${k}`,
  };
}

// (never a DM-only world, unless there's nothing else)
const DEFAULT_REGION = REGIONS[REGION_DATA.default] && !REGIONS[REGION_DATA.default].dmOnly ? REGION_DATA.default
  : Object.keys(REGIONS).find((key) => !REGIONS[key].dmOnly) || Object.keys(REGIONS)[0];

// Does this visitor see the world? Everyone does, except that DM-only worlds are just for the
// logged-in DM (dm-login.js). publicWorlds(): the names everyone sees.
function worldShown(key) {
  const r = REGIONS[key];
  return !!r && (!r.dmOnly || (typeof DMAuth !== 'undefined' && DMAuth.loggedIn()));
}
const publicWorlds = () => Object.keys(REGIONS).filter((key) => !REGIONS[key].dmOnly);

// Which region a page is for: ?region=Askeris in its link, then the page
// you came from, then the fallback (the default region unless a page says otherwise).
function pickRegionKey(fallback = DEFAULT_REGION) {
  const fromUrl = new URLSearchParams(location.search).get('region');
  if (fromUrl && worldShown(fromUrl)) return fromUrl;
  try {
    const ref = new URL(document.referrer);
    const fromRef = new URLSearchParams(ref.search).get('region')
      || decodeURIComponent(ref.pathname.split('/').slice(-2, -1)[0] || '');
    if (fromRef && worldShown(fromRef)) return fromRef;
  } catch { /* no referrer */ }
  return fallback;
}

// ---------- Small shared helpers ----------

// makeEl('p', 'note', 'Hello') -> <p class="note">Hello</p>. Text is always set as text,
// never as HTML, so names from the data files can't inject anything.
function makeEl(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

// A small button for the panels on the map
function smallButton(label, onClick) {
  const b = makeEl('button', 'btn btn-secondary btn-small', label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

// The fields the server keeps for a place, in the order it writes them
// (netlify/functions/upload-places.mjs drops anything else, and empty values).
const PLACE_FIELDS = ['place', 'coords', 'holes', 'type', 'region', 'leader', 'alias', 'description'];

// Places in the shape the server keeps them: known fields only, empty ones dropped, keys
// sorted. Two sets of places that normalise the same publish the same. Used to tell
// whether anything has really changed (the editor's Publish and Log out).
// skipHidden: leave out hidden places (the public map never has them).
function normalisePlaces(places, { skipHidden = false } = {}) {
  const out = {};
  for (const key of Object.keys(places || {}).sort()) {
    const p = places[key] || {};
    if (skipHidden && p.hidden) continue;
    const c = {};
    for (const f of PLACE_FIELDS) {
      const v = p[f];
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
      c[f] = v;
    }
    out[key] = c;
  }
  return out;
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

// ---------- Location maps ----------
// A place can have its own map picture, named exactly like the place, in its world's folder:
//   worlds/<World>/locations/<Place name>.png     (any of these types)
// Each world only reads its own folder.
const LOCATION_IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'PNG', 'JPG', 'JPEG', 'WEBP'];

function loadsAsImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

// The address of a place's map picture, or null if there isn't one: tries every type at
// once and takes the first that loaded
async function findLocationMap(region, placeName) {
  const candidates = LOCATION_IMAGE_TYPES.map((ext) => `${region.locations}${encodeURIComponent(placeName)}.${ext}`);
  const loaded = await Promise.all(candidates.map(loadsAsImage));
  return candidates[loaded.indexOf(true)] || null;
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

// A "Copy link" button for one place. iconOnly: just the link icon (a square button; the words are its tooltip)
function copyLinkButton(regionKey, placeKey, className = 'btn btn-secondary btn-small', { iconOnly = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `${className} copy-link-btn${iconOnly ? ' icon-only' : ''}`;
  const label = (copied) => {
    if (copied) btn.textContent = iconOnly ? '✓' : '✓ Link copied';
    else iconLabel(btn, 'link', iconOnly ? '' : 'Copy link');
  };
  label(false);
  btn.title = 'Copy a link that opens this place on the map';
  btn.setAttribute('aria-label', 'Copy link to this place');
  btn.addEventListener('click', async () => {
    const url = placeLink(regionKey, placeKey);
    if (await copyText(url)) {
      label(true);
      btn.title = 'Link copied';
      setTimeout(() => { label(false); btn.title = 'Copy a link that opens this place on the map'; }, 2000);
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

// ---------- Back and forward in a details panel ----------
// The < > buttons over a panel that shows one thing after another (the map's side panel, Explore's
// details): back to what was open before, as far down as it had been read, and forward again.
//   const trail = panelTrail(scroller)   the element that scrolls -> { nav: the buttons, visit, refresh }
//   trail.visit({ id, name, open, can }) just before showing something: open() shows it again,
//                                        can() says whether it still may be (a place now under fog mayn't)
// Showing the same thing again (its id) isn't a step. Opening something after going back drops what
// was ahead, as in a browser.
function panelTrail(scroller) {
  const MOST = 100;
  let items = [], at = -1, stepping = false;
  const nav = makeEl('div', 'panel-nav');
  const make = (dir, d) => {
    const b = makeEl('button', `panel-nav-btn panel-nav-${dir}`);
    b.type = 'button';
    b.append(icon('chevron'));
    b.addEventListener('click', (e) => { e.stopPropagation(); step(d); });
    nav.append(b);
    return b;
  };
  const back = make('back', -1), forward = make('forward', 1);

  function next(d) {   // the nearest one that way that can still be shown
    let i = at + d;
    while (items[i] && items[i].can && !items[i].can()) i += d;
    return items[i] ? i : -1;
  }
  function refresh() {
    for (const [b, d, word] of [[back, -1, 'Back'], [forward, 1, 'Forward']]) {
      const i = next(d);
      b.disabled = i < 0;
      b.title = i < 0 ? word : `${word} to ${items[i].name}`;
      b.setAttribute('aria-label', b.title);
    }
  }
  const scrollTo = (y) => queueMicrotask(() => { scroller.scrollTop = y; });   // once it's been filled
  const keepPlace = () => { if (items[at] && scroller.clientWidth) items[at].scroll = scroller.scrollTop; };

  function visit(item) {
    if (stepping) return;
    if (items[at] && items[at].id === item.id) { items[at] = { ...item, scroll: items[at].scroll }; return; }
    keepPlace();
    items = [...items.slice(0, at + 1), item].slice(-MOST);
    at = items.length - 1;
    scrollTo(0);
    refresh();
  }
  function step(d) {
    const i = next(d);
    if (i < 0) return;
    keepPlace();
    at = i;
    stepping = true;
    try { items[i].open(); } finally { stepping = false; }
    scrollTo(items[i].scroll || 0);
    refresh();
  }
  refresh();
  return { nav, visit, refresh };
}

// ---------- DM fog ----------
// Areas of a world map the DM covers so players can't see them yet (worlds/<World>/fog.json,
// set in the editor's Fog tab, drawn by world/fog.js). Each fog area has a colour, an
// opacity and an edge: "cloud" (puffs along the border), "soft" (blurred) or "dashed".
// "size" is the cloud puffs' size or the blur's width, in map units. "fade" (map units, 0 = none)
// fades any edge in: the fog is see-through at its border and reaches its full opacity that far inside.
// Places under fog (their middle inside a fog area) are left out for players: not
// clickable, searchable, linked or listed on Explore. The DM, logged in, sees through the
// fog unless they switch to the players' view (fogDMView / setFogDMView).
// Note: fog only hides on screen. The map picture and places.json are still public files,
// so anything truly secret belongs in a hidden place.
const FOG_DEFAULTS = { color: '#d6dbe0', opacity: 0.9, edge: 'cloud', size: 80 };
const fogSize = (f) => Math.min(2000, Math.max(5, Number(f && f.size) || FOG_DEFAULTS.size));
const fogFade = (f) => Math.min(2000, Math.max(0, Math.round(Number(f && f.fade) || 0)));
function fogOpacity(f) {
  const o = Number(f && f.opacity);
  return Number.isFinite(o) && o > 0 ? Math.min(1, Math.max(0.1, o)) : FOG_DEFAULTS.opacity;
}

// Puffs along every border of a cloud-edged fog: [{ center: [lat, lng], r }] in map units.
// Sizes vary a little (always the same way for the same fog), so the edge looks billowy.
// Each puff sits a little inside the border (PUFF_INSET of its radius), so only about a
// third of it shows past the border, whatever the cloud size.
// Very long borders get bigger gaps, so there are never more than 600 puffs per fog.
const PUFF_INSET = 0.65;
function fogPuffs(f) {
  const puffs = [];
  const want = fogSize(f);
  let n = 0;
  for (const ring of (f && f.areas) || []) {
    if (!Array.isArray(ring) || ring.length < 3) continue;
    let length = 0, twiceArea = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      length += Math.hypot(b[0] - a[0], b[1] - a[1]);
      twiceArea += a[1] * b[0] - b[1] * a[0];   // x = lng, y = lat
    }
    const inward = twiceArea > 0 ? 1 : -1;   // the inside is on the left of a counter-clockwise ring
    // each edge's unit normal pointing inside, as [lat, lng]: the edge (dx, dy) turned left is (-dy, dx)
    const normals = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return len ? [((b[1] - a[1]) / len) * inward, (-(b[0] - a[0]) / len) * inward] : [0, 0];
    });
    // near a corner, move in along the corner's bisector instead, so corner puffs don't stick out
    const blend = (m, k) => { const y = m[0] + k[0], x = m[1] + k[1], l = Math.hypot(y, x); return l ? [y / l, x / l] : m; };
    const step = Math.max(want, length / 600);
    let carry = 0;   // distance along the border to the next puff
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const here = normals[i], before = normals[(i - 1 + ring.length) % ring.length], after = normals[(i + 1) % ring.length];
      let d = carry;
      while (d < len) {
        const t = d / len;
        const wobble = Math.abs(Math.sin(++n * 12.9898) * 43758.5453) % 1;   // 0..1, fixed per puff
        const r = step * (0.5 + 0.35 * wobble);
        const [nLat, nLng] = d < r ? blend(here, before) : len - d < r ? blend(here, after) : here;
        puffs.push({ center: [a[0] + (b[0] - a[0]) * t + nLat * r * PUFF_INSET, a[1] + (b[1] - a[1]) * t + nLng * r * PUFF_INSET], r });
        d += step;
      }
      carry = d - len;
    }
  }
  return puffs;
}

// Is [lat, lng] inside the ring? (even-odd ray test)
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > pt[0]) !== (yj > pt[0]) && pt[1] < ((xj - xi) * (pt[0] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const fogCovers = (fogs, pt) => fogs.some((f) => (f.areas || []).some((ring) => inRing(pt, ring)));

// A place's middle: the centre of its outline's area (the plain average for odd shapes)
function placeAnchor(info) {
  const c = info && info.coords;
  if (!Array.isArray(c) || !c.length) return null;
  let a = 0, y = 0, x = 0;
  for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
    const k = c[j][1] * c[i][0] - c[i][1] * c[j][0];
    a += k; x += (c[j][1] + c[i][1]) * k; y += (c[j][0] + c[i][0]) * k;
  }
  if (Math.abs(a) > 1e-9) return [y / (3 * a), x / (3 * a)];
  return [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length];
}

// The keys of the places under fog
function foggedPlaceKeys(places, fogs) {
  const out = new Set();
  if (!fogs || !fogs.length) return out;
  for (const [key, p] of Object.entries(places || {})) {
    const pt = placeAnchor(p);
    if (pt && fogCovers(fogs, pt)) out.add(key);
  }
  return out;
}

// A world's fog areas ([] if there are none). options: as for Live.load (live.js)
async function loadFog(region, options) {
  const doc = region && region.fog ? await Live.optional(region.fog, options) : null;
  return (doc && Array.isArray(doc.fogs) ? doc.fogs : []).filter((f) => f && f.id && Array.isArray(f.areas) && f.areas.length);
}

// Does this browser see through the fog? Only the logged-in DM, unless they chose the players' view.
function fogDMView() {
  try {
    if (typeof DMAuth === 'undefined' || !DMAuth.loggedIn()) return false;
    return localStorage.getItem('fog-view') !== 'player';
  } catch { return false; }
}
function setFogDMView(on) {
  try { on ? localStorage.removeItem('fog-view') : localStorage.setItem('fog-view', 'player'); } catch { /* not remembered */ }
}

// places without the ones under fog (all of them for the DM's view)
async function placesOutsideFog(places, region) {
  if (fogDMView()) return places;
  const hidden = foggedPlaceKeys(places, await loadFog(region));
  if (!hidden.size) return places;
  return Object.fromEntries(Object.entries(places || {}).filter(([k]) => !hidden.has(k)));
}

// ---------- Encounters ----------
// The kinds of encounter on the party's trail (editor/encounters.js, world/encounters.js).
// Keys are what encounters.json stores; netlify/functions/encounters.mjs keeps the same list.
// Combat has enemies; every other kind has a photo instead.
const ENCOUNTER_TYPES = {
  combat: 'Combat',
  social: 'Social',
  exploration: 'Exploration / discovery',
  hazard: 'Trap, puzzle or hazard',
  rest: 'Rest, downtime or trade',
  story: 'Story / quest milestone',
};
// The icon for each kind, on its map markers (names in ICON_PATHS, below)
const ENCOUNTER_ICONS = { combat: 'swords', social: 'talk', exploration: 'compass', hazard: 'hazard', rest: 'campfire', story: 'scroll' };

// The DM can sort encounters into sessions or chapters: encounters.json has their names in order,
// chapters: [{ id, name }], and each encounter its chapter's id. They're listed chapter by chapter;
// any without one come last (id ''). -> [{ id, name, list }], every chapter, empty ones too
function encounterSections(encounters, chapters) {
  const known = new Set(chapters.map((c) => c.id));
  const sections = [...chapters, { id: '', name: '' }].map(({ id, name }) => ({
    id, name, list: encounters.filter((e) => (known.has(e.chapter) ? e.chapter : '') === id),
  }));
  return sections.filter((s) => s.id || s.list.length);
}
// Which of a world's chapters this visitor has folded away: remembered in this browser, on the map
// and in the editor alike
function chapterFolds(world) {
  const KEY = `encounter-chapters:${world}`;
  let folded = new Set();
  try { folded = new Set(JSON.parse(localStorage.getItem(KEY)) || []); } catch { /* all open */ }
  return {
    has: (id) => folded.has(id),
    set(id, on) {
      if (on) folded.add(id); else folded.delete(id);
      try { folded.size ? localStorage.setItem(KEY, JSON.stringify([...folded])) : localStorage.removeItem(KEY); } catch { /* this visit only */ }
    },
  };
}
// Fold or unfold a chapter's part of the list (style.css .chapter): head is its button
function foldChapter(box, head, on) {
  box.classList.toggle('folded', on);
  box.querySelector('.chapter-body').inert = on;
  head.setAttribute('aria-expanded', String(!on));
}

// ---------- Icons ----------
// Small line icons drawn in the text's colour (white on the site's dark buttons), in the
// same spirit as the ⛨ and ☰ symbols. icon('search') returns an <svg>; iconMarkup() the
// same as text; iconLabel(button, 'ruler', 'Measure') sets a button to icon + words.
// In a page's HTML, <span data-icon="ruler"></span> is filled in when the page loads.
const ICON_PATHS = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>',
  ruler: '<rect x="2.5" y="7.5" width="19" height="9" rx="1"/><path d="M6.5 7.5v3M10.5 7.5v4.5M14.5 7.5v3M18.5 7.5v4.5"/>',
  flag: '<path d="M5 21V3.5"/><path d="M5 4h12.5l-2.5 4.5 2.5 4.5H5"/>',
  camera: '<path d="M3 8.5h4L9 5.5h6l2 3h4V19H3z"/><circle cx="12" cy="13.5" r="3.5"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/>',
  pointer: '<path d="M5 3.5 19 11l-6.2 1.8L10 19z"/><path d="M12.8 12.8 18 18"/>',
  book: '<path d="M3 5.5c3-1.2 6-1.2 9 .8 3-2 6-2 9-.8v13c-3-1.2-6-1.2-9 .8-3-2-6-2-9-.8z"/><path d="M12 6.3v13"/>',
  lore: '<path d="M3.5 6.5h10M3.5 11.5h7M3.5 16.5h8"/><path d="M14.5 14h6M17.5 11l3 3-3 3"/>',
  pencil: '<path d="M4 20l1-4.5L15.5 5l3.5 3.5L8.5 19z"/><path d="M13 7.5l3.5 3.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="1.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="1.5"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  swords: '<path d="M3.5 3.5 16 16M20.5 3.5 8 16"/><path d="M14 18l4-4M6 14l4 4"/><path d="M16 16l4 4M8 16l-4 4"/>',
  talk: '<path d="M3 4.5h11.5v8H8.5L5 15.8v-3.3H3z"/><path d="M17.5 9H21v8h-2v3.2L15.5 17h-5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M16 8l-2.4 5.6L8 16l2.4-5.6z"/>',
  hazard: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10v4.5M12 17.2v.1"/>',
  campfire: '<path d="M12 2.5c.6 3 4.5 4.7 4.5 8.5a4.5 4.5 0 0 1-9 0c0-1.7.8-2.9 1.9-3.9.4 1.3 1 1.9 1.7 2.1C11.7 7 11 4.8 12 2.5z"/><path d="M4 17.5l16 4M20 17.5l-16 4"/>',
  scroll: '<path d="M7 4h11.5v13"/><path d="M7 4a2.5 2.5 0 0 0-2.5 2.5V8H9.5V6.5A2.5 2.5 0 0 0 7 4z"/><path d="M9.5 8v9.5a2.5 2.5 0 0 0 2.5 2.5h7a2.5 2.5 0 0 0 2.5-3h-9.5"/><path d="M12.5 8.5h3M12.5 12h3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.5 2"/>',
  upload: '<path d="M12 15.5V4M7.5 8.5 12 4l4.5 4.5M4.5 14.5V20h15v-5.5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  star: '<path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  saveAs: '<path d="M12.5 20H4V4h12.5L20 7.5V11"/><path d="M8 4v5h7V4M18 14.5v7M14.5 18h7"/>',
  save: '<path d="M4 4h12.5L20 7.5V20H4z"/><path d="M8 4v5h7V4M7.5 20v-7h9v7"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.8 0-1.3-1-1.6-1-2.7 0-.9.7-1.5 1.7-1.5h2.3a3.5 3.5 0 0 0 3.5-3.6C20.5 6.7 16.7 3.5 12 3.5z"/><circle cx="7.8" cy="11.5" r="1"/><circle cx="10.5" cy="7.8" r="1"/><circle cx="15" cy="8.3" r="1"/>',
  frame: '<rect x="3" y="3" width="18" height="18" rx="1"/><rect x="7.5" y="7.5" width="9" height="9"/><path d="M3.5 3.5l4 4M20.5 3.5l-4 4M3.5 20.5l4-4M20.5 20.5l-4-4"/>',
  clouds: '<path d="M5.2 20h8.4a3.3 3.3 0 0 0 .5-6.55A5 5 0 0 0 4.7 12.2 3.95 3.95 0 0 0 5.2 20z"/><path d="M9.4 6.6a4.6 4.6 0 0 1 8.7 1.5 3.3 3.3 0 0 1 .3 6.4"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/>',
};

function iconMarkup(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name] || ''}</svg>`;
}

function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = iconMarkup(name);
  return t.content.firstChild;
}

function iconLabel(el, name, text) {
  el.replaceChildren(icon(name), text ? ` ${text}` : '');
}

function fillIcons(root = document) {
  root.querySelectorAll('[data-icon]:empty').forEach((el) => el.append(icon(el.dataset.icon)));
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => fillIcons());
  else fillIcons();
}

// ---------- Pictures drawn in the page ----------
// Fog and soft-edged factions are drawn once into a canvas (in map units, blur and all) and
// shown as a picture that Leaflet moves and stretches with the map art, so panning and
// zooming never redraw them. (Blurring a layer as it moves made the browser redo the blur on
// every frame, which made panning and zooming crawl.) Used by world/fog.js and the factions
// (world/factions.js, editor/factions.js).
//   pictureLayer(map, { pane, levels }) -> { set(items), remove() }: shows items, each
//     { id, look, opacity, build(s) }: look is a string that changes whenever the picture
//     would (not with its opacity); build(s) draws it at s pixels per map unit and returns
//     { canvas, bounds, pixels }. Pictures come in levels of sharpness: the softest is drawn
//     straight away (so nothing is ever missing), and sharper ones once, in quiet moments,
//     the first time the map is zoomed in far enough to need them.
//   Finished pictures are kept (PICTURE_CACHE_PIXELS at most, least recently used go first)
//   and found again by level and look, so showing the same thing again draws nothing.
const PICTURE_LEVELS = [0.125, 0.25, 0.5];   // pixels per map unit
const PICTURE_CACHE_PIXELS = 64e6;
const pictureCache = new Map();               // `${level}|${look}` -> { canvas, bounds, pixels }
let pictureCachePixels = 0;
function cachedPicture(key, make) {
  let pic = pictureCache.get(key);
  if (pic) { pictureCache.delete(key); pictureCache.set(key, pic); return pic; }   // most recently used last
  pic = make();
  pictureCache.set(key, pic);
  pictureCachePixels += pic.pixels;
  for (const [k, old] of pictureCache) {
    if (pictureCachePixels <= PICTURE_CACHE_PIXELS || k === key) break;
    pictureCache.delete(k);
    pictureCachePixels -= old.pixels;
  }
  return pic;
}

// The sharpness wanted at a zoom: half a screen pixel per screen pixel (these are soft),
// allowing for high-density screens; the softest level that's enough, else the sharpest
function pictureLevel(zoom, levels = PICTURE_LEVELS) {
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const want = Math.pow(2, zoom) * dpr * 0.5;
  return levels.find((l) => l >= want) || levels[levels.length - 1];
}

// A canvas sized to some areas (rings of [lat, lng]) plus a margin, at s pixels per map unit,
// at most maxPixels (made softer to fit). Returns { canvas, ctx, at, trace, bounds, s }:
// at([lat, lng]) -> [x, y] on the canvas; trace(ctx, ring) starts a path along a ring.
function pictureCanvas(areas, margin, s, maxPixels = 8e6) {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const ring of areas) for (const [la, ln] of ring) {
    if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
    if (ln < minLng) minLng = ln; if (ln > maxLng) maxLng = ln;
  }
  minLat -= margin; maxLat += margin; minLng -= margin; maxLng += margin;
  const area = (maxLng - minLng) * (maxLat - minLat);
  if (area * s * s > maxPixels) s = Math.sqrt(maxPixels / area);
  const W = Math.max(1, Math.ceil((maxLng - minLng) * s)), H = Math.max(1, Math.ceil((maxLat - minLat) * s));
  maxLng = minLng + W / s;   // the canvas's exact extent
  minLat = maxLat - H / s;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const at = (p) => [(p[1] - minLng) * s, (maxLat - p[0]) * s];   // lat goes up, pixels go down
  const trace = (c, ring) => {
    c.beginPath();
    ring.forEach((p, i) => { const [x, y] = at(p); i ? c.lineTo(x, y) : c.moveTo(x, y); });
    c.closePath();
  };
  return { canvas, ctx: canvas.getContext('2d'), at, trace, bounds: [[minLat, minLng], [maxLat, maxLng]], s, minLng, maxLat };
}

// Leaflet's image overlay, given a canvas instead of a picture file
let CanvasOverlay = null;
function canvasOverlay(canvas, bounds, options) {
  if (!CanvasOverlay) {
    CanvasOverlay = L.ImageOverlay.extend({
      _initImage() {
        const el = (this._image = this._url);
        L.DomUtil.addClass(el, 'leaflet-image-layer drawn-picture');
        if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
        el.onselectstart = L.Util.falseFn;
        el.onmousemove = L.Util.falseFn;
        if (this.options.zIndex != null) this._updateZIndex();
      },
    });
  }
  return new CanvasOverlay(canvas, bounds, options);
}

function pictureLayer(map, { pane, levels = PICTURE_LEVELS } = {}) {
  let items = [], timer = 0, removed = false;
  const shown = new Map();   // id -> { overlay, pic }
  const keyOf = (item, level) => `${level}|${item.look}`;
  function sync() {
    if (removed) return;
    const level = pictureLevel(map.getZoom(), levels);
    const ids = new Set(items.map((x) => x.id));
    for (const [id, s] of shown) if (!ids.has(id)) { map.removeLayer(s.overlay); shown.delete(id); }
    let missing = false;
    items.forEach((item, i) => {
      // the sharpest picture already made, up to the level wanted (the softest, drawn now, if none)
      const ready = levels.filter((l) => l <= level && pictureCache.has(keyOf(item, l)));
      const best = ready.length ? ready[ready.length - 1] : levels[0];
      if (best < level) missing = true;
      const pic = cachedPicture(keyOf(item, best), () => item.build(best));
      const s = shown.get(item.id);
      if (s && s.pic === pic) { s.overlay.setOpacity(item.opacity); s.overlay.setZIndex(i + 1); return; }
      const overlay = canvasOverlay(pic.canvas, pic.bounds, { pane, interactive: false, opacity: item.opacity, zIndex: i + 1 }).addTo(map);
      if (s) map.removeLayer(s.overlay);   // after the new one is up: no gap
      shown.set(item.id, { overlay, pic });
    });
    clearTimeout(timer);
    if (missing) timer = setTimeout(sharpen, 150);
  }
  // make one missing sharper picture in a quiet moment, show it, then come back for the next
  function sharpen() {
    if (removed) return;
    const go = () => {
      if (removed) return;
      const level = pictureLevel(map.getZoom(), levels);
      const item = items.find((x) => !pictureCache.has(keyOf(x, level)));
      if (!item) return;
      cachedPicture(keyOf(item, level), () => item.build(level));
      sync();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 1000 }); else go();
  }
  map.on('zoomend', sync);
  return {
    set(list) { items = list; sync(); },
    remove() {
      removed = true;
      clearTimeout(timer);
      map.off('zoomend', sync);
      for (const s of shown.values()) map.removeLayer(s.overlay);
      shown.clear();
    },
  };
}

// A soft-edged faction's picture (world/factions.js, editor/factions.js) at s pixels per map
// unit: its areas filled, then blurred as one over `width` map units (the blur radius is a
// third of that: the fade spans about three). The areas are filled as one shape, even-odd, as
// the map has always drawn factions: an area drawn inside another of the same faction is a hole.
const softFactionLook = (f, width) => `faction|${JSON.stringify([f.color, width, f.areas])}`;
function softFactionPicture(f, width, s) {
  const shape = pictureCanvas(f.areas, width * 1.2 + 8 / s, s);
  shape.ctx.fillStyle = f.color;
  shape.ctx.beginPath();
  for (const ring of f.areas) {
    ring.forEach((p, i) => { const [x, y] = shape.at(p); i ? shape.ctx.lineTo(x, y) : shape.ctx.moveTo(x, y); });
    shape.ctx.closePath();
  }
  shape.ctx.fill('evenodd');
  const canvas = document.createElement('canvas');
  canvas.width = shape.canvas.width;
  canvas.height = shape.canvas.height;
  const ctx = canvas.getContext('2d');
  if ('filter' in ctx) ctx.filter = `blur(${Math.min(150, Math.max(0.5, (width / 3) * shape.s)).toFixed(1)}px)`;
  ctx.drawImage(shape.canvas, 0, 0);
  shape.canvas.width = shape.canvas.height = 0;   // let it go
  return { canvas, bounds: shape.bounds, pixels: canvas.width * canvas.height };
}

// ---------- The map picture, in sizes ----------
// A world's map can be a very large picture (Morthia's is 8192 x 6144, 9 MB). Showing it at full
// size all the time makes every visitor download all of it before the map appears, and makes
// the browser shrink 50 million pixels on every frame of a pan or zoom. So the map is shown in
// sizes, all stretched over the same bounds (each a scaled copy of the full picture: the
// landing-page thumb isn't used, as it can be a different, edited picture):
//   small (2048 px, if the world has one): straight away, underneath everything
//   medium (4096 px, if it has one): when that's sharp enough for the zoom
//   the full picture: only once zoomed in far enough to need it (downloaded then, not before)
// A world without small and medium copies just shows its full picture, as before.
// A sharper size goes on top when it has loaded, and is hidden again when zoomed back out, so
// it isn't drawn when it isn't needed. Returns { sharpest(), full() }: the sharpest picture
// loaded so far, and the full one if it has loaded (Save image uses that).
// Start downloading a world's first map picture straight away (e.g. while the places and the
// fog load), so it's ready when the map is built: addMapPicture then finds it in the cache.
function warmMapPicture(region) {
  const url = region && (region.small || region.medium || region.image);
  if (!url) return;
  warmMapPicture.kept = warmMapPicture.kept || [];
  const img = new Image();
  img.src = url;
  warmMapPicture.kept.push(img);   // held, so the download isn't dropped
}

function addMapPicture(map, region, bounds) {
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const sizes = [
    ...(region.small ? [{ url: region.small, width: Math.min(2048, region.width) }] : []),   // widths until they load and say
    ...(region.medium ? [{ url: region.medium, width: Math.min(4096, region.width) }] : []),
    { url: region.image, width: region.width, full: true },
  ].filter((x, i, all) => x.url && all.findIndex((y) => y.url === x.url) === i);
  sizes.forEach((x, i) => { x.z = i + 1; });
  let isReady;
  const ready = new Promise((resolve) => { isReady = resolve; });   // a picture is showing (or couldn't load)
  function show(x) {
    if (!x.layer) {
      x.layer = L.imageOverlay(x.url, bounds, { zIndex: x.z }).addTo(map);
      const el = x.layer.getElement();
      el.style.boxSizing = 'border-box';
      x.layer.on('error', isReady);
      x.layer.on('load', () => {
        x.loaded = true;
        isReady();
        if (el.naturalWidth) x.width = el.naturalWidth;
        choose();
      });
    }
    x.layer.getElement().style.visibility = '';
  }
  // the size the zoom needs: the smallest that's sharp enough (with a little give), else the sharpest
  function choose() {
    const need = region.width * Math.pow(2, map.getZoom()) * dpr() * 0.9;
    const want = sizes.find((x) => x.width >= need) || sizes[sizes.length - 1];
    for (const x of sizes) {
      if (x === sizes[0] || x.z <= want.z) show(x);   // the smallest always; sharper ones up to the one wanted
      else if (x.layer) x.layer.getElement().style.visibility = 'hidden';   // not needed at this zoom
    }
    // a size below the one wanted, once that has loaded, isn't seen any more: hide it too
    if (want.loaded) for (const x of sizes) if (x !== want && x.z < want.z && x.layer && x !== sizes[0]) x.layer.getElement().style.visibility = 'hidden';
  }
  // (once the map has a view: before that Leaflet hasn't made the pictures' elements)
  map.whenReady(() => { map.on('zoomend resize', choose); choose(); });
  return {
    ready,
    sharpest: () => { const ok = sizes.filter((x) => x.loaded); return ok.length ? ok[ok.length - 1].layer.getElement() : null; },
    full: () => { const x = sizes.find((y) => y.full); return x && x.loaded ? x.layer.getElement() : null; },
  };
}

// ---------- Keeping the map in view ----------
// However far a map is dragged or zoomed, at least `minPx` screen pixels of its picture
// (bounds: [[0, 0], [height, width]]) stay in view, so it can't be lost off the edge.
// Dragging stops firmly at that point (Leaflet's maxBounds, padded by the view's size and
// worked out again after each zoom and resize). Leaflet's own limit only fits the zoom it was
// worked out for, so the map's _limitCenter (which Leaflet asks before every move and zoom)
// is replaced with one that works it out for the zoom being moved to.
function keepMapInView(map, bounds, minPx = 1) {
  if (!map || typeof L === 'undefined') return;
  const img = L.latLngBounds(bounds);
  // the picture's corners in pixels at a zoom
  const box = (zoom) => {
    const a = map.project(img.getSouthWest(), zoom), b = map.project(img.getNorthEast(), zoom);
    return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) };
  };
  map._limitCenter = function (center, zoom) {
    const half = this.getSize().divideBy(2), c = this.project(center, zoom), p = box(zoom);
    const x = Math.min(p.maxX + half.x - minPx, Math.max(p.minX - half.x + minPx, c.x));
    const y = Math.min(p.maxY + half.y - minPx, Math.max(p.minY - half.y + minPx, c.y));
    return x === c.x && y === c.y ? center : this.unproject(L.point(x, y), zoom);
  };
  function limit() {
    const z = map.getZoom(), size = map.getSize(), p = box(z);
    const padX = size.x - minPx, padY = size.y - minPx;
    map.setMaxBounds(L.latLngBounds(
      map.unproject(L.point(p.minX - padX, p.maxY + padY), z),
      map.unproject(L.point(p.maxX + padX, p.minY - padY), z),
    ));
  }
  map.options.maxBoundsViscosity = 1;   // a firm stop while dragging
  map.on('zoomend resize', limit);
  limit();
}

// ---------- Nothing drawn past the map's edge ----------
// Trims everything drawn on the map (fog, factions, trails, places' outlines...) to the map
// picture (bounds), so none of it shows outside the picture or its border. Markers and
// labels (Leaflet's own panes for those) aren't trimmed, nor are the panes named in `except`.
function trimToMap(map, bounds, except = []) {
  const skip = new Set(['mapPane', 'tilePane', 'shadowPane', 'markerPane', 'tooltipPane', 'popupPane', ...except]);
  const img = L.latLngBounds(bounds);
  const corners = [img.getNorthWest(), img.getNorthEast(), img.getSouthEast(), img.getSouthWest()];
  function trim(at) {
    const shape = `polygon(${corners.map((c) => { const p = at(c); return `${p.x}px ${p.y}px`; }).join(', ')})`;
    for (const [name, pane] of Object.entries(map.getPanes())) if (!skip.has(name)) pane.style.clipPath = shape;
  }
  const now = () => trim((c) => map.latLngToLayerPoint(c));
  map.on('zoom viewreset zoomend moveend resize layeradd', now);
  // a zoom slides to its new size (style.css .leaflet-zoom-anim): the trimming goes with it
  map.on('zoomanim', (e) => trim((c) => map._latLngToNewLayerPoint(c, e.zoom, e.center)));
  now();
}

// ---------- Map button labels ----------
// A label that flows out of an icon-only map button on hover (or keyboard focus), styled
// like the buttons: to the right for buttons on the left of the map, to the left for those
// on the right. hoverLabel(button, 'Measure', 'right', box) puts it in box (the button's
// container). It stays out while the pointer is on the button, clicks included, and goes
// when the pointer leaves. Returns { set(text) } for labels that change (the Party button's).
function hoverLabel(button, text, side = 'right', anchor = button.parentElement) {
  const label = document.createElement('span');
  label.className = `map-btn-label to-${side}`;
  label.setAttribute('aria-hidden', 'true');   // the button's aria-label already names it
  label.textContent = text;
  anchor.classList.add('has-map-label');
  anchor.append(label);
  let hovered = false;
  const show = (on) => label.classList.toggle('show', on);
  button.addEventListener('mouseenter', () => { hovered = true; show(true); });
  button.addEventListener('mouseleave', () => { hovered = false; show(false); });
  button.addEventListener('focus', () => { if (button.matches(':focus-visible')) show(true); });
  button.addEventListener('blur', () => { if (!hovered) show(false); });   // a button disabled while busy loses focus
  button.removeAttribute('title');   // the label replaces the browser's own tooltip
  return { set(t) { label.textContent = t; } };
}
