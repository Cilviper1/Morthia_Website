// The party on a world map, from worlds/<World>/party.json (set in the editor's Party tab):
// one ⚑ marker per group with its name, and each group's trail (dashed, in the group's colour). Groups that split
// off branch from where they left; groups that rejoined keep their trail, with no marker.
// Clicking a group opens its members in the side panel: portrait, name, race, class(es)
// and level, a short description and a link to their character sheet.
// The Party button (flag icon, with the other buttons on the left):
//   groups shown, not framed   -> fly to them, zoomed in as far as keeps every group on screen
//                                 (one group: centred on it, close up)
//   groups shown and framed    -> hide them (markers and trails)
//   groups hidden              -> show them again and fly to them
// With more than one group, hovering it (or reaching it with the keyboard, or a tap) flies out
// a button per group, above and below it, joined up by short lines behind them: click one to
// go to just that group (see "One group at a time").
// Used by renderMap.js: PartyLayer.add(map, region, { showInSidebar, openPicture, visit }). PartyLayer.hidden()
// and PartyLayer.groups() tell save-view.js what to draw in a saved picture; groups() and
// characters() also give encounters.js the groups and who's who.
// Older party.json files ({ label, location, route }) read as a single group.

const PartyLayer = (() => {
  const TRAIL = '#ffd166';   // a trail's colour unless the DM chose one (editor's Party tab)
  let hidden = false;
  let groups = [];        // the groups, as read (mergedInto: rejoined another, trail only)
  let characters = {};    // id -> character
  const START_FILL = '#162d35';   // inside of the ring where a trail begins
  let openPicture = null; // shows a portrait full size (renderMap.js)

  function read(saved) {
    if (saved && Array.isArray(saved.groups)) {
      return {
        groups: saved.groups.filter((g) => g && Array.isArray(g.location)).map((g) => ({
          id: String(g.id), label: g.label || 'The party', color: /^#[0-9a-f]{6}$/i.test(g.color || '') ? g.color : TRAIL, location: g.location,
          route: Array.isArray(g.route) ? g.route : [], members: Array.isArray(g.members) ? g.members.map(String) : [],
          merged: !!g.mergedInto, mergedInto: g.mergedInto ? String(g.mergedInto) : null,
        })),
        characters: Array.isArray(saved.characters) ? saved.characters : [],
      };
    }
    if (saved && Array.isArray(saved.location)) {
      return { groups: [{ id: 'g-party', label: saved.label || 'The party', color: TRAIL, location: saved.location, route: Array.isArray(saved.route) ? saved.route : [], members: [], merged: false }], characters: [] };
    }
    return { groups: [], characters: [] };
  }

  const h = makeEl;

  // "Half-elf · Fighter 5 / Wizard 2 · Level 7"
  function summary(c) {
    const classes = (c.classes || []).filter((k) => k && k.name).map((k) => `${k.name}${k.level ? ` ${k.level}` : ''}`);
    const level = (c.classes || []).reduce((s, k) => s + (Number(k && k.level) || 0), 0);
    return [c.race, classes.join(' / '), level ? `Level ${level}` : ''].filter(Boolean).join(' · ');
  }

  // The side panel for one group: who's in it
  function panel(g, region) {
    const title = h('div', 'sidebar-title-row');
    title.append(h('h3', null, g.label));
    const members = g.members.map((id) => characters[id]).filter(Boolean);
    const intro = h('h4', null, members.length ? `${members.length} ${members.length === 1 ? 'adventurer' : 'adventurers'}` : 'The party');
    const list = h('div', 'party-members');
    if (!members.length) list.append(h('p', 'party-empty', 'No one is listed in this group yet.'));
    for (const c of members) {
      const card = h('article', 'party-member');
      const src = /^https:\/\//.test(c.portrait || '') ? c.portrait : c.portrait ? `${region.folder}${c.portrait}` : '';
      // A portrait opens full size in the same pop-up as the location maps
      const pic = h(src && openPicture ? 'button' : 'div', 'party-member-portrait');
      if (src) {
        const img = h('img');
        img.src = src;
        img.alt = `Portrait of ${c.name}`;
        img.loading = 'lazy';
        img.addEventListener('error', () => {
          pic.replaceChildren(icon('person'));
          if (pic.tagName === 'BUTTON') { pic.disabled = true; pic.removeAttribute('aria-label'); }
        });
        pic.append(img);
        if (pic.tagName === 'BUTTON') {
          pic.type = 'button';
          pic.setAttribute('aria-label', `Show ${c.name}'s portrait`);
          pic.addEventListener('click', () => openPicture(c.name, src));
        }
      } else {
        pic.append(icon('person'));
      }
      const text = h('div', 'party-member-text');
      text.append(h('h5', null, c.name));
      const line = summary(c);
      if (line) text.append(h('p', 'party-member-summary', line));
      card.append(pic, text);
      if (c.description) {
        const desc = h('div', 'party-member-description');
        desc.append(descriptionParagraphs(c.description));
        card.append(desc);
      }
      if (c.link) {
        let host = '';
        try { host = new URL(c.link).hostname; } catch { /* not a link */ }
        if (host) {
          const a = h('a', 'btn btn-secondary btn-small party-member-link');
          a.href = c.link;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          iconLabel(a, 'link', /dndbeyond\.com$/.test(host) ? 'D&D Beyond' : 'Character sheet');
          card.append(a);
        }
      }
      list.append(card);
    }
    return [title, intro, list];
  }

  // ---------- One group at a time ----------
  // The fly-out buttons, one per group (the group's name), in name order: the first
  // above the party button, and all the rest in a list going down below it.
  // They stay out while the pointer is on them or the party button, with a moment's grace to
  // cross the gaps between, and after a click, so another group can be picked straight away.
  // Moving onto another of the map's buttons puts them away at once.
  // With one group there are no fly-outs (an empty list), but the party button's own label
  // comes and goes the same way, so the pointer can reach it and click it.
  // They sit beside the map's buttons, in line with the party button's own label, where the
  // neighbouring buttons' labels show too, so they wait a moment before opening: passing over
  // on the way to another button doesn't set them off.
  const PICK = 34, GAP = 5, LEFT = 40;   // a button's height, the space between, how far right (px; style.css .party-picks)
  const TUCK = 3;                        // how far the lines' ends go under the buttons (px)
  function groupPicks(box, button, list, go) {
    const sorted = list.slice().sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const picks = h('div', 'party-picks');
    picks.setAttribute('role', 'group');
    picks.setAttribute('aria-label', 'Go to one group');
    const items = sorted.map((g) => {
      const b = h('button', 'party-pick');
      b.type = 'button';
      b.setAttribute('aria-label', `Go to ${g.label}`);
      b.append(h('span', 'party-pick-name', g.label));
      b.addEventListener('click', () => go(g));
      return b;
    });
    const space = h('span', 'party-picks-space');   // where the party button is
    const NS = 'http://www.w3.org/2000/svg';
    const lines = document.createElementNS(NS, 'svg');
    lines.setAttribute('class', 'party-pick-lines');
    lines.setAttribute('aria-hidden', 'true');
    box.append(picks, lines);
    box.classList.add('has-picks');   // its own label then comes out with them (style.css)

    // Put them in their places (only when the places change: elements just added to the page
    // don't animate, so doing it at every opening made the buttons pop in ahead of the lines)
    let placed = -1;
    function arrange() {
      const above = box.offsetTop >= PICK + GAP ? 1 : 0;   // one above (none if the map's top is in the way), the rest below
      if (above === placed) return;
      placed = above;
      picks.replaceChildren(...items.slice(0, above), space, ...items.slice(above));
      picks.style.top = `${-above * (PICK + GAP)}px`;
      lines.replaceChildren();
      const mid = PICK / 2;
      const draw = (x1, y1, x2, y2) => {
        // drawn twice: a wider white one, then the line itself on top, leaving a white border down each side
        for (const cls of ['edge', 'core']) {
          const line = document.createElementNS(NS, 'line');
          for (const [k, v] of Object.entries({ class: cls, x1, y1, x2, y2 })) line.setAttribute(k, v);
          lines.append(line);
        }
      };
      items.forEach((b, i) => {
        // steps from the party button: -1 is just above it, 1 just below, and so on
        const step = i < above ? i - above : i - above + 1, dir = Math.sign(step);
        b.style.setProperty('--from', `${-step * (PICK + GAP)}px`);   // they slide out from the party button
        const y = mid + step * (PICK + GAP);
        if (Math.abs(step) === 1) {
          // the nearest above and below: at 45 degrees from the party button's edge to the name's
          // left side, near its corner, which keeps it clear of the map's other buttons
          const run = 10;
          draw(LEFT - run - TUCK, mid + dir * (mid - TUCK), LEFT + TUCK, mid + dir * (mid + run + TUCK));
        } else {
          // the rest: straight down from the name before (on whole pixels, so the borders stay crisp)
          draw(LEFT + 12.5, y - dir * (PICK + GAP - mid + TUCK), LEFT + 12.5, y - dir * (mid - TUCK));
        }
      });
      void picks.offsetWidth;   // settle in the closed position first, so the opening animates from it
    }

    let timer = 0, hovered = false;
    function open(on, wait = 0) {
      clearTimeout(timer);
      if (on === box.classList.contains('picking')) return;
      const apply = () => { if (on) arrange(); box.classList.toggle('picking', on); };
      if (wait) timer = setTimeout(apply, wait); else apply();
    }
    const mouse = (e) => e.pointerType === 'mouse' || e.pointerType === 'pen';
    box.addEventListener('pointerenter', (e) => { if (mouse(e)) { hovered = true; open(true, items.length ? 110 : 0); } });
    box.addEventListener('pointerleave', (e) => { if (mouse(e)) { hovered = false; open(false, 220); } });
    // onto another of the map's buttons: away at once, no grace, so its own label isn't kept waiting
    document.addEventListener('pointerover', (e) => {
      if (!mouse(e) || !box.classList.contains('picking')) return;
      const control = e.target.closest && e.target.closest('.leaflet-control');
      if (control && control !== box) open(false);
    });
    // touch: a tap on the party button brings them out, a tap anywhere else puts them away
    document.addEventListener('pointerdown', (e) => { if (!mouse(e)) open(box.contains(e.target)); }, true);
    // keyboard: out while the focus is on the party button or one of them; Esc puts them away
    let quiet = false;
    box.addEventListener('focusin', (e) => { if (!quiet && e.target.matches(':focus-visible')) open(true); });
    box.addEventListener('focusout', (e) => { if (!hovered && !box.contains(e.relatedTarget)) open(false); });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !box.classList.contains('picking')) return;
      e.stopPropagation();
      if (picks.contains(document.activeElement)) { quiet = true; button.focus(); quiet = false; }
      open(false);
    });
    arrange();
  }

  async function add(map, region, { showInSidebar, openPicture: showPicture, visit } = {}) {
    openPicture = showPicture || null;
    let saved = null;
    try {
      const res = await fetch(region.party, { cache: 'no-cache' });
      if (res.ok) saved = await res.json();
    } catch { /* no party file */ }
    const data = read(saved);
    groups = data.groups;
    characters = Object.fromEntries(data.characters.filter((c) => c && c.id).map((c) => [String(c.id), c]));
    const onMap = groups.filter((g) => !g.merged);
    if (!onMap.length) return;

    const openGroup = (g) => {
      if (!showInSidebar) return;
      if (visit) visit({ id: `group:${g.id}`, name: g.label, open: () => openGroup(g) });
      showInSidebar(...panel(g, region));
    };
    const layers = [];
    for (const g of groups) {
      if (g.route.length) {
        layers.push(L.polyline([...g.route, g.location], {
          color: g.color, weight: 3, opacity: g.merged ? 0.6 : 0.9, dashArray: '2 8', lineCap: 'round', interactive: false,
        }));
        // where the trail begins: a ring in the trail's colour
        layers.push(L.circleMarker(g.route[0], {
          radius: 6, color: g.color, weight: 3, opacity: g.merged ? 0.6 : 1,
          fillColor: START_FILL, fillOpacity: g.merged ? 0.6 : 1, interactive: false,
        }));
      }
      if (g.merged) continue;
      const marker = L.marker(g.location, {
        icon: L.divIcon({ className: '', html: `<div class="party-marker is-clickable">${iconMarkup('flag')}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
        keyboard: true, title: `${g.label}: who's here`, alt: g.label,
      });
      marker.bindTooltip(g.label, { permanent: true, direction: 'top', offset: [0, -16], className: 'party-label' });
      marker.on('click', (e) => {
        // while measuring, a click on the party adds a point to the route instead (measure.js)
        if (typeof MeasureTool !== 'undefined' && MeasureTool.active) { map.fire('click', { latlng: e.latlng }); return; }
        openGroup(g);
      });
      layers.push(marker);
    }
    layers.forEach((l) => l.addTo(map));

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only party-btn';
    iconLabel(button, 'flag');   // icon only (the welcome page explains it); its label flows out on hover
    button.setAttribute('aria-label', 'Party');
    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control party-control';
    box.append(button);
    const labelCtl = hoverLabel(button, '', 'right', box);

    // The closest view with every group on screen: { center, zoom }. Room is kept round the
    // edges for the markers' names and the map's buttons. The zoom is exact, not rounded down
    // to one of the map's zoom steps, so they fill as much of the screen as they can.
    function fitAll() {
      const size = map.getSize();
      const room = (px, side) => Math.min(px, side * 0.25);   // small screens: less
      const left = room(110, size.x), right = room(90, size.x), top = room(70, size.y), bottom = room(40, size.y);
      const pts = onMap.map((g) => map.project(g.location, 0));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const scale = Math.min((size.x - left - right) / Math.max(maxX - minX, 1e-6), (size.y - top - bottom) / Math.max(maxY - minY, 1e-6));
      const zoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getScaleZoom(scale, 0)));
      const px = map.getZoomScale(zoom, 0);   // screen pixels per pixel at zoom 0
      const center = L.point((minX + maxX) / 2 + (right - left) / 2 / px, (minY + maxY) / 2 + (bottom - top) / 2 / px);
      return { center: map.unproject(center, 0), zoom };
    }
    // Framed: what "Go to Party" would show is already on screen. One group: in the middle
    // (within a few pixels), close up. Several: all on screen, zoomed in at least that far.
    const ONE_ZOOM = 0;   // the map picture at its real size
    function framed() {
      const size = map.getSize();
      if (onMap.length === 1) {
        const at = map.latLngToContainerPoint(onMap[0].location);
        return Math.hypot(at.x - size.x / 2, at.y - size.y / 2) <= 6 && map.getZoom() >= ONE_ZOOM - 0.02;
      }
      return map.getZoom() >= fitAll().zoom - 0.02 && onMap.every((g) => {
        const at = map.latLngToContainerPoint(g.location);
        return at.x >= 20 && at.y >= 20 && at.x <= size.x - 20 && at.y <= size.y - 20;
      });
    }
    function setShown(on) {
      hidden = !on;
      layers.forEach((l) => (on ? l.addTo(map) : map.removeLayer(l)));
      describe();
    }
    // The button says what a click will do next
    function describe() {
      button.classList.toggle('is-off', hidden);
      button.setAttribute('aria-pressed', String(!hidden));
      // the label beside the button says what a click does next
      labelCtl.set(hidden ? 'Show Party' : framed() ? 'Hide Party' : 'Go to Party');
    }
    // Glide over to them (a smooth fly, not a jump)
    const goToOne = (g) => map.flyTo(g.location, Math.max(map.getZoom(), ONE_ZOOM), { duration: 1 });
    function goTo() {
      if (onMap.length === 1) { goToOne(onMap[0]); return; }
      const to = fitAll();
      map.flyTo(to.center, to.zoom, { duration: 1 });
    }
    const press = () => { if (hidden) { setShown(true); goTo(); } else if (framed()) setShown(false); else goTo(); };
    button.addEventListener('click', press);
    // its label ("Go to Party") is part of the button: a click on it does the same
    box.querySelector('.map-btn-label').addEventListener('click', press);
    map.on('moveend zoomend resize', describe);
    // presses on the button and its fly-outs aren't presses on the map
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'touchstart'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
    groupPicks(box, button, onMap.length > 1 ? onMap : [], (g) => { if (hidden) setShown(true); goToOne(g); });
    const Control = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => box });
    map.addControl(new Control());
    describe();
  }

  return {
    add,
    hidden: () => hidden,
    groups: () => groups.map((g) => ({
      id: g.id, label: g.label, color: g.color, location: g.location, route: g.route, members: g.members.slice(),
      merged: g.merged, mergedInto: g.mergedInto,
    })),
    characters: () => ({ ...characters }),   // id -> character (encounters.js)
  };
})();
