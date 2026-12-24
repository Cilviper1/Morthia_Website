// Map editor (editor/index.html, DM only): draw places on a world's map, fill in their
// details, and save them to the page's working copy of places.json (placesData).
// Nothing reaches the site until "Publish places" (publish.js), at the bottom of the
// Edit / Add and All Places tabs.
//
// The other editor tools, each in its own file:
//   dm-notes.js         private data: DM notes, hidden places, secret factions
//   publish.js          "Publish places" (places, hidden places and DM notes)
//   location-images.js  a place's location map picture (publishes straight away)
//   scale.js            "Map scale", for the Measure tool on the world map
//   party.js            Party tab: groups, trails and characters
//   factions.js         Factions tab: areas of influence
//   encounters.js       Encounters tab: events along the party's trails
//   points.js           handles to move, add and delete the points of the selected shape
//   fog.js              Fog tab: areas covered so players can't see them (drawn with ../world/fog.js)
//
// Globals the other tools use: REGION_KEY, REGION, map, placesData, editingKey,
// drawnPolygon, renderAllLayers(), renderPlacesList(), pointInRing(), toast().
// A place's key (its name in places.json) never changes once saved, even if the place
// is renamed, so links to it (?place=) and its DM note keep working.
//
// PLANNED: undo for Delete (today it asks to confirm, and nothing changes on the site
// until Publish, so reloading the editor brings a deleted place back).

const REGION_KEY = pickRegionKey();
const REGION     = REGIONS[REGION_KEY];
const MAP_HEIGHT = REGION.height;
const MAP_WIDTH  = REGION.width;
const IMG_PATH   = REGION.image;

document.title = `${REGION.name} — Map Editor`;
// "Editing [Morthia ▾]": switch to another world's editor
(() => {
  const sw = document.getElementById('regionSwitch');
  for (const key of Object.keys(REGIONS)) sw.append(new Option(REGIONS[key].name, key, false, key === REGION_KEY));
  // Wide enough for the longest world name plus the ▾ (browsers size it too tight on their own)
  const fit = () => {
    const cs = getComputedStyle(sw);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const longest = Math.max(...[...sw.options].map((o) => ctx.measureText(o.text).width));
    sw.style.width = `${Math.ceil(longest + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4)}px`;
  };
  fit();
  if (document.fonts) document.fonts.ready.then(fit);   // again once the title font has loaded
  sw.addEventListener('change', async () => {
    const to = sw.value;
    // same check as Log out: places, hidden places, DM notes or the party not yet published
    if (window.editorHasUnpublished && await window.editorHasUnpublished()
      && !confirm(`You have changes in ${REGION.name}'s editor that aren't published yet. Switch to ${REGIONS[to].name} and lose them?`)) {
      sw.value = REGION_KEY;
      return;
    }
    const url = `${location.pathname}?region=${encodeURIComponent(to)}`;
    if (window.PageFade) PageFade.go(url); else location.href = url;
  });
})();
document.getElementById('regionHomeLink').href = REGION.home;
document.getElementById('titleLink').href = location.pathname + `?region=${encodeURIComponent(REGION_KEY)}`;
document.getElementById('historyLink').href = `../history/index.html?region=${encodeURIComponent(REGION_KEY)}`;
document.getElementById('exploreLink').href = `../explore/index.html?region=${encodeURIComponent(REGION_KEY)}`;

let placesData   = {};
let editingKey   = null;
let drawnPolygon = null;
let holeMode = false;   // next drawn shape becomes a hole in drawnPolygon
let pickMode = false;   // next clicked place becomes a hole in drawnPolygon
let holeDrawer = null;
let allLayers    = {};
let redrawMode = false;
let drawingShape = false;   // Leaflet.draw is drawing (a shape or a hole)
let shapeMoved = false;     // points of the shape moved (points.js) and not saved yet

const map = L.map('map', {
  crs: L.CRS.Simple,
  minZoom: -5,
  maxZoom: 1,
  zoomSnap: 0.5,
  attributionControl: false,
  zoomControl: false,   // no +/- buttons: zoom with the mouse wheel, pinch or double-click
});

