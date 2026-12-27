// Explore page shared by every region.
// Which region: ?region=Askeris in the link, then the page you came from, then the default.

const REGION_KEY = pickRegionKey();

// A new element with a class and text (makeEl, regions.js)
const el = makeEl;
const REGION = REGIONS[REGION_KEY];

const NO_TYPE = 'Unspecified';
const NO_REGION = 'Unassigned';

const STYLE_HIDDEN   = { color: '#d4a030', weight: 0, fillOpacity: 0, opacity: 0 };
// Places that match the filters are invisible until hovered or selected, but can still be hovered and clicked
const STYLE_MATCH    = { color: '#d4a030', weight: 1, opacity: 0, fillColor: '#d4a030', fillOpacity: 0 };
const STYLE_HOVER    = { color: '#ffffff', weight: 2, opacity: 0.9, fillColor: '#ffffff', fillOpacity: 0.2 };
const STYLE_SELECTED = { color: '#ffd166', weight: 3, opacity: 1, fillColor: '#ffd166', fillOpacity: 0.3 };

const els = {
  name: document.getElementById('filterName'),
  type: document.getElementById('filterType'),
  region: document.getElementById('filterRegion'),
  clear: document.getElementById('clearFilters'),
  count: document.getElementById('resultCount'),
  list: document.getElementById('placeList'),
  details: document.getElementById('details'),
};

let places = [];            // [{ key, info, layer, type, region }]
let loreIndex = null;       // place names that descriptions link to (built on first use)
let selectedKey = null;
let hoverKey = null;
let map;
const trail = panelTrail(els.details);   // < > over the details (regions.js)

// ---------- Page setup ----------

document.title = `${REGION.name} — Explore`;
document.getElementById('regionTitle').textContent = REGION.name;
document.getElementById('titleLink').href = REGION.home;
document.getElementById('mapLink').href = REGION.home;
document.getElementById('historyLink').href = `../history/index.html?region=${encodeURIComponent(REGION_KEY)}`;

function initMap() {
  map = L.map('map', {
    crs: L.CRS.Simple,
    minZoom: -5,
    maxZoom: 1,
    zoomSnap: 0.25,
    attributionControl: false,
    zoomControl: false,   // no +/- buttons: zoom with the mouse wheel, pinch or double-click
  });
  const bounds = [[0, 0], [REGION.height, REGION.width]];
  // the map art, in sizes: a light one straight away, the full picture only once zoomed in (regions.js)
  map.mapPicture = addMapPicture(map, REGION, bounds);
  if (window.PageFade) PageFade.wait(map.mapPicture.ready);
  map.fitBounds(bounds);
  keepMapInView(map, bounds);   // the picture can't be dragged right off the screen (regions.js)
  // Fit again once the grid layout has its final size
  requestAnimationFrame(() => { map.invalidateSize(); map.fitBounds(bounds); });
}

async function loadPlaces() {
  try {
    return await Freshness.load(REGION.places);   // waits for a just-published version
  } catch (err) {
    console.warn(`Could not load places from ${REGION.places}:`, err.message);
    return null;
  }
}

function area(coords) {
  let a = 0;
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    a += (coords[j][1] + coords[i][1]) * (coords[j][0] - coords[i][0]);
  }
  return Math.abs(a / 2);
}

function buildPlaces(data) {
  places = Object.entries(data).map(([key, info]) => ({
    key,
    info,
    name: info.place || key,
    type: (info.type || '').trim() || NO_TYPE,
    region: (info.region || '').trim() || NO_REGION,
    layer: null,
  }));

  // Draw big shapes first so small ones (cities) stay clickable on top of them
  const withShapes = places.filter(p => Array.isArray(p.info.coords) && p.info.coords.length > 2);
  withShapes.sort((a, b) => area(b.info.coords) - area(a.info.coords));
  for (const p of withShapes) {
    p.layer = L.polygon(placeRings(p.info), STYLE_MATCH)
      .on('click', () => selectPlace(p.key, { fly: false }))
      .on('mouseover', () => setHover(p.key))
      .on('mouseout', () => setHover(null))
      .addTo(map);
    const tip = document.createElement('span');
    tip.textContent = p.name;            // plain text, never HTML
    p.layer.bindTooltip(tip, { sticky: true, direction: 'top', opacity: 0.9 });
  }

  places.sort((a, b) => a.name.localeCompare(b.name));
}

