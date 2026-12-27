// Map editor: the Encounters tab - events along the party's trails, in campaign order
// (the first is encounter 1). Each has a type (ENCOUNTER_TYPES, regions.js), an optional
// title, the group it happened to, a spot on that group's trail, the players involved and
// a description including the outcome. Combat adds its enemies (name, description,
// picture); the other types add a photo. Pictures are uploaded (shrunk here) or linked.
// They can be sorted into sessions or chapters (chapters, in order; an encounter's chapter is its
// id, or ''): each is a heading that folds, and ↑ ↓ carry an encounter from one to the next.
// Every encounter can carry private DM notes, which load with the rest of the private data
// (dm-notes.js calls EncounterTool.unlockNotes) and never reach the site.
// "Publish encounters" saves them through netlify/functions/encounters.mjs; players see
// them on the world map (world/encounters.js).
// Placing: a new encounter starts where its group stands now; "Pick on the trail" then
// takes the nearest point on the group's trail to a click (EncounterTool.active while
// picking, so clicking a place doesn't open it). The markers (an icon per type) show while this
// tab is open.
// Following the trail: when a group's trail changes in the Party tab (party.js calls
// partyChanged), its encounters left off the new trail move to the nearest point of it.
// An encounter off its group's trail for any other reason is flagged, with a button
// to move it on. Publishing offers to publish the party's changes too, so the
// encounters and the trails they sit on go live together.
// Uses the editor's map, REGION, REGION_KEY, toast() and PartyTool.state() / whereIs().

