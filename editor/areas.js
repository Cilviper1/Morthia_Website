// Map editor: what the Factions and Fog tabs share. Both keep a list of things made of one or
// more areas on the map: pick one, draw an area by clicking around its border or copy a
// place's outline, drag its points, name it, colour it, delete it.
//
//   const areas = areaEditor({
//     tab: 'fog', owner: 'fog',        the tab, and its name for the point handles (points.js)
//     nameId: 'fogname-',              ids of the name boxes, before the thing's own id
//     words: { the, name, placeholder, remove, confirm(name) }
//     items: () => fogs,  setItems(list),
//     points: (f) => ({ color, outline }),   how its point handles look
//     render, drawMap, showStatus,     the tab's own
//     onMove(),                        (optional) drawing starts or stops, or areas change
//     onTab(open),                     (optional) the tab opened or closed, before it's drawn
//   });
//   areas.selected   id of the one being edited (can be set)
//   areas.drawing    { id, points } while an area is being drawn, or null
//   areas.open       is the tab open?
//
// Uses the editor's map, placesData and toast(), EditorKit (shared.js) and ColourPicker.

function areaEditor({ tab, owner, nameId, words, items, setItems, points, render, drawMap, showStatus, onMove = () => {}, onTab = () => {} }) {
  const h = makeEl;
  let selected = null;
  let drawing = null;
  let highlight = null;   // { id, area } hovered in the list

  const byId = (id) => items().find((f) => f.id === id);
  const nameBox = (id) => document.getElementById(nameId + id);
  function select(id) {
    if (selected === id) return;
    selected = id;
    render();
  }

  // ---------- Drawing ----------

  function setDrawing(on, id) {
    drawing = on ? { id, points: [] } : null;
    onMove();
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
    toast(`Area added to ${f.name || words.the}`, 'success');
  }
  const undoPoint = () => { drawing.points.pop(); render(); };

  map.on('click', (e) => {
    if (!drawing) return;
    drawing.points.push(EditorKit.roundPoint(e.latlng));
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (!drawing) return;
    if (e.key === 'Escape') { setDrawing(false); return; }
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'Enter') { e.preventDefault(); finishArea(); }
    else if (e.key === 'Backspace') { e.preventDefault(); undoPoint(); }
  });

  // Handles on the selected one's points (points.js)
  function syncPoints() {
    if (typeof PointEditor === 'undefined') return;
    const f = isOpen() && !drawing && byId(selected);
    if (!f || !f.areas.length) { PointEditor.stop(owner); return; }
    PointEditor.edit({
      owner, id: f.id, rings: f.areas, ...points(f),
      others: () => items().filter((x) => x !== f).flatMap((x) => x.areas),
      onChange: (rings) => { f.areas = rings; onMove(); render(); },
    });
  }

  // The points placed so far, as map layers
  function drawingLayers(color, pane = {}) {
    if (!drawing || !drawing.points.length) return [];
    const pts = drawing.points, layers = [];
    if (pts.length > 1) layers.push(L.polyline(pts.length > 2 ? [...pts, pts[0]] : pts, { color, weight: 3, dashArray: '4 4', ...pane, interactive: false }).addTo(map));
    pts.forEach((p, i) => layers.push(L.circleMarker(p, {
      ...pane, radius: i === 0 ? 6 : 4, color: '#162d35', weight: 2, fillColor: color, fillOpacity: 1, interactive: false,
    }).addTo(map)));
    return layers;
  }

  // ---------- A card in the list ----------

  // Its colour, name and delete button. before: anything to go in front
  function head(f, ...before) {
    const row = h('div', 'faction-head');
    const colour = ColourPicker.swatch('', 'Colour', { get: () => f.color, onInput: (v) => { f.color = v; drawMap(); showStatus(); } });
    const name = EditorKit.textInput(f.name, 60, words.placeholder, (v) => { f.name = v; showStatus(); });
    name.className = 'faction-name';
    name.id = nameId + f.id;
    name.setAttribute('aria-label', words.name);
    name.addEventListener('focus', () => { if (selected !== f.id) { select(f.id); nameBox(f.id)?.focus(); } });
    const del = EditorKit.smallButton('✕', 'btn-secondary faction-delete', () => {
      if (!confirm(words.confirm(f.name))) return;
      if (drawing && drawing.id === f.id) setDrawing(false);
      setItems(items().filter((x) => x !== f));
      onMove();
      if (selected === f.id) selected = null;
      render();
    });
    del.title = words.remove;
    row.append(...before, colour, name, del);
    row.addEventListener('click', (e) => { if (e.target === row) select(f.id); });
    return row;
  }

  // Under the name: what it's like in a few words. On a card that isn't open, a click opens it
  function summary(f, text) {
    const line = h('div', 'faction-summary', text);
    line.addEventListener('click', () => select(f.id));
    return line;
  }

  // Places with a shape, to copy an outline from: regions (kingdoms) first
  function outlineSelect(f) {
    const copy = h('select', 'faction-copy');
    copy.append(new Option('Copy an outline…', ''));
    const rank = (p) => (p.type === 'Region' ? 0 : 1);
    Object.entries(placesData)
      .filter(([, p]) => Array.isArray(p.coords) && p.coords.length > 2)
      .sort(([ka, a], [kb, b]) => rank(a) - rank(b) || (a.place || ka).localeCompare(b.place || kb))
      .forEach(([k, p]) => copy.append(new Option(`${p.place || k}${p.type ? ` (${p.type})` : ''}`, k)));
    copy.addEventListener('change', () => {
      const p = placesData[copy.value];
      if (!p) return;
      f.areas.push(p.coords.map((pt) => [pt[0], pt[1]]));
      toast(`Copied ${p.place || copy.value}'s outline`, 'success');
      render();
    });
    return copy;
  }

  // The open card's areas, and the buttons to draw, copy and change them
  function controls(f) {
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

    const actions = h('div', 'faction-actions');
    if (drawing && drawing.id === f.id) {
      const n = drawing.points.length;
      const fin = EditorKit.smallButton(`✓ Finish area (${n} point${n === 1 ? '' : 's'})`, 'btn-primary', finishArea);
      fin.disabled = n < 3;
      const undo = EditorKit.smallButton('↶ Undo point', null, undoPoint);
      undo.disabled = !n;
      actions.append(fin, undo, EditorKit.smallButton('Cancel', null, () => setDrawing(false)));
      return [chips, actions, h('p', 'faction-hint', 'Click around the border on the map. Enter finishes, Backspace undoes a point, Esc cancels.')];
    }
    actions.append(EditorKit.smallButton('Draw an area', null, () => setDrawing(true, f.id), 'pencil'), outlineSelect(f));
    if (!f.areas.length || typeof PointEditor === 'undefined') return [chips, actions];
    const handles = h('div', 'faction-actions point-actions');   // its points have handles (points.js)
    handles.append(...PointEditor.buttons(() => select(null)));
    return [chips, actions, handles];
  }

  // options: [[label, value], ...]
  function edgeSelect(options, value, onPick) {
    const row = h('label', 'faction-edge');
    const edge = h('select');
    options.forEach((o) => edge.append(new Option(...o)));
    edge.value = value;
    edge.addEventListener('change', () => { onPick(edge.value); render(); });
    row.append(h('span', null, 'Edge'), edge);
    return row;
  }

  // show(value): what to write beside it
  function slider(cls, label, [min, max, step], value, show, onInput) {
    const row = h('label', cls);
    const range = h('input');
    Object.assign(range, { type: 'range', min: String(min), max: String(max), step: String(step) });
    range.value = String(value);
    const readout = h('span', 'faction-blur-value', show(value));
    range.addEventListener('input', () => {
      const v = Number(range.value);
      readout.textContent = show(v);
      onInput(v);
      drawMap();
      showStatus();
    });
    row.append(h('span', null, label), range, readout);
    return row;
  }

  // ---------- The tab ----------

  // Things only show on the map while the tab is open; closing it leaves nothing selected
  const isOpen = EditorKit.onTab(tab, (open) => {
    onTab(open);
    if (!open) {
      selected = null;
      if (drawing) setDrawing(false);
    }
    render();
  });

  function add(f) {
    items().push(f);
    selected = f.id;
    if (drawing) setDrawing(false);
    render();
    nameBox(f.id)?.focus();
  }

  // Publishing needs a name for each: false, and shows the first without one, if any is missing
  function allNamed(message) {
    if (drawing) setDrawing(false);
    const unnamed = items().find((f) => !f.name.trim());
    if (!unnamed) return true;
    selected = unnamed.id;
    render();
    toast(message, 'error');
    nameBox(unnamed.id)?.focus();
    return false;
  }

  return {
    get selected() { return selected; },
    set selected(id) { selected = id; },
    get drawing() { return drawing; },
    get open() { return isOpen(); },
    isLit: (f, i) => !!highlight && highlight.id === f.id && highlight.area === i,
    byId, syncPoints, drawingLayers, head, summary, controls, edgeSelect, slider, add, allNamed,
  };
}
