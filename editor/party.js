// Map editor: the Party tab - the party's characters and the groups they travel in.
//   Groups: each is a marker on the map with its own trail, in a colour you choose (kept
//   when a group rejoins another). Choose a group and turn on
//   "Move": each click on the map moves it there and extends its trail. "Split" sends some
//   members off from where the group stands (their new trail starts there); "Rejoin"
//   merges a group into another (its trail stays, ending where they met).
//   Characters: name, race, class(es) and levels, a portrait (uploaded picture or a link),
//   a short description and a character sheet link (e.g. D&D Beyond). Players see them
//   when they click a group on the world map (world/party.js).
// "Publish party" saves worlds/<World>/party.json (and portrait pictures in
// worlds/<World>/party/) through netlify/functions/party.mjs.
// While moving, PartyTool.active is true and clicking a place doesn't open it.
// Uses the editor's map, REGION, REGION_KEY, placesData, pointInRing() and toast().

const PartyTool = (() => {
  const SAVE_URL = '/.netlify/functions/party';
  const TRAIL = '#ffd166';   // the first group's trail colour
  // colours offered to new and split groups, so their trails are easy to tell apart
  const TRAIL_COLOURS = ['#ffd166', '#ff7b72', '#7ee0a8', '#79c0ff', '#d2a8ff', '#ffa657', '#f778ba', '#e6edf3'];
  const freeColour = () => TRAIL_COLOURS.find((c) => !party.groups.some((g) => !g.mergedInto && g.color === c)) || TRAIL_COLOURS[party.groups.length % TRAIL_COLOURS.length];
  const PORTRAIT_SIZE = 512;   // longest side of an uploaded portrait, in pixels
  const el = (id) => document.getElementById(id);
  const status = el('partyStatus');
  const groupsBox = el('partyGroups');
  const charsBox = el('partyCharacters');

  let party = { groups: [], characters: [] };
  let published = '';
  let selected = null;     // id of the group being worked on
  let moving = false;      // clicks on the map move the selected group
  let splitting = null;    // { id, chosen: Set } while choosing who splits off
  let editingChar = null;  // id of the character whose details are open
  let detailsOpen = false; // the panel right of the map, with the selected group's members to edit
  const uploads = {};      // character id -> { data (base64), ext, preview (object URL) }, not yet published
  const previews = {};     // character id -> object URL of a portrait just published (the site takes a minute to show it)
  let layers = [];

  const h = makeEl;
  const button = (label, cls, fn, icon) => {
    const b = h('button', `btn ${cls || 'btn-secondary'} btn-small`);
    b.type = 'button';
    if (icon) iconLabel(b, icon, label); else b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  };
  const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const round = (pt) => [Math.round(pt[0] * 100) / 100, Math.round(pt[1] * 100) / 100];
  const active = () => party.groups.filter((g) => !g.mergedInto);
  const groupById = (id) => party.groups.find((g) => g.id === id);
  const charById = (id) => party.characters.find((c) => c.id === id);
  const groupOf = (charId) => active().find((g) => g.members.includes(charId));
  const memberNames = (g) => g.members.map((m) => charById(m)?.name).filter(Boolean);

  // ---------- Group names ----------
  // Every group remembers its party's original name (partyName) and where its label comes
  // from (nameFrom): "party" (the party's name), "solo" (its one member's name, which it
  // follows if the character is renamed), "members" (its members' names joined, given
  // when a group splits off unnamed) or "custom" (a name the DM typed, which is kept).
  // A split that leaves a group with one character names it after them; rejoining sets
  // the group back to the party's original name, unless the DM typed a name for it.
  function applyName(g) {
    if (g.nameFrom !== 'solo') return;
    if (g.members.length === 1) {
      const c = charById(g.members[0]);
      if (c && c.name.trim()) g.label = c.name.trim().slice(0, 60);
    } else {
      g.nameFrom = 'party';
      g.label = g.partyName || g.label;
    }
  }
  // The DM types a group name: renaming the party itself renames it everywhere it's
  // remembered; any other typed name is the group's own
  function typedName(g, value) {
    if (g.nameFrom === 'party' && g.label === g.partyName) {
      const old = g.partyName;
      party.groups.forEach((x) => { if (x.partyName === old) x.partyName = value; });
      g.partyName = value;
    } else {
      g.nameFrom = 'custom';
    }
    g.label = value;
  }
  const totalLevel = (c) => c.classes.reduce((s, k) => s + (Number(k.level) || 0), 0);

  // What gets published (and compared with what the map shows)
  function snapshot() {
    return JSON.stringify({
      groups: party.groups.map((g) => ({
        id: g.id, label: (g.label || '').trim() || 'The party', color: g.color || TRAIL, location: g.location, route: g.route, members: g.members,
        ...(g.mergedInto ? { mergedInto: g.mergedInto } : {}),
        // kept only when they say something the label doesn't (as the server saves them)
        ...((g.partyName || '').trim() && g.partyName.trim() !== ((g.label || '').trim() || 'The party') ? { partyName: g.partyName.trim() } : {}),
        ...(g.nameFrom && g.nameFrom !== 'party' ? { nameFrom: g.nameFrom } : {}),
      })),
      characters: party.characters.map((c) => ({
        id: c.id, name: c.name.trim(), race: c.race.trim(),
        classes: c.classes.filter((k) => k.name.trim() || k.level).map((k) => ({ name: k.name.trim(), level: Number(k.level) || 0 })),
        description: c.description.trim(), link: c.link.trim(), portrait: c.portrait.trim(),
      })),
      uploads: Object.keys(uploads).sort(),
    });
  }
  const same = () => snapshot() === published;

  // The smallest place a point is in, if any (towns before kingdoms)
  function whereIs(pt) {
    let best = null, bestArea = Infinity;
    for (const [key, p] of Object.entries(placesData)) {
      if (!p.coords || !pointInRing(pt, p.coords)) continue;
      if ((p.holes || []).some((hole) => pointInRing(pt, hole))) continue;
      let area = 0;
      for (let i = 0, j = p.coords.length - 1; i < p.coords.length; j = i++) {
        area += (p.coords[j][1] + p.coords[i][1]) * (p.coords[j][0] - p.coords[i][0]);
      }
      area = Math.abs(area / 2);
      if (area < bestArea) { bestArea = area; best = p.place || key; }
    }
    return best;
  }

  const portraitSrc = (c) => (uploads[c.id] ? uploads[c.id].preview
    : previews[c.id] && c.portrait.startsWith('party/') ? previews[c.id]
    : /^https:\/\//.test(c.portrait) ? c.portrait
      : c.portrait ? `${REGION.folder}${c.portrait}` : '');

  // ---------- Map ----------

  function drawMap() {
    layers.forEach((l) => map.removeLayer(l));
    layers = [];
    for (const g of party.groups) {
      const pts = g.location ? [...g.route, g.location] : [];
      const on = g.id === selected;
      if (pts.length > 1) {
        layers.push(L.polyline(pts, {
          color: g.color || TRAIL, weight: on ? 4 : 3, opacity: g.mergedInto ? 0.6 : 0.9, dashArray: '2 8', lineCap: 'round', interactive: false,
        }).addTo(map));
      }
      if (g.location && !g.mergedInto) {
        const m = L.marker(g.location, {
          icon: L.divIcon({ className: 'party-spot', html: `<div class="party-marker${on ? ' selected' : ''}">${iconMarkup('flag')}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
          keyboard: false,   // it only takes clicks while this tab is open, and not while moving (editor.css .party-spot)
        }).addTo(map);
        m.on('click', () => {
          showDetails(true);
          select(g.id);
          groupsBox.querySelector('.party-card.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
        m.bindTooltip(g.label || 'The party', { permanent: true, direction: 'top', offset: [0, -16], className: 'party-label' });
        layers.push(m);
      }
    }
  }

  function setMoving(on) {
    moving = on && !!selected;
    map.getContainer().classList.toggle('measuring', moving);
    if (map.doubleClickZoom) moving ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
  }

  map.on('click', (e) => {
    if (!moving) { showDetails(false); return; }   // empty map: the panel closes, as on the world map
    const g = groupById(selected);
    if (!g) return;
    if (g.location) g.route = [...g.route, g.location];
    g.location = round([e.latlng.lat, e.latlng.lng]);
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (moving || splitting)) { setMoving(false); splitting = null; render(); }
  });
  // While this tab is open, clicking a group's marker selects it, and places only show their
  // name: clicking one doesn't open it (editor.js onPlaceLayerClick)
  const panel = el('tab-party');
  const isOpen = () => panel.classList.contains('active');
  new MutationObserver(() => {
    map.getContainer().classList.toggle('party-editing', isOpen());
    if (!isOpen()) showDetails(false);
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  // moving stops when you leave the Party tab
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    if (t.dataset.tab !== 'party' && moving) { setMoving(false); render(); }
  }));

  // ---------- Groups ----------

  function groupCard(g) {
    const on = g.id === selected;
    const card = h('div', `party-card${on ? ' selected' : ''}`);
    const head = h('div', 'party-card-head');
    const name = h('input', 'party-name');
    name.type = 'text';
    name.maxLength = 60;
    name.value = g.label;
    name.placeholder = 'Group name, shown on the map';
    name.setAttribute('aria-label', 'Group name');
    name.addEventListener('input', () => { typedName(g, name.value); drawMap(); showStatus(); drawDetails(); });
    name.addEventListener('focus', () => { if (selected !== g.id) select(g.id, name); });
    const colour = trailColour(g);
    const del = h('button', 'btn btn-secondary btn-small party-x', '✕');
    del.type = 'button';
    del.title = 'Remove this group (its members stay in the party)';
    del.addEventListener('click', () => {
      if (!confirm(`Remove ${g.label || 'this group'} and its trail? Its members stay in the party, without a group.`)) return;
      party.groups = party.groups.filter((x) => x !== g && x.mergedInto !== g.id);
      if (selected === g.id) { selected = active()[0]?.id || null; setMoving(false); }
      render();
    });
    head.append(colour, name, del);
    card.append(head);

    const where = g.location ? whereIs(g.location) : null;
    const names = memberNames(g);
    card.append(h('div', 'party-card-info',
      `${g.location ? (where ? `In ${where}` : 'On the map') + ` · ${g.route.length} earlier stop${g.route.length === 1 ? '' : 's'}` : 'Not on the map yet'}`
      + ` · ${names.length ? names.join(', ') : 'no members yet'}`));
    if (!on) {
      card.addEventListener('click', (e) => { if (!e.target.closest('button, input, select')) select(g.id); });
      return card;
    }

    const actions = h('div', 'party-actions');
    const move = button(moving ? 'Moving: click the map' : 'Move', 'btn-secondary', () => { setMoving(!moving); render(); }, 'flag');
    move.classList.toggle('is-active', moving);
    move.setAttribute('aria-pressed', String(moving));
    const undo = button('↶ Undo move', null, () => {
      g.location = g.route.length ? g.route[g.route.length - 1] : null;
      g.route = g.route.slice(0, -1);
      render();
    });
    undo.disabled = !g.location;
    const clear = button('Clear trail', null, () => { g.route = []; render(); });
    clear.disabled = !g.route.length;
    actions.append(move, undo, clear);
    card.append(actions);

    // Split: choose who leaves; the new group starts where this one stands
    const more = h('div', 'party-actions');
    const split = button('Split…', null, () => { splitting = splitting ? null : { id: g.id, chosen: new Set() }; setMoving(false); render(); });
    split.disabled = !g.location || g.members.length < 2;
    split.title = !g.location ? 'Put the group on the map first' : g.members.length < 2 ? 'A group needs two or more members to split' : 'Send some members off from here';
    more.append(split);
    // Rejoin: merge into another group
    const others = active().filter((x) => x !== g);
    const rejoin = h('select', 'party-rejoin');
    rejoin.append(new Option('Rejoin…', ''));
    others.forEach((x) => rejoin.append(new Option(`Rejoin ${x.label || 'the party'}`, x.id)));
    rejoin.disabled = !others.length;
    rejoin.title = others.length ? 'Merge this group into another one' : 'There is no other group to rejoin';
    rejoin.addEventListener('change', () => {
      const target = groupById(rejoin.value);
      if (!target) return;
      if (!confirm(`${g.label || 'This group'} rejoins ${target.label || 'the party'}? Its members move to ${target.label || 'that group'}, and its trail stays on the map${g.location && target.location ? ', ending where they meet' : ''}.`)) { rejoin.value = ''; return; }
      target.members = [...new Set([...target.members, ...g.members])];
      // back together: the party's original name, unless the DM typed one for this group
      if (target.nameFrom !== 'custom') {
        target.partyName = target.partyName || g.partyName || target.label;
        target.nameFrom = target.members.length === 1 ? 'solo' : 'party';
        target.label = target.partyName;
        applyName(target);
      }
      if (g.location && target.location) {
        if (g.location[0] !== target.location[0] || g.location[1] !== target.location[1]) g.route = [...g.route, g.location];
        g.location = target.location;
        g.mergedInto = target.id;
      } else {
        party.groups = party.groups.filter((x) => x !== g);   // nothing to show on the map
      }
      selected = target.id;
      setMoving(false);
      render();
      toast(`${g.label || 'The group'} rejoined ${target.label || 'the party'}`, 'success');
    });
    more.append(rejoin);
    card.append(more);

    if (splitting && splitting.id === g.id) card.append(splitPanel(g));
    return card;
  }

  // A colour swatch that sets a group's trail colour
  function trailColour(g) {
    const input = h('input', 'party-colour');
    input.type = 'color';
    input.value = g.color || TRAIL;
    input.title = 'Trail colour';
    input.setAttribute('aria-label', `${g.label || 'Group'} trail colour`);
    input.addEventListener('input', () => { g.color = input.value; drawMap(); showStatus(); if (!input.closest('.sidebar-container')) drawDetails(); else drawLists(); });
    return input;
  }

  function splitPanel(g) {
    const box = h('div', 'party-split');
    box.append(h('p', 'party-hint', 'Who splits off? They start a new group here, with their own trail.'));
    for (const m of g.members) {
      const c = charById(m);
      if (!c) continue;
      const row = h('label', 'party-check');
      const tick = h('input');
      tick.type = 'checkbox';
      tick.checked = splitting.chosen.has(m);
      tick.addEventListener('change', () => { tick.checked ? splitting.chosen.add(m) : splitting.chosen.delete(m); go.disabled = !splitting.chosen.size || splitting.chosen.size === g.members.length; });
      row.append(tick, ` ${c.name}`);
      box.append(row);
    }
    const name = h('input', 'party-name');
    name.type = 'text';
    name.maxLength = 60;
    name.placeholder = "New group's name (optional: else its members' names)";
    name.setAttribute('aria-label', 'New group name');
    const go = button('Split off', 'btn-primary', () => {
      const leaving = g.members.filter((m) => splitting.chosen.has(m));
      if (!leaving.length || leaving.length === g.members.length) return;
      const typed = name.value.trim();
      const label = typed || leaving.map((m) => charById(m)?.name).filter(Boolean).join(' & ').slice(0, 60) || 'Split group';
      g.partyName = g.partyName || g.label;   // remembered for when they rejoin
      const fresh = {
        id: newId('g'), label, color: freeColour(), location: g.location, route: [], members: leaving,
        partyName: g.partyName, nameFrom: typed ? 'custom' : leaving.length === 1 ? 'solo' : 'members',
      };
      g.members = g.members.filter((m) => !splitting.chosen.has(m));
      // one character left behind: the group takes their name (unless the DM named it)
      if (g.members.length === 1 && g.nameFrom !== 'custom') g.nameFrom = 'solo';
      applyName(g);
      applyName(fresh);
      party.groups.push(fresh);
      splitting = null;
      selected = fresh.id;
      render();
      toast(`${label} split off. Turn on Move and click where they go.`, 'success');
    });
    go.disabled = true;
    const cancel = button('Cancel', null, () => { splitting = null; render(); });
    const row = h('div', 'party-actions');
    row.append(go, cancel);
    box.append(name, row);
    return box;
  }

  function select(id, focusInput) {
    selected = id;
    splitting = null;
    setMoving(false);
    render();
    if (focusInput) groupsBox.querySelector('.party-card.selected .party-name')?.focus();
  }

  el('partyAddGroupBtn').addEventListener('click', () => {
    const label = active().length ? 'New group' : 'The party';
    const g = { id: newId('g'), label, partyName: label, nameFrom: 'party', color: freeColour(), location: null, route: [], members: [] };
    party.groups.push(g);
    selected = g.id;
    setMoving(true);
    render();
    toast('Click the map where the group is', 'success');
  });

  // ---------- Characters ----------

  function charRow(c) {
    const open = editingChar === c.id;
    const row = h('div', `party-char${open ? ' open' : ''}`);
    const top = h('div', 'party-char-top');
    const pic = h('div', 'party-portrait');
    const src = portraitSrc(c);
    if (src) { const img = h('img'); img.src = src; img.alt = ''; pic.append(img); } else pic.append(icon('person'));
    const text = h('div', 'party-char-text');
    text.append(h('strong', null, c.name || 'New character'));
    const lvl = totalLevel(c);
    const classes = c.classes.filter((k) => k.name.trim()).map((k) => `${k.name.trim()} ${k.level || ''}`.trim()).join(' / ');
    text.append(h('span', null, [c.race.trim(), classes, lvl ? `level ${lvl}` : ''].filter(Boolean).join(' · ') || 'No details yet'));
    const where = h('select', 'party-char-group');
    where.setAttribute('aria-label', `${c.name || 'Character'}'s group`);
    where.append(new Option('No group', ''));
    active().forEach((g) => where.append(new Option(g.label || 'The party', g.id)));
    where.value = groupOf(c.id)?.id || '';
    where.addEventListener('change', () => {
      active().forEach((g) => { g.members = g.members.filter((m) => m !== c.id); });
      if (where.value) groupById(where.value).members.push(c.id);
      render();
    });
    const edit = button(open ? 'Done' : 'Edit', null, () => { editingChar = open ? null : c.id; render(); });
    top.append(pic, text, where, edit);
    row.append(top);
    if (open) row.append(charForm(c));
    return row;
  }

  const toLevel = (v) => (v === '' ? '' : Math.max(1, Math.min(20, Math.round(Number(v)) || 1)));

  function field(label, input) {
    const f = h('label', 'party-field');
    f.append(h('span', null, label), input);
    return f;
  }
  function textInput(value, max, placeholder, onInput) {
    const i = h('input');
    i.type = 'text';
    i.maxLength = max;
    i.value = value;
    i.placeholder = placeholder;
    i.addEventListener('input', () => { onInput(i.value); refreshRow(); });
    return i;
  }
  // after typing, update the summary line without rebuilding the form (so typing isn't interrupted)
  function refreshRow() {
    const c = charById(editingChar);
    const row = charsBox.querySelector('.party-char.open');
    if (c && row) {
      const fresh = charRow(c).querySelector('.party-char-text');
      row.querySelector('.party-char-text').replaceWith(fresh);
    }
    showStatus();
    drawMap();
    drawDetails();
  }

  function charForm(c) {
    const form = h('div', 'party-char-form');
    form.append(field('Name', textInput(c.name, 60, 'e.g. Aria Thorne', (v) => { c.name = v; })));
    form.append(field('Race', textInput(c.race, 40, 'e.g. Half-elf', (v) => { c.race = v; })));

    const classes = h('div', 'party-classes');
    classes.append(h('span', 'party-field-label', 'Class(es) and level'));
    if (!c.classes.length) c.classes.push({ name: '', level: '' });
    c.classes.forEach((k, i) => {
      const r = h('div', 'party-class-row');
      const n = textInput(k.name, 30, 'Class, e.g. Wizard', (v) => { k.name = v; });
      const l = h('input');
      l.type = 'number';
      l.min = '1';
      l.max = '20';
      l.value = k.level;
      l.placeholder = 'Lvl';
      l.setAttribute('aria-label', 'Level');
      l.addEventListener('input', () => { k.level = toLevel(l.value); refreshRow(); });
      r.append(n, l);
      if (c.classes.length > 1) {
        const x = button('✕', 'btn-secondary party-x', () => { c.classes.splice(i, 1); render(); });
        x.title = 'Remove this class';
        r.append(x);
      }
      classes.append(r);
    });
    if (c.classes.length < 4) classes.append(button('+ Another class (multiclass)', null, () => { c.classes.push({ name: '', level: '' }); render(); }));
    form.append(classes);

    // Portrait: upload a picture, or paste a link to one
    const pf = h('div', 'party-portrait-field');
    pf.append(h('span', 'party-field-label', 'Portrait'));
    const file = h('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    file.addEventListener('change', () => usePortrait(c, file.files[0]));
    const pickRow = h('div', 'party-actions');
    pickRow.append(button('Upload a picture', null, () => file.click()));
    if (c.portrait || uploads[c.id]) {
      pickRow.append(button('Remove', null, () => dropPortrait(c)));
    }
    const link = textInput(/^https:\/\//.test(c.portrait) ? c.portrait : '', 500, 'or paste a picture link (https://…)', (v) => {
      if (uploads[c.id]) { URL.revokeObjectURL(uploads[c.id].preview); delete uploads[c.id]; }
      c.portrait = v.trim();
    });
    link.addEventListener('change', render);
    pf.append(file, pickRow, link);
    form.append(pf);

    const desc = h('textarea');
    desc.rows = 3;
    desc.maxLength = 1500;
    desc.value = c.description;
    desc.placeholder = 'A line or two about them';
    desc.addEventListener('input', () => { c.description = desc.value; showStatus(); drawDetails(); });
    form.append(field('Short description', desc));
    form.append(field('Character sheet link (e.g. D&D Beyond)', textInput(c.link, 300, 'https://www.dndbeyond.com/characters/…', (v) => { c.link = v; })));

    const del = button('Remove from the party', null, () => {
      if (!confirm(`Remove ${c.name || 'this character'} from the party?`)) return;
      party.characters = party.characters.filter((x) => x !== c);
      party.groups.forEach((g) => { g.members = g.members.filter((m) => m !== c.id); });
      if (uploads[c.id]) { URL.revokeObjectURL(uploads[c.id].preview); delete uploads[c.id]; }
      editingChar = null;
      render();
    });
    del.classList.add('party-remove');
    form.append(del);
    return form;
  }

  el('partyAddCharBtn').addEventListener('click', () => {
    const c = { id: newId('c'), name: '', race: '', classes: [{ name: '', level: '' }], description: '', link: '', portrait: '' };
    party.characters.push(c);
    const g = groupById(selected) && !groupById(selected).mergedInto ? groupById(selected) : active()[0];
    if (g) g.members.push(c.id);
    editingChar = c.id;
    render();
    charsBox.querySelector('.party-char.open input')?.focus();
  });

  async function usePortrait(c, f) {
    if (!f) return;
    try {
      const pic = await shrink(f);
      if (uploads[c.id]) URL.revokeObjectURL(uploads[c.id].preview);
      uploads[c.id] = pic;
      c.portrait = `party/${c.id}.${pic.ext}`;
      render();
    } catch {
      toast("That picture couldn't be read", 'error');
    }
  }
  function dropPortrait(c) {
    if (uploads[c.id]) { URL.revokeObjectURL(uploads[c.id].preview); delete uploads[c.id]; }
    c.portrait = '';
    render();
  }

  // ---------- The panel right of the map ----------
  // Opened by clicking a group's marker: the world map's side panel (world/party.js panel())
  // with every field editable. It shows the selected group, and works on the same data as the
  // tab's own forms: typing on one side redraws the other, never the box being typed in.
  const details = el('partyDetails');
  const detailsBody = el('partyDetailsBody');

  function showDetails(on) {
    if (on === detailsOpen) return;
    detailsOpen = on;
    details.classList.toggle('collapsed', !on);
    details.parentElement.classList.toggle('details-open', on);
    drawDetails();
    // once it has slid open or shut, the map takes its new size (and the marker stays in view)
    setTimeout(() => {
      map.invalidateSize({ pan: false });
      const at = detailsOpen && groupById(selected)?.location;
      if (at) map.panInside(at, { padding: [70, 70] });
    }, 320);
  }
  el('partyDetailsClose').addEventListener('click', () => showDetails(false));

  // After typing in the panel: the group may take its one member's name; the tab follows
  function typedInDetails() {
    active().forEach(applyName);
    const name = detailsBody.querySelector('.details-group');
    if (name && document.activeElement !== name) name.value = groupById(selected)?.label || '';
    drawLists();
    showStatus();
    drawMap();
  }

  const fitText = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };   // a text box as tall as its text

  function drawDetails() {
    const g = detailsOpen && active().find((x) => x.id === selected);
    if (!g) { detailsBody.replaceChildren(); return; }
    const scroll = details.scrollTop;
    const input = (cls, value, max, label, onInput) => {
      const i = h('input', cls);
      i.type = 'text';
      i.maxLength = max;
      i.value = value;
      i.placeholder = label;
      i.setAttribute('aria-label', label);
      i.addEventListener('input', () => { onInput(i.value); typedInDetails(); });
      return i;
    };
    const title = h('div', 'details-title');
    title.append(trailColour(g), input('details-group', g.label, 60, 'Group name', (v) => typedName(g, v)));
    const members = g.members.map(charById).filter(Boolean);
    const list = h('div', 'party-members');
    if (!members.length) list.append(h('p', 'party-empty', 'No one is listed in this group yet.'));
    for (const c of members) list.append(memberCard(c, input));
    detailsBody.replaceChildren(title, h('h4', null, members.length ? `${members.length} ${members.length === 1 ? 'adventurer' : 'adventurers'}` : 'The party'), list);
    detailsBody.querySelectorAll('textarea').forEach(fitText);
    details.scrollTop = scroll;
  }

  function memberCard(c, input) {
    const card = h('article', 'party-member');
    card.dataset.id = c.id;

    // the portrait: click it to upload another; ✕ on its corner removes it
    const spot = h('div', 'details-portrait');
    const pic = h('button', 'party-member-portrait');
    pic.type = 'button';
    pic.title = 'Upload a portrait';
    pic.setAttribute('aria-label', `Upload ${c.name || 'this character'}'s portrait`);
    const src = portraitSrc(c);
    if (src) { const img = h('img'); img.src = src; img.alt = ''; img.addEventListener('error', () => img.replaceWith(icon('person'))); pic.append(img); } else pic.append(icon('person'));
    const badge = h('span', 'details-camera');
    badge.append(icon('camera'));
    pic.append(badge);
    const file = h('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    file.addEventListener('change', () => usePortrait(c, file.files[0]));
    pic.addEventListener('click', () => file.click());
    spot.append(pic, file);
    if (src) {
      const x = button('✕', 'btn-secondary details-portrait-x', () => dropPortrait(c));
      x.title = 'Remove the portrait';
      spot.append(x);
    }

    const text = h('div', 'party-member-text');
    text.append(input('details-name', c.name, 60, 'Name', (v) => { c.name = v; }), input('', c.race, 40, 'Race', (v) => { c.race = v; }));

    if (!c.classes.length) c.classes.push({ name: '', level: '' });
    const classes = h('div', 'details-classes');
    c.classes.forEach((k, i) => {
      const row = h('div', 'party-class-row');
      const level = h('input');
      level.type = 'number';
      level.min = '1';
      level.max = '20';
      level.value = k.level;
      level.placeholder = 'Lvl';
      level.setAttribute('aria-label', 'Level');
      level.addEventListener('input', () => { k.level = toLevel(level.value); typedInDetails(); });
      row.append(input('', k.name, 30, 'Class', (v) => { k.name = v; }), level);
      if (c.classes.length > 1) {
        const x = button('✕', 'btn-secondary party-x', () => { c.classes.splice(i, 1); render(); });
        x.title = 'Remove this class';
        row.append(x);
      }
      if (i === c.classes.length - 1 && c.classes.length < 4) {
        const more = button('+', 'btn-secondary party-x', () => { c.classes.push({ name: '', level: '' }); render(); });
        more.title = 'Another class (multiclass)';
        row.append(more);
      }
      classes.append(row);
    });

    const desc = h('textarea');
    desc.rows = 2;
    desc.maxLength = 1500;
    desc.value = c.description;
    desc.placeholder = 'Short description';
    desc.setAttribute('aria-label', 'Short description');
    desc.addEventListener('input', () => { c.description = desc.value; fitText(desc); typedInDetails(); });

    const link = h('div', 'details-link');
    link.append(icon('link'), input('', c.link, 300, 'Character sheet link (https://…)', (v) => { c.link = v; }));
    card.append(spot, text, classes, desc, link);
    return card;
  }

  // Portraits: shrunk in the browser to PORTRAIT_SIZE on the longest side
  async function shrink(f) {
    const bmp = await createImageBitmap(f);
    try {
      const scale = Math.min(1, PORTRAIT_SIZE / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      let blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.85));
      if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const data = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.readAsDataURL(blob);
      });
      return { data, ext, preview: URL.createObjectURL(blob) };
    } finally {
      bmp.close();
    }
  }

  // ---------- Status and drawing everything ----------

  function showStatus() {
    status.replaceChildren();
    const groups = active();
    const onMap = groups.filter((g) => g.location).length;
    status.append(groups.length
      ? `${groups.length} group${groups.length === 1 ? '' : 's'}${onMap < groups.length ? ` (${onMap} on the map)` : ''}, ${party.characters.length} character${party.characters.length === 1 ? '' : 's'}.`
      : 'No one is on the map yet. Add a group, then click where they are.');
    if (!same()) status.append(h('strong', 'party-unpublished', ' Not published yet.'));
    el('partyPublishBtn').disabled = same();
  }

  function render() {
    if (selected && !active().some((g) => g.id === selected)) selected = active()[0]?.id || null;
    active().forEach(applyName);   // a one-member group follows its character's name
    drawLists();
    showStatus();
    drawMap();
    drawDetails();
    // a trail may have changed: encounters left off it move onto it (encounters.js)
    try { EncounterTool.partyChanged(); } catch { /* the Encounters tab isn't set up yet */ }
  }

  // The tab's own lists: groups, characters and past trails
  function drawLists() {
    groupsBox.replaceChildren(...active().map(groupCard));
    charsBox.replaceChildren(...party.characters.map(charRow));
    if (!party.characters.length) charsBox.append(h('p', 'party-hint', 'No characters yet.'));
    const past = party.groups.filter((g) => g.mergedInto);
    el('partyPast').hidden = !past.length;
    el('partyPastList').replaceChildren(...past.map((g) => {
      const row = h('div', 'party-past-row');
      row.append(trailColour(g), h('span', null, `${g.label || 'A group'} → rejoined ${groupById(g.mergedInto)?.label || 'the party'}`));
      const x = button('Remove trail', null, () => { party.groups = party.groups.filter((y) => y !== g); render(); });
      row.append(x);
      return row;
    }));
  }

  // ---------- Publish ----------

  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  document.body.append(dialog);

  // Can the party be published as it is? If not, shows what to fix and says no.
  function readyToPublish() {
    setMoving(false);
    const unnamed = party.characters.find((c) => !c.name.trim());
    if (unnamed) { editingChar = unnamed.id; render(); toast('Give every character a name first', 'error'); return false; }
    const badLink = party.characters.find((c) => (c.link.trim() && !/^https:\/\//.test(c.link.trim())) || (c.portrait && !uploads[c.id] && !/^https:\/\/|^party\//.test(c.portrait)));
    if (badLink) { editingChar = badLink.id; render(); toast('Links must start with https://', 'error'); return false; }
    return true;
  }

  // Publish the party now (also used by the Encounters tab, to publish both together)
  async function publishNow() {
    const body = JSON.parse(snapshot());
    delete body.uploads;
    const portraits = Object.fromEntries(Object.entries(uploads).map(([id, u]) => [id, { data: u.data, ext: u.ext }]));
    const out = await DMAuth.post(SAVE_URL, { world: REGION_KEY, party: body, portraits });
    // uploaded portraits are on the site now (their previews stay until the page reloads)
    for (const id of Object.keys(uploads)) { previews[id] = uploads[id].preview; delete uploads[id]; }
    party.characters.forEach((c) => { c.name = c.name.trim(); });
    published = snapshot();
    render();
    return out;
  }

  el('partyPublishBtn').addEventListener('click', () => {
    if (!readyToPublish()) return;
    // Encounters sit on the trails: offer to publish their changes too, so the two match
    const enc = typeof EncounterTool !== 'undefined' && EncounterTool.unpublished();
    let both = null;
    const fields = [];
    if (enc) {
      const lab = h('label', 'confirm-remove');
      both = h('input');
      both.type = 'checkbox';
      both.checked = true;
      lab.append(both, " Publish the encounters' changes too, so they match the trails");
      fields.push(lab);
    }
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const { form, submit } = DMAuth.actionForm({
      label: 'Publish',
      fields,
      check: () => (both && both.checked && !EncounterTool.readyToPublish() ? 'Fix the encounter shown in the Encounters tab first, or untick publishing them.' : null),
      action: async () => {
        const out = same() ? { unchanged: true } : await publishNow();
        if (both && both.checked) {
          try { await EncounterTool.publishNow(); } catch (err) {
            throw new Error(`The party was published, but the encounters weren't: ${err.message}`);
          }
        }
        return out;
      },
      onDone: (out) => {
        dialog.close();
        toast(both && both.checked ? 'Party and encounters published' : out.unchanged ? 'The map already shows this' : 'Party published', 'success');
      },
    });
    const groups = active().filter((g) => g.location).length;
    dialog.append(close, h('h2', 'dialog-title', `Publish the party on ${REGION.name}'s map`),
      h('p', 'dialog-text', groups
        ? `Players will see ${groups === 1 ? 'the party' : `${groups} groups`} and their trails on the world map in a minute or two, and who's in each group when they click it.`
        : 'This takes the party off the world map.'), form);
    dialog.showModal();
    setTimeout(() => submit.focus(), 0);
  });

  // ---------- Load what the map shows now ----------

  // The old one-group file ({ label, location, route }) reads as a single group
  function fromFile(saved) {
    if (saved && Array.isArray(saved.groups)) {
      return {
        groups: saved.groups.map((g) => ({
          id: String(g.id), label: g.label || 'The party', color: /^#[0-9a-f]{6}$/i.test(g.color || '') ? g.color.toLowerCase() : TRAIL, location: g.location || null,
          route: Array.isArray(g.route) ? g.route : [], members: Array.isArray(g.members) ? g.members.map(String) : [],
          ...(g.mergedInto ? { mergedInto: String(g.mergedInto) } : {}),
          partyName: g.partyName || g.label || 'The party',
          nameFrom: ['solo', 'members', 'custom'].includes(g.nameFrom) ? g.nameFrom : 'party',
        })),
        characters: (Array.isArray(saved.characters) ? saved.characters : []).map((c) => ({
          id: String(c.id), name: c.name || '', race: c.race || '',
          classes: Array.isArray(c.classes) ? c.classes.map((k) => ({ name: k.name || '', level: k.level || '' })) : [],
          description: c.description || '', link: c.link || '', portrait: c.portrait || '',
        })),
      };
    }
    if (saved && (saved.location || (Array.isArray(saved.route) && saved.route.length))) {
      const label = saved.label || 'The party';
      return { groups: [{ id: 'g-party', label, partyName: label, nameFrom: 'party', color: TRAIL, location: saved.location || null, route: saved.route || [], members: [] }], characters: [] };
    }
    return { groups: [], characters: [] };
  }

  fetch(REGION.party, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((saved) => {
      party = fromFile(saved);
      // what's on the site, in the same shape (an old file publishes as the new format)
      published = snapshot();
      selected = active()[0]?.id || null;
      render();
    });

  return {
    get active() { return moving; },
    get isOpen() { return isOpen(); },
    unpublished: () => !same(),
    redraw: render,   // after the places load, to say which place each group is in
    // the groups and characters as they stand in the editor (encounters.js reads them)
    state: () => party,
    whereIs,
    readyToPublish,
    publishNow,
  };
})();
