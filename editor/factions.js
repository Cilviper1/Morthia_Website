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
// Uses the editor's map, REGION, REGION_KEY, placesData and toast(), shared.js and areas.js.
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

  // Picking, drawing, naming and point handles: shared with the Fog tab (areas.js)
  const areas = areaEditor({
    tab: 'factions', owner: 'faction', nameId: 'fname-',
    words: {
      the: 'the faction', name: 'Faction name', placeholder: 'Faction or kingdom name', remove: 'Delete this faction',
      confirm: (name) => `Delete ${name || 'this faction'} and its areas? (Players stop seeing it once you publish.)`,
    },
    items: () => factions,
    setItems: (list) => { factions = list; },
    points: (f) => ({ color: f.color, outline: f.edge === 'soft' }),   // a blurred edge has no line
    render: () => render(), drawMap: () => drawMap(), showStatus: () => showStatus(),
  });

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
  let preview = [];

  const snapshot = () => snapshotOf(factions);
  const same = () => snapshot() === published;
  function snapshotOf(list) {
    return JSON.stringify(list.map(({ id, name, color, edge, blur, hidden, areas }) => ({
      id, name: name.trim(), color, edge: edge === 'soft' ? 'soft' : 'dashed',
      blur: edge === 'soft' ? Math.round(blurWidth({ blur })) : undefined, hidden: !!hidden, areas,
    })));
  }
  const h = makeEl;

  // ---------- Map ----------

  function drawMap() {
    areas.syncPoints();
    group.clearLayers();
    preview.forEach((l) => map.removeLayer(l));
    preview = [];
    if (!areas.open) { softPictures.set([]); if (map.hasLayer && map.hasLayer(group)) map.removeLayer(group); return; }
    if (!map.hasLayer || !map.hasLayer(group)) group.addTo(map);
    // soft factions: their pictures (stronger for the one selected)
    softPictures.set(factions.filter((f) => f.edge === 'soft' && f.areas.length).map((f) => ({
      id: f.id, look: softFactionLook(f, blurWidth(f)), opacity: f.id === areas.selected ? 0.32 : 0.18,
      build: (s) => softFactionPicture(f, blurWidth(f), s),
    })));
    for (const f of factions) {
      const on = f.id === areas.selected;
      f.areas.forEach((area, i) => {
        const lit = areas.isLit(f, i);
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
    if (areas.drawing) preview.push(...areas.drawingLayers(areas.byId(areas.drawing.id).color));
  }

  // ---------- The list ----------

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
      const order = [...listBox.children].map((c) => (c === spot ? f : areas.byId(c.dataset.id))).filter(Boolean);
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
    const on = f.id === areas.selected;
    const box = h('div', `faction-card${on ? ' selected' : ''}${f.hidden ? ' is-hidden' : ''}`);
    box.dataset.id = f.id;
    box.append(areas.head(f, grip(f, box)));
    if (!on) {
      box.append(areas.summary(f, `${f.areas.length} area${f.areas.length === 1 ? '' : 's'}${f.edge === 'soft' ? ' · soft edge' : ''}${f.hidden ? ' · hidden from players' : ''}`));
      return box;
    }
    box.append(...areas.controls(f));

    box.append(areas.edgeSelect([['Dashed border', 'dashed'], ['Soft blur', 'soft']], f.edge === 'soft' ? 'soft' : 'dashed', (v) => { f.edge = v; }));
    if (f.edge === 'soft') box.append(areas.slider('faction-blur', 'Blur width', [10, 600, 10], blurWidth(f), EditorKit.groundDistance, (v) => { f.blur = v; }));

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
    const color = COLOURS.find((c) => !used.has(c)) || COLOURS[factions.length % COLOURS.length];
    areas.add({ id: EditorKit.newId('f'), name: '', color, edge: 'dashed', blur: DEFAULT_BLUR, hidden: false, areas: [] });
  });

  // ---------- Publish ----------

  el('factionPublishBtn').addEventListener('click', () => {
    if (!areas.allNamed('Give every faction a name first')) return;
    const shown = factions.filter((f) => !f.hidden).length, secret = factions.length - shown;
    EditorKit.confirmPublish({
      title: `Publish factions on ${REGION.name}'s map`,
      text: `${shown} faction${shown === 1 ? '' : 's'} players can turn on and off${secret ? `, ${secret} kept secret` : ''}. Players see it the next time they open the map.`,
      action: () => DMAuth.post(SAVE_URL, { world: REGION_KEY, factions: JSON.parse(snapshot()), privateIncluded: unlocked }),
      done: () => {
        factions.forEach((f) => { f.name = f.name.trim(); });
        const copy = (f) => ({ ...f, areas: f.areas.map((a) => a.slice()) });
        sitePublic = factions.filter((f) => !f.hidden).map(copy);
        siteSecret = unlocked ? factions.map((f, i) => ({ ...copy(f), position: i })).filter((f) => f.hidden) : siteSecret;
        published = snapshot();
        render();
      },
      said: 'Factions published',
    });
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

  Live.optional(REGION.factions, { latest: true })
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
    get active() { return !!areas.drawing; },
    unpublished: () => !same(),
    unlockHidden,
  };
})();
