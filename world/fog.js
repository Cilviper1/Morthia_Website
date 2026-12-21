// DM fog on a world map: areas the DM covers so players can't see them yet
// (worlds/<World>/fog.json, set in the editor's Fog tab; shared helpers in regions.js).
// Each fog area is drawn in a layer (pane) of its own, filled solid and then faded as a
// whole to its opacity, so overlapping shapes and puffs never show darker seams:
//   cloud:  the area plus puffs along its border, softened a little (fogPuffs)
//   soft:   the area blurred, like a soft-edged faction ("size" is the blur width)
//   dashed: the area with a dashed border in a darker shade of its colour
// The fog sits above the factions (z-index 410) and below the markers (600).
// For the logged-in DM there's a cloud button (bottom right, above Save image; just the icon,
// lit in the DM's view) that switches between the DM's view (the fog faint, outlined with a
// red dashed line) and the players' view, e.g. to cast or share the map to players.
// Used by renderMap.js: FogLayer.add(map, fogs, { onViewChange(dmView) }), and by the
// Explore page and the editor's Fog tab: FogLayer.draw(map, fogs, { dm }) -> { setView, remove }. FogLayer.fogs() lists the fog drawn
// (Save image always draws it as players see it).

const FogLayer = (() => {
  const OUTLINE = '#e03131';   // the DM's view: the fog's border
  const DM_OPACITY = 0.2;      // the DM's view: the fog this faint at most
  let drawn = [];

  // Leaflet only draws shapes in view plus a margin: 1.5 views each side, so zooming out
  // doesn't leave the edges empty until the zoom ends (as with factions). One renderer per pane.
  const renderers = {};
  const rendererFor = (pane) => (renderers[pane] = renderers[pane] || (L.svg ? L.svg({ pane, padding: 1.5 }) : undefined));
  function pane(map, name, z) {
    if (!map.createPane) return null;
    let p = map.getPane(name);
    if (!p) {
      p = map.createPane(name);
      p.style.zIndex = z;
      p.style.pointerEvents = 'none';
    }
    return p;
  }

  // How much a fog's layer is blurred, in screen pixels (ppu: pixels per map unit).
  // A cloud edge is softened a little (a twelfth of a puff); a soft edge fades over its width.
  function blurPx(f, ppu) {
    if (f.edge === 'soft') return Math.min(150, Math.max(0.5, (fogSize(f) / 3) * ppu));
    if (f.edge === 'cloud') return Math.min(25, Math.max(0.5, (fogSize(f) / 12) * ppu));
    return 0;
  }

  // #rrggbb, 35% darker: the dashed border
  function darker(hex) {
    const n = parseInt(String(hex).slice(1), 16);
    if (!Number.isFinite(n)) return '#555555';
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.65));
    return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  // Draw the fog on a map. Returns { setView(dm) } to switch between the DM's and the players' view.
  function draw(map, fogs, { dm = false } = {}) {
    drawn = fogs.slice();
    const group = (L.layerGroup ? L.layerGroup() : L.featureGroup()).addTo(map);
    pane(map, 'fog-outline', 455);
    let dmView = dm;

    function look() {
      const ppu = Math.pow(2, map.getZoom());   // CRS.Simple: one map unit is 2^zoom pixels
      for (const f of fogs) {
        const p = map.getPane && map.getPane(`fog-${f.id}`);
        if (!p) continue;
        p.style.opacity = String(dmView ? Math.min(DM_OPACITY, fogOpacity(f)) : fogOpacity(f));
        const b = blurPx(f, ppu);
        p.style.filter = b ? `blur(${b.toFixed(1)}px)` : '';
      }
    }

    function paint() {
      group.clearLayers();
      for (const f of fogs) {
        const name = `fog-${f.id}`;
        pane(map, name, 450);
        const renderer = rendererFor(name);
        const rings = f.areas.map((a) => [a]);   // one polygon per area
        group.addLayer(L.polygon(rings, {
          pane: name, renderer, interactive: false, fillColor: f.color, fillOpacity: 1,
          stroke: f.edge === 'dashed', color: darker(f.color), weight: 2, opacity: 1, dashArray: '6 5',
        }));
        if (f.edge === 'cloud') {
          for (const q of fogPuffs(f)) {
            group.addLayer(L.circle(q.center, { radius: q.r, pane: name, renderer, interactive: false, stroke: false, fillColor: f.color, fillOpacity: 1 }));
          }
        }
        if (dmView) {
          group.addLayer(L.polygon(rings, {
            pane: 'fog-outline', renderer: rendererFor('fog-outline'), interactive: false,
            fill: false, color: OUTLINE, weight: 2, opacity: 0.95, dashArray: '8 6',
          }));
        }
      }
      look();
    }

    map.on('zoomend', look);
    paint();
    return {
      setView(on) { if (dmView !== on) { dmView = on; paint(); } },
      // take it off the map (the editor redraws its preview after every change)
      remove() { map.off('zoomend', look); map.removeLayer(group); },
    };
  }

  // The world map: draw the fog, and give the logged-in DM the button to switch views.
  // onViewChange(dmView) runs when the view changes (renderMap.js shows or hides the places under fog).
  function add(map, fogs, { onViewChange } = {}) {
    if (!fogs.length) return;
    let dmView = fogDMView();
    const fog = draw(map, fogs, { dm: dmView });

    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control fog-control';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only fog-btn';
    button.append(icon('cloud'));
    box.append(button);
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));

    function show() {
      const dm = typeof DMAuth !== 'undefined' && DMAuth.loggedIn();
      box.hidden = !dm;
      // lit while the DM sees through the fog
      button.classList.toggle('is-active', dmView);
      button.setAttribute('aria-pressed', String(dmView));
      // just the cloud, no words (the DM asked for none); screen readers still hear which view it is
      button.setAttribute('aria-label', `Fog: ${dmView ? 'DM view' : 'player view'} (click to switch)`);
    }
    function update() {
      const now = fogDMView();
      const changed = now !== dmView;
      dmView = now;
      show();
      if (!changed) return;
      fog.setView(dmView);
      if (onViewChange) onViewChange(dmView);
    }
    button.addEventListener('click', () => { setFogDMView(!dmView); update(); });
    // logging in or out (in this tab or another) changes who sees through it
    if (typeof DMAuth !== 'undefined') DMAuth.onChange(update);
    window.addEventListener('storage', (e) => { if (e.key === 'fog-view') update(); });

    // above Save image (renderMap adds this after it; a bottom corner stacks newer controls on top)
    const Control = L.Control.extend({ options: { position: 'bottomright' }, onAdd: () => box });
    map.addControl(new Control());
    show();
  }

  return { add, draw, fogs: () => drawn.slice(), blurPx, darker };
})();
