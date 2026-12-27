// The world map page (world/index.html?region=Morthia): the map picture with every
// public place as an invisible, clickable shape. Clicking one opens the side panel with
// its details; "Show Map" opens its location map in a pop-up that can be zoomed.
// renderMap() (called by world/index.html) builds the map, then adds the other tools,
// each in its own file: Measure (measure.js), the party (party.js), encounters
// (encounters.js), search (search.js), factions (factions.js), borders (borders.js), Save image (save-view.js)
// and the DM's fog (fog.js). Places under fog are left out for players (regions.js).
// A link with ?place=Carran opens that place; the address follows the open place.
//
// PLANNED: location map pictures are found by trying each picture type in turn (up to
// nine requests per place). A small index file written when a picture is published
// (location-image.mjs) would let the page ask once.

// PAGE ELEMENTS
const closeBtn = document.querySelector(".close-btn");
const sidebarContainer = document.querySelector(".sidebar-container");
const sidebarContent = document.querySelector(".sidebar-content");
const wrapper = document.querySelector(".wrapper-home");

// Returns {} if the places file is missing or not valid JSON,
// so the map image still shows even when the places data is broken.
async function loadPlaceInfo(placesPath) {
  try {
    // Freshness waits for a publish made from this browser to go live
    return await Freshness.load(placesPath)
  } catch (err) {
    console.warn(`Could not load places from ${placesPath}:`, err.message)
    return {}
  }
}

// ---------- Location maps ----------
// A place can have its own map image, named exactly like the place, in its world's folder:
//   worlds/<World>/locations/<Place name>.png
// Each world only reads its own folder. .png, .jpg, .jpeg, .webp and .gif all work.

const LOCATION_IMAGE_TYPES = ["png", "jpg", "jpeg", "webp", "gif", "PNG", "JPG", "JPEG", "WEBP"];
const locationImageCache = new Map(); // "World/Place" -> url or null
let currentWorld = null;              // set by renderMap()
let locationPopup = null;

function loadsAsImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

// Finds the place's map image, or null if there isn't one
async function findLocationImage(placeName) {
  const cacheKey = `${currentWorld}/${placeName}`;
  if (locationImageCache.has(cacheKey)) return locationImageCache.get(cacheKey);

  const file = encodeURIComponent(placeName);
  if (!currentWorld) return null;
  const dir = REGIONS[currentWorld].locations;
  const candidates = LOCATION_IMAGE_TYPES.map((ext) => `${dir}${file}.${ext}`);

  // Try them all at once, then take the first that loaded
  const results = await Promise.all(candidates.map(loadsAsImage));
  const url = candidates[results.indexOf(true)] || null;
  locationImageCache.set(cacheKey, url);
  return url;
}

function closeLocationMap() {
  if (locationPopup) {
    const closed = locationPopup;
    PopUps.leave(closed.querySelector(".location-map-card"), () => closed.remove());   // slides back in first (pop-ups.js)
    locationPopup = null;
    locZoom = null;
  }
}

// ---------- Zooming a location map ----------
// A picture bigger than the pop-up is first shown whole ("fit"). It can then be zoomed
// from fit (1x) up to 4x, or further if that's what it takes to see the picture's full detail.
// Scroll wheel / pinch / double-click / the - + Fit buttons zoom; dragging moves it.
const LOCATION_ZOOM_AT_LEAST = 4;
// A character picture always gets a frame this size. Bigger pictures are fitted inside it,
// keeping their shape, smaller ones keep their own size; either way it's centred, and zoom
// shows the detail.
const PORTRAIT_FRAME = { w: 240, h: 300 };
let locZoom = null;          // { zoomable, max, z, x, y, w, h, fw, fh } while a pop-up is open
                             // (w, h: picture at 1x; fw, fh: its frame)
let locationDragged = false; // a drag just ended, so the click it makes doesn't close the pop-up

