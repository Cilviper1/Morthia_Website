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
      "width": 8192
    },
    "Askeris": {
      "image": "Askeris-main.jpg",
      "thumb": "Askeris-thumb.webp",
      "height": 6144,
      "width": 8192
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

// A "Copy link" button for one place
function copyLinkButton(regionKey, placeKey, className = 'btn btn-secondary btn-small') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `${className} copy-link-btn`;
  btn.textContent = '🔗 Copy link';
  btn.title = 'Copy a link that opens this place on the map';
  btn.addEventListener('click', async () => {
    const url = placeLink(regionKey, placeKey);
    if (await copyText(url)) {
      btn.textContent = '✓ Link copied';
      setTimeout(() => { btn.textContent = '🔗 Copy link'; }, 2000);
    } else {
      window.prompt('Copy this link:', url);
    }
  });
  return btn;
}
