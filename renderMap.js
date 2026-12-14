// PAGE ELEMENTS
const closeBtn = document.querySelector(".close-btn");
const sidebarContainer = document.querySelector(".sidebar-container");
const sidebarContent = document.querySelector(".sidebar-content");
const wrapper = document.querySelector(".wrapper-home");

// Returns {} if the places file is missing or not valid JSON,
// so the map image still shows even when the places data is broken.
async function loadPlaceInfo(placesPath) {
  try {
    const res = await fetch(placesPath)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (err) {
    console.warn(`Could not load places from ${placesPath}:`, err.message)
    return {}
  }
}

// Opens sidebar and populates it with place info

function getInfo(info) {
  sidebarContent.innerHTML = "";

  const Header = document.createElement("h3");
  Header.textContent = info.place;
  sidebarContent.appendChild(Header);

  if (info.leader) {
    const Leader = document.createElement("h4");
    Leader.textContent = info.leader;
    sidebarContent.appendChild(Leader);
  }

  if (info.description) {
    const Content = document.createElement("p");
    Content.textContent = info.description;
    Content.style.whiteSpace = "pre-line"; // keep line breaks from the editor
    sidebarContent.appendChild(Content);
  }

  sidebarContainer.classList.remove("collapsed");
  wrapper.classList.add("sidebar-open");
}

function collapseSidebar() {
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
        .on('mouseover', function () { this.setStyle({ fillColor: '#fff', fillOpacity: 0.15 }) })
        .on('mouseout', function () { this.setStyle({ fillOpacity: 0 }) })
        .addTo(map)
    }
  }
}
