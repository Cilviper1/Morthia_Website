// The list of map regions. Every page reads this file.
//
// Regions are added, renamed, given a new map or deleted on the
// Manage regions page (manage/), which rewrites only the block between the
// BEGIN and END lines below. That block must stay plain JSON.
//   image / thumb   file names in images/ (the map, and the landing-page picture)
//   height / width  the map's coordinate size; place shapes are drawn in it
// Each region's places and history live in its own folder: <Region>/places.json
// and <Region>/history.json.

// BEGIN REGION DATA
const REGION_DATA = {
  "default": "Morthia",
  "regions": {
    "Morthia": {
      "image": "Morthia-Web-Official.jpg",
      "thumb": "Morthia-min.jpg",
      "height": 6144,
      "width": 8192
    },
    "Askeris": {
      "image": "Askeris-main.jpg",
      "thumb": "Askeris-main.jpg",
      "height": 6144,
      "width": 8192
    },
    "FireStone": {
      "image": "FireStone-map-mxnrjwi0.jpg",
      "thumb": "FireStone-thumb-mxnrjwi0.webp",
      "height": 1536,
      "width": 2040
    }
  }
};
// END REGION DATA

// Paths below are relative to a page one folder down (world/, explore/, ...).
const REGIONS = {};
for (const [key, r] of Object.entries(REGION_DATA.regions)) {
  const k = encodeURIComponent(key);
  REGIONS[key] = {
    name: key,
    image: `../images/${r.image}`,
    thumb: `../images/${r.thumb}`,
    height: r.height,
    width: r.width,
    places: `../${k}/places.json`,
    history: `../${k}/history.json`,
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
