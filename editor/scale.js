// Map editor: set the map's scale, so the world map can measure distances (world/measure.js).
// "📏 Map scale" in the toolbar: click two points a known distance apart on the map
// (for example across one hex), say how far that is, and it's saved with the region
// (regions.js "scale") through netlify/functions/manage-regions.mjs.
// While picking points, ScaleTool.active is true and clicking a place doesn't open it.
// Uses the editor's map, REGION, REGION_KEY and toast().

const ScaleTool = (() => {
  const SAVE_URL = '/.netlify/functions/manage-regions';
  const btn = document.getElementById('scaleBtn');
  let active = false;
  let points = [];
  let marks = [];

  const fmt = (n) => (n >= 100 ? Math.round(n).toLocaleString() : n.toFixed(1));

  function label() {
    const sc = REGION.scale;
    if (sc) {
      iconLabel(btn, 'ruler', 'Map scale');
      btn.title = `Scale: ${sc.distance} ${sc.unit} = ${fmt(sc.mapUnits)} map units. Click to set it again.`;
      btn.classList.remove('needs-attention');
    } else {
      iconLabel(btn, 'ruler', 'Set map scale');
      btn.title = 'This map has no scale yet: set it so players can measure distances';
      btn.classList.add('needs-attention');
    }
  }

  function clearMarks() {
    marks.forEach((m) => map.removeLayer(m));
    marks = [];
  }

  function stop() {
    active = false;
    points = [];
    clearMarks();
    btn.classList.remove('is-active');
    map.getContainer().classList.remove('measuring');
    if (map.doubleClickZoom) map.doubleClickZoom.enable();
  }

  function start() {
    if (active) { stop(); toast('Map scale cancelled'); return; }
    active = true;
    points = [];
    btn.classList.add('is-active');
    map.getContainer().classList.add('measuring');
    if (map.doubleClickZoom) map.doubleClickZoom.disable();
    toast('Click two points a known distance apart, e.g. across one hex (Esc to cancel)');
  }

  map.on('click', (e) => {
    if (!active) return;
    points.push(e.latlng);
    marks.push(L.circleMarker(e.latlng, { radius: 5, color: '#1d2b30', weight: 2, fillColor: '#ffd166', fillOpacity: 1, interactive: false }).addTo(map));
    if (points.length === 2) {
      marks.push(L.polyline(points, { color: '#ffd166', weight: 3, dashArray: '8 6', interactive: false }).addTo(map));
      const units = Math.hypot(points[1].lat - points[0].lat, points[1].lng - points[0].lng);
      if (units < 1) { toast('Those points are too close together. Try again.', 'error'); stop(); return; }
      ask(units);
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active && !dialog.open) { stop(); toast('Map scale cancelled'); } });
  btn.addEventListener('click', start);

  // ---------- Dialog ----------

  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  dialog.id = 'scaleDialog';
  document.body.append(dialog);
  dialog.addEventListener('close', stop);

  const h = makeEl;

  function ask(units) {
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());

    const row = h('div', 'scale-row');
    const distLab = h('label', 'field');
    distLab.append(h('span', null, 'Distance between the points'));
    const dist = h('input');
    dist.type = 'number';
    dist.min = '0';
    dist.step = 'any';
    dist.required = true;
    dist.placeholder = 'e.g. 100';
    distLab.append(dist);
    const unitLab = h('label', 'field');
    unitLab.append(h('span', null, 'Unit'));
    const unit = h('select');
    for (const u of ['miles', 'km']) unit.append(Object.assign(h('option', null, u), { value: u }));
    unit.value = (REGION.scale && REGION.scale.unit) || 'miles';
    unitLab.append(unit);
    row.append(distLab, unitLab);

    let scale = null;
    const { form } = DMAuth.actionForm({
      label: 'Save scale',
      busyLabel: 'Saving…',
      fields: [row],
      onCancel: () => dialog.close(),
      check: () => {
        const distance = Number(dist.value);
        if (!(distance > 0)) return 'Enter a distance above 0.';
        scale = { distance, unit: unit.value, mapUnits: Math.round(units * 1000) / 1000 };
        return null;
      },
      action: () => DMAuth.post(SAVE_URL, { action: 'scale', name: REGION_KEY, scale }),
      onDone: () => {
        REGION.scale = scale;
        label();
        dialog.close();
        toast(`Scale saved: ${scale.distance} ${scale.unit}. The Measure button will be on the map in a minute or two.`, 'success');
      },
    });

    const now = REGION.scale
      ? ` Now: ${REGION.scale.distance} ${REGION.scale.unit} = ${fmt(REGION.scale.mapUnits)} map units.`
      : '';
    dialog.append(close, h('h2', 'dialog-title', `${REGION.name}'s map scale`),
      h('p', 'dialog-text', `Those points are ${fmt(units)} map units apart. How far apart are they in the world?${now} ` +
        'Players then see a Measure button on the map. The change goes live straight away.'), form);
    dialog.showModal();
    setTimeout(() => dist.focus(), 0);
  }

  label();
  // A gentle reminder when the map has no scale yet
  if (!REGION.scale) setTimeout(() => toast(`${REGION.name} has no map scale yet. Use "Set map scale" so players can measure distances.`), 3500);

  return { get active() { return active; } };
})();