// Scale the image so the whole pop-up fits inside the map area, keeping its shape
function fitLocationMap() {
  if (!locationPopup) return;
  const img = locationPopup.querySelector("img");
  const view = locationPopup.querySelector(".location-map-view");
  const bar = locationPopup.querySelector(".location-map-bar");
  if (!img.naturalWidth) return;
  placePicture();
  const portrait = locationPopup.classList.contains("picture");
  // resized by hand (resizable.js): the picture fits the window, larger than life if need be
  const card = locationPopup.querySelector(".location-map-card");
  const sized = !!card.dataset.resized;
  const maxW = sized ? card.clientWidth : Math.min(locationPopup.clientWidth - 2, portrait ? PORTRAIT_FRAME.w : Infinity);
  const maxH = sized && card.style.height ? card.clientHeight - bar.offsetHeight : Math.min(locationPopup.clientHeight - bar.offsetHeight - 2, portrait ? PORTRAIT_FRAME.h : Infinity);
  const scale = Math.min(sized ? Infinity : 1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  const w = Math.floor(img.naturalWidth * scale);
  const h = Math.floor(img.naturalHeight * scale);
  const fw = portrait || sized ? Math.floor(maxW) : w;
  const fh = portrait || (sized && card.style.height) ? Math.floor(maxH) : h;
  view.style.width = `${fw}px`;
  view.style.height = `${fh}px`;
  // Only maps shown smaller than they really are can be zoomed; a portrait always can
  const zoomable = scale < 0.98 || portrait;
  locZoom = { zoomable, max: zoomable ? Math.max(LOCATION_ZOOM_AT_LEAST, 1 / scale) : 1, z: 1, x: 0, y: 0, w, h, fw, fh };
  locationPopup.querySelector(".location-map-card").classList.toggle("zoomable", zoomable);
  locationPopup.querySelector(".location-map-zoom").hidden = !zoomable;
  applyLocationZoom();
}
window.addEventListener("resize", fitLocationMap);
document.addEventListener("userresize", (e) => { if (e.target.matches(".location-map-card")) fitLocationMap(); });

function applyLocationZoom() {
  if (!locationPopup || !locZoom) return;
  const z = locZoom;
  // keep the picture covering the frame; along a side where it's smaller than the frame
  // (a portrait), keep it in the middle
  const W = z.w * z.z, H = z.h * z.z;
  z.x = W <= z.fw ? (z.fw - W) / 2 : Math.min(0, Math.max(z.fw - W, z.x));
  z.y = H <= z.fh ? (z.fh - H) / 2 : Math.min(0, Math.max(z.fh - H, z.y));
  const img = locationPopup.querySelector("img");
  // drawn at the zoomed size (not stretched), so it stays sharp
  img.style.width = `${z.w * z.z}px`;
  img.style.height = `${z.h * z.z}px`;
  img.style.transform = `translate(${z.x}px, ${z.y}px)`;
  const card = locationPopup.querySelector(".location-map-card");
  card.classList.toggle("zoomed", z.z > 1.001);
  locationPopup.querySelector(".location-map-level").textContent = `${z.z < 9.95 ? z.z.toFixed(1) : Math.round(z.z)}×`;
  locationPopup.querySelector("[data-zoom='out']").disabled = z.z <= 1.001;
  locationPopup.querySelector("[data-zoom='fit']").disabled = z.z <= 1.001;
  locationPopup.querySelector("[data-zoom='in']").disabled = z.z >= z.max - 0.001;
}

// Zoom to a level, keeping the point (px, py) of the frame still. No point = the middle.
function zoomLocationMap(level, px, py) {
  const z = locZoom;
  if (!z || !z.zoomable) return;
  const next = Math.min(z.max, Math.max(1, level));
  if (px === undefined) { px = z.fw / 2; py = z.fh / 2; }
  z.x = px - ((px - z.x) * next) / z.z;
  z.y = py - ((py - z.y) * next) / z.z;
  z.z = next;
  applyLocationZoom();
}

function zoomButton(kind, label, text) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "location-map-tool";
  b.dataset.zoom = kind;
  b.setAttribute("aria-label", label);
  b.title = label;
  b.textContent = text;
  b.addEventListener("click", () => {
    if (!locZoom) return;
    if (kind === "fit") zoomLocationMap(1);
    else zoomLocationMap(locZoom.z * (kind === "in" ? 1.5 : 1 / 1.5));
  });
  return b;
}

