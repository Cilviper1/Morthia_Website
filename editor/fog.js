// Map editor: the Fog tab - areas of the world map the DM covers so players can't see
// them yet. Each fog area has a name (a label for the DM; players never see it), a colour,
// an opacity, an edge (cloud puffs, a soft blur or a dashed border) with its size, a fade
// (how far in from its border it takes to reach full strength), and one
// or more areas, drawn by clicking around the border or copied from a place's outline.
// "Publish fog" saves them through netlify/functions/fog.mjs to worlds/<World>/fog.json;
// the world map then covers them (world/fog.js), and leaves out the places underneath
// for players (regions.js). The preview is drawn the way players will see it, with the
// selected fog outlined in red, and only while this tab is open.
// While the tab is open, clicking a fog area on the map selects its fog for editing, and
// places can't be clicked (editor.css .fog-editing), so one under the fog doesn't open instead.
// While drawing, FogTool.active is true and clicks add points.
// Uses the editor's map, REGION, REGION_KEY, placesData and toast().
// (var, not const: if this ever failed to start, `typeof FogTool` checks elsewhere stay safe.)

var FogTool = (() => {
  const SAVE_URL = '/.netlify/functions/fog';
  const el = (id) => document.getElementById(id);
  const listBox = el('fogList');
  const status = el('fogStatus');
  const h = makeEl;

  let fogs = [];              // [{ id, name, color, opacity, edge, size, areas }]
  let published = '[]';
  let selected = null;        // id of the fog being edited
  let drawing = null;         // { id, points: [[lat, lng], ...] } while drawing an area
  let onTab = false;
  let highlight = null;       // { id, area } hovered in the list
  let fogDrawn = null;        // FogLayer.draw() of the preview
  let extra = [];             // outlines and the area being drawn

  const byId = (id) => fogs.find((f) => f.id === id);
  const newId = () => `fog-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const tidy = (f) => ({
    id: String(f.id), name: String(f.name || ''), color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : FOG_DEFAULTS.color,
    opacity: fogOpacity(f), edge: ['cloud', 'soft', 'dashed'].includes(f.edge) ? f.edge : FOG_DEFAULTS.edge,
    size: Math.round(fogSize(f)), fade: fogFade(f), areas: Array.isArray(f.areas) ? f.areas.map((a) => a.slice()) : [],
  });
  const snapshotOf = (list) => JSON.stringify(list.map((f) => ({ ...tidy(f), name: f.name.trim() })));
  const snapshot = () => snapshotOf(fogs);
  const same = () => snapshot() === published;

  // How far a width in map units is on the ground, if the map has a scale
  function ground(units) {
    const sc = REGION.scale;
    if (!sc || !(sc.distance > 0) || !(sc.mapUnits > 0)) return `${units} map units`;
    const d = (units * sc.distance) / sc.mapUnits;
    return `about ${d >= 10 ? Math.round(d) : d.toFixed(1)} ${sc.unit === 'km' ? 'km' : 'miles'}`;
  }

  // ---------- Map ----------

  // Outlines and the points being drawn go above the fog (its pictures are at 450, world/fog.js)
  const TOP = 'fog-edit';
  const top = map.createPane(TOP);
  top.style.zIndex = 456;
  top.style.pointerEvents = 'none';

  function drawMap() {
    syncPoints();
    if (fogDrawn) { fogDrawn.remove(); fogDrawn = null; }
    extra.forEach((l) => map.removeLayer(l));
    extra = [];
    if (!onTab) return;
    const ready = fogs.filter((f) => f.areas.length);
    if (ready.length && typeof FogLayer !== 'undefined') fogDrawn = FogLayer.draw(map, ready, { dm: false });
    // the selected fog (and an area hovered in the list) outlined in red, as the DM sees it on the map
    for (const f of fogs) {
      f.areas.forEach((area, i) => {
        const lit = highlight && highlight.id === f.id && highlight.area === i;
        if (f.id !== selected && !lit) return;
        extra.push(L.polygon(area, {
          pane: TOP, interactive: false, fill: lit, fillColor: '#e03131', fillOpacity: 0.15,
          color: '#e03131', weight: lit ? 4 : 2, opacity: 0.95, dashArray: '8 6',
        }).addTo(map));
      });
    }
    if (drawing && drawing.points.length) {
      const pts = drawing.points;
      if (pts.length > 1) extra.push(L.polyline(pts.length > 2 ? [...pts, pts[0]] : pts, { color: '#e03131', weight: 3, dashArray: '4 4', pane: TOP, interactive: false }).addTo(map));
      pts.forEach((p, i) => extra.push(L.circleMarker(p, {
        pane: TOP, radius: i === 0 ? 6 : 4, color: '#1d2b30', weight: 2, fillColor: '#e03131', fillOpacity: 1, interactive: false,
      }).addTo(map)));
    }
  }

  // Handles on the selected fog's points (points.js). The clouds follow once a point is let go
  function syncPoints() {
    if (typeof PointEditor === 'undefined') return;
    const f = onTab && !drawing && byId(selected);
    if (!f || !f.areas.length) { PointEditor.stop('fog'); return; }
    PointEditor.edit({
      owner: 'fog', id: f.id, rings: f.areas, color: '#e03131',
      others: () => fogs.filter((x) => x !== f).flatMap((x) => x.areas),
      onChange: (rings) => { f.areas = rings; hoverArea(null); render(); },
    });
  }

  function setDrawing(on, id) {
    drawing = on ? { id, points: [] } : null;
    hoverArea(null);
    map.getContainer().classList.toggle('measuring', on);
    if (map.doubleClickZoom) on ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
    render();
  }

  function finishArea() {
    if (!drawing) return;
    if (drawing.points.length < 3) { toast('An area needs at least 3 points', 'error'); return; }
    const f = byId(drawing.id);
    f.areas.push(drawing.points.slice());
    setDrawing(false);
    toast(`Area added to ${f.name || 'the fog'}`, 'success');
  }

  // ---------- Picking a fog on the map ----------

  let hoverLayer = null, hovered = null;   // the area under the pointer, outlined in gold
  // The fogs' areas under a point, topmost first: [{ f, area }]
  function areasAt(latlng) {
    const pt = [latlng.lat, latlng.lng];
    return fogs.flatMap((f) => f.areas.map((area) => ({ f, area }))).filter((x) => inRing(pt, x.area)).reverse();
  }
  function hoverArea(area) {
    if (area === hovered) return;
    hovered = area;
    if (hoverLayer) { map.removeLayer(hoverLayer); hoverLayer = null; }
    map.getContainer().classList.toggle('fog-pickable', !!area);
    if (area) hoverLayer = L.polygon(area, { pane: TOP, interactive: false, color: '#ffd166', weight: 3, opacity: 1, fillColor: '#ffd166', fillOpacity: 0.1 }).addTo(map);
  }
  // Select the fog clicked. Where fogs overlap: the topmost, then with each click the next one under it
  function pickAt(latlng) {
    const here = [...new Set(areasAt(latlng).map((x) => x.f))];
    if (!here.length) return;
    const f = here[(here.findIndex((x) => x.id === selected) + 1) % here.length];
    if (f.id !== selected) { selected = f.id; render(); }
    listBox.querySelector(`[data-id="${f.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  map.on('mousemove', (e) => {
    if (!onTab || drawing || (typeof PointEditor !== 'undefined' && PointEditor.dragging)) return;
    const over = areasAt(e.latlng)[0];
    hoverArea(over ? over.area : null);
  });
  map.on('mouseout', () => hoverArea(null));

  map.on('click', (e) => {
    if (onTab && !drawing) pickAt(e.latlng);
    if (!drawing) return;
    drawing.points.push([Math.round(e.latlng.lat * 100) / 100, Math.round(e.latlng.lng * 100) / 100]);
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (!drawing) return;
    if (e.key === 'Escape') setDrawing(false);
    else if (e.key === 'Enter' && !e.target.closest('input, textarea, select')) { e.preventDefault(); finishArea(); }
    else if (e.key === 'Backspace' && !e.target.closest('input, textarea, select')) { e.preventDefault(); drawing.points.pop(); render(); }
  });

  // ---------- The list ----------

  // Places with a shape, to copy an outline from: regions first
  function placeOptions(select) {
    select.replaceChildren(new Option('Copy an outline…', ''));
    const rank = (p) => (p.type === 'Region' ? 0 : 1);
    Object.entries(placesData)
      .filter(([, p]) => Array.isArray(p.coords) && p.coords.length > 2)
      .sort(([ka, a], [kb, b]) => rank(a) - rank(b) || (a.place || ka).localeCompare(b.place || kb))
      .forEach(([k, p]) => select.append(new Option(`${p.place || k}${p.type ? ` (${p.type})` : ''}`, k)));
  }

  // How many places this fog hides from players (their middle under it)
  const placesUnder = (f) => foggedPlaceKeys(placesData || {}, [f]).size;

  function slider(label, min, max, step, value, show, onInput) {
    const row = h('label', 'faction-blur fog-slider');
    row.append(h('span', null, label));
    const range = h('input');
    range.type = 'range';
    range.min = String(min);
    range.max = String(max);
    range.step = String(step);
    range.value = String(value);
    const readout = h('span', 'faction-blur-value', show(value));
    range.addEventListener('input', () => {
      const v = Number(range.value);
      readout.textContent = show(v);
      onInput(v);
      drawMap();
      showStatus();
    });
    row.append(range, readout);
    return row;
  }

  function card(f) {
    const on = f.id === selected;
    const box = h('div', `faction-card fog-card${on ? ' selected' : ''}`);
    box.dataset.id = f.id;
    const head = h('div', 'faction-head');
    const colour = h('input');
    colour.type = 'color';
    colour.value = f.color;
    colour.title = 'Colour';
    colour.addEventListener('input', () => { f.color = colour.value; drawMap(); showStatus(); });
    const name = h('input', 'faction-name');
    name.type = 'text';
    name.maxLength = 60;
    name.placeholder = 'Name (only you see it)';
    name.value = f.name;
    name.id = `fogname-${f.id}`;
    name.setAttribute('aria-label', 'Fog name');
    name.addEventListener('input', () => { f.name = name.value; showStatus(); });
    name.addEventListener('focus', () => { if (selected !== f.id) { selected = f.id; render(); el(`fogname-${f.id}`)?.focus(); } });
    const del = h('button', 'btn btn-secondary btn-small faction-delete', '✕');
    del.type = 'button';
    del.title = 'Delete this fog';
    del.addEventListener('click', () => {
      if (!confirm(`Delete ${f.name || 'this fog'} and its areas? (Players see what's under it once you publish.)`)) return;
      if (drawing && drawing.id === f.id) setDrawing(false);
      fogs = fogs.filter((x) => x !== f);
      hoverArea(null);
      if (selected === f.id) selected = null;
      render();
    });
    head.append(colour, name, del);
    head.addEventListener('click', (e) => { if (e.target === head && selected !== f.id) { selected = f.id; render(); } });
    box.append(head);

    const under = placesUnder(f);
    const edges = { cloud: 'cloud edge', soft: 'soft edge', dashed: 'dashed edge' };
    const summary = h('div', 'faction-summary',
      `${f.areas.length} area${f.areas.length === 1 ? '' : 's'} · ${Math.round(f.opacity * 100)}% · ${edges[f.edge]}${fogFade(f) ? ' · fades in' : ''}${under ? ` · hides ${under} place${under === 1 ? '' : 's'}` : ''}`);
    if (!on) {
      summary.addEventListener('click', () => { selected = f.id; render(); });
      box.append(summary);
      return box;
    }

    const chips = h('div', 'faction-areas');
    if (!f.areas.length) chips.append(h('span', 'faction-none', 'No areas yet: draw one or copy a place\'s outline.'));
    f.areas.forEach((area, i) => {
      const chip = h('span', 'faction-chip', `Area ${i + 1}`);
      const x = h('button', null, '×');
      x.type = 'button';
      x.title = `Remove area ${i + 1}`;
      x.addEventListener('click', () => { f.areas.splice(i, 1); highlight = null; render(); });
      chip.append(x);
      chip.addEventListener('mouseenter', () => { highlight = { id: f.id, area: i }; drawMap(); });
      chip.addEventListener('mouseleave', () => { highlight = null; drawMap(); });
      chips.append(chip);
    });
    box.append(chips);

    const actions = h('div', 'faction-actions');
    if (drawing && drawing.id === f.id) {
      const n = drawing.points.length;
      const fin = h('button', 'btn btn-primary btn-small', `✓ Finish area (${n} point${n === 1 ? '' : 's'})`);
      fin.type = 'button';
      fin.disabled = n < 3;
      fin.addEventListener('click', finishArea);
      const undo = h('button', 'btn btn-secondary btn-small', '↶ Undo point');
      undo.type = 'button';
      undo.disabled = !n;
      undo.addEventListener('click', () => { drawing.points.pop(); render(); });
      const cancel = h('button', 'btn btn-secondary btn-small', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', () => setDrawing(false));
      actions.append(fin, undo, cancel);
      box.append(actions, h('p', 'faction-hint', 'Click around the border on the map. Enter finishes, Backspace undoes a point, Esc cancels.'));
    } else {
      const draw = h('button', 'btn btn-secondary btn-small');
      iconLabel(draw, 'pencil', 'Draw an area');
      draw.type = 'button';
      draw.addEventListener('click', () => setDrawing(true, f.id));
      const copy = h('select', 'faction-copy');
      placeOptions(copy);
      copy.addEventListener('change', () => {
        const p = placesData[copy.value];
        if (!p) return;
        f.areas.push(p.coords.map((pt) => [pt[0], pt[1]]));
        toast(`Copied ${p.place || copy.value}'s outline`, 'success');
        render();
      });
      actions.append(draw, copy);
      box.append(actions);
      if (f.areas.length && typeof PointEditor !== 'undefined') {   // its points have handles (points.js)
        const points = h('div', 'faction-actions point-actions');
        points.append(...PointEditor.buttons(() => { selected = null; render(); }));
        box.append(points);
      }
    }

    box.append(slider('Opacity', 10, 100, 5, Math.round(f.opacity * 100), (v) => `${v}%`, (v) => { f.opacity = v / 100; }));

    const edgeRow = h('label', 'faction-edge');
    edgeRow.append(h('span', null, 'Edge'));
    const edge = h('select');
    edge.append(new Option('Cloud border', 'cloud'), new Option('Soft blur', 'soft'), new Option('Dashed border', 'dashed'));
    edge.value = f.edge;
    edge.addEventListener('change', () => { f.edge = edge.value; render(); });
    edgeRow.append(edge);
    box.append(edgeRow);
    if (f.edge !== 'dashed') {
      box.append(slider(f.edge === 'cloud' ? 'Cloud size' : 'Blur width', 10, 600, 10, Math.min(600, Math.max(10, f.size)), ground, (v) => { f.size = v; }));
    }
    // see-through at the border, full strength this far inside (0: off)
    box.append(slider('Fade in', 0, 600, 10, Math.min(600, fogFade(f)), (v) => (v ? ground(v) : 'off'), (v) => { f.fade = v; }));
    if (under) box.append(h('p', 'faction-hint', `Players can't open, search or find the ${under === 1 ? 'place' : `${under} places`} under it.`));
    return box;
  }

  function showStatus() {
    status.replaceChildren();
    const n = fogs.length;
    status.append(n ? `${n} fog area${n === 1 ? '' : 's'} on ${REGION.name}'s map.` : `No fog on ${REGION.name}'s map yet.`);
    if (!same()) status.append(h('strong', 'party-unpublished', ' Not published yet.'));
    el('fogPublishBtn').disabled = same();
  }

  function render() {
    listBox.replaceChildren(...fogs.map(card));
    showStatus();
    drawMap();
  }

  el('fogAddBtn').addEventListener('click', () => {
    const f = tidy({ id: newId(), name: '', ...FOG_DEFAULTS, areas: [] });
    fogs.push(f);
    selected = f.id;
    if (drawing) setDrawing(false);
    render();
    el(`fogname-${f.id}`)?.focus();
  });

  // Show the fog only while this tab is open (it can also close when a place opens for editing)
  const panel = el('tab-fog');
  new MutationObserver(() => {
    const now = panel.classList.contains('active');
    if (now === onTab) return;
    onTab = now;
    map.getContainer().classList.toggle('fog-editing', onTab);   // places take no clicks meanwhile
    hoverArea(null);
    if (!onTab) {   // nothing stays selected
      selected = null;
      if (drawing) setDrawing(false);
    }
    render();   // the "hides N places" counts follow any place edits
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });

  // ---------- Publish ----------

  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  document.body.append(dialog);

  el('fogPublishBtn').addEventListener('click', () => {
    if (drawing) setDrawing(false);
    const unnamed = fogs.find((f) => !f.name.trim());
    if (unnamed) { selected = unnamed.id; render(); toast('Give every fog area a name first', 'error'); el(`fogname-${unnamed.id}`)?.focus(); return; }
    const empty = fogs.find((f) => !f.areas.length);
    if (empty) { selected = empty.id; render(); toast(`${empty.name.trim()} has no areas yet: draw one or delete it`, 'error'); return; }
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const { form, submit } = DMAuth.actionForm({
      label: 'Publish',
      action: () => DMAuth.post(SAVE_URL, { world: REGION_KEY, fogs: JSON.parse(snapshot()) }),
      onDone: (out) => {
        fogs.forEach((f) => { f.name = f.name.trim(); });
        published = snapshot();
        dialog.close();
        render();
        toast(out.unchanged ? 'The map already shows this' : 'Fog published', 'success');
      },
    });
    const n = fogs.length;
    const hidden = foggedPlaceKeys(placesData || {}, fogs).size;
    dialog.append(close, h('h2', 'dialog-title', `Publish fog on ${REGION.name}'s map`),
      h('p', 'dialog-text', `${n ? `${n} fog area${n === 1 ? '' : 's'}` : 'No fog'}${hidden ? `, hiding ${hidden} place${hidden === 1 ? '' : 's'} from players` : ''}. The map updates in a minute or two. Fog only hides things on screen: keep anything truly secret in a hidden place.`), form);
    dialog.showModal();
    setTimeout(() => submit.focus(), 0);
  });

  // ---------- Load ----------

  loadFog(REGION).then((list) => {
    const known = new Set(list.map((f) => f.id));
    const site = list.map(tidy);
    published = snapshotOf(site);
    fogs = [...site, ...fogs.filter((f) => !known.has(f.id))];   // anything added while loading stays
    render();
  });

  render();
  return {
    get active() { return !!drawing; },
    unpublished: () => !same(),
  };
})();
