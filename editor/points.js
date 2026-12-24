// Map editor: moving the points of a shape - a place's outline and holes (editor.js), a
// faction's areas (factions.js) or a fog's (fog.js). The selected shape gets a handle on
// each point:
//   - drag a point to move it. It snaps to a nearby point of another shape (hold Alt not to)
//   - drag the fainter handle between two points to add one there (hidden where it's crowded)
//   - delete a point (a shape keeps at least 3): press Del with the pointer on it, right-click
//     it, or click it to select it and use Del or the "Delete point" button
//   - Ctrl+Z (Cmd+Z) undoes the last of these changes
// The tool that owns the shape keeps the result; nothing is published from here.
//
//   PointEditor.edit({ owner, id, rings, color, outline, others, onChange, onDrag })
//     shows the handles, or keeps them (and the undo steps) if this shape is already shown.
//     others(): more rings to snap to (places are always included);
//     onChange(rings): after each change; onDrag(rings): while dragging, if the tool redraws
//     the shape itself. Otherwise a line follows the drag (always shown with outline: true).
//   PointEditor.stop(owner)   hides them, if they're that tool's
//   PointEditor.buttons(done)  the "Delete point" (while one is selected) and "Finished
//     editing" buttons, for the tool's panel; done() ends the editing
// (var, not const: if this ever failed to start, `typeof PointEditor` checks stay safe.)