const bounds = [[0,0],[MAP_HEIGHT, MAP_WIDTH]];
// the map art, in sizes: a light one straight away, the full picture only once zoomed in (regions.js)
map.mapPicture = addMapPicture(map, REGION, bounds);
if (window.PageFade) PageFade.wait(map.mapPicture.ready);   // the page fades in with the map on it
map.fitBounds(bounds);
keepMapInView(map, bounds);   // the picture can't be dragged right off the screen (regions.js)

const drawnItems = new L.FeatureGroup().addTo(map);

const drawControl = new L.Control.Draw({
  edit: { featureGroup: drawnItems, edit: false, remove: false },
  draw: {
    polygon: {
      shapeOptions: { color: '#b67c00', fillColor: '#b67c00', fillOpacity: 0.2, weight: 2 },
      showArea: false,
    },
    rectangle: {
      shapeOptions: { color: '#b67c00', fillColor: '#b67c00', fillOpacity: 0.2, weight: 2 },
    },
    polyline: false,
    circle: false,
    circlemarker: false,
    marker: false,
  }
});
map.addControl(drawControl);

map.on(L.Draw.Event.DRAWSTART, () => {
  drawingShape = true;
  syncPoints();
  if (holeMode) return; // keep the current shape; we're cutting a hole in it
  if (drawnPolygon) { drawnItems.removeLayer(drawnPolygon); drawnPolygon = null; }
  updatePolygonStatus();
});

map.on(L.Draw.Event.DRAWSTOP, () => {
  holeMode = false;
  holeDrawer = null;
  drawingShape = false;
  syncPoints();
});

map.on(L.Draw.Event.CREATED, (e) => {

  if (holeMode) {
    holeMode = false;
    addHole(e.layer.getLatLngs()[0].map(ll => [ll.lat, ll.lng]));
    return;
}

drawnPolygon = e.layer;
drawnItems.addLayer(drawnPolygon);

updatePolygonStatus();
activateTab('edit');

if (redrawMode) {
  toast('New shape ready — click Save to update.', 'success');
  redrawMode = false;
} else {
  toast('Shape drawn — fill in details and save.', 'success');
}
});


document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});

// Leaving a tab deselects what was selected on it: the place here, and the group, encounter,
// faction or fog in their own files (each watches its tab)
function activateTab(name) {
  if (name !== 'edit' && document.getElementById('tab-edit').classList.contains('active') && !leaveEditTab()) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  TabHelp.update(name);
  syncPoints();
}

// ---------- The ⋯ menu, top right of the map: Map scale, Load and Export places.json ----------
// The items are the tools' own buttons (scale.js, Load / Export below, and "Load private
// data" from dm-notes.js when it failed), so they work as before; choosing one closes the
// menu. A dot on ⋯ means something needs a look: no map scale yet, or private data not loaded.
(() => {
  const box = document.getElementById('moreBox');
  const btn = document.getElementById('moreBtn');
  const menu = document.getElementById('moreMenu');
  // a square map button, like the world map's search; its label flows out to the left on hover
  const MoreControl = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      box.classList.add('leaflet-bar', 'measure-control');
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      return box;
    },
  });
  map.addControl(new MoreControl());
  hoverLabel(btn, 'More', 'left', box);
  const show = (open) => {
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('open', open);
    if (open) menu.querySelector('button')?.focus();
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); show(menu.hidden); });
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) show(false); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) show(false); });
  document.addEventListener('keydown', (e) => {
    if (menu.hidden) return;
    if (e.key === 'Escape') { show(false); btn.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = [...menu.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  });
})();