const EncounterTool = (() => {
  const SAVE_URL = '/.netlify/functions/encounters';
  const PICTURE_SIZE = 1024;          // longest side of an uploaded picture, in pixels
  const MAX_REQUEST = 5_000_000;      // characters sent in one publish (Netlify takes up to 6 MB)
  const el = (id) => document.getElementById(id);
  const h = makeEl;
  const listBox = el('encList');
  const status = el('encStatus');
  const panel = el('tab-encounters');

  let encounters = [];      // in campaign order: chapter by chapter
  let chapters = [];        // sessions or chapters, in order: { id, name }
  const folds = chapterFolds(REGION_KEY);
  let published = '';       // snapshot of what the site has
  let openId = null;        // the encounter whose form is open
  let picking = false;      // the next map click places the open encounter
  let notes = null;         // { id: text } once the private data has loaded
  const uploads = {};       // "<encounter id>/<slot>" -> { data, ext, preview }, not yet published
  let markers = [];

  const newId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const round = (pt) => [Math.round(pt[0] * 100) / 100, Math.round(pt[1] * 100) / 100];
  const party = () => (typeof PartyTool !== 'undefined' ? PartyTool.state() : { groups: [], characters: [] });
  const groupById = (id) => party().groups.find((g) => g.id === id);
  const byId = (id) => encounters.find((e) => e.id === id);
  const button = (label, cls, fn) => {
    const b = h('button', `btn ${cls || 'btn-secondary'} btn-small`, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  // ---------- What gets published ----------

  function clean(e) {
    const out = {
      id: e.id, type: e.type, title: e.title.trim(), group: e.group, location: e.location,
      players: e.players.slice(), description: e.description.trim(),
    };
    if (e.chapter) out.chapter = e.chapter;
    if (e.type === 'combat') {
      out.enemies = e.enemies
        .filter((x) => x.name.trim() || x.description.trim() || x.picture || uploads[`${e.id}/${x.id}`])
        .map((x) => ({ id: x.id, name: x.name.trim(), description: x.description.trim(), picture: x.picture.trim() }));
    } else {
      out.picture = e.picture.trim();
    }
    return out;
  }
  const cleanChapters = () => chapters.map((c) => ({ id: c.id, name: c.name.trim() }));
  const snapshot = () => JSON.stringify({
    chapters: cleanChapters(),
    encounters: encounters.map(clean),
    uploads: Object.keys(uploads).sort(),
    notes: notes ? Object.fromEntries(Object.entries(notes).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.replace(/\s+$/, '')]).sort()) : null,
  });
  const same = () => snapshot() === published;

  // ---------- Map: markers while this tab is open ----------

  const onTab = () => panel.classList.contains('active');

  function drawMap() {
    markers.forEach((m) => map.removeLayer(m));
    markers = [];
    if (!onTab()) return;
    encounters.forEach((e, i) => {
      if (!e.location || (chapters.length && folds.has(e.chapter) && e.id !== openId)) return;   // (not the folded chapters')
      const on = e.id === openId;
      const m = L.marker(e.location, {
        icon: L.divIcon({ className: '', html: `<div class="encounter-marker${on ? ' current' : ''}">${iconMarkup(ENCOUNTER_ICONS[e.type])}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
        keyboard: false, title: `${i + 1}. ${ENCOUNTER_TYPES[e.type]}`, zIndexOffset: on ? 1000 : 0,
      });
      m.on('click', () => { if (!picking) { openId = e.id; render(); } });
      markers.push(m.addTo(map));
    });
  }

  // The trail a group walked, as points (its earlier positions, then where it is or met another)
  const trailOf = (g) => (g ? [...(g.route || []), ...(g.location ? [g.location] : [])] : []);

  // The nearest point on a trail to a clicked point (map units), or the point itself
  function snapToTrail(pt, trail) {
    if (trail.length < 2) return trail.length ? trail[0] : pt;
    let best = trail[0], bestD = Infinity;
    for (let i = 1; i < trail.length; i++) {
      const [ay, ax] = trail[i - 1], [by, bx] = trail[i];
      const dx = bx - ax, dy = by - ay;
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((pt[1] - ax) * dx + (pt[0] - ay) * dy) / len)) : 0;
      const q = [ay + t * dy, ax + t * dx];
      const d = (q[0] - pt[0]) ** 2 + (q[1] - pt[1]) ** 2;
      if (d < bestD) { bestD = d; best = q; }
    }
    return best;
  }

  // How far an encounter can be from its group's trail and still count as on it (map units)
  const ON_TRAIL = 1.5;
  // Is this encounter away from its group's trail? (false when the group or its trail is gone)
  function offTrail(e) {
    const trail = trailOf(groupById(e.group));
    if (!e.location || !trail.length) return false;
    const q = snapToTrail(e.location, trail);
    return Math.hypot(q[0] - e.location[0], q[1] - e.location[1]) > ON_TRAIL;
  }
  function moveOntoTrail(e) {
    e.location = round(snapToTrail(e.location, trailOf(groupById(e.group))));
  }

  // Called by party.js whenever the party changes. A group whose trail is different from
  // last time takes its encounters with it: any now off the trail move onto its nearest point.
  const trailsSeen = new Map();   // group id -> its trail last time, as text
  let loaded = false;
  function partyChanged() {
    if (!loaded) return;
    let moved = 0;
    for (const g of party().groups) {
      const now = JSON.stringify(trailOf(g));
      const was = trailsSeen.get(g.id);
      trailsSeen.set(g.id, now);
      if (was === undefined || was === now || !trailOf(g).length) continue;
      for (const e of encounters) {
        if (e.group === g.id && offTrail(e)) { moveOntoTrail(e); moved++; }
      }
    }
    if (moved) {
      render();
      toast(`${moved} encounter${moved === 1 ? '' : 's'} moved onto the changed trail. Check ${moved === 1 ? 'it' : 'them'} in the Encounters tab.`, 'success');
    }
  }
  function rememberTrails() {
    for (const g of party().groups) trailsSeen.set(g.id, JSON.stringify(trailOf(g)));
  }

  function setPicking(on) {
    picking = on && !!byId(openId);
    map.getContainer().classList.toggle('measuring', picking);
    if (map.doubleClickZoom) picking ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
  }
  map.on('click', (ev) => {
    if (!picking) return;
    const e = byId(openId);
    if (!e) return;
    e.location = round(snapToTrail([ev.latlng.lat, ev.latlng.lng], trailOf(groupById(e.group))));
    setPicking(false);
    render();
  });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && picking) { setPicking(false); render(); } });
  // the markers show only on this tab; leaving it stops picking and closes the open encounter
  new MutationObserver(() => {
    if (onTab()) { drawMap(); return; }
    if (picking) setPicking(false);
    openId = null;
    render();
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });

  // ---------- Pictures ----------

  // Shrunk in the browser to PICTURE_SIZE on the longest side (WebP, or JPEG)
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    try {
      const scale = Math.min(1, PICTURE_SIZE / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      let blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.82));
      if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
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

  const srcOf = (key, value) => (uploads[key] ? uploads[key].preview
    : /^https:\/\//.test(value) ? value : value ? `${REGION.folder}${value}` : '');

  // Upload / link / remove for one picture. get() and set(v) read and write its value.
  function pictureField(label, key, get, set) {
    const box = h('div', 'enc-picture');
    const src = srcOf(key, get());
    if (src) {
      const img = h('img');
      img.src = src;
      img.alt = '';
      img.addEventListener('error', () => img.replaceWith(h('span', 'party-hint', "This picture can't be shown yet (it may still be going live).")));
      box.append(img);
    }
    const file = h('input');
    file.type = 'file';
    file.accept = 'image/png,image/jpeg,image/webp';
    file.hidden = true;
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const pic = await shrink(f);
        if (uploads[key]) URL.revokeObjectURL(uploads[key].preview);
        uploads[key] = pic;
        const [encId, slot] = key.split('/');
        set(`encounters/${encId}/${slot}.${pic.ext}`);
        render();
      } catch {
        toast("That picture couldn't be read", 'error');
      }
    });
    const row = h('div', 'party-actions');
    row.append(button('Upload a picture', null, () => file.click()));
    if (get() || uploads[key]) {
      row.append(button('Remove', null, () => {
        if (uploads[key]) { URL.revokeObjectURL(uploads[key].preview); delete uploads[key]; }
        set('');
        render();
      }));
    }
    const link = h('input');
    link.type = 'text';
    link.maxLength = 500;
    link.placeholder = 'or paste a picture link (https://…)';
    link.value = /^https:\/\//.test(get()) ? get() : '';
    link.addEventListener('input', () => {
      if (uploads[key]) { URL.revokeObjectURL(uploads[key].preview); delete uploads[key]; }
      set(link.value.trim());
      showStatus();
    });
    link.addEventListener('change', render);
    box.append(file, row, link);
    return field(label, box);
  }

  // ---------- The form ----------

  // A labelled field. One input, select or text box: a <label>, so clicking the name focuses
  // it. Several controls (pictures, ticks, enemies): a plain box, so a click on its empty
  // space doesn't press the first of them.
  function field(label, input) {
    const single = /^(INPUT|SELECT|TEXTAREA)$/.test(input.tagName);
    const box = h(single ? 'label' : 'div', 'party-field');
    box.append(h('span', 'party-field-label', label), input);
    return box;
  }
  function textInput(value, max, placeholder, onInput) {
    const i = h('input');
    i.type = 'text';
    i.maxLength = max;
    i.value = value;
    i.placeholder = placeholder;
    i.addEventListener('input', () => { onInput(i.value); showStatus(); });
    return i;
  }
  function textArea(value, max, rows, placeholder, onInput) {
    const t = h('textarea');
    t.rows = rows;
    t.maxLength = max;
    t.value = value;
    t.placeholder = placeholder;
    t.addEventListener('input', () => { onInput(t.value); showStatus(); });
    return t;
  }

  function where(e) {
    if (!e.location) return 'No spot yet';
    const place = typeof PartyTool !== 'undefined' ? PartyTool.whereIs(e.location) : null;
    return place ? `In ${place}` : `At ${Math.round(e.location[1])}, ${Math.round(e.location[0])}`;
  }

  function form(e, n) {
    const f = h('div', 'party-char-form enc-form');

    const type = h('select');
    for (const [k, v] of Object.entries(ENCOUNTER_TYPES)) type.append(new Option(v, k));
    type.value = e.type;
    type.addEventListener('change', () => {
      e.type = type.value;
      if (e.type === 'combat' && !e.enemies.length) e.enemies.push(newEnemy());
      render();
    });
    f.append(field('Type', type));
    f.append(field('Title (optional)', textInput(e.title, 120, e.type === 'combat' ? 'e.g. Ambush at the ford' : 'e.g. Bargaining with the ferryman', (v) => { e.title = v; })));

    if (chapters.length) {
      const chapter = h('select');
      for (const c of chapters) chapter.append(new Option(c.name.trim() || 'Unnamed', c.id));
      chapter.append(new Option('None', ''));
      chapter.value = e.chapter;
      chapter.addEventListener('change', () => {   // to the end of that one
        e.chapter = chapter.value;
        encounters = [...encounters.filter((x) => x !== e), e];
        folds.set(e.chapter, false);
        render();
      });
      f.append(field('Session / chapter', chapter));
    }

    const group = h('select');
    const groups = party().groups;
    for (const g of groups) group.append(new Option(g.mergedInto ? `${g.label} (rejoined ${groupById(g.mergedInto)?.label || 'another group'})` : g.label, g.id));
    if (!groupById(e.group)) group.append(new Option('A group no longer on the map', e.group));
    group.value = e.group;
    group.addEventListener('change', () => { e.group = group.value; render(); });
    f.append(field('Group', group));

    const spot = h('div', 'enc-spot');
    spot.append(h('span', null, where(e)));
    if (offTrail(e)) {
      const warn = h('div', 'enc-off-trail');
      warn.append(h('span', null, "⚠ This spot isn't on the group's trail."));
      warn.append(button('Move onto the trail', null, () => { moveOntoTrail(e); render(); }));
      spot.append(warn);
    }
    const actions = h('div', 'party-actions');
    const pick = button(picking ? 'Click the trail… (Esc to cancel)' : 'Pick on the trail', picking ? 'btn-primary' : null, () => { setPicking(!picking); render(); });
    actions.append(pick, button("Group's spot now", null, () => {
      const g = groupById(e.group);
      if (!g || !g.location) { toast("That group isn't on the map", 'error'); return; }
      e.location = round(g.location);
      render();
    }));
    spot.append(actions);
    f.append(field('Where it happened', spot));

    const players = h('div', 'enc-players');
    for (const c of party().characters) {
      const lab = h('label', 'party-check');
      const tick = h('input');
      tick.type = 'checkbox';
      tick.checked = e.players.includes(c.id);
      tick.addEventListener('change', () => {
        e.players = tick.checked ? [...e.players, c.id] : e.players.filter((p) => p !== c.id);
        showStatus();
      });
      lab.append(tick, c.name || 'Unnamed character');
      players.append(lab);
    }
    if (!party().characters.length) players.append(h('p', 'party-hint', 'Add characters in the Party tab to tick who was there.'));
    f.append(field('Players involved', players));

    if (e.type === 'combat') {
      const box = h('div', 'enc-enemies');
      e.enemies.forEach((x, i) => {
        const card = h('div', 'enc-enemy');
        card.append(h('div', 'enc-enemy-head', `Enemy ${i + 1}`));
        card.append(field('Name', textInput(x.name, 80, 'e.g. Goblin chief', (v) => { x.name = v; })));
        card.append(field('Description', textArea(x.description, 3000, 3, 'What it is, what it looks like', (v) => { x.description = v; })));
        card.append(pictureField('Picture', `${e.id}/${x.id}`, () => x.picture, (v) => { x.picture = v; }));
        if (e.enemies.length > 1) {
          card.append(button('Remove this enemy', null, () => {
            const key = `${e.id}/${x.id}`;
            if (uploads[key]) { URL.revokeObjectURL(uploads[key].preview); delete uploads[key]; }
            e.enemies = e.enemies.filter((y) => y !== x);
            render();
          }));
        }
        box.append(card);
      });
      box.append(button('+ Another enemy', null, () => { e.enemies.push(newEnemy()); render(); }));
      f.append(field('Enemies', box));
    }

    f.append(field(e.type === 'combat' ? 'What happened, and how it ended' : 'What happened',
      textArea(e.description, 20000, 5, 'A blank line starts a new paragraph', (v) => { e.description = v; })));
    if (e.type !== 'combat') f.append(pictureField('Photo of the encounter', `${e.id}/photo`, () => e.picture, (v) => { e.picture = v; }));

    const dm = notes
      ? textArea(notes[e.id] || '', 20000, 3, "Private: secrets, consequences, what the players don't know", (v) => { notes[e.id] = v; })
      : h('p', 'party-hint', 'Your DM notes load with your private data (toolbar).');
    const dmLab = field('DM notes', dm);
    dmLab.querySelector('.party-field-label').append(' ', h('span', 'dm-private', 'private'));
    f.append(dmLab);

    const del = button('Delete this encounter', null, () => {
      if (!confirm(`Delete encounter ${n}? It stays on the site until you publish.`)) return;
      for (const key of Object.keys(uploads)) if (key.startsWith(`${e.id}/`)) { URL.revokeObjectURL(uploads[key].preview); delete uploads[key]; }
      encounters = encounters.filter((y) => y !== e);
      if (notes) delete notes[e.id];
      openId = null;
      setPicking(false);
      render();
    });
    del.classList.add('party-remove', 'enc-delete');
    f.append(del);
    return f;
  }

  const newEnemy = () => ({ id: newId('e'), name: '', description: '', picture: '' });

  // ---------- List ----------

  function row(e, i) {
    const open = e.id === openId;
    const item = h('div', `party-char enc-item${open ? ' open' : ''}`);
    const top = h('div', 'party-char-top enc-top');
    top.append(h('span', 'encounter-num', String(i + 1)));
    const text = h('div', 'party-char-text');
    const g = groupById(e.group);
    const fallback = e.type === 'combat' && e.enemies.some((x) => x.name.trim())
      ? `Fight with ${e.enemies.map((x) => x.name.trim()).filter(Boolean).join(', ')}` : ENCOUNTER_TYPES[e.type];
    text.append(h('strong', null, e.title.trim() || fallback), h('span', null, `${ENCOUNTER_TYPES[e.type]} · ${g ? g.label : 'no group'}`));
    if (offTrail(e)) text.append(h('span', 'enc-off-trail-tag', '⚠ off the trail'));
    top.append(text);
    // past the first or last of its chapter, it goes on to the next chapter that way
    const near = (d) => (encounters[i + d]?.chapter === e.chapter ? encounters[i + d] : null);
    const nextChapter = (d) => {
      const ids = [...chapters.map((c) => c.id), ...(encounters.some((x) => !x.chapter) ? [''] : [])];
      return ids[ids.indexOf(e.chapter) + d];
    };
    const canMove = (d) => !!near(d) || nextChapter(d) !== undefined;
    const move = (d) => {
      if (near(d)) [encounters[i], encounters[i + d]] = [encounters[i + d], encounters[i]];
      else if (canMove(d)) { e.chapter = nextChapter(d); folds.set(e.chapter, false); }
      render();
    };
    const up = button('↑', 'enc-move', (ev) => { ev.stopPropagation(); move(-1); });
    up.disabled = !canMove(-1);
    up.title = 'Earlier';
    up.setAttribute('aria-label', `Move encounter ${i + 1} earlier`);
    const down = button('↓', 'enc-move', (ev) => { ev.stopPropagation(); move(1); });
    down.disabled = !canMove(1);
    down.title = 'Later';
    down.setAttribute('aria-label', `Move encounter ${i + 1} later`);
    top.append(up, down);
    top.addEventListener('click', () => {
      openId = open ? null : e.id;
      setPicking(false);
      render();
      if (!open && e.location) map.flyTo(e.location, Math.max(map.getZoom(), -1), { duration: 0.6 });
    });
    item.append(top);
    if (open) item.append(form(e, i + 1));
    return item;
  }

  // A session or chapter: its heading (fold, rename, reorder, delete) and its encounters
  function section({ id, list }) {
    const c = chapters.find((x) => x.id === id);
    const at = chapters.indexOf(c);
    const box = h('section', 'chapter');
    const head = h('div', 'chapter-head');
    const toggle = h('button', 'chapter-toggle');
    toggle.type = 'button';
    toggle.append(icon('chevron'));
    toggle.setAttribute('aria-label', `Show or hide ${c ? c.name.trim() || 'this chapter' : 'the encounters without a chapter'}`);
    toggle.addEventListener('click', () => {
      const on = !folds.has(id);
      folds.set(id, on);
      foldChapter(box, toggle, on);
      if (on && list.some((e) => e.id === openId)) {   // its open encounter closes with it
        openId = null;
        setPicking(false);
        setTimeout(render, 260);
      }
      drawMap();
    });
    head.append(toggle);
    if (c) {
      const name = h('input', 'chapter-name');
      name.type = 'text';
      name.maxLength = 80;
      name.value = c.name;
      name.placeholder = 'Name this session or chapter';
      name.setAttribute('aria-label', 'Name of this session or chapter');
      name.addEventListener('input', () => { c.name = name.value; showStatus(); });
      name.addEventListener('change', () => { if (openId) render(); });   // its form lists the names
      name.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') name.blur(); });
      head.append(name, h('span', 'chapter-count', String(list.length)));
      const step = (d, sign, title) => {
        const b = button(sign, 'enc-move', () => {
          [chapters[at], chapters[at + d]] = [chapters[at + d], chapters[at]];
          render();
        });
        b.disabled = !chapters[at + d];
        b.title = title;
        b.setAttribute('aria-label', `Move ${c.name.trim() || 'this chapter'} ${title.toLowerCase()}`);
        return b;
      };
      const del = button('✕', 'enc-move', () => {
        const n = list.length;
        if (n && !confirm(`Delete "${c.name.trim() || 'this chapter'}"? Its ${n === 1 ? 'encounter stays' : `${n} encounters stay`}, without a chapter.`)) return;
        chapters = chapters.filter((x) => x !== c);
        list.forEach((e) => { e.chapter = ''; });
        folds.set(id, false);
        render();
      });
      del.title = 'Delete';
      del.setAttribute('aria-label', `Delete ${c.name.trim() || 'this chapter'}`);
      head.append(step(-1, '↑', 'Earlier'), step(1, '↓', 'Later'), del);
    } else head.append(h('span', 'chapter-name', 'Not in a chapter'), h('span', 'chapter-count', String(list.length)));
    const body = h('div', 'chapter-body');
    const inner = h('div', 'chapter-inner');
    inner.append(...list.map((e) => row(e, encounters.indexOf(e))));
    if (!list.length) inner.append(h('p', 'party-hint', 'Nothing here yet. Players see it once it has an encounter.'));
    body.append(inner);
    box.append(head, body);
    foldChapter(box, toggle, folds.has(id));
    return box;
  }

  el('encChapterBtn').addEventListener('click', () => {
    const first = !chapters.length && encounters.length;
    const n = 1 + Math.max(0, ...chapters.map((c) => Number(c.name.match(/^Session (\d+)/i)?.[1] || 0)));
    const c = { id: newId('ch'), name: `Session ${n}` };
    chapters.push(c);
    if (first) encounters.forEach((e) => { e.chapter = c.id; });   // everything so far goes in the first
    render();
    const names = listBox.querySelectorAll('input.chapter-name');
    names[names.length - 1].focus();
    names[names.length - 1].select();
    if (first) toast('Your encounters so far are in it. Add the next session, then move the later ones on.', 'success');
  });

  el('encAddBtn').addEventListener('click', () => {
    const groups = party().groups.filter((g) => !g.mergedInto && g.location);
    if (!groups.length) { toast('Put a group on the map first (Party tab)', 'error'); return; }
    const last = byId(openId) || encounters[encounters.length - 1];
    // in the chapter being worked on, or the latest
    const chapter = byId(openId)?.chapter || chapters[chapters.length - 1]?.id || '';
    const g = (last && groups.find((x) => x.id === last.group)) || groups[0];
    const e = {
      id: newId('enc'), type: 'combat', title: '', chapter, group: g.id, location: round(g.location),
      players: g.members.slice(), description: '', picture: '', enemies: [newEnemy()],
    };
    encounters.push(e);
    folds.set(chapter, false);
    openId = e.id;
    setPicking(false);
    render();
    listBox.querySelector('.enc-item.open select')?.focus();
  });

  // ---------- Status, drawing, publishing ----------

  function showStatus() {
    status.replaceChildren(encounters.length
      ? `${encounters.length} encounter${encounters.length === 1 ? '' : 's'}, in the order they happened.`
      : 'No encounters yet. Add one where a group stands, then move it along the trail if it happened earlier.');
    if (!same()) status.append(h('strong', 'party-unpublished', ' Not published yet.'));
    el('encPublishBtn').disabled = same();
  }

  function render() {
    const scroll = listBox.parentElement.scrollTop;
    const sections = encounterSections(encounters, chapters);
    encounters = sections.flatMap((s) => s.list);
    const open = byId(openId);
    if (open) folds.set(open.chapter, false);   // never open out of sight
    listBox.replaceChildren(...(chapters.length ? sections.map(section) : encounters.map(row)));
    listBox.parentElement.scrollTop = scroll;
    showStatus();
    drawMap();
  }

  const dialog = h('dialog', 'site-dialog');
  document.body.append(dialog);
  dialog.addEventListener('click', (ev) => { if (ev.target === dialog) dialog.close(); });

  const body = () => ({
    world: REGION_KEY, chapters: cleanChapters(), encounters: encounters.map(clean), privateIncluded: !!notes, notes: notes || undefined,
    pictures: Object.fromEntries(Object.entries(uploads).map(([k, u]) => [k, { data: u.data, ext: u.ext }])),
  });

  // Can the encounters be published as they are? If not, shows what to fix and says no.
  function readyToPublish() {
    setPicking(false);
    if (chapters.some((c) => !c.name.trim())) {
      toast('Give every session or chapter a name', 'error');
      [...listBox.querySelectorAll('input.chapter-name')].find((i) => !i.value.trim())?.focus();
      return false;
    }
    const noSpot = encounters.find((e) => !e.location);
    if (noSpot) { openId = noSpot.id; render(); toast('Give every encounter a spot on the map', 'error'); return false; }
    const unnamed = encounters.find((e) => e.type === 'combat' && clean(e).enemies.some((x) => !x.name));
    if (unnamed) { openId = unnamed.id; render(); toast('Give every enemy a name', 'error'); return false; }
    if (JSON.stringify(body()).length > MAX_REQUEST) {
      toast('Too many new pictures to send at once: publish a few, then the rest', 'error');
      return false;
    }
    return true;
  }

  // Publish the encounters now (also used by the Party tab, to publish both together)
  async function publishNow() {
    const out = await DMAuth.post(SAVE_URL, body());
    // uploaded pictures are on the site now; keep showing the previews until it's redeployed
    for (const k of Object.keys(uploads)) delete uploads[k];
    encounters.forEach((e) => { e.title = e.title.trim(); });
    chapters.forEach((c) => { c.name = c.name.trim(); });
    published = snapshot();
    render();
    return out;
  }

  el('encPublishBtn').addEventListener('click', () => {
    if (!readyToPublish()) return;
    // The encounters sit on the party's trails: offer to publish the party's changes too
    const partyPending = typeof PartyTool !== 'undefined' && PartyTool.unpublished();
    let both = null;
    const fields = [];
    if (partyPending) {
      const lab = h('label', 'confirm-remove');
      both = h('input');
      both.type = 'checkbox';
      both.checked = true;
      lab.append(both, " Publish the party's changes too (its trails and groups), so the encounters sit on the trails players see");
      fields.push(lab);
    }
    dialog.replaceChildren();
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    const { form: f, submit } = DMAuth.actionForm({
      label: 'Publish',
      fields,
      check: () => (both && both.checked && !PartyTool.readyToPublish() ? 'Fix what the Party tab shows first, or untick publishing the party.' : null),
      action: async () => {
        // the party first, so its trails are live when the encounters on them are
        if (both && both.checked) await PartyTool.publishNow();
        try {
          return same() ? { unchanged: true } : await publishNow();
        } catch (err) {
          if (both && both.checked) throw new Error(`The party was published, but the encounters weren't: ${err.message}`);
          throw err;
        }
      },
      onDone: (out) => {
        dialog.close();
        toast(both && both.checked ? 'Party and encounters published' : out.unchanged ? 'The map already shows this' : 'Encounters published', 'success');
      },
    });
    const n = encounters.length;
    dialog.append(close, h('h2', 'dialog-title', `Publish encounters on ${REGION.name}'s map`),
      h('p', 'dialog-text', `${n} encounter${n === 1 ? '' : 's'} players can read from the Encounters button on the world map, in a minute or two.${notes ? ' Your DM notes on them stay private.' : ''}`), f);
    dialog.showModal();
    setTimeout(() => submit.focus(), 0);
  });

  // ---------- Load ----------

  const tidy = (e) => ({
    id: String(e.id), type: ENCOUNTER_TYPES[e.type] ? e.type : 'social', title: String(e.title || ''), chapter: String(e.chapter || ''), group: String(e.group || ''),
    location: Array.isArray(e.location) ? e.location : null, players: Array.isArray(e.players) ? e.players.map(String) : [],
    description: String(e.description || ''), picture: String(e.picture || ''),
    enemies: Array.isArray(e.enemies) ? e.enemies.map((x) => ({ id: String(x.id), name: String(x.name || ''), description: String(x.description || ''), picture: String(x.picture || '') })) : [],
  });

  fetch(REGION.encounters, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((saved) => {
      encounters = (saved && Array.isArray(saved.encounters) ? saved.encounters : []).filter((e) => e && e.id).map(tidy);
      chapters = (saved && Array.isArray(saved.chapters) ? saved.chapters : []).filter((c) => c && c.id).map((c) => ({ id: String(c.id), name: String(c.name || '') }));
      encounters.forEach((e) => { if (!chapters.some((c) => c.id === e.chapter)) e.chapter = ''; });
      encounters = encounterSections(encounters, chapters).flatMap((s) => s.list);
      published = snapshot();
      loaded = true;
      rememberTrails();   // the trails as they are now; only later changes move encounters
      render();
    });

  // Called by dm-notes.js once the private data has loaded
  function unlockNotes(loaded) {
    const wasSame = same();
    notes = { ...(loaded || {}) };
    if (wasSame) published = snapshot();
    render();
  }

  // group names may have changed in the Party tab
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { if (t.dataset.tab === 'encounters') render(); }));

  render();
  return {
    get active() { return picking; },
    unpublished: () => !same(),
    unlockNotes,
    partyChanged,
    readyToPublish,
    publishNow,
  };
})();