var PointEditor = (() => {
  const SNAP_PX = 10;        // how close, on screen, a dragged point snaps to another
  const MID_ROOM_PX = 44;    // a side shorter than this on screen has no handle in its middle
  const LINES = 'point-edit-lines', HANDLES = 'point-edit';
  const lines = map.createPane(LINES);
  lines.style.zIndex = 639;   // over the shapes and the party's markers, under tooltips
  lines.style.pointerEvents = 'none';
  map.createPane(HANDLES).style.zIndex = 640;

  let now = null;        // the shape being edited: what edit() was given, with its own copy of the rings
  let steps = [];        // earlier versions of its rings, for undo
  let handles = [];      // the markers; .point is { r, i } (ring, index), except on middle ones
  let picked = null;     // the point selected by clicking it: { r, i }
  let line = null;
  let dragging = false;

  const copy = (rings) => rings.map((r) => r.slice());
  // Some outlines repeat their first point at the end: drop it, or dragging one would leave the other
  const open = (ring) => {
    const [a, b] = [ring[0], ring[ring.length - 1]];
    return ring.length > 3 && a[0] === b[0] && a[1] === b[1] ? ring.slice(0, -1) : ring.slice();
  };
  const round = (ll) => [Math.round(ll.lat * 100) / 100, Math.round(ll.lng * 100) / 100];

  function edit(shape) {
    if (dragging) return;
    const rings = shape.rings.map(open);
    const kept = now && now.owner === shape.owner && now.id === shape.id && JSON.stringify(now.rings) === JSON.stringify(rings);
    if (!kept) { steps = []; picked = null; }
    now = { ...shape, rings };
    if (!kept) show(); else drawLine();
  }

  function stop(owner) {
    if (!now || now.owner !== owner) return;
    now = null;
    steps = [];
    picked = null;
    dragging = false;
    show();
  }

  // ---------- Handles ----------

  function drawLine() {
    if (line) { map.removeLayer(line); line = null; }
    if (!now || !(now.outline || (dragging && !now.onDrag))) return;
    line = L.featureGroup(now.rings.map((r) => L.polygon(r, { pane: LINES, interactive: false, fill: false, color: now.color, weight: 2, opacity: 0.95 }))).addTo(map);
  }

  function show() {
    handles.forEach((m) => map.removeLayer(m));
    handles = [];
    drawLine();
    showPicked();
    if (!now) return;
    const view = map.getBounds().pad(0.15);   // only the points in view: a shape can have hundreds
    now.rings.forEach((ring, r) => ring.forEach((pt, i) => {
      if (view.contains(pt)) handles.push(handle(pt, r, i, false));
      const next = ring[(i + 1) % ring.length];
      const mid = [(pt[0] + next[0]) / 2, (pt[1] + next[1]) / 2];
      if (view.contains(mid) && map.latLngToLayerPoint(pt).distanceTo(map.latLngToLayerPoint(next)) >= MID_ROOM_PX) handles.push(handle(mid, r, i + 1, true));
    }));
    showPicked();
  }

  // ---------- Selecting and deleting a point ----------

  const isPicked = (at) => !!(picked && at && picked.r === at.r && picked.i === at.i);
  function showPicked() {
    handles.forEach((m) => m.getElement()?.classList.toggle('is-picked', isPicked(m.point)));
    document.querySelectorAll('.point-delete').forEach((b) => { b.hidden = !picked; });
  }
  function pick(at) {
    picked = at;
    showPicked();
  }

  function removePoint({ r, i }) {
    if (!now || dragging) return;
    if (now.rings[r].length <= 3) { toast('A shape needs at least 3 points', 'error'); return; }
    document.activeElement?.blur?.();
    steps.push(copy(now.rings));
    now.rings[r].splice(i, 1);
    picked = null;
    changed();
  }

  function buttons(done) {
    const del = makeEl('button', 'btn btn-secondary btn-small point-delete', '✕ Delete point');
    del.type = 'button';
    del.hidden = !picked;
    del.addEventListener('click', () => { if (picked) removePoint(picked); });
    const fin = makeEl('button', 'btn btn-primary btn-small point-done', '✓ Finished editing');
    fin.type = 'button';
    fin.addEventListener('click', done);
    return [fin, del];
  }

  map.on('click', () => { if (picked) pick(null); });   // a click elsewhere on the map deselects it

  // The handle of point i of ring r; a middle one adds its point there once dragged
  function handle(pt, r, i, middle) {
    const m = L.marker(pt, {
      pane: HANDLES, draggable: true, keyboard: false, zIndexOffset: middle ? -100000 : 0,
      icon: L.divIcon({ className: `point-handle${middle ? ' is-middle' : ''}`, iconSize: null }),
    });
    if (!middle) m.point = { r, i };
    let targets = [];
    m.on('dragstart', () => {
      if (!now) return;
      if (!isPicked(m.point)) pick(null);
      dragging = true;
      document.activeElement?.blur?.();   // so Ctrl+Z is about the points, not a text box
      steps.push(copy(now.rings));
      if (middle) now.rings[r].splice(i, 0, pt);
      targets = snapTargets(r);
    });
    m.on('drag', (e) => {
      if (!now || !dragging) return;
      const near = e.originalEvent?.altKey ? null : nearest(targets, map.latLngToLayerPoint(m.getLatLng()));
      if (near) m.setLatLng(near);
      m.getElement()?.classList.toggle('is-snapped', !!near);
      now.rings[r][i] = near ? near.slice() : round(m.getLatLng());
      if (now.onDrag) now.onDrag(copy(now.rings)); else drawLine();
    });
    m.on('dragend', () => {
      if (!now || !dragging) return;
      dragging = false;
      swallowClick();
      changed();
    });
    if (!middle) {
      m.on('contextmenu', (e) => {
        L.DomEvent.preventDefault(e.originalEvent);
        removePoint(m.point);
      });
      m.on('click', () => pick(isPicked(m.point) ? null : m.point));
    }
    return m.addTo(map);
  }

  function changed() {
    show();
    now.onChange(copy(now.rings));
  }

  // Letting go of a handle isn't a click on what's under it
  function swallowClick() {
    const box = map.getContainer();
    const eat = (e) => e.stopPropagation();
    box.addEventListener('click', eat, true);
    setTimeout(() => box.removeEventListener('click', eat, true), 50);
  }

  // ---------- Snapping ----------

  // The points in view of every other shape: the places, the tool's own, and this shape's other rings
  function snapTargets(r) {
    const view = map.getBounds();
    const rings = now.rings.filter((_, i) => i !== r);
    for (const [key, p] of Object.entries(placesData)) {
      if (!Array.isArray(p.coords) || (now.owner === 'place' && key === now.id)) continue;
      rings.push(p.coords, ...(p.holes || []));
    }
    if (now.others) rings.push(...now.others());
    return rings.flat().filter((pt) => view.contains(pt)).map((pt) => ({ pt, at: map.latLngToLayerPoint(pt) }));
  }
  function nearest(targets, at) {
    let best = null, d = SNAP_PX;
    for (const t of targets) {
      const far = t.at.distanceTo(at);
      if (far <= d) { d = far; best = t.pt; }
    }
    return best;
  }

  // ---------- Keys: Del and Ctrl+Z ----------

  const inTextBox = (e) => !!e.target.closest?.('textarea, input:not([type=range]):not([type=checkbox]):not([type=color])');
  const blocked = () => !now || dragging || document.querySelector('dialog[open]')
    || map.getContainer().classList.contains('measuring');   // picking the map's scale: the handles are hidden

  // Del: the point under the pointer, or else the selected one. In a text box it's the text's,
  // unless the pointer has gone to a point since the last typing
  let typing = false;
  map.getContainer().addEventListener('mousemove', () => { typing = false; });
  document.addEventListener('keydown', (e) => {
    const inText = inTextBox(e);
    if (e.key !== 'Delete') { if (inText) typing = true; return; }
    if (blocked()) return;
    const under = !typing && handles.find((m) => m.point && m.getElement()?.matches(':hover'));
    const at = under ? under.point : inText ? null : picked;
    if (!at) return;
    e.preventDefault();
    removePoint(at);
  });


  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
    if (blocked() || !steps.length || inTextBox(e)) return;   // (a text box has its own undo)
    e.preventDefault();
    now.rings = steps.pop();
    picked = null;
    changed();
  });

  map.on('moveend zoomend', () => { if (!dragging) show(); });

  return {
    edit, stop, buttons,
    get dragging() { return dragging; },
    get canUndo() { return steps.length > 0; },
  };
})();