// Wheel, drag, pinch and double-click on the picture's frame
function wireLocationZoom(view) {
  const pointers = new Map();
  let drag = null;
  let pinch = null;
  const at = (e) => {
    const r = view.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  view.addEventListener("wheel", (e) => {
    if (!locZoom || !locZoom.zoomable) return;
    e.preventDefault();
    const step = Math.exp(-Math.max(-100, Math.min(100, e.deltaY * (e.deltaMode === 1 ? 33 : 1))) / 300);
    zoomLocationMap(locZoom.z * step, ...at(e));
  }, { passive: false });

  view.addEventListener("dblclick", (e) => {
    if (!locZoom || !locZoom.zoomable) return;
    e.preventDefault();
    const [px, py] = at(e);
    zoomLocationMap(locZoom.z >= locZoom.max - 0.001 ? 1 : locZoom.z * 2, px, py);
  });

  view.addEventListener("pointerdown", (e) => {
    if (!locZoom || !locZoom.zoomable || (e.pointerType === "mouse" && e.button !== 0)) return;
    try { view.setPointerCapture(e.pointerId); } catch { /* keep going without capture */ }
    pointers.set(e.pointerId, at(e));
    if (pointers.size === 1) {
      drag = { start: at(e), x: locZoom.x, y: locZoom.y, moved: false };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), z: locZoom.z };
      drag = null;
    }
  });

  view.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId) || !locZoom) return;
    pointers.set(e.pointerId, at(e));
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomLocationMap(pinch.z * (dist / pinch.dist), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      locationDragged = true;
    } else if (drag) {
      const [px, py] = at(e);
      if (Math.abs(px - drag.start[0]) + Math.abs(py - drag.start[1]) > 3) drag.moved = true;
      locZoom.x = drag.x + px - drag.start[0];
      locZoom.y = drag.y + py - drag.start[1];
      applyLocationZoom();
      view.classList.add("dragging");
    }
  });

  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (drag && drag.moved) locationDragged = true;
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1 && locZoom) {   // one finger left after a pinch: carry on dragging
      const p = [...pointers.values()][0];
      drag = { start: p, x: locZoom.x, y: locZoom.y, moved: true };
    } else if (!pointers.size) {
      drag = null;
      view.classList.remove("dragging");
    }
    setTimeout(() => { locationDragged = false; }, 0);
  };
  view.addEventListener("pointerup", end);
  view.addEventListener("pointercancel", end);
}

// A portrait's pop-up always opens in the same spot: its top right corner just below the
// search button.
function placePicture() {
  if (!locationPopup || !locationPopup.classList.contains("picture")) return;
  const search = document.querySelector(".map-search-field");
  if (!search) return;
  const column = locationPopup.parentElement.getBoundingClientRect();
  const r = search.getBoundingClientRect();
  locationPopup.style.top = `${Math.round(r.bottom - column.top + 8)}px`;
  locationPopup.style.right = `${Math.round(column.right - r.right)}px`;
}

// openLocationMap(title, url, { picture: true, alt }) shows a party portrait the same way:
// opened below the search button, and zoomable from 1x up even when shown at full size.
function openLocationMap(placeName, url, { picture = false, alt = `Map of ${placeName}` } = {}) {
  closeLocationMap();
  const mapColumn = document.getElementById("map").parentElement;

  const overlay = document.createElement("div");
  overlay.className = "location-map-overlay";
  if (picture) overlay.classList.add("picture");

  const card = document.createElement("figure");
  card.className = "location-map-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", alt);

  const bar = document.createElement("figcaption");
  bar.className = "location-map-bar";
  const title = document.createElement("span");
  title.className = "location-map-title";
  title.textContent = placeName;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "location-map-close";
  close.setAttribute("aria-label", picture ? "Close picture" : "Close map");
  close.textContent = "✕";
  close.addEventListener("click", closeLocationMap);

  const zoom = document.createElement("div");
  zoom.className = "location-map-zoom";
  zoom.hidden = true;
  const level = document.createElement("span");
  level.className = "location-map-level";
  level.title = "Zoom (1× = whole picture)";
  zoom.append(zoomButton("out", "Zoom out", "−"), level, zoomButton("in", "Zoom in", "+"), zoomButton("fit", "Show the whole picture", "Fit"));
  bar.append(title, zoom, close);

  const view = document.createElement("div");
  view.className = "location-map-view";
  view.title = "Scroll, pinch or double-click to zoom. Drag to move.";
  const img = document.createElement("img");
  img.draggable = false;
  img.addEventListener("load", fitLocationMap);
  img.src = url;
  img.alt = alt;
  view.append(img);
  wireLocationZoom(view);

  card.append(bar, view);
  overlay.append(card);
  mapColumn.append(overlay);
  locationPopup = overlay;
  fitLocationMap();
  PopUps.show(card, "right");
  close.focus();
}

