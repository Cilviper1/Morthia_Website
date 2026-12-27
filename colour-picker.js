// A colour picker in the site's own style, instead of the browser's: a hue ring round a
// square of shades, the new and old colours (click the old one, or the arrows, to swap), a hex
// box, and sliders in HSV, HSL or RGB. Used wherever the site picks a colour: the map borders
// (world/borders.js) and the editor's groups, factions and fog.
//
//   ColourPicker.attach(button, { get, onInput, onChange })
//     clicking button opens it beside the button. get() -> '#rrggbb', the colour to start from;
//     onInput(hex) runs as the colour changes, onChange(hex) when it settles (let go, typed,
//     swapped). It closes with ✕, Done, Escape, a click elsewhere, or the button again.
//   ColourPicker.swatch(cls, label, { get, onInput, onChange? })
//     makes such a button, filled with its colour. -> the button
// Needs makeEl (regions.js). Styles: style.css .colour-picker.

const ColourPicker = (() => {
  // ---------- Colour sums: h 0..360, the rest 0..1; rgb 0..255 ----------

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function hsvToRgb({ h, s, v }) {
    const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
    return { r: f(5), g: f(3), b: f(1) };
  }
  function rgbToHsv({ r, g, b }, was = { h: 0, s: 0 }) {   // greys have no hue (and black no strength): keep the last
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = was.h;
    if (d) h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return { h, s: max ? d / max : was.s, v: max / 255 };
  }
  const toHex = (hsv) => { const { r, g, b } = hsvToRgb(hsv); return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`; };
  function fromHex(text, was) {
    let t = String(text).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(t)) t = t.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}$/i.test(t)) return null;
    return rgbToHsv({ r: parseInt(t.slice(0, 2), 16), g: parseInt(t.slice(2, 4), 16), b: parseInt(t.slice(4), 16) }, was);
  }
  function hsvToHsl({ h, s, v }) {
    const l = v * (1 - s / 2);
    return { h, s: l > 0 && l < 1 ? (v - l) / Math.min(l, 1 - l) : s, l };
  }
  function hslToHsv({ h, s, l }) {
    const v = l + s * Math.min(l, 1 - l);
    return { h, s: v ? 2 * (1 - l / v) : s, v };
  }

  // The sliders of each tab: label, largest number, and how they read and change the colour
  const pct = (k, of, back) => ({ max: 100, get: (c) => of(c)[k] * 100, set: (c, n) => back({ ...of(c), [k]: n / 100 }) });
  const same = (c) => c;
  const hue = { label: 'H', name: 'Hue', max: 360, get: (c) => c.h, set: (c, n) => ({ ...c, h: n }) };
  const channel = (k) => ({ max: 255, get: (c) => hsvToRgb(c)[k], set: (c, n) => rgbToHsv({ ...hsvToRgb(c), [k]: n }, c) });
  const MODES = {
    HSV: [hue, { label: 'S', name: 'Saturation', ...pct('s', same, same) }, { label: 'V', name: 'Brightness', ...pct('v', same, same) }],
    HSL: [hue, { label: 'S', name: 'Saturation', ...pct('s', hsvToHsl, hslToHsv) }, { label: 'L', name: 'Lightness', ...pct('l', hsvToHsl, hslToHsv) }],
    RGB: [{ label: 'R', name: 'Red', ...channel('r') }, { label: 'G', name: 'Green', ...channel('g') }, { label: 'B', name: 'Blue', ...channel('b') }],
  };

  // ---------- The box (made once, shared) ----------

  let ui = null, mode = 'HSV';
  let owner = null;                       // { button, opts } while open
  let now = { h: 0, s: 0, v: 1 }, old = now;

  function make() {
    const h = makeEl;
    const box = h('div', 'colour-picker');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Choose a colour');

    const wheel = h('div', 'cp-wheel');
    const ring = h('div', 'cp-ring'), ringDot = h('div', 'cp-ring-dot');
    const square = h('div', 'cp-square'), squareDot = h('div', 'cp-square-dot');
    square.append(squareDot);
    wheel.append(ring, ringDot, square);

    const row = h('div', 'cp-row');
    const pair = h('div', 'cp-pair');
    const oldSwatch = h('button', 'cp-old'), newSwatch = h('span', 'cp-new'), swap = h('button', 'cp-swap', '⇄');
    for (const b of [oldSwatch, swap]) { b.type = 'button'; b.title = 'Swap with the colour before'; b.setAttribute('aria-label', b.title); }
    pair.append(oldSwatch, newSwatch);
    const hexLabel = h('label', 'cp-hex');
    const hex = h('input');
    hex.type = 'text'; hex.maxLength = 7; hex.spellcheck = false; hex.autocomplete = 'off';
    hexLabel.append(h('span', null, 'Hex'), hex);
    row.append(pair, swap, hexLabel);

    const tabs = h('div', 'cp-tabs');
    const tabButtons = Object.keys(MODES).map((m) => {
      const b = h('button', 'cp-tab', m);
      b.type = 'button';
      b.addEventListener('click', () => { mode = m; draw(); });
      tabs.append(b);
      return b;
    });
    const sliders = h('div', 'cp-sliders');
    const lines = [0, 1, 2].map((i) => {
      const line = h('div', 'cp-line');
      const label = h('span', 'cp-letter'), range = h('input', 'cp-range'), number = h('input', 'cp-number');
      range.type = 'range'; range.min = number.min = 0; range.step = 'any';
      number.type = 'number'; number.step = 1;
      const use = (input) => { if (input.value === '') return; const ch = MODES[mode][i]; change(ch.set(now, clamp(Number(input.value) || 0, 0, ch.max)), input); };
      for (const input of [range, number]) { input.addEventListener('input', () => use(input)); input.addEventListener('change', () => { draw(); settle(); }); }
      line.append(label, range, number);
      sliders.append(line);
      return { label, range, number };
    });
    // ✕ and Done both close it and keep the colour, like a click elsewhere
    const x = h('button', 'cp-close', '✕'), done = h('button', 'btn btn-primary btn-small cp-done', 'Done');
    x.setAttribute('aria-label', 'Close');
    for (const b of [x, done]) { b.type = 'button'; b.addEventListener('click', () => { const { button } = owner; close(); button.focus({ preventScroll: true }); }); }
    box.append(x, wheel, row, tabs, sliders, done);
    document.body.append(box);

    // dragging on the ring and the square
    const drag = (el, move) => el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const go = (ev) => { const r = el.getBoundingClientRect(); move((ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height); };
      const end = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); settle(); };
      el.addEventListener('pointermove', go);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      go(e);
    });
    drag(ring, (x, y) => change({ ...now, h: ((Math.atan2(x - 0.5, 0.5 - y) * 180) / Math.PI + 360) % 360 }));
    drag(square, (x, y) => change({ ...now, s: clamp(x, 0, 1), v: 1 - clamp(y, 0, 1) }));

    const swapThem = () => { const was = now; now = old; old = was; changed(); settle(); };
    oldSwatch.addEventListener('click', swapThem);
    swap.addEventListener('click', swapThem);
    hex.addEventListener('input', () => { const c = fromHex(hex.value, now); if (c) change(c, hex); });
    hex.addEventListener('change', () => { draw(); settle(); });
    hex.addEventListener('focus', () => hex.select());
    return { box, ring, ringDot, square, squareDot, oldSwatch, newSwatch, hex, tabButtons, lines };
  }

  // Everything shows the colour as it is now, except a box being typed in
  function draw(typing) {
    const colour = toHex(now);
    ui.ringDot.style.transform = `rotate(${now.h}deg)`;
    ui.square.style.setProperty('--hue', `hsl(${now.h} 100% 50%)`);
    ui.squareDot.style.left = `${now.s * 100}%`;
    ui.squareDot.style.top = `${(1 - now.v) * 100}%`;
    ui.squareDot.style.background = ui.newSwatch.style.background = colour;
    ui.oldSwatch.style.background = toHex(old);
    if (typing !== ui.hex) ui.hex.value = colour.toUpperCase();
    ui.tabButtons.forEach((b) => { b.classList.toggle('on', b.textContent === mode); b.setAttribute('aria-pressed', String(b.textContent === mode)); });
    MODES[mode].forEach((ch, i) => {
      const { label, range, number } = ui.lines[i], value = ch.get(now);
      label.textContent = ch.label;
      for (const input of [range, number]) { input.max = ch.max; input.setAttribute('aria-label', ch.name); }
      if (typing !== range) range.value = value;
      if (typing !== number) number.value = Math.round(value);
      // the slider's track: what each end of it, and the way between, would give
      const stops = ch === hue ? [0, 60, 120, 180, 240, 300, 360].map((x) => `hsl(${x} 100% 50%)`) : [0, 0.25, 0.5, 0.75, 1].map((t) => toHex(ch.set(now, t * ch.max)));
      range.style.setProperty('--track', `linear-gradient(to right, ${stops.join(', ')})`);
    });
  }
  // What the colour is for (a map, say) is told at most once per frame, however fast it's dragged
  let frame = 0;
  function tell() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (owner) owner.opts.onInput(toHex(now));
  }
  function changed(typing) {
    draw(typing);
    frame = frame || requestAnimationFrame(tell);
  }
  function change(next, typing) { now = next; changed(typing); }
  function settle() { if (frame) tell(); if (owner) owner.opts.onChange(toHex(now)); }

  // ---------- Opening and closing ----------

  // Beside the button, wherever there's room for all of it
  function place() {
    if (!owner) return;
    const b = owner.button.getBoundingClientRect(), w = ui.box.offsetWidth, h = ui.box.offsetHeight, gap = 10;
    const left = b.right + gap + w <= window.innerWidth - 8 ? b.right + gap : b.left - gap - w >= 8 ? b.left - gap - w : (window.innerWidth - w) / 2;
    ui.box.style.left = `${Math.max(8, left)}px`;
    ui.box.style.top = `${clamp(b.top + b.height / 2 - h / 2, 8, Math.max(8, window.innerHeight - h - 8))}px`;
  }
  function open(button, opts) {
    ui = ui || make();
    owner = { button, opts };
    now = old = fromHex(opts.get(), now) || now;
    button.setAttribute('aria-expanded', 'true');
    ui.box.classList.add('open');
    draw();
    place();
    // out of the side its button is on (pop-ups.js)
    const b = button.getBoundingClientRect(), box = ui.box.getBoundingClientRect();
    PopUps.show(ui.box, b.right <= box.left ? 'left' : b.left >= box.right ? 'right' : 'top');
  }
  function close() {
    if (!owner) return;
    if (frame) tell();
    owner.button.setAttribute('aria-expanded', 'false');
    owner = null;
    ui.box.classList.remove('open');
    PopUps.leave(ui.box);
  }
  document.addEventListener('pointerdown', (e) => { if (owner && !ui.box.contains(e.target) && !owner.button.contains(e.target)) close(); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !owner) return;
    e.stopPropagation();   // just the picker, not what it was opened from
    const { button } = owner;
    close();
    button.focus();
  }, true);
  window.addEventListener('resize', () => place());

  function attach(button, opts) {
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => (owner && owner.button === button ? close() : open(button, opts)));
  }
  function swatch(cls, label, { get, onInput, onChange = () => {} }) {
    const b = makeEl('button', `colour-swatch ${cls}`);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.style.background = get();
    attach(b, { get, onInput: (v) => { b.style.background = v; onInput(v); }, onChange });
    return b;
  }
  return { attach, swatch, close };
})();
