// DM fog on a world map: areas the DM covers so players can't see them yet
// (worlds/<World>/fog.json, set in the editor's Fog tab; shared helpers in regions.js).
// Each fog area is drawn in a layer (pane) of its own, filled with its colour textured with
// noise (see Texture) and then faded as a whole to its opacity, so overlapping shapes and
// puffs never show darker seams:
//   cloud:  the area plus puffs along its border, softened a little (fogPuffs)
//   soft:   the area blurred, like a soft-edged faction ("size" is the blur width)
//   dashed: the area with a dashed border in a darker shade of its colour
// The fog sits above the factions (z-index 410) and below the markers (600).
// For the logged-in DM there's a cloud button (bottom right, above Save image; just the icon,
// lit in the DM's view) that switches between the DM's view (the fog faint, outlined with a
// red dashed line) and the players' view, e.g. to cast or share the map to players.
// The DM can also hover a fog area (gold outline) and click it to turn just that one off or
// on again, in this browser only (localStorage "fog-off:<World>"); the published fog doesn't change.
// Used by renderMap.js: FogLayer.add(map, fogs, { world, onChange(dmView, activeFogs) }), and
// by the Explore page and the editor's Fog tab: FogLayer.draw(map, fogs, { dm, off }) -> { set, remove }.
// FogLayer.activeFogs(fogs, world): the ones the DM hasn't turned off. FogLayer.fogs() lists
// the fog drawn (Save image always draws it as players see it).

