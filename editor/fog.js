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
// Uses the editor's map, REGION, REGION_KEY, placesData and toast(), shared.js and areas.js.
// (var, not const: if this ever failed to start, `typeof FogTool` checks elsewhere stay safe.)

var FogTool = (() => {
  const SAVE_URL = '/.netlify/functions/fog';
  const el = (id) => document.getElementById(id);
  const listBox = el('fogList');
  const status = el('fogStatus');
  const h = makeEl;

  let fogs = [];              // [{ id, name, color, opacity, edge, size, areas }]
  let published = '[]';
  let fogDrawn = null;        // FogLayer.draw() of the preview
  let extra = [];             // outlines and the area being drawn

  // Picking, drawing, naming and point handles: shared with the Factions tab (areas.js)
  const areas = areaEditor({
    tab: 'fog', owner: 'fog', nameId: 'fogname-',
    words: {
      the: 'the fog', name: 'Fog name', placeholder: 'Name (only you see it)', remove: 'Delete this fog',
      confirm: (name) => `Delete ${name || 'this fog'} and its areas? (Players see what's under it once you publish.)`,
    },
    items: () => fogs,
    setItems: (list) => { fogs = list; },
    points: () => ({ color: '#e03131' }),   // the clouds follow once a point is let go
    onMove: () => hoverArea(null),
    onTab: (open) => {
      map.getContainer().classList.toggle('fog-editing', open);   // places take no clicks meanwhile
      hoverArea(null);
    },
    render: () => render(), drawMap: () => drawMap(), showStatus: () => showStatus(),
  });

  const tidy = (f) => ({
    id: String(f.id), name: String(f.name || ''), color: /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : FOG_DEFAULTS.color,
    opacity: fogOpacity(f), edge: ['cloud', 'soft', 'dashed'].includes(f.edge) ? f.edge : FOG_DEFAULTS.edge,
    size: Math.round(fogSize(f)), fade: fogFade(f), areas: Array.isArray(f.areas) ? f.areas.map((a) => a.slice()) : [],
  });
  const snapshotOf = (list) => JSON.stringify(list.map((f) => ({ ...tidy(f), name: f.name.trim() })));
  const snapshot = () => snapshotOf(fogs);
  const same = () => snapshot() === published;

  // ---------- Map ----------

  // Outlines and the points being drawn go above the fog (its pictures are at 450, world/fog.js)
  const TOP = 'fog-edit';
  const top = map.createPane(TOP);
  top.style.zIndex = 456;
  top.style.pointerEvents = 'none';

  function drawMap() {
    areas.syncPoints();
    if (fogDrawn) { fogDrawn.remove(); fogDrawn = null; }
    extra.forEach((l) => map.removeLayer(l));
    extra = [];
    if (!areas.open) return;
    const ready = fogs.filter((f) => f.areas.length);
    if (ready.length && typeof FogLayer !== 'undefined') fogDrawn = FogLayer.draw(map, ready, { dm: false });
    // the selected fog (and an area hovered in the list) outlined in red, as the DM sees it on the map
    for (const f of fogs) {
      f.areas.forEach((area, i) => {
        const lit = areas.isLit(f, i);
        if (f.id !== areas.selected && !lit) return;
        extra.push(L.polygon(area, {
          pane: TOP, interactive: false, fill: lit, fillColor: '#e03131', fillOpacity: 0.15,
          color: '#e03131', weight: lit ? 4 : 2, opacity: 0.95, dashArray: '8 6',
        }).addTo(map));
      });
    }
    extra.push(...areas.drawingLayers('#e03131', { pane: TOP }));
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
    const f = here[(here.findIndex((x) => x.id === areas.selected) + 1) % here.length];
    if (f.id !== areas.selected) { areas.selected = f.id; render(); }
    listBox.querySelector(`[data-id="${f.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  map.on('mousemove', (e) => {
    if (!areas.open || areas.drawing || (typeof PointEditor !== 'undefined' && PointEditor.dragging)) return;
    const over = areasAt(e.latlng)[0];
    hoverArea(over ? over.area : null);
  });
  map.on('mouseout', () => hoverArea(null));

  map.on('click', (e) => { if (areas.open && !areas.drawing) pickAt(e.latlng); });

  // ---------- The list ----------

  // How many places this fog hides from players (their middle under it)
  const placesUnder = (f) => foggedPlaceKeys(placesData || {}, [f]).size;

  function card(f) {
    const on = f.id === areas.selected;
    const box = h('div', `faction-card fog-card${on ? ' selected' : ''}`);
    box.dataset.id = f.id;
    box.append(areas.head(f));

    const under = placesUnder(f);
    const edges = { cloud: 'cloud edge', soft: 'soft edge', dashed: 'dashed edge' };
    if (!on) {
      box.append(areas.summary(f,
        `${f.areas.length} area${f.areas.length === 1 ? '' : 's'} · ${Math.round(f.opacity * 100)}% · ${edges[f.edge]}${fogFade(f) ? ' · fades in' : ''}${under ? ` · hides ${under} place${under === 1 ? '' : 's'}` : ''}`));
      return box;
    }
    box.append(...areas.controls(f));

    const slider = (...row) => areas.slider('faction-blur fog-slider', ...row);
    const ground = EditorKit.groundDistance;
    box.append(slider('Opacity', [10, 100, 5], Math.round(f.opacity * 100), (v) => `${v}%`, (v) => { f.opacity = v / 100; }));
    box.append(areas.edgeSelect([['Cloud border', 'cloud'], ['Soft blur', 'soft'], ['Dashed border', 'dashed']], f.edge, (v) => { f.edge = v; }));
    if (f.edge !== 'dashed') {
      box.append(slider(f.edge === 'cloud' ? 'Cloud size' : 'Blur width', [10, 600, 10], Math.min(600, Math.max(10, f.size)), ground, (v) => { f.size = v; }));
    }
    // see-through at the border, full strength this far inside (0: off)
    box.append(slider('Fade in', [0, 600, 10], Math.min(600, fogFade(f)), (v) => (v ? ground(v) : 'off'), (v) => { f.fade = v; }));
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

  el('fogAddBtn').addEventListener('click', () => areas.add(tidy({ id: EditorKit.newId('fog'), name: '', ...FOG_DEFAULTS, areas: [] })));

  // ---------- Publish ----------

  el('fogPublishBtn').addEventListener('click', () => {
    if (!areas.allNamed('Give every fog area a name first')) return;
    const empty = fogs.find((f) => !f.areas.length);
    if (empty) { areas.selected = empty.id; render(); toast(`${empty.name.trim()} has no areas yet: draw one or delete it`, 'error'); return; }
    const n = fogs.length;
    const hidden = foggedPlaceKeys(placesData || {}, fogs).size;
    EditorKit.confirmPublish({
      title: `Publish fog on ${REGION.name}'s map`,
      text: `${n ? `${n} fog area${n === 1 ? '' : 's'}` : 'No fog'}${hidden ? `, hiding ${hidden} place${hidden === 1 ? '' : 's'} from players` : ''}. Players see it the next time they open the map. Fog only hides things on screen: keep anything truly secret in a hidden place.`,
      action: () => DMAuth.post(SAVE_URL, { world: REGION_KEY, fogs: JSON.parse(snapshot()) }),
      done: () => {
        fogs.forEach((f) => { f.name = f.name.trim(); });
        published = snapshot();
        render();
      },
      said: 'Fog published',
    });
  });

  // ---------- Load ----------

  loadFog(REGION, { latest: true }).then((list) => {
    const known = new Set(list.map((f) => f.id));
    const site = list.map(tidy);
    published = snapshotOf(site);
    fogs = [...site, ...fogs.filter((f) => !known.has(f.id))];   // anything added while loading stays
    render();
  });

  render();
  return {
    get active() { return !!areas.drawing; },
    unpublished: () => !same(),
  };
})();
