// The party on a world map, from worlds/<World>/party.json (set in the editor's Party tab):
// one ⚑ marker per group with its name, and each group's trail (dashed, in the group's colour). Groups that split
// off branch from where they left; groups that rejoined keep their trail, with no marker.
// Clicking a group opens its members in the side panel: portrait, name, race, class(es)
// and level, a short description and a link to their character sheet.
// The Party button (flag icon, with the other buttons on the left):
//   groups shown, not all in view   -> fly to them (one group: centred on it)
//   groups shown and all in view    -> hide them (markers and trails)
//   groups hidden                   -> show them again and fly to them
// Used by renderMap.js: PartyLayer.add(map, region, { showInSidebar, openPicture }). PartyLayer.hidden()
// and PartyLayer.groups() tell save-view.js what to draw in a saved picture; groups() and
// characters() also give encounters.js the groups and who's who.
// Older party.json files ({ label, location, route }) read as a single group.

const PartyLayer = (() => {
  const TRAIL = '#ffd166';   // a trail's colour unless the DM chose one (editor's Party tab)
  let hidden = false;
  let groups = [];        // the groups, as read (mergedInto: rejoined another, trail only)
  let characters = {};    // id -> character
  const START_FILL = '#0f2027';   // inside of the ring where a trail begins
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

  async function add(map, region, { showInSidebar, openPicture: showPicture } = {}) {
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
        if (showInSidebar) showInSidebar(...panel(g, region));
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
    box.className = 'leaflet-bar measure-control';
    box.append(button);
    const labelCtl = hoverLabel(button, '', 'right', box);

    // In view: one group in the middle of the map (within a few pixels); several all on screen
    function inView() {
      const size = map.getSize();
      if (onMap.length === 1) {
        const at = map.latLngToContainerPoint(onMap[0].location);
        return Math.hypot(at.x - size.x / 2, at.y - size.y / 2) <= 6;
      }
      return onMap.every((g) => {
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
      labelCtl.set(hidden ? 'Show Party' : inView() ? 'Hide Party' : 'Go to Party');
    }
    // Glide over to them (a smooth fly, not a jump)
    function goTo() {
      if (onMap.length === 1) {
        map.flyTo(onMap[0].location, Math.max(map.getZoom(), -1), { duration: 1 });
      } else {
        map.flyToBounds(L.latLngBounds(onMap.map((g) => g.location)), { padding: [80, 80], maxZoom: -1, duration: 1 });
      }
    }
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (hidden) { setShown(true); goTo(); } else if (inView()) setShown(false); else goTo();
    });
    map.on('moveend zoomend resize', describe);
    ['dblclick', 'mousedown', 'pointerdown'].forEach((t) => button.addEventListener(t, (e) => e.stopPropagation()));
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