const FogLayer = (() => {
  const OUTLINE = '#e03131';   // the DM's view: the fog's border
  const HOVER = '#ffd166';     // the DM hovering a fog area (the gold places flash in)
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

  // ---------- Texture ----------
  // Fog isn't one flat colour. Three layers of Perlin noise, at 1x, 2x and 4x the size
  // (each with a finer octave for detail), are multiplied together; the product, stretched
  // back to 0..1, lightens and darkens the colour by up to TEXTURE_DEPTH. Multiplying
  // (rather than adding) makes the layers carve into each other: where any layer is low the
  // fog goes darker, so it gathers into billows with shadowed gaps between them.
  // The tile wraps seamlessly and repeats in screen pixels; it's drawn once per colour and
  // used as the fill pattern of every fog shape (and by Save image). A live SVG noise
  // filter would look much the same but redraw on every pan.
  const TILE = 512;
  const TEXTURE_DEPTH = 0.34;
  const BASE_CELLS = 16;                 // the 1x layer: 16 cells across the tile (32 px features)
  const LAYERS = [1, 2, 4];              // sizes: 1x, 2x and 4x (cells = BASE_CELLS / size)
  const DETAIL = 0.35;                   // each layer's finer octave (twice the cells), this strong
  const tiles = {};

  // One octave of seamless Perlin (gradient) noise, about -0.7..0.7, TILE x TILE
  function perlin(cells, rand) {
    const grads = Array.from({ length: cells * cells }, () => { const a = rand() * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; });
    const g = (x, y) => grads[(y % cells) * cells + (x % cells)];   // wraps, so the tile is seamless
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const out = new Float32Array(TILE * TILE);
    const step = TILE / cells;
    for (let y = 0; y < TILE; y++) {
      const gy = Math.floor(y / step), fy = (y % step) / step, v = fade(fy);
      for (let x = 0; x < TILE; x++) {
        const gx = Math.floor(x / step), fx = (x % step) / step, u = fade(fx);
        const dot = (ix, iy) => { const d = g(gx + ix, gy + iy); return d[0] * (fx - ix) + d[1] * (fy - iy); };
        const top = dot(0, 0) + (dot(1, 0) - dot(0, 0)) * u;
        const bottom = dot(0, 1) + (dot(1, 1) - dot(0, 1)) * u;
        out[y * TILE + x] = top + (bottom - top) * v;
      }
    }
    return out;
  }

  // The three layers multiplied, stretched to 0..1
  let field = null;
  function noiseField() {
    if (field) return field;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    field = new Float32Array(TILE * TILE).fill(1);
    for (const size of LAYERS) {
      const cells = Math.max(1, Math.round(BASE_CELLS / size));
      const main = perlin(cells, rand), fine = perlin(cells * 2, rand);
      for (let i = 0; i < field.length; i++) {
        const n = (main[i] + fine[i] * DETAIL) / (1 + DETAIL);           // about -0.7..0.7
        field[i] *= Math.min(1, Math.max(0, n / 1.4 + 0.5));               // this layer, 0..1
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of field) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < field.length; i++) field[i] = Math.sqrt((field[i] - lo) / (hi - lo || 1));   // sqrt: the product leans dark
    return field;
  }

  // The colour's texture tile (a canvas), or null where canvas isn't available
  function textureTile(hex) {
    if (tiles[hex] !== undefined) return tiles[hex];
    let canvas = null;
    try {
      const n = parseInt(String(hex).slice(1), 16);
      const rgb = [n >> 16, (n >> 8) & 255, n & 255];
      canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE;
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(TILE, TILE);
      const f = noiseField();
      for (let i = 0; i < f.length; i++) {
        const shade = (f[i] - 0.5) * 2 * TEXTURE_DEPTH;   // -depth..+depth
        for (let c = 0; c < 3; c++) {
          const v = rgb[c];
          img.data[i * 4 + c] = Math.round(shade > 0 ? v + (255 - v) * shade : v * (1 + shade));
        }
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    } catch { canvas = null; }
    tiles[hex] = canvas;
    return canvas;
  }

  // An SVG pattern of the colour's tile in a renderer's <svg>; returns the fill to use
  // (the plain colour if the pattern can't be made)
  const patternUrls = {};
  function textureFill(renderer, hex) {
    const svg = renderer && renderer._container;
    const tile = textureTile(hex);
    if (!svg || !tile) return hex;
    const id = `fog-texture-${hex.slice(1)}`;
    if (!svg.querySelector(`#${id}`)) {
      const NS = 'http://www.w3.org/2000/svg';
      let defs = svg.querySelector('defs');
      if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.prepend(defs); }
      const pattern = document.createElementNS(NS, 'pattern');
      pattern.id = id;
      pattern.setAttribute('patternUnits', 'userSpaceOnUse');
      pattern.setAttribute('width', TILE);
      pattern.setAttribute('height', TILE);
      const image = document.createElementNS(NS, 'image');
      image.setAttribute('width', TILE);
      image.setAttribute('height', TILE);
      image.setAttribute('href', patternUrls[hex] = patternUrls[hex] || tile.toDataURL());
      pattern.append(image);
      defs.append(pattern);
    }
    return `url(#${id})`;
  }

  // #rrggbb, 35% darker: the dashed border
  function darker(hex) {
    const n = parseInt(String(hex).slice(1), 16);
    if (!Number.isFinite(n)) return '#555555';
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.65));
    return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  // Draw the fog on a map. Returns { set({ dm, off, interactive }), remove() }.
  //   dm:          the DM's view (the fog faint, outlined with a red dashed line)
  //   off:         ids of fog areas the DM has turned off (not drawn, as if lifted)
  //   interactive: the logged-in DM: hovering a fog area outlines it in gold, clicking it
  //                calls onToggle(fog). An area that's off can still be found and clicked
  //                back on (in the DM's view its red outline is dotted; in the players'
  //                view it's invisible until hovered).
  function draw(map, fogs, { dm = false, off = new Set(), interactive = false, onToggle = null } = {}) {
    const group = (L.layerGroup ? L.layerGroup() : L.featureGroup()).addTo(map);
    const lit = (L.layerGroup ? L.layerGroup() : L.featureGroup()).addTo(map);
    pane(map, 'fog-outline', 455);
    let state = { dm, off: new Set(off), interactive };
    let hovered = null, leaveTimer = 0;

    function look() {
      const ppu = Math.pow(2, map.getZoom());   // CRS.Simple: one map unit is 2^zoom pixels
      for (const f of fogs) {
        const p = map.getPane && map.getPane(`fog-${f.id}`);
        if (!p) continue;
        p.style.opacity = String(state.dm ? Math.min(DM_OPACITY, fogOpacity(f)) : fogOpacity(f));
        const b = blurPx(f, ppu);
        p.style.filter = b ? `blur(${b.toFixed(1)}px)` : '';
      }
    }

    // the hovered fog area, outlined in gold (puffs and shapes touch, so leaving one for the
    // next shouldn't make the outline blink: it waits a moment before going)
    function hover(f) {
      clearTimeout(leaveTimer);
      if (!f) { leaveTimer = setTimeout(() => { hovered = null; lit.clearLayers(); }, 40); return; }
      if (hovered === f) return;
      hovered = f;
      lit.clearLayers();
      lit.addLayer(L.polygon(f.areas.map((a) => [a]), {
        pane: 'fog-outline', renderer: rendererFor('fog-outline'), interactive: false,
        color: HOVER, weight: 3, opacity: 1, fill: true, fillColor: HOVER, fillOpacity: state.off.has(f.id) ? 0.12 : 0.08,
      }));
    }
    function hook(layer, f) {
      if (!state.interactive) return layer;
      layer.on('mouseover', () => hover(f));
      layer.on('mouseout', () => hover(null));
      layer.on('click', (e) => {
        // while measuring, the click is a point on the route (measure.js), not a toggle
        if (typeof MeasureTool !== 'undefined' && MeasureTool.active) return;
        L.DomEvent.stopPropagation(e);   // not a click on empty map (that closes the side panel)
        if (onToggle) onToggle(f);
      });
      return layer;
    }

    function paint() {
      group.clearLayers();
      lit.clearLayers();
      hovered = null;
      const live = state.interactive;
      drawn = fogs.filter((f) => !state.off.has(f.id));
      for (const f of fogs) {
        const name = `fog-${f.id}`;
        pane(map, name, 450);
        const renderer = rendererFor(name);
        const rings = f.areas.map((a) => [a]);   // one polygon per area
        const isOff = state.off.has(f.id);
        if (!isOff) {
          const shapes = [L.polygon(rings, {
            pane: name, renderer, interactive: live, fillColor: f.color, fillOpacity: 1,
            stroke: f.edge === 'dashed', color: darker(f.color), weight: 2, opacity: 1, dashArray: '6 5',
          })];
          if (f.edge === 'cloud') {
            for (const q of fogPuffs(f)) {
              shapes.push(L.circle(q.center, { radius: q.r, pane: name, renderer, interactive: live, stroke: false, fillColor: f.color, fillOpacity: 1 }));
            }
          }
          shapes.forEach((l) => group.addLayer(hook(l, f)));
          // now the renderer's <svg> exists: fill them with the textured colour
          const fill = textureFill(renderer, f.color);
          if (fill !== f.color) shapes.forEach((l) => l._path && l._path.setAttribute('fill', fill));
        }
        // the DM's view: the red dashed border (dotted for an area that's off). An area that's
        // off is also a see-through shape the DM can hover and click to turn it back on.
        if (state.dm || (isOff && live)) {
          group.addLayer(hook(L.polygon(rings, {
            pane: 'fog-outline', renderer: rendererFor('fog-outline'), interactive: live && isOff,
            stroke: state.dm, color: OUTLINE, weight: 2, opacity: isOff ? 0.7 : 0.95, dashArray: isOff ? '2 7' : '8 6',
            fill: isOff && live, fillOpacity: 0,
          }), f));
        }
      }
      look();
    }

    map.on('zoomend', look);
    paint();
    return {
      set(next) {
        state = { ...state, ...next, off: new Set(next.off || state.off) };
        paint();
      },
      // take it off the map (the editor redraws its preview after every change)
      remove() { map.off('zoomend', look); map.removeLayer(group); map.removeLayer(lit); },
    };
  }

  // The fog areas the DM hasn't turned off on this world's map (all of them for anyone else)
  const offKey = (world) => `fog-off:${world}`;
  function offIds(world) {
    try {
      if (!world || typeof DMAuth === 'undefined' || !DMAuth.loggedIn()) return new Set();
      return new Set(JSON.parse(localStorage.getItem(offKey(world)) || '[]'));
    } catch { return new Set(); }
  }
  const activeFogs = (fogs, world) => { const off = offIds(world); return fogs.filter((f) => !off.has(f.id)); };

  // The world map: draw the fog, and give the logged-in DM the button to switch views, and
  // hover-and-click on each fog area to turn it off or on (remembered in this browser only;
  // the published fog doesn't change, so it's for showing players a map you cast or share).
  // onChange(dmView, activeFogs) runs when either changes (renderMap.js shows or hides the
  // places under fog).
  function add(map, fogs, { world = null, onChange } = {}) {
    if (!fogs.length) return;
    const isDM = () => typeof DMAuth !== 'undefined' && DMAuth.loggedIn();
    let dmView = fogDMView();
    let off = offIds(world);
    let wasDM = isDM();
    const fog = draw(map, fogs, { dm: dmView, off, interactive: wasDM, onToggle: toggle });

    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control fog-control';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only fog-btn';
    button.append(icon('cloud'));
    box.append(button);
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));

    function show() {
      box.hidden = !isDM();
      // lit while the DM sees through the fog
      button.classList.toggle('is-active', dmView);
      button.setAttribute('aria-pressed', String(dmView));
      // just the cloud, no words (the DM asked for none); screen readers still hear which view it is
      button.setAttribute('aria-label', `Fog: ${dmView ? 'DM view' : 'player view'} (click to switch)`);
    }
    function update() {
      const now = fogDMView(), nowOff = offIds(world), dm = isDM();
      const changed = now !== dmView || dm !== wasDM || [...nowOff].join() !== [...off].join();
      dmView = now; off = nowOff; wasDM = dm;
      show();
      if (!changed) return;
      fog.set({ dm: dmView, off, interactive: dm });
      if (onChange) onChange(dmView, fogs.filter((f) => !off.has(f.id)));
    }
    function toggle(f) {
      const next = new Set(off);
      next.has(f.id) ? next.delete(f.id) : next.add(f.id);
      try { localStorage.setItem(offKey(world), JSON.stringify([...next])); } catch { /* this visit only */ }
      update();
    }
    button.addEventListener('click', () => { setFogDMView(!dmView); update(); });
    // logging in or out (in this tab or another) changes who sees through it
    if (typeof DMAuth !== 'undefined') DMAuth.onChange(update);
    window.addEventListener('storage', (e) => { if (e.key === 'fog-view' || e.key === offKey(world)) update(); });

    // above Save image (renderMap adds this after it; a bottom corner stacks newer controls on top)
    const Control = L.Control.extend({ options: { position: 'bottomright' }, onAdd: () => box });
    map.addControl(new Control());
    show();
  }

  return { add, draw, activeFogs, fogs: () => drawn.slice(), blurPx, darker, textureTile };
})();
