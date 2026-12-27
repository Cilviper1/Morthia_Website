// Encounters on a world map: the events along the party's trails, from
// worlds/<World>/encounters.json (set in the editor's Encounters tab).
// An Encounters button (crossed swords), under the party's flag and above the factions,
// opens the list in the side panel: every encounter in campaign order, numbered from 1,
// with a filter by group (a group's history includes the encounters of groups that
// rejoined it). While the list or an encounter is open, markers show where each one
// happened, with an icon for its kind (ENCOUNTER_ICONS, regions.js). Choosing one zooms the map to its spot and shows what happened: the
// players involved, the enemies (combat) or a photo (the other kinds), and the
// description, with Previous / Next through the chain of events.
// If the DM has sorted them into sessions or chapters, the list has a heading for each, which
// folds it away along with its markers.
// DM notes on encounters are private: they're only in the editor.
// Clicking the button again while they're open closes the side panel.
// Used by renderMap.js once the party has loaded: EncounterLog.add(map, region, { showInSidebar,
// onSidebarLeave, closeSidebar, openPicture, openPhoto, linkLore, visit }). Group and character names come
// from the party (PartyLayer.groups(), PartyLayer.characters()).
//
// PLANNED: a link to one encounter (?encounter=3), like the links to one place.

const EncounterLog = (() => {
  const h = makeEl;

  async function add(map, region, opts) {
    let data = null;
    try {
      const res = await fetch(region.encounters, { cache: 'no-cache' });
      if (res.ok) data = await res.json();
    } catch { /* no encounters file */ }
    const chapters = (data && Array.isArray(data.chapters) ? data.chapters : []).filter((c) => c && c.id);
    const valid = (data && Array.isArray(data.encounters) ? data.encounters : [])
      .filter((e) => e && e.id && Array.isArray(e.location) && ENCOUNTER_TYPES[e.type]);
    const all = encounterSections(valid, chapters)
      .flatMap((s) => s.list.map((e) => ({ ...e, chapter: s.id })))
      .map((e, i) => ({ ...e, n: i + 1 }));   // numbered in campaign order
    const chaptered = all.some((e) => e.chapter);
    const chapterName = (id) => chapters.find((c) => c.id === id)?.name || 'Other encounters';
    const folds = chapterFolds(region.name);
    if (!all.length) return;

    const PL = typeof PartyLayer !== 'undefined' ? PartyLayer : null;
    const groups = PL ? PL.groups() : [];
    const characters = PL ? PL.characters() : {};
    const groupById = (id) => groups.find((g) => g.id === id);
    const groupName = (id) => groupById(id)?.label || 'A group no longer on the map';
    // Groups whose history ends up in g: g itself and every group that rejoined it, however far back
    function lineOf(id) {
      const out = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const g of groups) if (g.mergedInto && out.has(g.mergedInto) && !out.has(g.id)) { out.add(g.id); grew = true; }
      }
      return out;
    }

    let filter = '';          // a group id, or '' for every group
    let shownList = all;      // the encounters the filter lets through, in order
    let current = null;       // the encounter being shown, or null for the list
    let markers = [];
    const applyFilter = () => {
      const line = filter ? lineOf(filter) : null;
      shownList = line ? all.filter((e) => line.has(e.group)) : all;
    };

    // ---------- Markers ----------

    function showMarkers() {
      hideMarkers();
      const inView = all.filter((e) => !chaptered || !folds.has(e.chapter) || (current && current.id === e.id));   // not the folded chapters'
      markers = inView.map((e) => {
        const on = current && current.id === e.id;
        const dim = !shownList.includes(e);
        const m = L.marker(e.location, {
          icon: L.divIcon({
            className: '',
            html: `<div class="encounter-marker${on ? ' current' : ''}${dim ? ' dim' : ''}">${iconMarkup(ENCOUNTER_ICONS[e.type])}</div>`,
            iconSize: [28, 28], iconAnchor: [14, 14],
          }),
          keyboard: true, title: `${e.n}. ${label(e)}`, alt: `Encounter ${e.n}: ${ENCOUNTER_TYPES[e.type]}`,
          zIndexOffset: on ? 1000 : 0,
        });
        m.on('click', () => openOne(e));
        return m.addTo(map);
      });
    }
    // The side panel shows the encounters (list or one) until something replaces it or it closes
    let showing = false;
    function leave() { showing = false; hideMarkers(); }

    function hideMarkers() {
      markers.forEach((m) => map.removeLayer(m));
      markers = [];
    }

    // ---------- Words ----------

    function label(e) {
      if (e.title) return e.title;
      if (e.type === 'combat' && e.enemies && e.enemies.length) return `Fight with ${e.enemies.map((x) => x.name).join(', ')}`;
      const first = String(e.description || '').split(/\n/)[0].trim();
      return first ? (first.length > 60 ? `${first.slice(0, 57)}…` : first) : ENCOUNTER_TYPES[e.type];
    }
    function picSrc(p) {
      if (!p) return '';
      return /^https:\/\//.test(p) ? p : `${region.folder}${p}`;
    }
    // A clickable picture: enemies open in the portrait frame, photos in the location map pop-up
    function picture(src, title, kind) {
      const b = h('button', `encounter-pic encounter-pic-${kind}`);
      b.type = 'button';
      b.setAttribute('aria-label', `Show the picture of ${title}`);
      const img = h('img');
      img.src = src;
      img.alt = title;
      img.loading = 'lazy';
      img.addEventListener('error', () => b.remove());
      b.append(img);
      b.addEventListener('click', () => (kind === 'enemy' ? opts.openPicture(title, src) : opts.openPhoto(title, src)));
      return b;
    }

    // ---------- The list ----------

    function openList() {
      opts.visit?.({ id: 'encounters', name: 'all encounters', open: openList });   // for the panel's < > (regions.js)
      current = null;
      applyFilter();
      const title = h('div', 'sidebar-title-row');
      title.append(h('h3', null, 'Encounters'));
      const intro = h('h4', null, `${shownList.length} of ${all.length} encounter${all.length === 1 ? '' : 's'}, in the order they happened`);
      const nodes = [title, intro];

      const withEncounters = groups.filter((g) => all.some((e) => lineOf(g.id).has(e.group)));
      if (withEncounters.length > 1) {
        const lab = h('label', 'encounter-filter');
        lab.append(h('span', null, 'Group'));
        const sel = h('select');
        sel.append(new Option('Every group', ''));
        for (const g of withEncounters) sel.append(new Option(g.merged ? `${g.label} (rejoined ${groupName(g.mergedInto)})` : g.label, g.id));
        sel.value = filter;
        sel.addEventListener('change', () => { filter = sel.value; openList(); });
        lab.append(sel);
        nodes.push(lab);
      }

      const listOf = (encounters) => {
        const list = h('ol', 'encounter-list');
        list.append(...encounters.map(rowOf));
        return list;
      };
      const rowOf = (e) => {
        const li = h('li');
        const b = h('button', 'encounter-row');
        b.type = 'button';
        b.append(h('span', 'encounter-num', String(e.n)));
        const text = h('span', 'encounter-row-text');
        text.append(h('strong', null, label(e)), h('span', null, `${ENCOUNTER_TYPES[e.type]} · ${groupName(e.group)}`));
        const kind = h('span', 'encounter-row-icon');   // the same icon as its marker on the map
        kind.append(icon(ENCOUNTER_ICONS[e.type]));
        b.append(text, kind);
        b.addEventListener('click', () => openOne(e));
        li.append(b);
        return li;
      };
      if (!shownList.length) {
        const none = h('ol', 'encounter-list');
        none.append(h('li', 'encounter-none', 'No encounters for this group yet.'));
        nodes.push(none);
      } else if (!chaptered) nodes.push(listOf(shownList));
      else {
        for (const s of encounterSections(shownList, chapters)) if (s.list.length) nodes.push(chapterOf(s, listOf(s.list)));
      }
      opts.showInSidebar(...nodes);
      opts.onSidebarLeave(leave);
      showing = true;
      showMarkers();
    }

    // A session or chapter: its heading folds its encounters away, and their markers
    function chapterOf({ id, list }, rows) {
      const box = h('section', 'chapter');
      const head = h('button', 'chapter-head chapter-toggle');
      head.type = 'button';
      head.append(icon('chevron'), h('span', 'chapter-name', chapterName(id)), h('span', 'chapter-count', String(list.length)));
      const body = h('div', 'chapter-body');
      const inner = h('div', 'chapter-inner');
      inner.append(rows);
      body.append(inner);
      box.append(head, body);
      foldChapter(box, head, folds.has(id));
      head.addEventListener('click', () => {
        folds.set(id, !folds.has(id));
        foldChapter(box, head, folds.has(id));
        showMarkers();
      });
      return box;
    }

    // ---------- One encounter ----------

    function openOne(e) {
      opts.visit?.({ id: `encounter:${e.id}`, name: label(e), open: () => openOne(e) });
      if (!shownList.includes(e)) { filter = ''; applyFilter(); }
      current = e;
      const at = shownList.indexOf(e);
      const nodes = [];

      const nav = h('div', 'encounter-nav');
      const step = (text, to, side) => {
        const b = h('button', `btn btn-secondary btn-small encounter-${side}`, text);
        b.type = 'button';
        b.disabled = !to;
        if (to) b.addEventListener('click', () => openOne(to));
        return b;
      };
      const back = h('button', 'btn btn-secondary btn-small encounter-back', '☰ All encounters');
      back.type = 'button';
      back.addEventListener('click', openList);
      nav.append(step('← Previous', shownList[at - 1], 'prev'), back, step('Next →', shownList[at + 1], 'next'));
      nodes.push(nav);

      const title = h('div', 'sidebar-title-row');
      title.append(h('h3', null, label(e)));
      nodes.push(title);
      const g = groupById(e.group);
      const who = g && g.merged ? `${g.label}, who later rejoined ${groupName(g.mergedInto)}` : groupName(e.group);
      nodes.push(h('h4', null, `${e.chapter ? `${chapterName(e.chapter)} · ` : ''}Encounter ${e.n} of ${all.length} · ${ENCOUNTER_TYPES[e.type]} · ${who}`));

      const players = (e.players || []).map((id) => characters[id]).filter(Boolean);
      if (players.length) {
        const box = h('div', 'encounter-section');
        box.append(h('h5', null, 'Players involved'));
        const row = h('div', 'encounter-players');
        for (const c of players) {
          const chip = h('span', 'encounter-player');
          const src = /^https:\/\//.test(c.portrait || '') ? c.portrait : c.portrait ? `${region.folder}${c.portrait}` : '';
          const pic = h('span', 'encounter-player-pic');
          if (src) {
            const img = h('img');
            img.src = src;
            img.alt = '';
            img.loading = 'lazy';
            img.addEventListener('error', () => pic.replaceChildren(icon('person')));
            pic.append(img);
          } else pic.append(icon('person'));
          chip.append(pic, h('span', null, c.name));
          row.append(chip);
        }
        box.append(row);
        nodes.push(box);
      }

      if (e.type === 'combat' && e.enemies && e.enemies.length) {
        const box = h('div', 'encounter-section');
        box.append(h('h5', null, e.enemies.length === 1 ? 'Enemy' : 'Enemies'));
        for (const x of e.enemies) {
          const card = h('div', 'encounter-enemy');
          const src = picSrc(x.picture);
          if (src) card.append(picture(src, x.name, 'enemy'));
          const text = h('div', 'encounter-enemy-text');
          text.append(h('strong', null, x.name));
          if (x.description) text.append(descriptionParagraphs(x.description));
          card.append(text);
          box.append(card);
        }
        nodes.push(box);
      }
      if (e.type !== 'combat' && e.picture) nodes.push(picture(picSrc(e.picture), label(e), 'photo'));

      if (e.description) {
        const box = h('div', 'encounter-section sidebar-description');
        box.append(h('h5', null, e.type === 'combat' ? 'What happened, and how it ended' : 'What happened'));
        box.append(descriptionParagraphs(e.description));
        if (opts.linkLore) opts.linkLore(box);   // place names become links (linked lore)
        nodes.push(box);
      }

      opts.showInSidebar(...nodes);
      opts.onSidebarLeave(leave);
      showing = true;
      showMarkers();
      // wait for the side panel to open, so the map knows its new size, then glide there
      setTimeout(() => {
        map.invalidateSize();
        map.flyTo(e.location, Math.max(map.getZoom(), -1), { duration: 0.8 });
      }, 350);
    }

    // ---------- Button: under the party's flag, above the factions ----------

    const button = h('button', 'measure-btn icon-only encounter-btn');
    button.type = 'button';
    iconLabel(button, 'swords');   // icon only; its label flows out on hover
    button.setAttribute('aria-label', 'Encounters');
    const box = h('div', 'leaflet-bar measure-control');
    box.append(button);
    hoverLabel(button, 'Encounters', 'right', box);
    // opens the list; when the encounters are already open, closes the side panel
    button.addEventListener('click', (e) => { e.stopPropagation(); if (showing) opts.closeSidebar(); else openList(); });
    ['dblclick', 'mousedown', 'pointerdown'].forEach((t) => button.addEventListener(t, (e) => e.stopPropagation()));
    const Control = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => box });
    map.addControl(new Control());
    // straight after the party's button if there is one (the factions stay last: factions.js)
    const corner = box.parentNode;
    const partyBox = corner && corner.querySelector('.party-btn')?.closest('.leaflet-control');
    if (partyBox) partyBox.after(box);
  }

  return { add };
})();
