// The party on a world map: their trail (dashed line) and a ⚑ marker with their name,
// from worlds/<World>/party.json (set in the editor's Party tab). A "⚑ Party" button
// with the other buttons on the left jumps to them. Used by renderMap.js: PartyLayer.add(map, region).

const PartyLayer = (() => {
  async function add(map, region) {
    let party = null;
    try {
      const res = await fetch(region.party, { cache: 'no-cache' });
      if (res.ok) party = await res.json();
    } catch { /* no party file */ }
    if (!party || !Array.isArray(party.location)) return;

    const route = Array.isArray(party.route) ? party.route : [];
    if (route.length) {
      L.polyline([...route, party.location], {
        color: '#ffd166', weight: 3, opacity: 0.9, dashArray: '2 8', lineCap: 'round', interactive: false,
      }).addTo(map);
    }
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
    button.title = `Show ${label} on the map${party.updated ? ` (updated ${party.updated})` : ''}`;
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      map.setView(party.location, Math.max(map.getZoom(), -1));
    });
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
  }
  return { add };
})();
