// Map editor: the Factions tab - factions and kingdoms, each with a colour and one or
// more areas of influence. Draw an area by clicking around its border, or copy a
// place's outline. "Publish factions" saves them through netlify/functions/factions.mjs;
// players can then turn each one on and off on the world map (world/factions.js).
// Each faction's edge is a dashed border or a soft blur ("Edge") with its own "Blur width"
// (map units, shown in miles or km when the map has a scale), saved with it.
// A faction marked hidden stays secret (Documents/<World>/hidden-factions.json) and
// needs the private data unlocked (dm-notes.js calls FactionTool.unlockHidden).
// While drawing, FactionTool.active is true and clicking a place doesn't open it.
// The areas only show on the map while this tab is open.
// Uses the editor's map, REGION, REGION_KEY, placesData and toast().
// (var, not const: if this ever failed to start, `typeof FactionTool` checks elsewhere stay safe.)

var FactionTool = (() => {
  const SAVE_URL = '/.netlify/functions/factions';
  const COLOURS = ['#c0392b', '#2e86de', '#27ae60', '#8e44ad', '#e67e22', '#16a085', '#d4ac0d', '#e84393', '#7f8c8d', '#6d4c41'];
  const el = (id) => document.getElementById(id);
  const listBox = el('factionList');
  const status = el('factionStatus');

  let factions = [];          // [{ id, name, color, hidden, areas }]
  let published = '[]';
  let unlocked = false;       // hidden factions loaded (private data unlocked)
  let selected = null;        // id of the faction being edited
  let drawing = null;         // { id, points: [[lat, lng], ...] } while drawing an area
  let onTab = false;
  let highlight = null;       // { id, area } hovered in the list

  const group = L.featureGroup ? L.featureGroup() : L.layerGroup();
  // Drawn just above the map picture and the place shapes (Leaflet's overlay pane, z-index 400);
  // they take no clicks, so places stay clickable. Each soft-edged faction gets a layer (pane)
  // of its own, blurred as a whole, the same way as on the world map (world/factions.js).
  const DEFAULT_BLUR = 60;   // map units
  const blurWidth = (f) => Math.min(2000, Math.max(5, Number(f.blur) || DEFAULT_BLUR));
  const blurRadius = (units) => Math.min(150, Math.max(0.5, (units / 3) * Math.pow(2, map.getZoom())));
  function pane(name) {
    if (!map.createPane) return null;
    let p = map.getPane(name);
    if (!p) {
      p = map.createPane(name);
      p.style.zIndex = 410;
      p.style.pointerEvents = 'none';
    }
    return p;
  }
  pane('factions');
  // Draw a wide margin around the view (1.5 views each side), so zooming out doesn't leave
  // the edges empty until the zoom ends (as on the world map). One renderer per layer (pane).
  const renderers = {};
  const rendererFor = (name) => (renderers[name] = renderers[name] || (L.svg ? L.svg({ pane: name, padding: 1.5 }) : undefined));
  function reblur() {
    for (const f of factions) {
      if (f.edge !== 'soft') continue;
      const p = pane(`faction-soft-${f.id}`);
      if (p) p.style.filter = `blur(${blurRadius(blurWidth(f)).toFixed(1)}px)`;
    }
  }
  map.on('zoomend', reblur);
  // How far a width in map units is on the ground, if the map has a scale
  function ground(units) {
    const sc = REGION.scale;
    if (!sc || !(sc.distance > 0) || !(sc.mapUnits > 0)) return `${units} map units`;
    const d = (units * sc.distance) / sc.mapUnits;
    return `about ${d >= 10 ? Math.round(d) : d.toFixed(1)} ${sc.unit === 'km' ? 'km' : 'miles'}`;
  }
  let preview = [];

  const snapshot = () => snapshotOf(factions);
  const same = () => snapshot() === published;
  const byId = (id) => factions.find((f) => f.id === id);
  function snapshotOf(list) {
    return JSON.stringify(list.map(({ id, name, color, edge, blur, hidden, areas }) => ({
      id, name: name.trim(), color, edge: edge === 'soft' ? 'soft' : 'dashed',
      blur: edge === 'soft' ? Math.round(blurWidth({ blur })) : undefined, hidden: !!hidden, areas,
    })));
  }
  const newId = () => `f-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // ---------- Map ----------

  function drawMap() {
    reblur();
    group.clearLayers();
    preview.forEach((l) => map.removeLayer(l));
    preview = [];
    if (!onTab) { if (map.hasLayer && map.hasLayer(group)) map.removeLayer(group); return; }
    if (!map.hasLayer || !map.hasLayer(group)) group.addTo(map);
    for (const f of factions) {
      const on = f.id === selected;
      f.areas.forEach((area, i) => {
        const lit = highlight && highlight.id === f.id && highlight.area === i;
        const look = f.edge === 'soft'
          ? { pane: `faction-soft-${f.id}`, stroke: false }
          : { pane: 'factions', weight: lit ? 4 : on ? 3 : 2, opacity: 0.95, dashArray: f.hidden ? '3 6' : '6 5' };
        group.addLayer(L.polygon(area, {
          ...look, renderer: rendererFor(look.pane), interactive: false, color: f.color, fillColor: f.color,
          fillOpacity: lit ? 0.45 : on ? 0.32 : 0.18,
        }));
      });
    }
    if (drawing && drawing.points.length) {
      const f = byId(drawing.id);
      const pts = drawing.points;
      if (pts.length > 1) preview.push(L.polyline(pts.length > 2 ? [...pts, pts[0]] : pts, { color: f.color, weight: 3, dashArray: '4 4', interactive: false }).addTo(map));
      pts.forEach((p, i) => preview.push(L.circleMarker(p, {
        radius: i === 0 ? 6 : 4, color: '#1d2b30', weight: 2, fillColor: f.color, fillOpacity: 1, interactive: false,
      }).addTo(map)));
    }
  }

  function setDrawing(on, id) {
    drawing = on ? { id, points: [] } : null;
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
    toast(`Area added to ${f.name || 'the faction'}`, 'success');
  }

  map.on('click', (e) => {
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

  // Places with a shape, to copy an outline from: regions (kingdoms) first
  function placeOptions(select) {
    select.replaceChildren(new Option('Copy an outline…', ''));
    const rank = (p) => (p.type === 'Region' ? 0 : 1);
    Object.entries(placesData)
      .filter(([, p]) => Array.isArray(p.coords) && p.coords.length > 2)
      .sort(([ka, a], [kb, b]) => rank(a) - rank(b) || (a.place || ka).localeCompare(b.place || kb))
      .forEach(([k, p]) => select.append(new Option(`${p.place || k}${p.type ? ` (${p.type})` : ''}`, k)));
  }

  function card(f) {
    const on = f.id === selected;
    const box = h('div', `faction-card${on ? ' selected' : ''}${f.hidden ? ' is-hidden' : ''}`);
    const head = h('div', 'faction-head');
    const colour = h('input');
    colour.type = 'color';
    colour.value = f.color;
    colour.title = 'Colour';
    colour.addEventListener('input', () => { f.color = colour.value; drawMap(); showStatus(); });
    const name = h('input', 'faction-name');
    name.type = 'text';
    name.maxLength = 60;
    name.placeholder = 'Faction or kingdom name';
    name.value = f.name;
    name.setAttribute('aria-label', 'Faction name');
    name.addEventListener('input', () => { f.name = name.value; showStatus(); });
    name.addEventListener('focus', () => { if (selected !== f.id) { selected = f.id; render(); el(`fname-${f.id}`)?.focus(); } });
    name.id = `fname-${f.id}`;
    const del = h('button', 'btn btn-secondary btn-small faction-delete', '✕');
    del.type = 'button';
    del.title = 'Delete this faction';
    del.addEventListener('click', () => {
      if (!confirm(`Delete ${f.name || 'this faction'} and its areas? (Players stop seeing it once you publish.)`)) return;
      if (drawing && drawing.id === f.id) setDrawing(false);
      factions = factions.filter((x) => x !== f);
      if (selected === f.id) selected = null;
      render();
    });
    head.append(colour, name, del);
    head.addEventListener('click', (e) => { if (e.target === head && selected !== f.id) { selected = f.id; render(); } });
    box.append(head);

    const summary = h('div', 'faction-summary', `${f.areas.length} area${f.areas.length === 1 ? '' : 's'}${f.edge === 'soft' ? ' · soft edge' : ''}${f.hidden ? ' · hidden from players' : ''}`);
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
    }

    const edgeRow = h('label', 'faction-edge');
    edgeRow.append(h('span', null, 'Edge'));
    const edge = h('select');
    edge.append(new Option('Dashed border', 'dashed'), new Option('Soft blur', 'soft'));
    edge.value = f.edge === 'soft' ? 'soft' : 'dashed';
    edge.addEventListener('change', () => { f.edge = edge.value; render(); });
    edgeRow.append(edge);
    box.append(edgeRow);
    if (f.edge === 'soft') {
      const blurRow = h('label', 'faction-blur');
      blurRow.append(h('span', null, 'Blur width'));
      const range = h('input');
      range.type = 'range';
      range.min = '10';
      range.max = '600';
      range.step = '10';
      range.value = String(blurWidth(f));
      const readout = h('span', 'faction-blur-value', ground(blurWidth(f)));
      range.addEventListener('input', () => {
        f.blur = Number(range.value);
        readout.textContent = ground(f.blur);
        drawMap();
        showStatus();
      });
      blurRow.append(range, readout);
      box.append(blurRow);
    }

    const hid = h('label', 'faction-hidden');
    const tick = h('input');
    tick.type = 'checkbox';
    tick.checked = !!f.hidden;
    tick.disabled = !unlocked;
    tick.addEventListener('change', () => { f.hidden = tick.checked; render(); });
    hid.append(tick, ' Hidden from players (secret)');
    box.append(hid);
    if (!unlocked) box.append(h('p', 'faction-hint', 'Unlock the private data (toolbar) to hide a faction.'));
    return box;
  }

  function showStatus() {
    status.replaceChildren();
    const n = factions.length;
    status.append(n ? `${n} faction${n === 1 ? '' : 's'} on ${REGION.name}'s map.` : `No factions on ${REGION.name}'s map yet.`);
    if (!unlocked) {
      status.append(' Secret factions aren\'t shown. ');
      const b = h('button', 'link-btn', 'Unlock private data');
      b.type = 'button';
      b.addEventListener('click', () => el('unlockPrivateBtn').click());
      status.append(b);
    }
    if (!same()) status.append(h('strong', 'party-unpublished', ' Not published yet.'));
    el('factionPublishBtn').disabled = same();
  }

  function render() {
    listBox.replaceChildren(...factions.map(card));
    showStatus();
    drawMap();
  }

  el('factionAddBtn').addEventListener('click', () => {
    const used = new Set(factions.map((f) => f.color));
    const f = { id: newId(), name: '', color: COLOURS.find((c) => !used.has(c)) || COLOURS[factions.length % COLOURS.length], edge: 'dashed', blur: DEFAULT_BLUR, hidden: false, areas: [] };
    factions.push(f);
    selected = f.id;
    if (drawing) setDrawing(false);
    render();
    el(`fname-${f.id}`)?.focus();
  });

  // Show the areas only while this tab is open (it can also close when a place opens for editing)
  const panel = el('tab-factions');
  new MutationObserver(() => {
    const now = panel.classList.contains('active');
    if (now === onTab) return;
    onTab = now;
    if (!onTab && drawing) setDrawing(false);
    drawMap();
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });

  // ---------- Publish ----------

  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  document.body.append(dialog);

  el('factionPublishBtn').addEventListener('click', () => {
    if (drawing) setDrawing(false);
    const unnamed = factions.find((f) => !f.name.trim());
    if (unnamed) { selected = unnamed.id; render(); toast('Give every faction a name first', 'error'); el(`fname-${unnamed.id}`)?.focus(); return; }
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const form = h('form', 'publish-form');
    const lab = h('label', 'field');
    lab.append(h('span', null, 'Upload password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    lab.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', 'Publish');
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit);
    form.append(lab, msg, actions);
    const shown = factions.filter((f) => !f.hidden).length, secret = factions.length - shown;
    dialog.append(close, h('h2', 'dialog-title', `Publish factions on ${REGION.name}'s map`),
      h('p', 'dialog-text', `${shown} faction${shown === 1 ? '' : 's'} players can turn on and off${secret ? `, ${secret} kept secret` : ''}. The map updates in a minute or two.`), form);
    dialog.showModal();
    setTimeout(() => pw.focus(), 0);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      msg.hidden = true;
      try {
        const res = await fetch(SAVE_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password: pw.value, world: REGION_KEY, factions: JSON.parse(snapshot()), privateIncluded: unlocked }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || `Publishing failed (error ${res.status}).`);
        factions.forEach((f) => { f.name = f.name.trim(); });
        const copy = (f) => ({ ...f, areas: f.areas.map((a) => a.slice()) });
        sitePublic = factions.filter((f) => !f.hidden).map(copy);
        siteSecret = unlocked ? factions.filter((f) => f.hidden).map(copy) : siteSecret;
        published = snapshot();
        dialog.close();
        render();
        toast(out.unchanged ? 'The map already shows this' : 'Factions published', 'success');
      } catch (err) {
        msg.textContent = err.message === 'Failed to fetch' ? "Couldn't reach the site. Check your connection and try again." : err.message;
        msg.hidden = false;
        submit.disabled = false;
      }
    });
  });

  // ---------- Load ----------

  const tidy = (f) => ({
    id: String(f.id), name: String(f.name || ''), color: f.color || COLOURS[0],
    edge: f.edge === 'soft' ? 'soft' : 'dashed', blur: Number(f.blur) || DEFAULT_BLUR, hidden: !!f.hidden, areas: Array.isArray(f.areas) ? f.areas : [],
  });
  // What the site has: the public factions, then the secret ones (once unlocked)
  let sitePublic = [], siteSecret = [];
  const resetPublished = () => { published = snapshotOf([...sitePublic, ...siteSecret]); };

  fetch(REGION.factions, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((saved) => {
      const list = saved && Array.isArray(saved.factions) ? saved.factions : [];
      sitePublic = list.filter((f) => f && f.id).map((f) => tidy({ ...f, hidden: false }));
      // anything already here (secret ones, or added while loading) goes after them
      const ids = new Set(sitePublic.map((f) => f.id));
      factions = [...sitePublic.map((f) => ({ ...f, areas: f.areas.map((a) => a.slice()) })), ...factions.filter((f) => !ids.has(f.id))];
      resetPublished();
      render();
    });

  // Called by dm-notes.js once the private data is unlocked
  function unlockHidden(secret) {
    unlocked = true;
    const have = new Set(factions.map((f) => f.id));
    siteSecret = (Array.isArray(secret) ? secret : []).filter((f) => f && f.id && !have.has(f.id)).map((f) => tidy({ ...f, hidden: true }));
    factions = [...factions, ...siteSecret.map((f) => ({ ...f, areas: f.areas.map((a) => a.slice()) }))];
    resetPublished();
    render();
  }

  render();
  return {
    get active() { return !!drawing; },
    unpublished: () => !same(),
    unlockHidden,
  };
})();