// ---------- Instructions behind the "!" button ----------
// The tabs explain themselves, so each tab's instructions (the .draw-hint at the top of
// its panel) wait behind the "!" at the end of the tab bar: it opens a small pop-up with
// the open tab's instructions. A tab without any (All Places) hides the button.
// The pop-up closes with its ×, Escape, a click elsewhere, or a change of tab.
const TabHelp = (() => {
  const btn = document.getElementById('tabHelpBtn');
  const pop = document.getElementById('tabHelpPop');
  const title = document.getElementById('tabHelpTitle');
  const body = document.getElementById('tabHelpBody');
  const hints = {};   // tab name -> its instructions
  document.querySelectorAll('.tab-panel > .draw-hint').forEach(hint => {
    hints[hint.parentElement.id.replace(/^tab-/, '')] = hint;
    hint.remove();
  });
  let current = null;

  function show(open) {
    // just under the tab bar, however many lines its tabs take
    const bar = btn.parentElement;
    pop.style.top = `${bar.offsetTop + bar.offsetHeight + 6}px`;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('open', open);
    if (!open || !hints[current]) return;
    const tab = document.querySelector(`.tab[data-tab="${current}"]`);
    title.textContent = tab ? tab.textContent.trim().replace(/^[^A-Za-z]+/, '') : '';
    body.replaceChildren(...[...hints[current].childNodes].map(n => n.cloneNode(true)));
  }
  function update(name) {
    current = name;
    btn.hidden = !hints[name];
    show(false);
  }

  btn.addEventListener('click', (e) => { e.stopPropagation(); show(pop.hidden); });
  document.getElementById('tabHelpClose').addEventListener('click', () => { show(false); btn.focus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) show(false); });
  document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target)) show(false); });
  update(document.querySelector('.tab.active')?.dataset.tab || 'edit');
  return { update };
})();

document.getElementById('loadJsonBtn').addEventListener('click', () => {
  document.getElementById('fileInput').click();
});

document.getElementById('fileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const loaded = JSON.parse(ev.target.result);
      if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) throw new Error('not places');
      // nothing from before the load stays selected or half-edited
      if (pickMode) setPickMode(false);
      if (holeDrawer) holeDrawer.disable();
      redrawMode = false;
      placesData = loaded;
      // the hidden places stay, unless the file has its own copy (an export does)
      if (window.DMNotes) DMNotes.mergeHidden();
      clearForm();
      renderAllLayers();
      renderPlacesList();
      populateRegionList();
      toast(`Loaded ${Object.keys(placesData).length} places`, 'success');
    } catch {
      toast('Invalid JSON file', 'error');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.getElementById('redrawBtn').addEventListener('click', () => {
  if (!editingKey) {
    toast('Select a place first', 'error');
    return;
}

redrawMode = true;

// Remove existing polygon from editor
if (drawnPolygon) {
  drawnItems.removeLayer(drawnPolygon);
  drawnPolygon = null;
}

updatePolygonStatus();
toast('Draw a new shape on the map', 'success');
});

// Text from places.json is always shown as plain text, never as HTML
function textNode(text) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

// Characters not allowed in place text (they break pages or could inject code)
const BLOCKED_IN_NAMES = /[<>"`]/;     // name, type, region, leader, alias
const BLOCKED_IN_TEXT  = /[<>]/;       // description
function invalidField(label, value, rule) {
  const m = value.match(rule);
  return m ? `${label} can't contain ${m[0]}` : null;
}

// Hidden (undiscovered) places get a dashed purple outline, so they stand out from the rest
function placeStyle(info) {
  return info.hidden
    ? { color: '#9b7fd1', fillColor: '#9b7fd1', fillOpacity: 0.06, weight: 1.5, opacity: 0.85, dashArray: '6 4' }
    : { color: '#b67c00', fillColor: '#b67c00', fillOpacity: 0.08, weight: 1, opacity: 0.5 };
}
function placeLabel(info, key) {
  return (info.place || key) + (info.hidden ? ' (hidden)' : '');
}

function renderAllLayers() {
  Object.values(allLayers).forEach(l => map.removeLayer(l));
  allLayers = {};

  for (const [key, info] of Object.entries(placesData)) {
    if (!info.coords) continue;
    const layer = L.polygon(placeRings(info), placeStyle(info));
    layer.bindTooltip(textNode(placeLabel(info, key)), { sticky: true });
    layer.on('click', () => onPlaceLayerClick(key));
    layer.addTo(map);
    allLayers[key] = layer;
  }
}

function renderPlacesList(filter = '') {
  const list  = document.getElementById('placesList');
  const count = document.getElementById('listCount');
  list.innerHTML = '';

  const keys = Object.keys(placesData).filter(k =>
    !filter || k.toLowerCase().includes(filter.toLowerCase()) ||
    (placesData[k].region || '').toLowerCase().includes(filter.toLowerCase())
  );

  count.textContent = `${keys.length} of ${Object.keys(placesData).length} places`;

  if (keys.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:16px;color:var(--text-dim);font-size:0.8rem;';
    empty.textContent = 'No places found.';
    list.appendChild(empty);
    return;
  }

  keys.sort().forEach(key => {
    const info = placesData[key];
    const div  = document.createElement('div');
    div.className = 'place-item' + (key === editingKey ? ' selected' : '');

    const name = document.createElement('div');
    name.className = 'place-item-name';
    name.textContent = info.place || key;
    if (info.hidden) name.append(Object.assign(document.createElement('span'), { className: 'place-hidden-tag', textContent: 'hidden' }));
    const meta = document.createElement('div');
    meta.className = 'place-item-meta';
    meta.textContent = [info.type, info.region].filter(Boolean).join(' · ') || '—';

    const actions = document.createElement('div');
    actions.className = 'place-item-actions';
    for (const [label, action, extra] of [['Edit', 'edit', ''], ['Fly to', 'fly', ''], ['Delete', 'delete', ' danger']]) {
      const btn = document.createElement('button');
      btn.className = 'btn-tiny' + extra;
      btn.textContent = label;
      // the key stays a JavaScript value, so quotes or symbols in it can't mix places up
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (action === 'edit')        { loadPlaceForEditing(key); activateTab('edit'); }
        else if (action === 'fly')    { flyToPlace(key); }
        else if (action === 'delete') { deletePlace(key); }
      });
      actions.appendChild(btn);
    }
    div.append(name, meta, actions);
    list.appendChild(div);
  });
}

