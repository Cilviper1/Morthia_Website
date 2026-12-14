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
// A place can have its own map image in Location_images/, named exactly like the place:
//   Location_images/<World>/<Place name>.png   (checked first, for names used in both worlds)
//   Location_images/<Place name>.png
// .png, .jpg, .jpeg, .webp and .gif all work.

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
  const folders = currentWorld
    ? [`../Location_images/${encodeURIComponent(currentWorld)}/`, "../Location_images/"]
    : ["../Location_images/"];
  const candidates = folders.flatMap((dir) => LOCATION_IMAGE_TYPES.map((ext) => `${dir}${file}.${ext}`));

  // Try them all at once, then take the first that loaded (world folder wins)
  const results = await Promise.all(candidates.map(loadsAsImage));
  const url = candidates[results.indexOf(true)] || null;
  locationImageCache.set(cacheKey, url);
  return url;
}

function closeLocationMap() {
  if (locationPopup) {
    locationPopup.remove();
    locationPopup = null;
  }
}

// Scale the image so the whole pop-up fits inside the map area, keeping its shape
function fitLocationMap() {
  if (!locationPopup) return;
  const img = locationPopup.querySelector("img");
  const bar = locationPopup.querySelector(".location-map-bar");
  if (!img.naturalWidth) return;
  const maxW = locationPopup.clientWidth - 2;
  const maxH = locationPopup.clientHeight - bar.offsetHeight - 2;
  const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  img.style.width = `${Math.floor(img.naturalWidth * scale)}px`;
  img.style.height = `${Math.floor(img.naturalHeight * scale)}px`;
}
window.addEventListener("resize", fitLocationMap);

function openLocationMap(placeName, url) {
  closeLocationMap();
  const mapColumn = document.getElementById("map").parentElement;

  const overlay = document.createElement("div");
  overlay.className = "location-map-overlay";

  const card = document.createElement("figure");
  card.className = "location-map-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", `Map of ${placeName}`);

  const bar = document.createElement("figcaption");
  bar.className = "location-map-bar";
  const title = document.createElement("span");
  title.textContent = placeName;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "location-map-close";
  close.setAttribute("aria-label", "Close map");
  close.textContent = "✕";
  close.addEventListener("click", closeLocationMap);
  bar.append(title, close);

  const img = document.createElement("img");
  img.addEventListener("load", fitLocationMap);
  img.src = url;
  img.alt = `Map of ${placeName}`;

  card.append(bar, img);
  overlay.append(card);
  mapColumn.append(overlay);
  locationPopup = overlay;
  fitLocationMap();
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
  if (!locationPopup) return;
  if (e.target.closest(".location-map-card") || e.target.closest(".location-map-btn")) return;
  closeLocationMap();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeLocationMap();
});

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

// Opens sidebar and populates it with place info

function getInfo(info) {
  closeLocationMap();
  sidebarContent.innerHTML = "";

  const titleRow = document.createElement("div");
  titleRow.className = "sidebar-title-row";
  const Header = document.createElement("h3");
  Header.textContent = info.place;
  titleRow.append(Header, locationMapButton(info.place));
  sidebarContent.appendChild(titleRow);

  if (info.leader) {
    const Leader = document.createElement("h4");
    Leader.textContent = info.leader;
    sidebarContent.appendChild(Leader);
  }

  if (info.description) {
    // Blank lines in the description become separate paragraphs
    sidebarContent.appendChild(descriptionParagraphs(info.description));
  }

  sidebarContainer.classList.remove("collapsed");
  wrapper.classList.add("sidebar-open");
}

function collapseSidebar() {
  closeLocationMap();
  sidebarContainer.classList.add("collapsed");
  wrapper.classList.remove("sidebar-open");
}

// Close button collapses instead of clearing
closeBtn.addEventListener("click", collapseSidebar);

// Start collapsed — sidebar opens on first click
collapseSidebar();

// Leaflet
// placesPath defaults to Morthia's data so existing pages keep working
async function renderMap(imgPath, mapHeight, mapWidth, placesPath = '../Morthia/places.json') {
  // Which world this is (for its welcome text and Location_images/<World>/)
  currentWorld = Object.keys(typeof REGIONS === 'object' ? REGIONS : {})
    .find((key) => REGIONS[key].places === placesPath) || null
  if (currentWorld) applyRegionText(REGIONS[currentWorld])
  const placesInfo = await loadPlaceInfo(placesPath)

  var map = L.map("map", {
    crs: L.CRS.Simple,
    minZoom: -5,
    maxZoom: 0.5,
    zoomSnap: 0.5,
    attributionControl: false,
  });

  var bounds = [
    [0, 0],
    [mapHeight, mapWidth],
  ];

  var image = L.imageOverlay(imgPath, bounds).addTo(map);
  map.fitBounds(bounds);
  image.getElement().style.boxSizing = "border-box";

  for (const placeInfo of Object.values(placesInfo)) {
    if (placeInfo.coords) {
      L.polygon(placeRings(placeInfo), { color: 'transparent', fillOpacity: 0 })
        .on('click', () => getInfo(placeInfo))
        .addTo(map)
    }
  }
}
