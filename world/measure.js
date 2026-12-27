// Measure distances on a world map, with D&D travel times.
// A Measure button (a ruler icon) appears at the top left when the region has a scale
// (regions.js "scale", set from the editor's Map scale button). Click points on
// the map to draw a route; the panel shows its length and how long it takes to travel.
// Used by renderMap.js: MeasureTool.add(map, region). While measuring,
// MeasureTool.active is true and clicking a place adds a point instead of opening it.

const MeasureTool = (() => {
  const MILES_PER_KM = 0.621371;
  // D&D 5e travel paces, in miles per day (an 8-hour travel day; a ship sails day and night)
  const PACES = [
    ['Slow pace', 18],
    ['Normal pace', 24],
    ['Fast pace', 30],
    ['Sailing ship', 48],
  ];

  let active = false;

  function format(n) {
    return n >= 100 ? Math.round(n).toLocaleString() : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  }

  function days(d) {
    if (d < 1) {
      const hours = Math.max(1, Math.round(d * 8));   // 8 travel hours a day
      return `about ${hours} hour${hours === 1 ? '' : 's'}`;
    }
    const half = Math.round(d * 2) / 2;
    const whole = Math.floor(half);
    return `about ${whole}${half % 1 ? '½' : ''} day${half === 1 ? '' : 's'}`;
  }

  function add(map, region) {
    const sc = region && region.scale;
    if (!sc || !(sc.distance > 0) || !(sc.mapUnits > 0)) return;   // no scale: no tool
    const perUnit = sc.distance / sc.mapUnits;                       // distance per map unit
    const unitShort = sc.unit === 'km' ? 'km' : 'miles';

    const points = [];
    let line = null;
    let dots = [];

    // ---------- Panel ----------
    const panel = document.createElement('div');
    panel.className = 'measure-panel';
    panel.hidden = true;
    const title = document.createElement('div');
    title.className = 'measure-total';
    const hint = document.createElement('p');
    hint.className = 'measure-hint';
    const table = document.createElement('table');
    table.className = 'measure-times';
    const note = document.createElement('p');
    note.className = 'measure-note';
    note.textContent = 'Paces are on foot or horse, 8 hours a day. Ships sail day and night.';
    const buttons = document.createElement('div');
    buttons.className = 'measure-buttons';
    const mk = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-secondary btn-small';
      b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const undoBtn = mk('Undo point', () => { points.pop(); redraw(); });
    const clearBtn = mk('Clear', () => { points.length = 0; redraw(); });
    buttons.append(undoBtn, clearBtn, mk('Done', () => setActive(false)));
    panel.append(title, hint, table, note, buttons);
    // clicks inside the panel shouldn't reach the map
    ['click', 'dblclick', 'mousedown', 'wheel', 'pointerdown'].forEach((t) =>
      panel.addEventListener(t, (e) => e.stopPropagation()));
    map.getContainer().append(panel);

    function lengthInUnits() {
      let total = 0;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        total += Math.hypot(b.lat - a.lat, b.lng - a.lng);
      }
      return total;
    }

    function redraw() {
      if (line) { map.removeLayer(line); line = null; }
      dots.forEach((d) => map.removeLayer(d));
      dots = [];
      if (points.length > 1) {
        line = L.polyline(points, { color: '#ffd166', weight: 3, opacity: 0.95, dashArray: '8 6', interactive: false }).addTo(map);
      }
      dots = points.map((p) => L.circleMarker(p, {
        radius: 5, color: '#162d35', weight: 2, fillColor: '#ffd166', fillOpacity: 1, interactive: false,
      }).addTo(map));

      if (!active) return;   // closing: the panel keeps its figures while it slides shut
      const dist = lengthInUnits() * perUnit;
      const miles = sc.unit === 'km' ? dist * MILES_PER_KM : dist;
      title.textContent = points.length > 1 ? `${format(dist)} ${unitShort}` : 'Measure a route';
      hint.textContent = points.length === 0
        ? 'Click on the map to start the route.'
        : points.length === 1 ? 'Click the next point. Add as many as you like.' : 'Keep clicking to extend the route.';
      table.replaceChildren();
      note.hidden = points.length < 2;
      if (points.length > 1) {
        for (const [label, perDay] of PACES) {
          const tr = document.createElement('tr');
          const a = document.createElement('td');
          a.textContent = label;
          const rate = document.createElement('span');
          rate.className = 'measure-rate';
          rate.textContent = ` ${sc.unit === 'km' ? Math.round(perDay / MILES_PER_KM) + ' km' : perDay + ' mi'}/day`;
          a.append(rate);
          const b = document.createElement('td');
          b.textContent = days(miles / perDay);
          tr.append(a, b);
          table.append(tr);
        }
      }
      undoBtn.disabled = !points.length;
      clearBtn.disabled = !points.length;
    }

    function setActive(on) {
      active = on;
      panel.hidden = !on;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', String(on));
      map.getContainer().classList.toggle('measuring', on);
      if (on && map.doubleClickZoom) map.doubleClickZoom.disable();
      if (!on && map.doubleClickZoom) map.doubleClickZoom.enable();
      if (!on) points.length = 0;
      redraw();
    }

    map.on('click', (e) => {
      if (!active) return;
      points.push(e.latlng);
      redraw();
    });
    document.addEventListener('keydown', (e) => {
      if (!active) return;
      if (e.key === 'Escape') setActive(false);
      if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) || e.key === 'Backspace') {
        if (e.target.closest('input, textarea')) return;
        e.preventDefault();
        points.pop();
        redraw();
      }
    });

    // ---------- Button, first of the buttons at the top left ----------
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only';
    iconLabel(button, 'ruler');   // icon only: its name flows out beside it on hover
    button.setAttribute('aria-label', 'Measure');
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', (e) => { e.stopPropagation(); setActive(!active); });
    ['dblclick', 'mousedown', 'pointerdown'].forEach((t) => button.addEventListener(t, (e) => e.stopPropagation()));
    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control';
    box.append(button);
    hoverLabel(button, 'Measure', 'right', box);
    const Control = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => box });
    map.addControl(new Control());
    // Controls stack in the order they're added, and others may come first:
    // move this one to the top of the corner. Each control keeps the same margin.
    if (box.parentNode) box.parentNode.prepend(box);
  }

  return {
    add,
    get active() { return active; },
  };
})();