document.getElementById('searchInput').addEventListener('input', (e) => {
  renderPlacesList(e.target.value);
});

function loadPlaceForEditing(key) {
  if (shapeMoved && !confirm(`You moved points of ${placesData[editingKey]?.place || 'this shape'} without saving. Open ${placesData[key].place || key} and lose that?`)) return;
  shapeMoved = false;
  editingKey = key;
  const info = placesData[key];

  document.getElementById('fieldName').value        = info.place || key;
  document.getElementById('fieldType').value        = info.type || '';
  document.getElementById('fieldRegion').value      = info.region || '';
  document.getElementById('fieldLeader').value      = info.leader || '';
  document.getElementById('fieldDescription').value = info.description || '';
  document.getElementById('fieldAlias').value       = info.alias || '';
  document.getElementById('fieldHidden').checked     = !!info.hidden;

  if (drawnPolygon) { drawnItems.removeLayer(drawnPolygon); drawnPolygon = null; }
  if (info.coords) {
    drawnPolygon = L.polygon(placeRings(info), EDIT_STYLE);
    drawnItems.addLayer(drawnPolygon);
  }
  updatePolygonStatus();
  if (window.LocationImages) LocationImages.show(key);
  if (window.DMNotes) DMNotes.show(key);
  formOpened = formState();
  flyToPlace(key);
  activateTab('edit');
  renderPlacesList(document.getElementById('searchInput').value);
}

function flyToPlace(key) {
  const layer = allLayers[key];
  if (layer) map.flyToBounds(layer.getBounds(), { padding: [40, 40], duration: 0.8 });
}

