// One entry per map region. The map pages and the editor both read this,
// so adding a region means adding one entry here (plus its folder and images).
// Paths are relative to a region folder (e.g. Morthia/ or Askeris/).
const REGIONS = {
  Morthia: {
    name: 'Morthia',
    image: '../images/Morthia-Web-Official.jpg',
    height: 6144,
    width: 8192,
    places: '../Morthia/places.json',
    history: '../Morthia/history.json',
    home: '../Morthia/index.html',
  },
  Askeris: {
    name: 'Askeris',
    image: '../images/Askeris-main.jpg',
    height: 6144,
    width: 8192,
    places: '../Askeris/places.json',
    history: '../Askeris/history.json',
    home: '../Askeris/index.html',
  },
};

const DEFAULT_REGION = 'Morthia';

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
