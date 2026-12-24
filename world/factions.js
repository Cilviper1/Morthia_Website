// Factions and kingdoms on a world map: coloured areas of influence that visitors turn
// on and off, from worlds/<World>/factions.json (set in the editor's Factions tab).
// A ⛨ button at the bottom of the left-hand buttons opens a list with a checkbox and colour
// for each one; it doubles as the legend. Which ones are on is remembered per world in
// this browser. Nothing shows until a visitor turns one on.
// Each faction's edge is a dashed border, or a soft blur ("edge": "soft", set per faction in
// the editor) whose width ("blur") is in map units, so it covers the same ground at any zoom.
// A soft faction is drawn once into a picture (regions.js softFactionPicture) that moves and stretches with
// the map (regions.js pictureLayer): blurring it live made the browser redo the blur on every
// frame of a pan or zoom.
// Used by renderMap.js: FactionLayer.add(map, region, worldKey).
// FactionLayer.shown() lists the factions currently on the map (for saving the view as an image).

const FactionLayer = (() => {
  let visible = [];
  const DEFAULT_BLUR = 60;   // map units, when a soft faction doesn't say

  // The blur width of a soft-edged faction, in map units
  const blurWidth = (f) => Math.min(2000, Math.max(5, Number(f.blur) || DEFAULT_BLUR));
  // CSS/canvas blur radius in pixels for a width in map units, given pixels per map unit.
  // The fade spans about three radii; capped so very close zooms stay quick to draw.
  const blurRadius = (units, pxPerUnit) => Math.min(150, Math.max(0.5, (units / 3) * pxPerUnit));
  const SOFT_OPACITY = 0.3;   // how strongly a soft faction's picture shows (regions.js softFactionPicture)

  // Leaflet only draws shapes for the area in view plus a margin, so zooming out used to
  // leave the newly revealed edges empty until the zoom finished. A margin of 1.5 views on
  // every side covers zooming out two levels at once. One renderer per layer (pane).
  const PADDING = 1.5;
  const renderers = {};
  const rendererFor = (pane) => (renderers[pane] = renderers[pane] || (L.svg ? L.svg({ pane, padding: PADDING }) : undefined));

  // How a dashed faction's areas are drawn (soft ones are pictures)
  const dashedStyle = (f) => ({ pane: 'factions', color: f.color, weight: 2, opacity: 0.9, dashArray: '6 5', fillColor: f.color, fillOpacity: 0.25 });

  async function add(map, region, world) {
    let data = null;
    try {
      const res = await fetch(region.factions, { cache: 'no-cache' });
      if (res.ok) data = await res.json();
    } catch { /* no factions file */ }
    const list = (data && Array.isArray(data.factions) ? data.factions : [])
      .filter((f) => f && f.id && Array.isArray(f.areas) && f.areas.length);
    if (!list.length) return;

    // Layers just above the map picture (Leaflet's overlay pane, z-index 400) and below the
    // party marker (600). They take no clicks, so the places underneath stay clickable.
    for (const name of ['factions-soft', 'factions']) {
      if (!map.createPane || map.getPane(name)) continue;
      const pane = map.createPane(name);
      pane.style.zIndex = 410;
      pane.style.pointerEvents = 'none';
    }
    const softPictures = pictureLayer(map, { pane: 'factions-soft' });
    const storeKey = `factions-shown:${world}`;
    let shown;
    try { shown = new Set(JSON.parse(localStorage.getItem(storeKey) || '[]')); } catch { shown = new Set(); }
    for (const id of [...shown]) if (!list.some((f) => f.id === id)) shown.delete(id);

    const layers = {};   // dashed factions' shapes
    for (const f of list) {
      if (f.edge === 'soft') continue;
      const style = dashedStyle(f);
      layers[f.id] = L.polygon(f.areas.map((area) => [area]), { ...style, renderer: rendererFor(style.pane), interactive: false });   // one polygon per area
    }

    // ---------- Button and list ----------
    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control faction-control';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only faction-btn';
    button.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('div');
    panel.className = 'faction-panel';
    panel.hidden = true;
    panel.id = 'factionPanel';
    button.setAttribute('aria-controls', panel.id);
    const title = document.createElement('div');
    title.className = 'faction-panel-title';
    title.textContent = 'Factions & kingdoms';
    // how many are on the map, beside the heading (the button keeps one width, so the list never moves)
    const count = document.createElement('span');
    count.className = 'faction-count';
    title.append(count);
    // icon only: the ⛨ the welcome page uses for factions; its label flows out on hover
    button.textContent = '⛨';
    button.setAttribute('aria-label', 'Factions and kingdoms');
    const rows = document.createElement('div');
    rows.className = 'faction-rows';
    const checks = {};
    for (const f of list) {
      const row = document.createElement('label');
      row.className = 'faction-row';
      const tick = document.createElement('input');
      tick.type = 'checkbox';
      tick.checked = shown.has(f.id);
      tick.addEventListener('change', () => { tick.checked ? shown.add(f.id) : shown.delete(f.id); apply(); });
      checks[f.id] = tick;
      const swatch = document.createElement('span');
      swatch.className = `faction-swatch${f.edge === 'soft' ? ' soft' : ''}`;
      swatch.style.background = f.color;
      swatch.style.borderColor = f.color;
      const name = document.createElement('span');
      name.textContent = f.name;
      row.append(tick, swatch, name);
      rows.append(row);
    }
    const buttons = document.createElement('div');
    buttons.className = 'measure-buttons';
    const mk = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary btn-small';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };
    buttons.append(
      mk('Show all', () => { list.forEach((f) => shown.add(f.id)); apply(); }),
      mk('Hide all', () => { shown.clear(); apply(); }),
    );
    // ✕ in the top-right corner, like the place details panel's
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'faction-close';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close');
    close.title = 'Close';
    close.addEventListener('click', () => open(false));
    panel.append(close, title, rows, buttons);
    box.append(button, panel);
    hoverLabel(button, 'Factions & kingdoms', 'right', box);   // the open list covers it
    // clicks inside shouldn't reach the map
    ['click', 'dblclick', 'mousedown', 'wheel', 'pointerdown', 'touchstart'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));

    function open(on) {
      panel.hidden = !on;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-expanded', String(on));
      fit();
    }
    // The list is as tall as its rows. It starts level with the button, moves up if it would come
    // within 50px of the bottom of the window, and scrolls only when there's no room left above
    function fit() {
      if (panel.hidden || panel.dataset.sized) return;   // resized by hand (resizable.js)
      panel.style.top = panel.style.maxHeight = '';
      const area = map.getContainer().getBoundingClientRect();
      const highest = Math.max(area.top, 0) + 10;
      const lowest = Math.min(area.bottom, window.innerHeight) - 50;
      const start = panel.getBoundingClientRect();
      const height = Math.min(start.height, lowest - highest);
      const up = Math.max(0, start.top + height - lowest);
      if (up) panel.style.top = `${panel.offsetTop - up}px`;
      if (height < start.height) panel.style.maxHeight = `${height}px`;
    }
    window.addEventListener('resize', fit);
    map.on('resize', fit);
    button.addEventListener('click', () => open(panel.hidden));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) open(false); });
    map.on('click', () => { if (!panel.hidden) open(false); });

    function apply() {
      for (const f of list) {
        const on = shown.has(f.id);
        checks[f.id].checked = on;
        const layer = layers[f.id];
        if (!layer) continue;   // a soft one: below
        const there = map.hasLayer ? map.hasLayer(layer) : !!layer._onMap;
        if (on && !there) layer.addTo(map);
        if (!on && there) map.removeLayer(layer);
      }
      visible = list.filter((f) => shown.has(f.id));
      softPictures.set(visible.filter((f) => f.edge === 'soft').map((f) => ({ id: f.id, look: softFactionLook(f, blurWidth(f)), opacity: SOFT_OPACITY, build: (s) => softFactionPicture(f, blurWidth(f), s) })));
      count.textContent = visible.length ? ` (${visible.length})` : '';
      button.classList.toggle('has-shown', visible.length > 0);
      try { localStorage.setItem(storeKey, JSON.stringify([...shown])); } catch { /* not remembered */ }
    }

    const Control = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => box });
    map.addControl(new Control());
    // Stay at the bottom of the left-hand buttons, even if one (the party's) arrives later
    const corner = box.parentNode;
    if (corner && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => { if (corner.lastElementChild !== box) corner.append(box); }).observe(corner, { childList: true });
    }
    apply();
  }

  return { add, shown: () => visible.slice(), blurWidth, blurRadius, DEFAULT_BLUR, SOFT_OPACITY };
})();