document.getElementById('saveBtn').addEventListener('click', () => {
  const name = document.getElementById('fieldName').value.trim();
  if (!name)        { toast('Name is required', 'error'); return; }
  if (!drawnPolygon){ toast('Please draw a shape on the map first', 'error'); return; }

  const problem =
    invalidField('Name', name, BLOCKED_IN_NAMES) ||
    invalidField('Type', document.getElementById('fieldType').value, BLOCKED_IN_NAMES) ||
    invalidField('Kingdom / Region', document.getElementById('fieldRegion').value, BLOCKED_IN_NAMES) ||
    invalidField('Leader', document.getElementById('fieldLeader').value, BLOCKED_IN_NAMES) ||
    invalidField('Alias', document.getElementById('fieldAlias').value, BLOCKED_IN_NAMES) ||
    invalidField('Description', document.getElementById('fieldDescription').value, BLOCKED_IN_TEXT);
  if (problem) { toast(problem, 'error'); return; }

  // Another place already uses this name (as its key or its displayed name)?
  const clashes = Object.keys(placesData).filter(k =>
    k !== editingKey && (k === name || (placesData[k].place || k) === name));
  if (clashes.length) {
    const ok = confirm(`A place called "${name}" already exists. Saving will overwrite it.\n\nOverwrite "${name}"?`);
    if (!ok) { toast('Not saved — nothing was overwritten', 'error'); return; }
    for (const k of clashes) {
      delete placesData[k];
      if (window.DMNotes) DMNotes.remove(k);
      if (allLayers[k]) { map.removeLayer(allLayers[k]); delete allLayers[k]; }
    }
  }

  const coords = drawnPolygon.getLatLngs()[0].map(ll => [ll.lat, ll.lng]);
  // A place keeps its key when renamed or redrawn; a new place is keyed by its name
  const key = editingKey || name;

  const holes  = drawnPolygon.getLatLngs().slice(1)
    .map(ring => ring.map(ll => [ll.lat, ll.lng]))
    .filter(ring => ring.length >= 3);
  const entry  = { place: name, coords };
  if (holes.length) entry.holes = holes;

  const type   = document.getElementById('fieldType').value.trim();
  const region = document.getElementById('fieldRegion').value.trim();
  const leader = document.getElementById('fieldLeader').value.trim();
  const desc   = document.getElementById('fieldDescription').value.trim();
  const alias  = document.getElementById('fieldAlias').value.trim();

  if (type)   entry.type        = type;
  if (region) entry.region      = region;
  if (leader) entry.leader      = leader;
  if (desc)   entry.description = desc;
  if (alias)  entry.alias       = alias;
  if (document.getElementById('fieldHidden').checked) entry.hidden = true;   // kept private when published

  if (window.DMNotes) DMNotes.save(editingKey, key);   // the private note goes with the place
  placesData[key] = entry;
  editingKey = key;

  if (allLayers[key]) { map.removeLayer(allLayers[key]); }
  const newLayer = L.polygon(placeRings(entry), placeStyle(entry));
  newLayer.bindTooltip(textNode(placeLabel(entry, key)), { sticky: true });
  newLayer.on('click', () => onPlaceLayerClick(key));
  newLayer.addTo(map);
  allLayers[key] = newLayer;

  renderPlacesList(document.getElementById('searchInput').value);
  populateRegionList();
  toast(`"${name}" saved!`, 'success');

  // Saved: empty the form and deselect the place, ready for the next one
  if (pickMode) setPickMode(false);
  clearForm();
});

document.getElementById('clearFormBtn').addEventListener('click', clearForm);
// What's in the form, to tell whether anything was changed since the place was opened
const FORM_FIELDS = ['fieldName', 'fieldType', 'fieldRegion', 'fieldLeader', 'fieldDescription', 'fieldAlias'];
let formOpened = '';
function formState() {
  return JSON.stringify([
    ...FORM_FIELDS.map(id => document.getElementById(id).value),
    document.getElementById('fieldHidden').checked,
    drawnPolygon ? currentRings() : null,
  ]);
}
function formChanged() {
  return formState() !== formOpened || !!(window.DMNotes && DMNotes.typed());
}

// Going to another tab: closes the place, asking first if it has unsaved changes
function leaveEditTab() {
  if (formChanged()) {
    const name = placesData[editingKey]?.place || editingKey || document.getElementById('fieldName').value.trim() || 'the new place';
    if (!confirm(`Your changes to ${name} aren't saved. Leave this tab and lose them?`)) return false;
  }
  if (pickMode) setPickMode(false);
  if (holeDrawer) holeDrawer.disable();
  redrawMode = false;
  clearForm();
  return true;
}

function clearForm() {
  editingKey = null;
  ['fieldName','fieldType','fieldRegion','fieldLeader','fieldDescription','fieldAlias']
    .forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('fieldHidden').checked = false;
  if (drawnPolygon) { drawnItems.removeLayer(drawnPolygon); drawnPolygon = null; }
  updatePolygonStatus();
  if (window.LocationImages) LocationImages.show(null);
  if (window.DMNotes) DMNotes.show(null);
  formOpened = formState();
  renderPlacesList(document.getElementById('searchInput').value);
}

