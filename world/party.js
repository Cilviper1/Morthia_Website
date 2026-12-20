// The party on a world map: their trail (dashed line) and a ⚑ marker with their name,
// from worlds/<World>/party.json (set in the editor's Party tab). The Party button (flag
// icon, with the other buttons on the left):
//   party shown, map elsewhere   -> centre on them
//   party shown and centred      -> hide them (marker and trail)
//   party hidden                 -> show them again and centre on them
// Used by renderMap.js: PartyLayer.add(map, region). PartyLayer.hidden() tells save-view.js
// to leave them out of a saved picture.

const PartyLayer = (() => {
  let hidden = false;

  async function add(map, region) {
    let party = null;
    try {
      const res = await fetch(region.party, { cache: 'no-cache' });
      if (res.ok) party = await res.json();
    } catch { /* no party file */ }
    if (!party || !Array.isArray(party.location)) return;

    const route = Array.isArray(party.route) ? party.route : [];
    const trail = route.length
      ? L.polyline([...route, party.location], {
        color: '#ffd166', weight: 3, opacity: 0.9, dashArray: '2 8', lineCap: 'round', interactive: false,
      }).addTo(map)
      : null;
    const label = party.label || 'The party';
    const marker = L.marker(party.location, {
      icon: L.divIcon({ className: '', html: `<div class="party-marker" aria-hidden="true">${iconMarkup('flag')}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
      interactive: false, keyboard: false, title: label,
    }).addTo(map);
    marker.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -16], className: 'party-label' });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only party-btn';
    iconLabel(button, 'flag');   // icon only (the welcome page explains it); the name is its tooltip
    button.setAttribute('aria-label', 'Party');
    const updated = party.updated ? ` (updated ${party.updated})` : '';

    // Is the party in the middle of the map view? (within a few pixels)
    function centred() {
      const at = map.latLngToContainerPoint(party.location);
      const size = map.getSize();
      return Math.hypot(at.x - size.x / 2, at.y - size.y / 2) <= 6;
    }
    function setShown(on) {
      hidden = !on;
      [marker, trail].forEach((layer) => {
        if (!layer) return;
        if (on) layer.addTo(map);
        else map.removeLayer(layer);
      });
      describe();
    }
    // The button says what a click will do next
    function describe() {
      button.classList.toggle('is-off', hidden);
      button.setAttribute('aria-pressed', String(!hidden));
      button.title = hidden ? `Show ${label} again${updated}`
        : centred() ? `Hide ${label}${updated}`
          : `Go to ${label}${updated}`;
    }
    // Glide over to them (a smooth fly, not a jump), zooming in a little if the map is far out
    const goTo = () => map.flyTo(party.location, Math.max(map.getZoom(), -1), { duration: 1 });
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (hidden) {
        setShown(true);
        goTo();
      } else if (centred()) {
        setShown(false);
      } else {
        goTo();
      }
    });
    map.on('moveend zoomend resize', describe);
    ['dblclick', 'mousedown', 'pointerdown'].forEach((t) => button.addEventListener(t, (e) => e.stopPropagation()));
    const Control = L.Control.extend({
      options: { position: 'topleft' },
      onAdd: () => {
        const box = document.createElement('div');
        box.className = 'leaflet-bar measure-control';
        box.append(button);
        return box;
      },
    });
    map.addControl(new Control());
    describe();
  }
  return { add, hidden: () => hidden };
})();