// The button checks for the place's map as soon as the panel opens,
// so it already says "Show Map" or "Map not available" before it's clicked.
function locationMapButton(placeName) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-secondary location-map-btn";
  btn.textContent = "Checking…";
  btn.disabled = true;

  let url = null;
  findLocationImage(placeName).then((found) => {
    url = found;
    if (url) {
      btn.textContent = "Show Map";
      btn.disabled = false;
    } else {
      btn.textContent = "Map not available";
      btn.classList.add("unavailable");
    }
  });

  btn.addEventListener("click", () => {
    if (!url) return;
    if (locationPopup) closeLocationMap();
    else openLocationMap(placeName, url);
  });
  return btn;
}

// Close the location map on a click anywhere except the map card itself, or on Escape
document.addEventListener("click", (e) => {
  if (!locationPopup || locationDragged) return;
  if (e.target.closest(".location-map-card, .location-map-btn, .party-member-portrait, .encounter-pic")) return;
  closeLocationMap();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeLocationMap();
  // + - 0 zoom an open location map
  if (!locZoom || !locZoom.zoomable || e.target.closest("input, textarea, select")) return;
  if (e.key === "+" || e.key === "=") zoomLocationMap(locZoom.z * 1.5);
  else if (e.key === "-" || e.key === "_") zoomLocationMap(locZoom.z / 1.5);
  else if (e.key === "0") zoomLocationMap(1);
}, true);

// Welcome text on a world page comes from the region's name (regions.js),
// so every region - including new ones - gets its own title and greeting.
function applyRegionText(region) {
  if (!region) return
  const name = region.name
  document.title = `Welcome to ${name}`
  const link = document.querySelector("header h1.title a")
  if (link) {
    // first letter large, the rest underlined, as in the original design
    link.replaceChildren(name.charAt(0), Object.assign(document.createElement("u"), { textContent: name.slice(1) }))
  }
  const greeting = document.querySelector(".placeholder em")
  if (greeting) greeting.textContent = `Click a place on the map to begin exploring ${name}!`
}

// < > at the top of the side panel: back to what was open in it before (panelTrail, regions.js)
const sidebarTrail = panelTrail(sidebarContainer);
closeBtn.before(sidebarTrail.nav);

// Opens the side panel with a place's details: name, copy-link and location map
// buttons, leader, and the description (other places it names become links)

function getInfo(info, key) {
  if (key != null) sidebarTrail.visit({ id: `place:${key}`, name: info.place, open: () => openPlaceOnMap(key), can: () => canOpenPlace(key) });
  leaveSidebar();
  closeLocationMap();
  sidebarContent.innerHTML = "";

  // The name gets the panel's full width; the place's buttons go on the row below it
  const titleRow = document.createElement("div");
  titleRow.className = "sidebar-title-row";
  const Header = document.createElement("h3");
  Header.textContent = info.place;
  titleRow.append(Header);
  sidebarContent.appendChild(titleRow);

  // 🔗 (copy a link to this place) and the location map button
  const actions = document.createElement("div");
  actions.className = "place-share";
  if (currentWorld && key != null) {
    actions.append(copyLinkButton(currentWorld, key, "btn btn-secondary btn-small", { iconOnly: true }));
    setPlaceInAddress(key);   // the address bar follows too, so it can be copied from there
  }
  actions.append(locationMapButton(info.place));
  sidebarContent.appendChild(actions);

  if (info.leader) {
    const Leader = document.createElement("h4");
    Leader.textContent = info.leader;
    sidebarContent.appendChild(Leader);
  }

  if (info.description) {
    // Blank lines in the description become separate paragraphs
    const desc = document.createElement("div");
    desc.className = "sidebar-description";
    desc.appendChild(descriptionParagraphs(info.description));
    // other places it mentions become links that open them here
    linkPlaceNames(desc, loreIndex, { regionKey: currentWorld, skipKey: key, onOpen: openPlaceOnMap });
    sidebarContent.appendChild(desc);
  }

  sidebarContainer.classList.remove("collapsed");
  wrapper.classList.add("sidebar-open");
}

