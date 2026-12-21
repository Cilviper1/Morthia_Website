// DM fog on a world map: areas the DM covers so players can't see them yet
// (worlds/<World>/fog.json, set in the editor's Fog tab; shared helpers in regions.js).
// All fog is painted onto one canvas (see Drawing), each area filled with its colour textured
// with noise (see Texture) and faded as a whole to its opacity:
//   cloud:  the area plus puffs along its border, softened a little (fogPuffs)
//   soft:   the area blurred, like a soft-edged faction ("size" is the blur width)
//   dashed: the area with a dashed border in a darker shade of its colour
// Any of them can also fade in from the border ("fade", see Fade).
// The fog sits above the factions (z-index 410) and below the markers (600).
// For the logged-in DM there's a cloud button (bottom right, above Save image; just the icon,
// lit in the DM's view) that switches between the DM's view (the fog faint, outlined with a
// red dashed line) and the players' view, e.g. to cast or share the map to players.
// The DM can also hover one area of a fog (gold outline) and click it to turn just that area off
// or on again, in this browser only (localStorage "fog-off:<World>", see areaKey); the published
// fog doesn't change.
// Used by renderMap.js: FogLayer.add(map, fogs, { world, onChange(dmView, activeFogs) }), and
// by the Explore page and the editor's Fog tab: FogLayer.draw(map, fogs, { dm, off }) -> { set, remove }.
// FogLayer.activeFogs(fogs, world): the fogs with only the areas the DM hasn't turned off. FogLayer.fogs() lists
// the fog drawn (Save image always draws it as players see it).

