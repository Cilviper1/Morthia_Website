// Map editor: the Party tab - where the party is and the trail they've travelled.
// "Move the party": each click on the map moves them there and extends the trail.
// "Publish party" saves worlds/<World>/party.json through netlify/functions/party.mjs;
// the world map then shows the trail and a ⚑ marker (world/party.js).
// While moving, PartyTool.active is true and clicking a place doesn't open it.
// Uses the editor's map, REGION, REGION_KEY, placesData, pointInRing() and toast().

const PartyTool = (() => {
  const SAVE_URL = '/.netlify/functions/party';
  const el = (id) => document.getElementById(id);
  const status = el('partyStatus');
  const labelInput = el('partyLabel');
  const moveBtn = el('partyMoveBtn');

  let party = { label: 'The party', location: null, route: [] };
  let published = JSON.stringify(party);
  let active = false;
  let trail = null;
  let marker = null;

  const same = () => JSON.stringify(current()) === published;
  const current = () => ({ label: labelInput.value.trim() || 'The party', location: party.location, route: party.route });

  // The smallest place the party stands in, if any (towns before kingdoms)
  function whereIs(pt) {
    let best = null, bestArea = Infinity;
    for (const [key, p] of Object.entries(placesData)) {
      if (!p.coords || !pointInRing(pt, p.coords)) continue;
      if ((p.holes || []).some((h) => pointInRing(pt, h))) continue;
      let area = 0;
      for (let i = 0, j = p.coords.length - 1; i < p.coords.length; j = i++) {
        area += (p.coords[j][1] + p.coords[i][1]) * (p.coords[j][0] - p.coords[i][0]);
      }
      area = Math.abs(area / 2);
      if (area < bestArea) { bestArea = area; best = p.place || key; }
    }
    return best;
  }

  function draw() {
    if (trail) { map.removeLayer(trail); trail = null; }
    if (marker) { map.removeLayer(marker); marker = null; }
    const pts = party.location ? [...party.route, party.location] : [];
    if (pts.length > 1) trail = L.polyline(pts, { color: '#ffd166', weight: 3, opacity: 0.9, dashArray: '2 8', lineCap: 'round', interactive: false }).addTo(map);
    if (party.location) {
      marker = L.marker(party.location, {
        icon: L.divIcon({ className: '', html: `<div class="party-marker">${iconMarkup('flag')}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }),
        interactive: false, keyboard: false,
      }).addTo(map);
    }

    status.replaceChildren();
    const where = party.location && whereIs(party.location);
    status.append(party.location
      ? `${current().label} ${where ? `is in ${where}` : 'is on the map'}, with ${party.route.length} earlier stop${party.route.length === 1 ? '' : 's'} on the trail.`
      : 'The party isn\'t on the map. Turn on "Move the party" and click where they are.');
    if (!same()) {
      const u = document.createElement('strong');
      u.className = 'party-unpublished';
      u.textContent = ' Not published yet.';
      status.append(u);
    }
    el('partyUndoBtn').disabled = !party.location;
    el('partyClearTrailBtn').disabled = !party.route.length;
    el('partyRemoveBtn').disabled = !party.location;
    el('partyPublishBtn').disabled = same();
  }

  function setActive(on) {
    active = on;
    moveBtn.classList.toggle('is-active', on);
    moveBtn.setAttribute('aria-pressed', String(on));
    iconLabel(moveBtn, 'flag', on ? 'Moving: click the map' : 'Move the party');
    map.getContainer().classList.toggle('measuring', on);
    if (map.doubleClickZoom) on ? map.doubleClickZoom.disable() : map.doubleClickZoom.enable();
  }

  moveBtn.addEventListener('click', () => setActive(!active));
  map.on('click', (e) => {
    if (!active) return;
    const pt = [Math.round(e.latlng.lat * 100) / 100, Math.round(e.latlng.lng * 100) / 100];
    if (party.location) party.route = [...party.route, party.location];
    party.location = pt;
    draw();
  });
  el('partyUndoBtn').addEventListener('click', () => {
    party.location = party.route.length ? party.route[party.route.length - 1] : null;
    party.route = party.route.slice(0, -1);
    draw();
  });
  el('partyClearTrailBtn').addEventListener('click', () => { party.route = []; draw(); });
  el('partyRemoveBtn').addEventListener('click', () => {
    if (!confirm('Take the party off the map? Their trail goes too (once you publish).')) return;
    party.location = null;
    party.route = [];
    draw();
  });
  labelInput.addEventListener('input', draw);
  // moving stops when you leave the Party tab
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { if (t.dataset.tab !== 'party') setActive(false); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && active) setActive(false); });

  // ---------- Publish ----------

  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  document.body.append(dialog);
  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  el('partyPublishBtn').addEventListener('click', () => {
    setActive(false);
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
    dialog.append(close, h('h2', 'dialog-title', `Publish the party on ${REGION.name}'s map`),
      h('p', 'dialog-text', party.location
        ? 'Players will see the party and its trail on the world map in a minute or two.'
        : 'This takes the party and its trail off the world map.'), form);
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
          body: JSON.stringify({ password: pw.value, world: REGION_KEY, party: current() }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || `Publishing failed (error ${res.status}).`);
        published = JSON.stringify(current());
        dialog.close();
        draw();
        toast(out.unchanged ? 'The map already shows this' : 'Party published', 'success');
      } catch (err) {
        msg.textContent = err.message === 'Failed to fetch' ? "Couldn't reach the site. Check your connection and try again." : err.message;
        msg.hidden = false;
        submit.disabled = false;
      }
    });
  });

  // ---------- Load what the map shows now ----------

  fetch(REGION.party, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((saved) => {
      if (saved && typeof saved === 'object') {
        party = { label: saved.label || 'The party', location: saved.location || null, route: Array.isArray(saved.route) ? saved.route : [] };
      }
      labelInput.value = party.label;
      published = JSON.stringify(current());
      draw();
    });

  return {
    get active() { return active; },
    unpublished: () => !same(),
    redraw: draw,   // after the places load, to say which place the party is in
  };
})();