// A party portrait in the pop-up, below the search button. Clicking it again closes it.
function openPicture(title, url) {
  if (locationPopup && locationPopup.dataset.picture === url) { closeLocationMap(); return; }
  openLocationMap(title, url, { picture: true, alt: `Portrait of ${title}` });
  locationPopup.dataset.picture = url;
}

// Show other things in the side panel (the party's members, party.js; encounters, encounters.js)
function showInSidebar(...nodes) {
  leaveSidebar();
  closeLocationMap();
  setPlaceInAddress(null);
  sidebarContent.innerHTML = "";
  sidebarContent.append(...nodes);
  sidebarContainer.classList.remove("collapsed");
  wrapper.classList.add("sidebar-open");
}

// Set by renderMap(): open a place on this map (details, zoom, outline), and the
// index of place names that descriptions link to (linked lore, regions.js)
let openPlaceOnMap = null;
let canOpenPlace = () => true;   // not under the DM's fog
let loreIndex = null;

// The place a link asks for (?place=Carran), read before anything changes the address
const linkedPlace = new URLSearchParams(location.search).get("place");

// Keep ?place= in the address bar in step with the open place
function setPlaceInAddress(key) {
  try {
    const url = new URL(location.href);
    if (key == null) url.searchParams.delete("place");
    else url.searchParams.set("place", key);
    history.replaceState(history.state, "", url);
  } catch { /* not important */ }
}

// Whoever last filled the side panel can ask to hear when something else replaces it or
// it closes (encounters.js hides its markers then): onSidebarLeave(fn), called once.
let sidebarLeave = null;
function onSidebarLeave(fn) { sidebarLeave = fn; }
function leaveSidebar() {
  const fn = sidebarLeave;
  sidebarLeave = null;
  if (fn) fn();
}

function collapseSidebar() {
  leaveSidebar();
  closeLocationMap();
  setPlaceInAddress(null);
  sidebarContainer.classList.add("collapsed");
  wrapper.classList.remove("sidebar-open");
}

// Close button collapses instead of clearing
closeBtn.addEventListener("click", collapseSidebar);

// Start collapsed — sidebar opens on first click
collapseSidebar();