function fillSelect(select, label, values) {
  select.innerHTML = '';
  select.append(new Option(label, ''));
  for (const v of values) select.append(new Option(v, v));
}

function buildFilters() {
  const uniq = (field) => [...new Set(places.map(p => p[field]))]
    .sort((a, b) => (a === NO_TYPE || a === NO_REGION) - (b === NO_TYPE || b === NO_REGION) || a.localeCompare(b));
  fillSelect(els.type, 'All types', uniq('type'));
  fillSelect(els.region, 'All kingdoms / regions', uniq('region'));

  // Restore filters from the URL so a filtered view can be shared or bookmarked
  const params = new URLSearchParams(location.search);
  els.name.value = params.get('q') || '';
  if (params.get('type')) els.type.value = params.get('type');
  if (params.get('kingdom')) els.region.value = params.get('kingdom');
}

// ---------- Filtering + list ----------

function matches(p) {
  const q = els.name.value.trim().toLowerCase();
  if (q) {
    const hay = `${p.name} ${p.info.alias || ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (els.type.value && p.type !== els.type.value) return false;
  if (els.region.value && p.region !== els.region.value) return false;
  return true;
}

function filtersActive() {
  return Boolean(els.name.value.trim() || els.type.value || els.region.value);
}

function render() {
  const visible = places.filter(matches);

  els.count.textContent = `${visible.length} of ${places.length} locations`;
  els.clear.hidden = !filtersActive();
  els.details.querySelectorAll('.chips .chip').forEach(c => c.sync());

  els.list.innerHTML = '';
  if (!visible.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No locations match these filters.';
    els.list.append(li);
  }
  const frag = document.createDocumentFragment();
  for (const p of visible) {
    const li = document.createElement('li');
    li.dataset.key = p.key;
    li.tabIndex = 0;
    if (p.key === selectedKey) li.classList.add('selected');

    const name = document.createElement('div');
    name.className = 'place-name';
    name.textContent = p.name;
    const meta = document.createElement('div');
    meta.className = 'place-meta';
    meta.textContent = [p.type, p.region].filter(v => v !== NO_TYPE && v !== NO_REGION).join(' · ') || '—';
    li.append(name, meta);

    li.addEventListener('click', () => selectPlace(p.key, { fly: true }));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPlace(p.key, { fly: true }); }
    });
    li.addEventListener('mouseenter', () => setHover(p.key));
    li.addEventListener('mouseleave', () => setHover(null));
    frag.append(li);
  }
  els.list.append(frag);

  restyleLayers(visible);
  syncUrl();
}

function restyleLayers(visible = places.filter(matches)) {
  const shown = new Set(visible.map(p => p.key));
  for (const p of places) {
    if (!p.layer) continue;
    let style = shown.has(p.key) ? STYLE_MATCH : STYLE_HIDDEN;
    if (p.key === hoverKey && shown.has(p.key)) style = STYLE_HOVER;
    if (p.key === selectedKey) style = STYLE_SELECTED;
    p.layer.setStyle(style);
    // Hidden shapes shouldn't catch clicks or show tooltips
    const el = p.layer.getElement();
    if (el) el.style.pointerEvents = (shown.has(p.key) || p.key === selectedKey) ? '' : 'none';
  }
  const sel = places.find(p => p.key === selectedKey);
  if (sel && sel.layer) sel.layer.bringToFront();
}

function setHover(key) {
  hoverKey = key;
  restyleLayers();
}

let urlTimer;
function syncUrl() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const params = new URLSearchParams();
    params.set('region', REGION_KEY);
    if (els.name.value.trim()) params.set('q', els.name.value.trim());
    if (els.type.value) params.set('type', els.type.value);
    if (els.region.value) params.set('kingdom', els.region.value);
    if (selectedKey) params.set('place', selectedKey);
    history.replaceState(null, '', `?${params}`);
  }, 250);
}

// ---------- Selection + details ----------

function selectPlace(key, { fly }) {
  const p = places.find(x => x.key === key);
  if (!p) return;
  selectedKey = key;

  for (const li of els.list.querySelectorAll('li[data-key]')) {
    li.classList.toggle('selected', li.dataset.key === key);
  }
  const li = els.list.querySelector(`li[data-key="${CSS.escape(key)}"]`);
  if (li) li.scrollIntoView({ block: 'nearest' });

  restyleLayers();
  if (p.layer && fly) {
    map.flyToBounds(p.layer.getBounds(), { padding: [60, 60], maxZoom: 0, duration: 0.8 });
  }
  showDetails(p);
  syncUrl();
}


function filterChip(cls, select, value, title) {
  const c = el('button', cls, value);
  c.type = 'button';
  c.sync = () => {   // also after the filter changes elsewhere (render)
    const on = select.value === value;
    c.title = on ? 'Clear this filter' : title;
    c.setAttribute('aria-pressed', String(on));
  };
  c.addEventListener('click', () => { select.value = select.value === value ? '' : value; render(); });
  c.sync();
  return c;
}

function showDetails(p) {
  const d = els.details;
  trail.visit({ id: p.key, name: p.name, open: () => selectPlace(p.key, { fly: true }) });
  d.innerHTML = '';
  d.append(trail.nav);

  d.append(el('h2', 'detail-name', p.name));
  if (p.info.alias) d.append(el('p', 'detail-alias', `Also known as ${p.info.alias}`));

  // Chips double as quick filters: click one to filter by it, again to go back to all
  const chips = el('div', 'chips');
  if (p.type !== NO_TYPE) {
    chips.append(filterChip('chip type', els.type, p.type, `Show all ${p.type}`));
  }
  if (p.region !== NO_REGION) {
    chips.append(filterChip('chip', els.region, p.region, `Show everything in ${p.region}`));
  }
  if (chips.childElementCount) d.append(chips);

  // Type and kingdom are already shown as chips above
  const facts = [
    ['Leader', p.info.leader],
  ].filter(([, v]) => v);
  if (facts.length) {
    const dl = el('dl', 'detail-facts');
    for (const [k, v] of facts) dl.append(el('dt', null, k), el('dd', null, v));
    d.append(dl);
  }

  if (p.info.description) {
    const desc = el('div', 'detail-description');
    desc.append(descriptionParagraphs(p.info.description));
    // other places it mentions become links that open them here (linked lore, regions.js)
    if (!loreIndex) loreIndex = placeNameIndex(Object.fromEntries(places.map(x => [x.key, x.info])));
    linkPlaceNames(desc, loreIndex, { regionKey: REGION_KEY, skipKey: p.key, onOpen: (key) => selectPlace(key, { fly: true }) });
    d.append(desc);
  } else {
    d.append(el('p', 'detail-description missing', 'No description has been written for this location yet.'));
  }

  const actions = el('div', 'detail-actions');
  // (no "Show on map" button: choosing a place in the list already flies the map to it)
  // A link that opens this place on the world map
  actions.append(copyLinkButton(REGION_KEY, p.key, 'btn btn-secondary'));
  d.append(actions);
}

// ---------- Wire up ----------

els.name.addEventListener('input', render);
els.type.addEventListener('change', render);
els.region.addEventListener('change', render);
els.clear.addEventListener('click', () => {
  els.name.value = '';
  els.type.value = '';
  els.region.value = '';
  render();
  els.name.focus();
});

const started = (async function start() {
  // The map stays hidden until the DM's fog is on it, so nothing under the fog shows even for a moment
  const mapEl = document.getElementById('map');
  mapEl.style.visibility = 'hidden';
  initMap();
  const [all, fogs] = await Promise.all([loadPlaces(), loadFog(REGION)]);
  // The DM's fog covers the map here too, and places under it aren't listed (regions.js, world/fog.js)
  // (fog areas the DM turned off on the world map stay off here, in that browser)
  const dm = fogDMView();
  const FL = typeof FogLayer !== 'undefined' ? FogLayer : null;
  if (fogs.length && FL) FL.draw(map, fogs, { dm, off: FL.offIds(REGION_KEY) });
  mapEl.style.visibility = '';
  if (!all) {
    els.count.textContent = `Couldn't load ${REGION.name}'s places`;
    return;
  }
  const hidden = dm ? new Set() : foggedPlaceKeys(all, FL ? FL.activeFogs(fogs, REGION_KEY) : fogs);
  const data = Object.fromEntries(Object.entries(all).filter(([k]) => !hidden.has(k)));
  buildPlaces(data);
  buildFilters();
  render();
  const startKey = new URLSearchParams(location.search).get('place');
  if (startKey) selectPlace(startKey, { fly: true });
})();
if (window.PageFade) PageFade.wait(started);   // shown once the map, its fog and the list are up (page-fade.js)