document.getElementById('clearPolygonBtn').addEventListener('click', () => {
  if (drawnPolygon) { drawnItems.removeLayer(drawnPolygon); drawnPolygon = null; }
  updatePolygonStatus();
});

function deletePlace(key) {
  const name = placesData[key]?.place || key;
  if (!confirm(`Delete "${name}"? It stays on the site until you publish.`)) return;
  delete placesData[key];
  if (window.DMNotes) DMNotes.remove(key);
  if (allLayers[key]) { map.removeLayer(allLayers[key]); delete allLayers[key]; }
  if (editingKey === key) clearForm();
  renderPlacesList(document.getElementById('searchInput').value);
  toast(`Deleted "${name}" — publish to remove it from the site`, 'success');
}

document.getElementById('exportBtn').addEventListener('click', () => {
  const json = JSON.stringify(placesData, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = 'places.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);   // some browsers cancel the download if it's released at once
  toast(`places.json exported — save it in the ${REGION.name} folder`, 'success');
});

function populateRegionList() {
  const regions = [...new Set(Object.values(placesData).map(p => p.region).filter(Boolean))].sort();
  const dl = document.getElementById('regionList');
  dl.replaceChildren(...regions.map(r => { const o = document.createElement('option'); o.value = r; return o; }));
}

// Handles on the points of the shape in the form (points.js), while the Edit / Add tab is open
function syncPoints() {
  if (typeof PointEditor === 'undefined') return;
  const on = drawnPolygon && !drawingShape && !pickMode && document.getElementById('tab-edit').classList.contains('active');
  // "Finished editing" is the same as Save here
  const box = document.getElementById('pointActions');
  if (!box.children.length) box.append(...PointEditor.buttons(() => document.getElementById('saveBtn').click()));
  box.hidden = !on;
  if (!on) { PointEditor.stop('place'); return; }
  PointEditor.edit({
    owner: 'place', id: editingKey, rings: currentRings(), color: EDIT_STYLE.color,
    onDrag: (rings) => drawnPolygon.setLatLngs(rings),
    onChange: (rings) => {
      if (!shapeMoved) toast('Shape changed — click Save to keep it', 'success');
      shapeMoved = PointEditor.canUndo;
      setRings(rings);
    },
  });
}

function updatePolygonStatus() {
  if (!drawnPolygon) shapeMoved = false;
  syncPoints();
  const el = document.getElementById('polygonStatus');
  if (drawnPolygon) {
    const rings = drawnPolygon.getLatLngs();
    const pts = rings[0].length;
    const holes = rings.length - 1;
    el.textContent = `✓ Shape ready — ${pts} points` +
      (holes ? ` · ${holes} hole${holes === 1 ? '' : 's'}` : '');
    el.className = 'polygon-status has-polygon';
  } else {
    el.textContent = 'No polygon drawn yet — use the draw tool on the map.';
    el.className = 'polygon-status no-polygon';
  }
}

// ---------- Holes / excluded areas ----------

const EDIT_STYLE = { color: '#d4a030', fillColor: '#d4a030', fillOpacity: 0.25, weight: 2 };

// Ray-casting point-in-polygon on [lat, lng] pairs
function pointInRing(pt, ring) {
  const [y, x] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function outerRing() {
  return drawnPolygon.getLatLngs()[0].map(ll => [ll.lat, ll.lng]);
}

function setRings(rings) {
  // Rebuild the shape being edited with a new set of rings [outer, ...holes]
  drawnItems.removeLayer(drawnPolygon);
  drawnPolygon = L.polygon(rings.length > 1 ? rings : rings[0], EDIT_STYLE);
  drawnItems.addLayer(drawnPolygon);
  updatePolygonStatus();
}

function currentRings() {
  return drawnPolygon.getLatLngs().map(r => r.map(ll => [ll.lat, ll.lng]));
}

function addHole(hole, label = 'Hole') {
  if (!drawnPolygon) { toast('Draw the main shape first', 'error'); return false; }
  if (hole.length < 3) { toast('A hole needs at least 3 points', 'error'); return false; }
  const outer = outerRing();
  const outside = hole.filter(pt => !pointInRing(pt, outer)).length;
  if (outside) {
    toast(`${label} isn't fully inside the shape (${outside} of ${hole.length} points outside)`, 'error');
    return false;
  }
  setRings([...currentRings(), hole]);
  toast(`${label} cut out — click Save to keep it`, 'success');
  return true;
}

function setPickMode(on) {
  pickMode = on;
  syncPoints();
  const btn = document.getElementById('pickHoleBtn');
  btn.textContent = on ? 'Click a place… (Esc to cancel)' : '⊖ Cut Out a Place';
  btn.classList.toggle('btn-primary', on);
  btn.classList.toggle('btn-secondary', !on);
}

function onPlaceLayerClick(key) {
  if (typeof ScaleTool !== 'undefined' && ScaleTool.active) return;   // picking points for the map scale (scale.js)
  if (typeof PartyTool !== 'undefined' && (PartyTool.active || PartyTool.isOpen)) return;   // the Party tab: only its markers take clicks (party.js)
  if (typeof FactionTool !== 'undefined' && FactionTool.active) return;   // drawing a faction's area (factions.js)
  if (typeof EncounterTool !== 'undefined' && EncounterTool.active) return;   // placing an encounter (encounters.js)
  if (typeof FogTool !== 'undefined' && FogTool.active) return;   // drawing a fog area (fog.js)
  if (!pickMode) { loadPlaceForEditing(key); return; }
  setPickMode(false);
  if (key === editingKey) { toast("A place can't be cut out of itself", 'error'); return; }
  const info = placesData[key];
  if (!info || !info.coords) return;
  addHole(info.coords.map(([lat, lng]) => [lat, lng]), `"${info.place || key}"`);
}

document.getElementById('drawHoleBtn').addEventListener('click', () => {
  if (!drawnPolygon) { toast('Draw or select the main shape first', 'error'); return; }
  setPickMode(false);
  holeMode = true;
  holeDrawer = new L.Draw.Polygon(map, {
    shapeOptions: { color: '#e05050', fillColor: '#e05050', fillOpacity: 0.2, weight: 2 },
    showArea: false,
  });
  holeDrawer.enable();
  toast('Draw the area to exclude — click the first point to finish');
});

document.getElementById('pickHoleBtn').addEventListener('click', () => {
  if (!drawnPolygon) { toast('Draw or select the main shape first', 'error'); return; }
  if (holeDrawer) holeDrawer.disable();
  setPickMode(!pickMode);
  if (pickMode) toast('Click the place on the map to cut out of this shape');
});

document.getElementById('undoHoleBtn').addEventListener('click', () => {
  if (!drawnPolygon) return;
  const rings = currentRings();
  if (rings.length < 2) { toast('No holes to remove', 'error'); return; }
  setRings(rings.slice(0, -1));
  toast('Last hole removed — click Save to keep the change', 'success');
});

document.getElementById('clearHolesBtn').addEventListener('click', () => {
  if (!drawnPolygon) return;
  const rings = currentRings();
  if (rings.length < 2) { toast('No holes to clear', 'error'); return; }
  setRings([rings[0]]);
  toast('Holes cleared — click Save to keep the change', 'success');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pickMode) setPickMode(false);
});

let toastTimer;
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = `toast ${type}`; }, 2500);
}

formOpened = formState();   // the empty form
window.addEventListener('DOMContentLoaded', loadDefaultPlaces);

function loadDefaultPlaces() {
  // Always a fresh copy; if you just published from this browser, wait until it's live
  Freshness.load(REGION.places)
    .then(data => {
      placesData = data;
      renderAllLayers();
      renderPlacesList();
      populateRegionList();
      if (window.DMNotes) DMNotes.mergeHidden();   // hidden places, if they loaded first
      if (typeof PartyTool !== 'undefined') PartyTool.redraw();   // which place the party is in
      toast(`Loaded ${Object.keys(placesData).length} ${REGION.name} places`, 'success');
    })
    .catch(err => {
      console.warn('Auto-load failed:', err.message);
      toast(`No places.json found for ${REGION.name}`, 'error');
    });
}