// Leaflet
// placesPath defaults to Morthia's data so existing pages keep working
async function renderMap(imgPath, mapHeight, mapWidth, placesPath = REGIONS[DEFAULT_REGION].places) {
  // Which world this is (for its welcome text and its location maps)
  currentWorld = Object.keys(typeof REGIONS === 'object' ? REGIONS : {})
    .find((key) => REGIONS[key].places === placesPath) || null
  if (currentWorld) applyRegionText(REGIONS[currentWorld])
  // the map picture downloads while the places and fog load (the map waits for the fog, so
  // nothing under it is ever shown)
  if (currentWorld) warmMapPicture(REGIONS[currentWorld])
  const [placesInfo, fogs] = await Promise.all([loadPlaceInfo(placesPath), currentWorld ? loadFog(REGIONS[currentWorld]) : []])
  // Places under the DM's fog: players can't click, search, follow links to or open them
  // (fog areas the DM has turned off on this map, FogLayer.activeFogs, don't count)
  let fogged = foggedPlaceKeys(placesInfo, typeof FogLayer !== 'undefined' ? FogLayer.activeFogs(fogs, currentWorld) : fogs)
  let seeThroughFog = fogDMView()
  const placeShown = (key) => seeThroughFog || !fogged.has(key)
  canOpenPlace = placeShown

  var map = L.map("map", {
    crs: L.CRS.Simple,
    minZoom: -5,
    maxZoom: 0.5,
    zoomSnap: 0.5,
    attributionControl: false,
    zoomControl: false,   // no +/- buttons: zoom with the mouse wheel, pinch or double-click
  });

  var bounds = [
    [0, 0],
    [mapHeight, mapWidth],
  ];

  // the map art, in sizes: a light one straight away, the full picture only once zoomed in (regions.js)
  map.mapPicture = addMapPicture(map, REGIONS[currentWorld] || { image: imgPath, width: mapWidth }, bounds);
  if (window.PageFade) PageFade.wait(map.mapPicture.ready);   // the page fades in with the map on it
  map.fitBounds(bounds);
  keepMapInView(map, bounds);   // the picture can't be dragged right off the screen (regions.js)

  // The side panel opening or closing changes the map's width: tell Leaflet once it has settled, or it
  // goes on drawing (trails, places, factions...) for the old one, cut off where that ended
  let settled;
  new ResizeObserver(() => {
    clearTimeout(settled);
    settled = setTimeout(() => map.invalidateSize({ pan: false }), 80);
  }).observe(map.getContainer());

  trimToMap(map, bounds, ['map-border']);   // nothing drawn shows past its edge (regions.js)

  const layers = {};
  let placeClicked = false;   // a place's click also reaches the map: tells the map it wasn't empty
  for (const [key, placeInfo] of Object.entries(placesInfo)) {
    if (placeInfo.coords) {
      layers[key] = L.polygon(placeRings(placeInfo), { color: 'transparent', fillOpacity: 0 })
        .on('click', (e) => {
          placeClicked = true;
          // while measuring, a click on a place adds a point to the route instead (measure.js)
          if (typeof MeasureTool !== 'undefined' && MeasureTool.active) return;
          // the logged-in DM clicking fog that hides the place (or Shift+clicking any fog area)
          // turns that area off or on; where the fog isn't hiding it, the place opens (fog.js)
          if (typeof FogLayer !== 'undefined' && FogLayer.click(e.latlng, { place: true, shift: !!(e.originalEvent && e.originalEvent.shiftKey) })) return;
          getInfo(placeInfo, key);
        })
      if (placeShown(key)) layers[key].addTo(map)
    }
  }

  // A click on empty map (no place there) closes the description panel
  map.on('click', (e) => {
    const wasPlace = placeClicked;
    placeClicked = false;
    if (wasPlace) return;
    if (typeof MeasureTool !== 'undefined' && MeasureTool.active) return;   // that click adds a point to the route
    if (typeof FogLayer !== 'undefined' && FogLayer.click(e.latlng, { shift: !!(e.originalEvent && e.originalEvent.shiftKey) })) return;   // the DM toggled a fog area (fog.js)
    if (!sidebarContainer.classList.contains('collapsed')) collapseSidebar();
  });

  // Distance measuring, if this map has a scale
  if (typeof MeasureTool !== 'undefined' && currentWorld) MeasureTool.add(map, REGIONS[currentWorld]);
  // The party's position and trail, if the DM has published them (party.js)
  // ...and the encounters along its trails, whose button goes under the party's (encounters.js)
  if (typeof PartyLayer !== 'undefined' && currentWorld) {
    const region = REGIONS[currentWorld];
    const party = PartyLayer.add(map, region, { showInSidebar, openPicture, visit: sidebarTrail.visit })
      .catch((err) => console.warn('Party not shown:', err))
      .then(() => {
        if (typeof EncounterLog === 'undefined') return;
        EncounterLog.add(map, region, {
          showInSidebar, onSidebarLeave, closeSidebar: collapseSidebar, openPicture, visit: sidebarTrail.visit,
          openPhoto: (title, url) => openLocationMap(title, url, { alt: title }),
          linkLore: (el) => linkPlaceNames(el, loreIndex, { regionKey: currentWorld, onOpen: openPlaceOnMap }),
        });
      });
    if (window.PageFade) PageFade.wait(party);
  }

  // Open a place: its details, zoomed to and briefly outlined
  const shownPlaces = () => Object.fromEntries(Object.entries(placesInfo).filter(([k]) => placeShown(k)));
  loreIndex = placeNameIndex(shownPlaces());
  openPlaceOnMap = (key) => {
    if (!placesInfo[key] || !placeShown(key)) return;
    getInfo(placesInfo[key], key);
    const layer = layers[key];
    if (!layer) return;
    // wait for the side panel to open, so the map knows its new size
    setTimeout(() => {
      map.invalidateSize();
      map.fitBounds(layer.getBounds(), { padding: [60, 60], maxZoom: 0 });
      flashPlace(layer);
    }, 400);
  };

  // Search box: find a place by name and open it (search.js)
  if (typeof MapSearch !== 'undefined') MapSearch.add(map, placesInfo, openPlaceOnMap, placeShown);
  // Factions and kingdoms visitors can turn on and off, below the left-hand buttons (factions.js)
  if (typeof FactionLayer !== 'undefined' && currentWorld) FactionLayer.add(map, REGIONS[currentWorld], currentWorld);
  // Decorative borders visitors can put round the map, bottom left (borders.js)
  if (typeof MapBorder !== 'undefined' && currentWorld) MapBorder.add(map, REGIONS[currentWorld], currentWorld);
  // Save the view as a picture, bottom right (save-view.js)
  if (typeof SaveView !== 'undefined' && currentWorld) {
    SaveView.add(map, REGIONS[currentWorld], currentWorld, () => (typeof FactionLayer !== 'undefined' ? FactionLayer.shown() : []));
  }
  // The DM's fog, and (for the DM) the button above Save image that switches views and
  // clicking a fog area to turn it off or on (fog.js)
  if (typeof FogLayer !== 'undefined') {
    FogLayer.add(map, fogs, {
      world: currentWorld,
      onChange: (dm, active) => {
        const before = new Set(Object.keys(layers).filter(placeShown));
        seeThroughFog = dm;
        fogged = foggedPlaceKeys(placesInfo, active);
        for (const [key, layer] of Object.entries(layers)) {
          const now = placeShown(key);
          if (now && !before.has(key)) layer.addTo(map);
          else if (!now && before.has(key)) map.removeLayer(layer);
        }
        loreIndex = placeNameIndex(shownPlaces());
        sidebarTrail.refresh();
        // a place now under fog that's open in the side panel closes
        const open = new URLSearchParams(location.search).get("place");
        if (!dm && open != null && fogged.has(open)) collapseSidebar();
      },
    });
  }

  // A link to one place (?place=Carran): open it
  const wanted = linkedPlace;
  if (wanted) {
    const lower = wanted.toLowerCase();
    const key = [
      (k) => k === wanted,
      (k) => placesInfo[k].place === wanted,
      (k) => k.toLowerCase() === lower || String(placesInfo[k].place || '').toLowerCase() === lower,
    ].reduce((found, test) => found ?? Object.keys(placesInfo).filter(placeShown).find(test), undefined);
    if (key == null) {
      const p = document.createElement("p");
      p.className = "placeholder";
      const em = document.createElement("em");
      em.textContent = `There's no place called "${wanted}" on this map. Click a place to explore.`;
      p.append(em);
      sidebarContent.replaceChildren(p);
      sidebarContainer.classList.remove("collapsed");
      wrapper.classList.add("sidebar-open");
      setPlaceInAddress(null);
    } else {
      openPlaceOnMap(key);
    }
  }
}

// Outline a place for a few seconds, then fade it back to invisible
function flashPlace(layer) {
  layer.setStyle({ color: '#ffd166', weight: 3, opacity: 1, fillColor: '#ffd166', fillOpacity: 0.25 });
  const el = layer.getElement && layer.getElement();
  if (el) el.style.transition = 'stroke-opacity 1.2s ease, fill-opacity 1.2s ease';
  setTimeout(() => layer.setStyle({ opacity: 0, fillOpacity: 0 }), 3000);
  setTimeout(() => {
    if (el) el.style.transition = '';
    layer.setStyle({ color: 'transparent', weight: 3, opacity: 1, fillOpacity: 0 });
  }, 4400);
}