const FogLayer = (() => {
  const OUTLINE = '#e03131';   // the DM's view: the fog's border
  const HOVER = '#ffd166';     // the DM hovering a fog area (the gold places flash in)
  const DM_OPACITY = 0.2;      // the DM's view: the fog this faint at most
  let drawn = [];

  // The outlines' SVG covers the view plus a margin of 1.5 views each side, so zooming out
  // doesn't leave the edges empty until the zoom ends (as with factions).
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

  // #rrggbb, 35% darker: the dashed border
  function darker(hex) {
    const n = parseInt(String(hex).slice(1), 16);
    if (!Number.isFinite(n)) return '#555555';
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.65));
    return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  // ---------- Fade ----------
  // Fade a fog's picture (on the canvas `target`) in from its edge: see-through at the border,
  // full strength `px` pixels inside. `source` is a canvas of the same size holding the fog's
  // whole shape, solid (only its alpha is used). A blurred copy of the shape is about half
  // opaque on the border and fully opaque two blur radii inside; stretching its alpha from
  // 0.5..1 to 0..1 gives a mask that goes from nothing at the border to full at about `px` in,
  // which the picture is then cut to. The whole shape is blurred at once, so areas that
  // meet or overlap fade as one. (Where canvas blur isn't supported, no fade.)
  const maskCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  function fadeIn(target, px, source) {
    if (!maskCanvas || !(px > 0.5)) return;
    const m = maskCanvas;
    m.width = target.width;   // also clears it
    m.height = target.height;
    const mc = m.getContext('2d');
    if (!mc || !('filter' in mc)) return;
    mc.filter = `blur(${Math.min(100, px / 2).toFixed(1)}px)`;
    mc.drawImage(source, 0, 0);
    mc.filter = 'none';
    const img = mc.getImageData(0, 0, m.width, m.height);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] <= 128 ? 0 : Math.min(255, (d[i] - 128) * 2);
    mc.putImageData(img, 0, 0);
    const tc = target.getContext('2d');
    tc.save();
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.filter = 'none';
    tc.globalCompositeOperation = 'destination-in';
    tc.drawImage(m, 0, 0);
    tc.restore();
  }

  // A dashed border round a fog's areas, on ctx: each area's outline, minus the parts inside
  // another of its areas, so areas that overlap show one outline round the lot.
  // trace(c, ring) starts a path along a ring; k scales the line (canvas pixels per screen pixel).
  const lineCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  function dashedBorder(ctx, areas, trace, color, k) {
    const one = areas.length < 2 || !lineCanvas;
    const lc = one ? ctx : lineCanvas.getContext('2d');
    if (!one) { lineCanvas.width = ctx.canvas.width; lineCanvas.height = ctx.canvas.height; }
    const m = ctx.getTransform ? ctx.getTransform() : null;
    areas.forEach((ring, i) => {
      if (!one) { lc.setTransform(1, 0, 0, 1, 0, 0); lc.clearRect(0, 0, lineCanvas.width, lineCanvas.height); if (m) lc.setTransform(m); }
      trace(lc, ring);
      lc.strokeStyle = color;
      lc.lineWidth = 2 * k;
      lc.setLineDash([6 * k, 5 * k]);
      lc.stroke();
      lc.setLineDash([]);
      if (one) return;
      // rub out the stretches that run through the fog's other areas
      lc.globalCompositeOperation = 'destination-out';
      areas.forEach((other, j) => { if (j !== i) { trace(lc, other); lc.fillStyle = '#000'; lc.fill(); } });
      lc.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(lineCanvas, 0, 0);
      ctx.restore();
    });
  }

  // ---------- Drawing ----------
  // All the fog is painted onto one canvas, at half resolution (RES: it's soft and textured,
  // so the detail isn't missed) and covering the view plus PAD views on every side. During a
  // zoom the browser only stretches that finished picture, like the map art, and it's
  // repainted once the zoom or pan ends (or when a drag nears its edge). Drawing each fog as
  // blurred, textured SVG made the browser redo the blur on every frame, which made zooming
  // lag (and the party markers, which are cheap to move, ran ahead of the map).
  // Each fog area is painted solid on a scratch canvas first, then laid on at its opacity, so
  // overlapping shapes and puffs never show darker seams.
  // The red dashed outlines (DM's view) and the gold hover outline stay SVG: plain lines are cheap.
  const RES = 0.5;
  const PAD = 1;
  let clickHandler = null;   // the world map's: FogLayer.click(latlng)

  // ---------- Areas turned off ----------
  // The DM turns single areas off. An area is known by its fog's id, its first point and its
  // number of points (not its place in the list), so removing or reordering a fog's other areas
  // in the editor doesn't turn the wrong one off. An entry that's just a fog's id (saved before
  // areas could be turned off one at a time) means all its areas.
  const areaKey = (f, ring) => `${f.id}|${ring[0][0]},${ring[0][1]}|${ring.length}`;
  const areaOff = (off, f, ring) => off.has(f.id) || off.has(areaKey(f, ring));
  // f with only its areas that are on, or null if they're all off
  function liveFog(f, off) {
    const areas = f.areas.filter((ring) => !areaOff(off, f, ring));
    return !areas.length ? null : areas.length === f.areas.length ? f : { ...f, areas };
  }

  // Draw the fog on a map. Returns { set({ dm, off, interactive }), remove() }.
  //   dm:          the DM's view (the fog faint, outlined with a red dashed line)
  //   off:         the areas the DM has turned off (areaKey; not drawn, as if lifted)
  //   interactive: the logged-in DM: hovering a fog's area outlines it in gold, and a click on it
  //                (FogLayer.click, from renderMap.js) calls onToggle(fog, area). An area that's off
  //                can still be found and clicked back on (in the DM's view its red outline is
  //                dotted; in the players' view it's invisible until hovered).
  function draw(map, fogs, { dm = false, off = new Set(), interactive = false, onToggle = null } = {}) {
    let state = { dm, off: new Set(off), interactive };
    pane(map, 'fog', 450);
    pane(map, 'fog-outline', 455);
    const outlines = (L.layerGroup ? L.layerGroup() : L.featureGroup()).addTo(map);
    const lit = (L.layerGroup ? L.layerGroup() : L.featureGroup()).addTo(map);
    const canvas = L.DomUtil.create('canvas', 'fog-canvas leaflet-zoom-animated', map.getPane('fog'));
    const scratch = document.createElement('canvas');
    const shapeCanvas = document.createElement('canvas');   // one fog's shape, before blur and fade
    const shc = shapeCanvas.getContext('2d');
    let origin = null, zoom0 = 0, center0 = null, w = 0, h = 0;
    let hovered = null, redrawTimer = 0;

    // The area under a point, { f, ring } (the topmost: the last fog, its last area), or null
    function hit(latlng) {
      const pt = [latlng.lat, latlng.lng];
      for (let i = fogs.length - 1; i >= 0; i--) {
        const f = fogs[i];
        for (let j = f.areas.length - 1; j >= 0; j--) if (inRing(pt, f.areas[j])) return { f, ring: f.areas[j] };
      }
      return null;
    }

    function paint() {
      drawn = fogs.map((f) => liveFog(f, state.off)).filter(Boolean);   // only the areas that are on
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sctx = scratch.getContext('2d');
      const ppu = Math.pow(2, map.getZoom());   // CRS.Simple: one map unit is 2^zoom pixels
      // a map point -> this canvas's pixels
      const at = (ll) => { const p = map.latLngToLayerPoint(Array.isArray(ll) ? { lat: ll[0], lng: ll[1] } : ll); return [(p.x - origin.x) * RES, (p.y - origin.y) * RES]; };
      for (const f of drawn) {
        // the cloudy texture, fixed to the map (screen-sized, whatever the canvas resolution)
        const tile = textureTile(f.color);
        let fill = f.color;
        if (tile) {
          fill = sctx.createPattern(tile, 'repeat');
          if (fill.setTransform && typeof DOMMatrix !== 'undefined') fill.setTransform(new DOMMatrix([RES, 0, 0, RES, -origin.x * RES, -origin.y * RES]));
        }
        const trace = (c, ring) => {
          c.beginPath();
          ring.forEach((p, i) => { const [x, y] = at(p); i ? c.lineTo(x, y) : c.moveTo(x, y); });
          c.closePath();
        };
        // 1. The fog's whole shape, solid and textured, with no blur: each area filled on its
        //    own (overlapping areas join up whichever way round they were drawn; in one path, an
        //    overlap between areas drawn in opposite directions would cancel out and leave a gap),
        //    then (cloud edge) the puffs
        shc.setTransform(1, 0, 0, 1, 0, 0);
        shc.clearRect(0, 0, shapeCanvas.width, shapeCanvas.height);
        shc.fillStyle = fill;
        for (const ring of f.areas) { trace(shc, ring); shc.fill(); }
        if (f.edge === 'cloud') {
          shc.beginPath();
          for (const q of fogPuffs(f)) {
            const [x, y] = at(q.center), r = q.r * ppu * RES;
            shc.moveTo(x + r, y);
            shc.arc(x, y, r, 0, Math.PI * 2);
          }
          shc.fill('nonzero');
        }
        // 2. Blurred (cloud or soft edge) as one picture, so areas that meet have no seam
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.filter = 'none';
        sctx.clearRect(0, 0, scratch.width, scratch.height);
        const blur = blurPx(f, ppu) * RES;
        if (blur && 'filter' in sctx) sctx.filter = `blur(${blur.toFixed(1)}px)`;
        sctx.drawImage(shapeCanvas, 0, 0);
        sctx.filter = 'none';
        // 3. Faded in from the edge of the whole shape (before a dashed border, which stays crisp)
        if (fogFade(f)) fadeIn(scratch, fogFade(f) * ppu * RES, shapeCanvas);
        // 4. Dashed edge: only the outside border, not where one area runs into another
        if (f.edge === 'dashed') dashedBorder(sctx, f.areas, trace, darker(f.color), RES);
        ctx.globalAlpha = state.dm ? Math.min(DM_OPACITY, fogOpacity(f)) : fogOpacity(f);
        ctx.drawImage(scratch, 0, 0);
      }
      ctx.globalAlpha = 1;
    }

    // Size and place the canvas over the view (plus PAD), then paint
    function reset() {
      clearTimeout(redrawTimer);
      redrawTimer = 0;
      const size = map.getSize();
      w = Math.round(size.x * (1 + 2 * PAD));
      h = Math.round(size.y * (1 + 2 * PAD));
      origin = map.containerPointToLayerPoint([-size.x * PAD, -size.y * PAD]).round();
      zoom0 = map.getZoom();
      center0 = map.getCenter();
      L.DomUtil.setPosition(canvas, origin);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const cw = Math.max(1, Math.round(w * RES)), ch = Math.max(1, Math.round(h * RES));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = scratch.width = shapeCanvas.width = cw; canvas.height = scratch.height = shapeCanvas.height = ch; }
      paint();
    }

    // During a zoom, stretch the finished picture the way Leaflet stretches its own layers
    function transform(center, zoom) {
      if (!origin) return;
      const scale = map.getZoomScale(zoom, zoom0);
      const viewHalf = map.getSize().multiplyBy(0.5 + PAD);
      const offset = viewHalf.multiplyBy(-scale).add(map.project(center0, zoom)).subtract(map._getNewPixelOrigin(center, zoom));
      L.DomUtil.setTransform(canvas, offset, scale);
    }
    const onZoomAnim = (e) => transform(e.center, e.zoom);
    const onZoom = () => { if (!map._animatingZoom) transform(map.getCenter(), map.getZoom()); };
    // while dragging, repaint before the view runs off the painted area
    const onMove = () => {
      if (redrawTimer || map._animatingZoom || map.getZoom() !== zoom0 || !origin) return;
      const size = map.getSize();
      const tl = map.containerPointToLayerPoint([0, 0]);
      const margin = Math.min(size.x, size.y) * 0.25;
      if (tl.x - origin.x < margin || tl.y - origin.y < margin || origin.x + w - (tl.x + size.x) < margin || origin.y + h - (tl.y + size.y) < margin) {
        redrawTimer = setTimeout(reset, 60);
      }
    };

    // the DM's view: the red dashed border (dotted for an area that's off)
    function drawOutlines() {
      outlines.clearLayers();
      if (!state.dm) return;
      for (const f of fogs) {
        for (const ring of f.areas) {
          const isOff = areaOff(state.off, f, ring);
          outlines.addLayer(L.polygon(ring, {
            pane: 'fog-outline', renderer: rendererFor('fog-outline'), interactive: false, fill: false,
            color: OUTLINE, weight: 2, opacity: isOff ? 0.7 : 0.95, dashArray: isOff ? '2 7' : '8 6',
          }));
        }
      }
    }

    // the hovered area ({ f, ring }), outlined in gold, with a pointer
    function hover(target) {
      if ((hovered && hovered.ring) === (target && target.ring)) return;
      hovered = target;
      lit.clearLayers();
      map.getContainer().style.cursor = target ? 'pointer' : '';
      if (!target) return;
      lit.addLayer(L.polygon(target.ring, {
        pane: 'fog-outline', renderer: rendererFor('fog-outline'), interactive: false,
        color: HOVER, weight: 3, opacity: 1, fill: true, fillColor: HOVER, fillOpacity: areaOff(state.off, target.f, target.ring) ? 0.12 : 0.08,
      }));
    }
    const onMouseMove = (e) => {
      if (!state.interactive) return;
      const measuring = typeof MeasureTool !== 'undefined' && MeasureTool.active;
      hover(measuring ? null : hit(e.latlng));
    };
    const onMouseOut = () => hover(null);
    function click(latlng) {
      if (!state.interactive || !onToggle) return false;
      if (typeof MeasureTool !== 'undefined' && MeasureTool.active) return false;   // a point on the route instead
      const target = hit(latlng);
      if (!target) return false;
      onToggle(target.f, target.ring);
      return true;
    }
    if (interactive || onToggle) clickHandler = click;

    map.on('zoomanim', onZoomAnim);
    map.on('zoom', onZoom);
    map.on('moveend resize', reset);
    map.on('move', onMove);
    map.on('mousemove', onMouseMove);
    map.on('mouseout', onMouseOut);
    reset();
    drawOutlines();
    return {
      set(next) {
        state = { ...state, ...next, off: new Set(next.off || state.off) };
        hover(null);
        paint();
        drawOutlines();
      },
      // take it off the map (the editor redraws its preview after every change)
      remove() {
        clearTimeout(redrawTimer);
        map.off('zoomanim', onZoomAnim);
        map.off('zoom', onZoom);
        map.off('moveend resize', reset);
        map.off('move', onMove);
        map.off('mousemove', onMouseMove);
        map.off('mouseout', onMouseOut);
        hover(null);
        canvas.remove();
        map.removeLayer(outlines);
        map.removeLayer(lit);
        if (clickHandler === click) clickHandler = null;
      },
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
  const activeFogs = (fogs, world) => { const off = offIds(world); return fogs.map((f) => liveFog(f, off)).filter(Boolean); };

  // The world map: draw the fog, and give the logged-in DM the button to switch views, and
  // hover-and-click on each area of a fog to turn just that area off or on (remembered in this browser only;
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
      if (onChange) onChange(dmView, fogs.map((f) => liveFog(f, off)).filter(Boolean));
    }
    function toggle(f, ring) {
      const next = new Set(off);
      if (next.has(f.id)) {
        // an old whole-fog entry: keep its other areas off, turn this one back on
        next.delete(f.id);
        f.areas.forEach((r) => { if (r !== ring) next.add(areaKey(f, r)); });
      } else {
        const key = areaKey(f, ring);
        next.has(key) ? next.delete(key) : next.add(key);
      }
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

  // A click on the world map (from renderMap.js): true if it toggled a fog area, so the click
  // isn't also a click on the place underneath or on empty map
  const click = (latlng) => (clickHandler ? clickHandler(latlng) : false);

  return { add, draw, click, activeFogs, offIds, fogs: () => drawn.slice(), blurPx, darker, textureTile, fadeIn, dashedBorder };
})();
