// Map editor: the Factions tab - factions and kingdoms, each with a colour and one or
// more areas of influence. Draw an area by clicking around its border, or copy a
// place's outline. "Publish factions" saves them through netlify/functions/factions.mjs;
// players can then turn each one on and off on the world map (world/factions.js).
// Each faction's edge is a dashed border or a soft blur ("Edge") with its own "Blur width"
// (map units, shown in miles or km when the map has a scale), saved with it.
// A faction marked hidden stays secret (Documents/<World>/hidden-factions.json). Secret
// factions arrive with the rest of the private data when the editor opens (dm-notes.js
// calls FactionTool.unlockHidden); until then none can be hidden or changed.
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
  let unlocked = false;       // secret factions loaded (with the private data)
  let selected = null;        // id of the faction being edited
  let drawing = null;         // { id, points: [[lat, lng], ...] } while drawing an area
  let onTab = false;
  let highlight = null;       // { id, area } hovered in the list

  const group = L.featureGroup ? L.featureGroup() : L.layerGroup();
  // Drawn just above the map picture and the place shapes (Leaflet's overlay pane, z-index 400);
  // they take no clicks, so places stay clickable. A soft-edged faction is drawn once into a
  // picture that moves with the map (regions.js softFactionPicture and pictureLayer), the same
  // way as on the world map (world/factions.js); an area hovered in the list is outlined.
  const DEFAULT_BLUR = 60;   // map units
  const blurWidth = (f) => Math.min(2000, Math.max(5, Number(f.blur) || DEFAULT_BLUR));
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
  pane('factions-soft');
  pane('factions');
  const softPictures = pictureLayer(map, { pane: 'factions-soft' });
  // Draw a wide margin around the view (1.5 views each side), so zooming out doesn't leave
  // the edges empty until the zoom ends (as on the world map). One renderer per layer (pane).
  const renderers = {};
  const rendererFor = (name) => (renderers[name] = renderers[name] || (L.svg ? L.svg({ pane: name, padding: 1.5 }) : undefined));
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
  const h = makeEl;

  // ---------- Map ----------

  function drawMap() {
    syncPoints();
    group.clearLayers();
    preview.forEach((l) => map.removeLayer(l));
    preview = [];
    if (!onTab) { softPictures.set([]); if (map.hasLayer && map.hasLayer(group)) map.removeLayer(group); return; }
    if (!map.hasLayer || !map.hasLayer(group)) group.addTo(map);
    // soft factions: their pictures (stronger for the one selected)
    softPictures.set(factions.filter((f) => f.edge === 'soft' && f.areas.length).map((f) => ({
      id: f.id, look: softFactionLook(f, blurWidth(f)), opacity: f.id === selected ? 0.32 : 0.18,
      build: (s) => softFactionPicture(f, blurWidth(f), s),
    })));
    for (const f of factions) {
      const on = f.id === selected;
      f.areas.forEach((area, i) => {
        const lit = highlight && highlight.id === f.id && highlight.area === i;
        if (f.edge === 'soft') {
          // a soft faction's area hovered in the list: outlined (its fill is the blurred picture)
          if (lit) group.addLayer(L.polygon(area, { pane: 'factions', renderer: rendererFor('factions'), interactive: false, color: f.color, weight: 3, opacity: 0.95, fillColor: f.color, fillOpacity: 0.2 }));
          return;
        }
        group.addLayer(L.polygon(area, {
          pane: 'factions', renderer: rendererFor('factions'), interactive: false, color: f.color, fillColor: f.color,
          weight: lit ? 4 : on ? 3 : 2, opacity: 0.95, dashArray: f.hidden ? '3 6' : '6 5',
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

  // Handles on the selected faction's points (points.js)
  function syncPoints() {
    if (typeof PointEditor === 'undefined') return;
    const f = onTab && !drawing && byId(selected);
    if (!f || !f.areas.length) { PointEditor.stop('faction'); return; }
    PointEditor.edit({
      owner: 'faction', id: f.id, rings: f.areas, color: f.color, outline: f.edge === 'soft',   // a blurred edge has no line
      others: () => factions.filter((x) => x !== f).flatMap((x) => x.areas),
      onChange: (rings) => { f.areas = rings; render(); },
    });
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

  // ---------- Reordering: drag a card by its handle; the others slide out of the way ----------
  // The order is the order players see in the world map's list (and later factions are
  // drawn over earlier ones). Arrow keys on the handle move a card up or down too.

  function grip(f, box) {
    const g = h('button', 'faction-grip', '⠿');
    g.type = 'button';
    g.title = 'Drag to reorder';
    g.setAttribute('aria-label', `Move ${f.name || 'this faction'}: drag, or use the up and down arrow keys`);
    g.addEventListener('pointerdown', (e) => startDrag(e, f, box, g));
    g.addEventListener('click', (e) => e.stopPropagation());
    g.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      const i = factions.indexOf(f), j = i + d;
      if (j < 0 || j >= factions.length) return;
      [factions[i], factions[j]] = [factions[j], factions[i]];
      render();
      listBox.children[j]?.querySelector('.faction-grip')?.focus();
    });
    return g;
  }

  // Slide the other cards to their new places (they jump in the page, then glide from where they were)
  function glide(cards, before) {
    cards.forEach((c) => {
      const was = before.get(c), now = c.getBoundingClientRect().top;
      if (was == null || Math.abs(was - now) < 1) return;
      c.style.transition = 'none';
      c.style.transform = `translateY(${was - now}px)`;
      requestAnimationFrame(() => {
        c.style.transition = 'transform 160ms ease';
        c.style.transform = '';
      });
    });
  }

  function startDrag(e, f, box, handle) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const scroller = listBox.closest('.form-panel');
    const rect = box.getBoundingClientRect();
    const grabY = e.clientY - rect.top;
    const spot = h('div', 'faction-spot');   // where the card will land
    spot.style.height = `${rect.height}px`;
    box.after(spot);
    Object.assign(box.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px` });
    box.classList.add('dragging');
    document.body.append(box);   // out of the list while it moves
    try { handle.setPointerCapture(e.pointerId); } catch { /* the window listeners below still follow it */ }
    let lastY = e.clientY, autoScroll = 0;

    function place(y) {
      box.style.top = `${y - grabY}px`;
      const others = [...listBox.children].filter((c) => c !== spot);
      // the first card whose middle is below the pointer: land before it
      const next = others.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
      if ((next && spot.nextSibling === next) || (!next && spot === listBox.lastElementChild)) return;
      const before = new Map(others.map((c) => [c, c.getBoundingClientRect().top]));
      if (next) listBox.insertBefore(spot, next); else listBox.append(spot);
      glide(others, before);
    }
    // near the top or bottom of the list's scroll area, scroll it
    function scrollTick() {
      const r = scroller.getBoundingClientRect();
      const step = lastY < r.top + 40 ? -8 : lastY > r.bottom - 40 ? 8 : 0;
      if (step) { scroller.scrollTop += step; place(lastY); }
      autoScroll = requestAnimationFrame(scrollTick);
    }
    autoScroll = requestAnimationFrame(scrollTick);

    const move = (ev) => { lastY = ev.clientY; place(ev.clientY); };
    const end = () => {
      cancelAnimationFrame(autoScroll);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      // the new order is the cards' order around the landing spot
      const order = [...listBox.children].map((c) => (c === spot ? f : byId(c.dataset.id))).filter(Boolean);
      box.remove();
      spot.remove();
      if (order.length === factions.length) factions = order;
      render();
      listBox.querySelector(`[data-id="${f.id}"] .faction-grip`)?.focus({ preventScroll: true });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function card(f) {
    const on = f.id === selected;
    const box = h('div', `faction-card${on ? ' selected' : ''}${f.hidden ? ' is-hidden' : ''}`);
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
    head.append(grip(f, box), colour, name, del);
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
      if (f.areas.length && typeof PointEditor !== 'undefined') {   // its points have handles (points.js)
        const points = h('div', 'faction-actions point-actions');
        points.append(...PointEditor.buttons(() => { selected = null; render(); }));
        box.append(points);
      }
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
    if (!unlocked) box.append(h('p', 'faction-hint', 'Hiding a faction needs your private data, which is still loading or didn\'t load (toolbar).'));
    return box;
  }

  function showStatus() {
    status.replaceChildren();
    const n = factions.length;
    status.append(n ? `${n} faction${n === 1 ? '' : 's'} on ${REGION.name}'s map.` : `No factions on ${REGION.name}'s map yet.`);
    if (!unlocked) {
      status.append(' Secret factions aren\'t loaded. ');
      const b = h('button', 'link-btn', 'Load private data');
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
    if (!onTab) {   // nothing stays selected
      selected = null;
      if (drawing) setDrawing(false);
    }
    render();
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
    const { form, submit } = DMAuth.actionForm({
      label: 'Publish',
      action: () => DMAuth.post(SAVE_URL, { world: REGION_KEY, factions: JSON.parse(snapshot()), privateIncluded: unlocked }),
      onDone: (out) => {
        factions.forEach((f) => { f.name = f.name.trim(); });
        const copy = (f) => ({ ...f, areas: f.areas.map((a) => a.slice()) });
        sitePublic = factions.filter((f) => !f.hidden).map(copy);
        siteSecret = unlocked ? factions.map((f, i) => ({ ...copy(f), position: i })).filter((f) => f.hidden) : siteSecret;
        published = snapshot();
        dialog.close();
        render();
        toast(out.unchanged ? 'The map already shows this' : 'Factions published', 'success');
      },
    });
    const shown = factions.filter((f) => !f.hidden).length, secret = factions.length - shown;
    dialog.append(close, h('h2', 'dialog-title', `Publish factions on ${REGION.name}'s map`),
      h('p', 'dialog-text', `${shown} faction${shown === 1 ? '' : 's'} players can turn on and off${secret ? `, ${secret} kept secret` : ''}. The map updates in a minute or two.`), form);
    dialog.showModal();
    setTimeout(() => submit.focus(), 0);
  });

  // ---------- Load ----------

  const tidy = (f) => ({
    id: String(f.id), name: String(f.name || ''), color: f.color || COLOURS[0],
    edge: f.edge === 'soft' ? 'soft' : 'dashed', blur: Number(f.blur) || DEFAULT_BLUR, hidden: !!f.hidden, areas: Array.isArray(f.areas) ? f.areas : [],
    ...(Number.isInteger(f.position) ? { position: f.position } : {}),
  });
  // What the site has: the public factions in order, and the secret ones (once loaded),
  // each put back at its position in the whole list
  let sitePublic = [], siteSecret = [];
  function siteOrder() {
    const list = sitePublic.slice();
    [...siteSecret].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
      .forEach((s) => list.splice(Number.isInteger(s.position) ? Math.min(s.position, list.length) : list.length, 0, s));
    return list;
  }
  const resetPublished = () => { published = snapshotOf(siteOrder()); };
  // The editor's list = what the site has, plus anything added here that isn't published
  function fromSite() {
    const known = new Set([...sitePublic, ...siteSecret].map((f) => f.id));
    factions = [...siteOrder().map((f) => ({ ...f, areas: f.areas.map((a) => a.slice()) })), ...factions.filter((f) => !known.has(f.id))];
  }

  fetch(REGION.factions, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((saved) => {
      const list = saved && Array.isArray(saved.factions) ? saved.factions : [];
      sitePublic = list.filter((f) => f && f.id).map((f) => tidy({ ...f, hidden: false }));
      // secret ones (if they loaded first) go back to their places; anything added while loading goes last
      fromSite();
      resetPublished();
      render();
    });

  // Called by dm-notes.js once the private data has loaded
  function unlockHidden(secret) {
    unlocked = true;
    const have = new Set(factions.map((f) => f.id));
    siteSecret = (Array.isArray(secret) ? secret : []).filter((f) => f && f.id && !have.has(f.id)).map((f) => tidy({ ...f, hidden: true }));
    fromSite();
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
