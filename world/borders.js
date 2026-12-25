// Decorative borders around a world map, chosen by each visitor (players and DM alike) and
// remembered in their browser, per world (localStorage "map-border:<World>" and, for its
// width and the simple ones' paper colour, "map-border-width:<World>" and
// "map-border-paper:<World>"). A Map border button (bottom left) opens a gallery of the
// styles (SIMPLE: black ink on paper; STYLIZED: in colour), with a slider for the width
// and a colour picker for the simple ones' paper.
// The border wraps the outside of the map picture, so it hides none of it, and moves and
// zooms with it. Save image includes it.
//
// How one is drawn: in units of the border's thickness, along x (the way it runs, clockwise
// round the map) and y (0 at its outer edge, 1 at the map's). Each side is a corner and then
// the run after it, with a whole number of repeats (the repeat is stretched a touch to fit),
// so every side ends exactly where the next corner begins. A style has:
//   bands    [from, to, colour]: lines and fills all the way round; they turn the corners
//   repeat   the length of one repeat
//   run(d, n)     draws n repeats; d.at(u, y) gives the point u repeats along
//   turn: k       the same pattern carries on round the corner, as k repeats on a curve (run is
//                 then given both at once: u 0..k is the bend, k is d.turn); half: true if k is
//                 an odd number of half repeats and the pattern's two halves differ; or
//   round: true   (with turn) the bands curve round the corner too, with nothing outside them
//   ease: true    (with turn) the inner strands swing wide of the map's corner, for a gentler bend
//   corner(d)     a corner piece of its own, in the square 0..1 (after the bands)
// Each side is drawn once into a canvas and shown as a picture that Leaflet moves and
// stretches (canvasOverlay, regions.js), sharper ones as the map is zoomed in.
//
// Used by renderMap.js: MapBorder.add(map, region, world), and by the Regions page (index.html),
// where each world's picture wears the same border (Twine until one is picked): MapBorder.addToCard(card, img, region,
// world). MapBorder.pictures(zoom) gives save-view.js the sides to draw.

const MapBorder = (() => {
  const THICKNESS = 0.034;          // of the map's shorter side, at 100% width
  const WIDTHS = { min: 25, max: 250, step: 5 };   // the slider, in %
  const LEVELS = [0.25, 0.5, 1];    // pixels per map unit
  const TAU = Math.PI * 2;

  // The simple borders are drawn in INK on PAPER; the visitor can pick another paper colour
  const PAPER = '#f7f1e1', INK = '#1d1812';
  let paper = PAPER;   // (set just before drawing: each world has its own)
  const tint = (colour) => (colour === PAPER ? paper : colour);

  // ---------- Drawing helpers, in thickness units ----------

  function pen(c, at) {
    const trace = (pts, close) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath(); };
    const d = {
      c, at,
      line(pts, colour, width, cap = 'round') { trace(pts); c.strokeStyle = tint(colour); c.lineWidth = width; c.lineCap = cap; c.lineJoin = 'round'; c.stroke(); },
      shape(pts, fill, stroke, width = 0.03) {
        trace(pts, true);
        if (fill) { c.fillStyle = tint(fill); c.fill(); }
        if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.lineJoin = 'round'; c.stroke(); }
      },
      dot([x, y], r, fill, stroke, width = 0.03) {
        c.beginPath(); c.arc(x, y, r, 0, TAU);
        if (fill) { c.fillStyle = tint(fill); c.fill(); }
        if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
      },
      // y as a function of u, from u0 to u1
      curve(f, u0, u1, steps = 24) { return Array.from({ length: steps + 1 }, (_, i) => { const u = u0 + ((u1 - u0) * i) / steps; return at(u, f(u)); }); },
      star([x, y], points, outer, inner, fill, stroke, turn = 0) {
        d.shape(Array.from({ length: points * 2 }, (_, i) => {
          const r = i % 2 ? inner : outer, a = turn - Math.PI / 2 + (i * Math.PI) / points;
          return [x + r * Math.cos(a), y + r * Math.sin(a)];
        }), fill, stroke, 0.02);
      },
      square(from, to, fill, stroke, width = 0.03) { d.shape([[from, from], [to, from], [to, to], [from, to]], fill, stroke, width); },
    };
    return d;
  }
  const each = (n, fn) => { for (let i = 0; i < n; i++) fn(i); };

  // ---------- The styles ----------

  // The simple ones: black ink on paper, between a pair of lines on each side
  const RAILS = [[0, 1, PAPER], [0, 0.05, INK], [0.12, 0.15, INK], [0.85, 0.88, INK], [0.95, 1, INK]];
  // A corner square, drawn 0.12..0.88 and stretched to reach from the outer line to the runs
  const inkBox = (d) => { d.c.scale(1.118, 1.118); d.square(0.12, 0.88, PAPER, INK, 0.027); };
  const at4 = (u, y, w, h) => [[u - w, y], [u, y - h], [u + w, y], [u, y + h]];          // a diamond
  // A piece of a woven strand, seen as two ink edges: f(t) gives its points, t0 to t1. The paper
  // goes a touch further than the ink at each end, so pieces join without a line across them
  const strap = (d, f, t0, t1, wide, e, steps) => {
    const pts = (a, b) => Array.from({ length: steps + 1 }, (_, i) => f(a + ((b - a) * i) / steps));
    d.line(pts(t0 - e, t1 + e), INK, wide, 'butt');
    d.line(pts(t0 - 2 * e, t1 + 2 * e), PAPER, wide - 0.065, 'butt');
  };

  const SIMPLE = {
    gilt: {   // gold lines, with the paper between them
      name: 'Gilt Line', repeat: 1, turn: 1, run() {},
      bands: [[0, 1, PAPER], [0, 0.17, INK], [0.025, 0.145, '#b67c00'], [0.06, 0.11, '#f0cd74'], [0.83, 1, INK], [0.855, 0.975, '#b67c00'], [0.89, 0.94, '#f0cd74']],
    },
    survey: {
      name: 'Cartographer', repeat: 2,
      bands: [[0, 1, PAPER], [0, 0.07, INK], [0.28, 0.32, INK], [0.68, 0.72, INK], [0.94, 1, INK]],
      run(d, n) { each(n, (i) => d.shape([d.at(i + 0.25, 0.31), d.at(i + 0.75, 0.31), d.at(i + 0.75, 0.69), d.at(i + 0.25, 0.69)], INK)); },
      corner(d) {
        d.square(0.14, 0.94, PAPER, INK, 0.04);
        d.dot([0.54, 0.54], 0.27, null, INK, 0.025);
        d.star([0.54, 0.54], 4, 0.24, 0.07, PAPER, INK, Math.PI / 4);
        d.star([0.54, 0.54], 4, 0.36, 0.08, INK);
      },
    },
    key: {
      name: 'Greek Key', repeat: 0.78,
      bands: [[0, 1, PAPER], [0, 0.1, INK], [0.76, 0.84, INK], [0.94, 1, INK]],
      run(d, n) {
        const g = [[0.14, 0.8], [0.14, 0.22], [0.86, 0.22], [0.86, 0.62], [0.46, 0.62], [0.46, 0.38]];
        d.c.lineJoin = 'miter';
        each(n, (i) => { d.line(g.map(([u, y]) => d.at(i + u, y)), INK, 0.08, 'butt'); d.line([d.at(i + 0.41, 0.42), d.at(i + 0.62, 0.42)], INK, 0.08, 'butt'); });
      },
      corner(d) { d.square(0.24, 0.62, null, INK, 0.08); d.square(0.38, 0.48, INK); },
    },
    crosses: {
      name: 'Crosses', repeat: 0.7, bands: RAILS,
      run(d, n) {
        each(n, (i) => { d.line([d.at(i, 0.15), d.at(i + 1, 0.85)], INK, 0.035, 'butt'); d.line([d.at(i, 0.85), d.at(i + 1, 0.15)], INK, 0.035, 'butt'); d.shape(at4(i + 0.5, 0.5, 0.2, 0.14).map((q) => d.at(...q)), PAPER, INK); });
        for (let i = 0; i <= n; i++) { if (i && i < n) d.line([d.at(i, 0.15), d.at(i, 0.85)], INK, 0.03, 'butt'); d.shape(at4(i, 0.5, 0.24, 0.17).map((q) => d.at(...q)), PAPER, INK); }
      },
      corner(d) { inkBox(d); d.line([[0.12, 0.12], [0.88, 0.88]], INK, 0.03, 'butt'); d.line([[0.88, 0.12], [0.12, 0.88]], INK, 0.03, 'butt'); d.shape(at4(0.5, 0.5, 0.24, 0.24), PAPER, INK); d.shape(at4(0.5, 0.5, 0.1, 0.1), INK); },
    },
    twine: {
      name: 'Twine', repeat: 0.5, turn: 2, round: true, bands: [[0, 1, PAPER], [0, 0.05, INK], [0.95, 1, INK]],
      run(d, n) {
        const s = (i, from, to, lean) => Array.from({ length: 33 }, (_, k) => { const t = k / 32; return d.at(i + lean * (t * t * (3 - 2 * t)), from + (to - from) * t); });
        for (let i = -3; i <= n; i++) { d.line(s(i, 0.86, 0.14, 1.5), INK, 0.035, 'butt'); d.line(s(i + 0.72, 0.68, 0.36, 0.6), INK, 0.018); }
        for (const y of [0.15, 0.85]) d.line(d.curve(() => y, -0.5, n + 0.5, Math.ceil(n * 24)), INK, 0.035, 'butt');
      },
    },
    zigzag: {
      name: 'Zigzag', repeat: 0.27, bands: RAILS,
      run(d, n) {
        for (const [from, to] of [[0.17, 0.42], [0.83, 0.58]]) d.line(Array.from({ length: n * 2 + 1 }, (_, k) => d.at(k / 2, k % 2 ? to : from)), INK, 0.035);
      },
      corner(d) { inkBox(d); d.shape(at4(0.5, 0.5, 0.32, 0.32), null, INK, 0.035); d.shape(at4(0.5, 0.5, 0.13, 0.13), INK); },
    },
    bar: {
      name: 'Plain Bar', repeat: 1.5, bands: [[0, 1, PAPER], [0, 0.05, INK], [0.24, 0.29, INK], [0.71, 0.76, INK], [0.95, 1, INK]],
      run(d, n) { for (let i = 1; i < n; i++) d.line([d.at(i, 0.26), d.at(i, 0.74)], INK, 0.05, 'butt'); },
      corner(d) { d.square(0.265, 0.735, PAPER, INK, 0.05); },
    },
    lattice: {
      name: 'Lattice', repeat: 0.36, bands: RAILS,
      run(d, n) {
        for (let i = -2; i <= n; i++) { d.line([d.at(i, 0.15), d.at(i + 2, 0.85)], INK, 0.03, 'butt'); d.line([d.at(i, 0.85), d.at(i + 2, 0.15)], INK, 0.03, 'butt'); }
        for (let i = 0; i <= n; i++) { d.shape(at4(i, 0.5, 0.22, 0.078).map((q) => d.at(...q)), null, INK, 0.018); for (const y of [0.325, 0.675]) d.shape(at4(i + 0.5, y, 0.22, 0.078).map((q) => d.at(...q)), null, INK, 0.018); }
      },
      corner(d) { inkBox(d); for (const r of [0.38, 0.27, 0.16]) d.shape(at4(0.5, 0.5, r, r), null, INK, 0.028); d.shape(at4(0.5, 0.5, 0.06, 0.06), INK); },
    },
    knot: {
      name: 'Knotwork', repeat: 0.9, turn: 0.5, half: true, round: true, bands: [[0, 1, PAPER], [0, 0.05, INK], [0.95, 1, INK]],
      run(d, n) {
        const zig = (u) => { const t = (((u % 1) + 1) % 1) * 4, tri = t < 1 ? t : t < 3 ? 2 - t : t - 4; return 0.23 * Math.max(-1, Math.min(1, tri * 1.9)); };   // slopes with flat tops
        const a = (u) => d.at(u, 0.5 + zig(u)), b = (u) => d.at(u, 0.5 - zig(u));
        // half a repeat at a time, joined on the flats: first the strand that goes under at each crossing, then the other
        for (const under of [true, false]) {
          for (let i = -1; i <= n * 2 + 1; i++) strap(d, (i % 2 === 0) === under ? b : a, i / 2 - 0.25, i / 2 + 0.25, 0.17, 0.02, 48);
        }
        for (let i = 0; i < n * 2; i++) d.shape(at4(i / 2 + 0.25, 0.5, 0.07, 0.07).map((q) => d.at(...q)), INK);
      },
    },
    scrolls: {
      name: 'Scrolls', repeat: 1.3, bands: RAILS,
      run(d, n) {
        const curl = (u, y, flip) => { const pts = []; for (let k = 0; k <= 132; k++) { const a = (k / 132) * TAU * 1.75, r = 0.25 * (1 - k / 150); pts.push(d.at(u - (r * Math.cos(a)) / 1.3, y - flip * r * Math.sin(a))); } return pts; };
        for (let k = 0; k < n * 2; k++) {
          const u = k / 2 + 0.25, f = k % 2 ? -1 : 1, y = 0.5 - f * 0.05;
          d.line(curl(u, y, f), INK, 0.035);
          // the stem on to the one before, and a leaf and a berry in the gap
          d.line(Array.from({ length: 37 }, (_, j) => { const t = j / 36; return d.at(u - 0.192 - 0.09 * t, y + f * 0.31 * Math.sin((t * Math.PI) / 2)); }), INK, 0.035);
          const leaf = (side) => Array.from({ length: 25 }, (_, j) => { const t = j / 24, w = side * 0.045 * Math.sin(t * Math.PI); return d.at(u + 0.17 + 0.1 * t + w, 0.5 - f * (0.02 + 0.29 * t) + (f * w) / 2); });
          if (k < n * 2 - 1) d.shape([...leaf(1), ...leaf(-1).reverse()], PAPER, INK, 0.025);
          d.dot(d.at(u + 0.02, 0.5 + f * 0.3), 0.022, INK);
        }
      },
      corner(d) {
        inkBox(d);
        for (let q = 0; q < 4; q++) {   // four curls about the middle
          const a0 = (q * Math.PI) / 2 + Math.PI / 4, cx = 0.5 + 0.2 * Math.cos(a0), cy = 0.5 + 0.2 * Math.sin(a0);
          d.line(Array.from({ length: 91 }, (_, k) => { const a = a0 + Math.PI + (k / 90) * TAU * 1.4, r = 0.17 * (1 - k / 108); return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }), INK, 0.028);
        }
        d.dot([0.5, 0.5], 0.05, INK);
      },
    },
    doublekey: {
      name: 'Double Key', repeat: 0.95, bands: [[0, 1, PAPER], [0, 0.05, INK], [0.16, 0.22, INK], [0.78, 0.84, INK], [0.95, 1, INK]],
      run(d, n) {
        const hook = [[0.1, 0.8], [0.1, 0.33], [0.43, 0.33], [0.43, 0.57], [0.26, 0.57]];
        each(n, (i) => { d.line(hook.map(([u, y]) => d.at(i + u, y)), INK, 0.06, 'butt'); d.line(hook.map(([u, y]) => d.at(i + 1 - u, 1 - y)), INK, 0.06, 'butt'); });
      },
      corner(d) { d.square(0.19, 0.81, PAPER, INK, 0.06); d.square(0.35, 0.65, null, INK, 0.05); d.square(0.46, 0.54, INK); },
    },
    battlement: {
      name: 'Battlement', repeat: 0.46, bands: RAILS,
      run(d, n) {
        for (const [y0, y1, w] of [[0.7, 0.3, 0.05], [0.77, 0.37, 0.02]]) {
          const g = w < 0.03 ? 0.085 : 0;   // the thin line follows inside the thick one
          const pts = [d.at(0, y0)];
          each(n, (i) => pts.push(d.at(i + 0.25 + g, y0), d.at(i + 0.25 + g, y1), d.at(i + 0.75 - g, y1), d.at(i + 0.75 - g, y0)));
          pts.push(d.at(n, y0));
          d.line(pts, INK, w, 'butt');
        }
      },
      corner(d) { for (const [y, w] of [[0.7, 0.05], [0.77, 0.02]]) d.line([[y, 1], [y, y], [1, y]], INK, w, 'butt'); d.square(0.27, 0.55, null, INK, 0.05); },
    },
    scallops: {
      name: 'Scallops', repeat: 0.56, bands: RAILS,
      run(d, n) {
        d.c.save(); d.c.beginPath(); d.c.rect(d.at(0, 0)[0], 0.15, d.at(n, 0)[0] - d.at(0, 0)[0], 0.7); d.c.clip();
        [[0.3, 0.5], [0.5, 0], [0.7, 0.5], [0.9, 0]].forEach(([y, shift]) => {
          for (let i = -1; i <= n; i++) for (const r of [0.28, 0.2, 0.12, 0.045]) d.dot(d.at(i + shift + 0.5, y), r, PAPER, INK, 0.025);
        });
        d.c.restore();
      },
      corner(d) { inkBox(d); d.c.save(); d.c.beginPath(); d.c.rect(0.135, 0.135, 0.73, 0.73); d.c.clip(); for (const r of [0.7, 0.58, 0.46, 0.34, 0.22, 0.1]) d.dot([0.88, 0.88], r, PAPER, INK, 0.028); d.c.restore(); },
    },
    links: {
      name: 'Chain Links', repeat: 0.785, turn: 1, ease: true, bands: [[0, 1, PAPER], [0, 0.05, INK], [0.95, 1, INK]],
      run(d, n) {
        const link = (i) => (a) => d.at(i + 0.5 + 0.62 * Math.cos(a), 0.5 + 0.23 * Math.sin(a));
        for (let i = -2; i <= n + 1; i++) strap(d, link(i), 0, TAU, 0.145, 0.02, 120);
        for (let i = -2; i <= n + 1; i++) strap(d, link(i), 0.18, 1.12, 0.145, 0.02, 30);   // back over the next one, on one side
      },
    },
    tiles: {
      name: 'Tiles', repeat: 0.36, bands: RAILS,
      run(d, n) { each(n, (i) => { d.shape([[0.1, 0.27], [0.9, 0.27], [0.9, 0.73], [0.1, 0.73]].map(([u, y]) => d.at(i + u, y)), null, INK, 0.04); if (i % 2) d.shape(at4(i + 0.5, 0.5, 0.17, 0.1).map((q) => d.at(...q)), INK); }); },
      corner(d) { inkBox(d); d.square(0.27, 0.73, null, INK, 0.04); d.square(0.39, 0.61, INK); },
    },
  };

  const STYLIZED = {
    jewel: {
      name: 'Royal Jewels', repeat: 1.1,
      bands: [[0, 1, '#3a1420'], [0, 0.13, '#b67c00'], [0.04, 0.08, '#f0cd74'], [0.87, 1, '#b67c00'], [0.92, 0.96, '#f0cd74']],
      run(d, n) {
        each(n, (i) => {
          d.shape([d.at(i + 0.18, 0.5), d.at(i + 0.5, 0.2), d.at(i + 0.82, 0.5), d.at(i + 0.5, 0.8)], '#b67c00');
          d.shape([d.at(i + 0.26, 0.5), d.at(i + 0.5, 0.275), d.at(i + 0.74, 0.5), d.at(i + 0.5, 0.725)], i % 2 ? '#1f8a70' : '#b3283c');
          d.shape([d.at(i + 0.36, 0.5), d.at(i + 0.5, 0.37), d.at(i + 0.6, 0.46), d.at(i + 0.46, 0.59)], 'rgba(255,255,255,0.3)');
        });
        for (let i = 0; i <= n; i++) d.dot(d.at(i, 0.5), 0.08, '#f0cd74', '#7d5200', 0.02);
      },
      corner(d) {
        d.square(0.02, 0.98, '#b67c00', '#f0cd74', 0.04);
        d.star([0.5, 0.5], 8, 0.42, 0.26, '#3a1420', '#f0cd74');
        d.dot([0.5, 0.5], 0.21, '#2a5fb0', '#f0cd74', 0.04);
        d.dot([0.43, 0.42], 0.06, 'rgba(255,255,255,0.45)');
      },
    },
    rope: {
      name: "Ship's Rope", repeat: 0.3925, round: true,
      bands: [[0, 1, '#4a3222'], [0, 0.08, '#2c1c12'], [0.08, 0.12, '#6d4c34'], [0.92, 1, '#2c1c12'], [0.88, 0.92, '#6d4c34']],
      turn: 2,
      run(d, n) {
        // a line along a strand, which crosses the rope in an S: i which strand, from and to how far across (0..1)
        const along = (i, from, to) => Array.from({ length: 33 }, (_, k) => { const t = from + ((to - from) * k) / 32; return d.at(i + 1.3 * (t * t * (3 - 2 * t)), 0.76 - 0.52 * t); });
        const side = (y) => d.curve(() => y, -0.5, n + 0.5, Math.ceil(n * 24));
        d.shape([...side(0.19), ...side(0.81).reverse()], 'rgba(0,0,0,0.35)');
        d.shape([...side(0.24), ...side(0.76).reverse()], '#d3ab6c');
        for (let i = -3; i <= n; i++) {
          d.line(along(i, -0.01, 1.01), '#6b4720', 0.035, 'butt');
          d.line(along(i + 0.35, 0.09, 0.91), 'rgba(255,240,205,0.55)', 0.035, 'butt');
          d.line(along(i + 0.72, 0.09, 0.91), 'rgba(107,71,32,0.45)', 0.02, 'butt');
        }
        for (const y of [0.24, 0.76]) d.line(side(y), '#6b4720', 0.03, 'butt');
      },
    },
    vine: {
      name: 'Climbing Vine', repeat: 1.57,
      bands: [[0, 1, '#f0e6c8'], [0, 0.07, '#3d5a2c'], [0.12, 0.15, '#3d5a2c'], [0.85, 0.88, '#3d5a2c'], [0.93, 1, '#3d5a2c']],
      turn: 0.5,
      run(d, n) {
        // (half a repeat turns a corner, so the wave is the same up or down there: |sin|-like humps)
        const f = (u) => 0.5 + 0.13 * Math.cos(u * TAU * 2);
        d.line(d.curve(f, -0.3, n + 0.3, Math.ceil(n * 160)), '#4f7a35', 0.055, 'butt');
        const leaf = (u, y, du, dy, colour) => {
          const mid = [u + du / 2, y + dy / 2], bulge = 0.09;
          const tip = d.at(u + du, y + dy), root = d.at(u, y);
          const p1 = d.at(mid[0] - bulge * Math.sign(du) * 0.4, mid[1] + bulge * Math.sign(dy)), p2 = d.at(mid[0] + bulge * Math.sign(du) * 0.8, mid[1] - bulge * 0.4 * Math.sign(dy));
          d.c.beginPath(); d.c.moveTo(...root); d.c.quadraticCurveTo(...p1, ...tip); d.c.quadraticCurveTo(...p2, ...root);
          d.c.fillStyle = colour; d.c.fill(); d.c.strokeStyle = '#2f4a20'; d.c.lineWidth = 0.018; d.c.stroke();
          d.line([root, tip], '#2f4a20', 0.012);
        };
        for (let i = -1; i <= Math.round(n * 2); i++) {
          const u = i / 2;
          leaf(u + 0.08, f(u + 0.08), 0.12, -0.3, '#6ea146');
          leaf(u + 0.2, f(u + 0.2), 0.12, 0.33, '#86b85a');
          leaf(u + 0.4, f(u + 0.4), -0.1, -0.27, '#5c8f3b');
          if (i > 0) {   // (no room for berries in the bend)
            d.dot(d.at(u + 0.36, 0.72), 0.04, '#b3283c'); d.dot(d.at(u + 0.41, 0.77), 0.04, '#d0475a'); d.dot(d.at(u + 0.42, 0.69), 0.035, '#b3283c'); }
        }
      },
    },
    waves: {
      name: 'Rolling Waves', repeat: 0.785,
      bands: [[0, 1, '#e9f1ec'], [0, 0.08, '#123c55'], [0.12, 0.15, '#2f7ea3'], [0.8, 1, '#1d5b7d'], [0.93, 1, '#123c55']],
      turn: 1,
      run(d, n) {
        for (let i = -1; i <= n; i++) {
          const ease = (t) => t * t * (3 - 2 * t), steps = (count, fn) => Array.from({ length: count + 1 }, (_, m) => fn(m / count));
          const back = steps(40, (t) => [i - 0.12 + 0.62 * t, 0.86 - 0.6 * ease(t)]);   // up the back of the wave
          const curl = steps(90, (t) => { const a = t * TAU * 1.2, r = 0.2 * (1 - a / (TAU * 1.55)); return [i + 0.5 + (r * Math.sin(a)) / 0.785, 0.46 - r * Math.cos(a)]; });   // and round the curl
          const front = steps(24, (t) => [i + 0.6 + 0.4 * t, 0.56 + 0.3 * ease(t)]);   // down its face to the next
          const map = (pts) => pts.map(([u, y]) => d.at(u, y));
          d.shape(map([...back, ...front, ...steps(24, (t) => [i + 1 - 1.12 * t, 0.86])]), '#1d5b7d');
          d.dot(d.at(i + 0.5, 0.46), 0.2, '#e9f1ec');
          d.line(map([...back, ...curl]), '#1d5b7d', 0.075);
        }
        // the light line on the water: it ripples along the sides and runs smooth round the bends
        const calm = (u) => Math.max(0, Math.min(1, u - d.turn, n - u));
        d.line(d.curve((u) => 0.87 + 0.012 * calm(u) * Math.sin(u * TAU * 2), -0.3, n + 0.3, Math.ceil(n * 60)), '#7cc0d8', 0.022, 'butt');
      },
    },
    moons: {
      name: 'Moon And Stars', repeat: 1.15,
      bands: [[0, 1, '#141b3a'], [0, 0.07, '#0b1026'], [0.09, 0.12, '#c9b26b'], [0.88, 0.91, '#c9b26b'], [0.93, 1, '#0b1026']],
      run(d, n) {
        each(n, (i) => {
          const [x, y] = d.at(i + 0.5, 0.5), r = 0.22, phase = (i % 8) / 8;   // new moon to full and back
          d.dot([x, y], r, '#28325c');
          if (phase) {
            // the lit half (right while it grows, left as it wanes), then the curve of the shadow
            const grows = phase <= 0.5, k = Math.cos(phase * TAU);   // k: 1 new, 0 half, -1 full
            d.c.beginPath(); d.c.arc(x, y, r, -Math.PI / 2, Math.PI / 2, !grows);
            d.c.fillStyle = '#f3ecd0'; d.c.fill();
            d.c.beginPath(); d.c.ellipse(x, y, r * Math.abs(k), r, 0, 0, TAU);
            d.c.fillStyle = k > 0 ? '#28325c' : '#f3ecd0'; d.c.fill();
          }
          d.dot([x, y], r, null, '#c9b26b', 0.022);
          d.dot(d.at(i + 0.17, 0.24), 0.018, '#fff'); d.dot(d.at(i + 0.86, 0.74), 0.018, '#fff'); d.dot(d.at(i + 0.8, 0.22), 0.012, '#fff'); d.dot(d.at(i + 0.2, 0.78), 0.012, '#fff');
        });
        for (let i = 1; i < n; i++) d.star(d.at(i, 0.5), 4, 0.13, 0.035, '#f3d98a');
      },
      corner(d) {
        d.square(0.105, 0.895, '#141b3a', '#c9b26b', 0.03);
        d.star([0.5, 0.5], 16, 0.36, 0.23, '#e2b13c', null);
        d.dot([0.5, 0.5], 0.2, '#f6d879', '#8a5f10', 0.025);
        for (const [x, y] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) d.star([x, y], 4, 0.07, 0.02, '#fff');
      },
    },
    ribbon: {
      name: 'Ribbon', repeat: 0.6, bands: [[0, 1, '#f3e9d2'], [0, 0.1, '#8e2f2b'], [0.9, 1, '#8e2f2b']],
      run(d, n) { for (let i = -1; i <= n; i++) d.shape([[i, 0.8], [i + 0.5, 0.8], [i + 1, 0.2], [i + 0.5, 0.2]].map(([u, y]) => d.at(u, y)), '#b8463c'); },
      corner(d) { d.square(0, 1, '#8e2f2b'); d.square(0.2, 0.8, '#f3e9d2'); d.square(0.32, 0.68, '#b8463c'); },
    },
    laurel: {
      name: 'Laurel', repeat: 0.5, bands: [[0, 1, '#23402f'], [0, 0.06, '#c9b26b'], [0.94, 1, '#c9b26b']],
      run(d, n) {
        d.line([d.at(0, 0.5), d.at(n, 0.5)], '#c9b26b', 0.035, 'butt');
        const leaf = (i, side) => {
          const p = (u, y) => d.at(i + u, 0.5 + side * y);
          d.c.beginPath(); d.c.moveTo(...p(0.1, 0.02)); d.c.quadraticCurveTo(...p(0.2, 0.3), ...p(0.85, 0.3)); d.c.quadraticCurveTo(...p(0.8, 0.06), ...p(0.1, 0.02)); d.c.closePath();
          d.c.fillStyle = side < 0 ? '#8fb56a' : '#79a257'; d.c.fill();
        };
        each(n, (i) => { leaf(i, -1); leaf(i, 1); });
      },
      corner(d) { d.square(0.03, 0.97, '#23402f', '#c9b26b', 0.06); d.star([0.5, 0.5], 8, 0.32, 0.16, '#8fb56a'); d.dot([0.5, 0.5], 0.1, '#c9b26b'); },
    },
    pennants: {
      name: 'Pennants', repeat: 1.6, bands: [[0, 1, '#22384a'], [0, 0.14, '#e9dcbc'], [0.92, 1, '#e9dcbc']],
      run(d, n) { each(n * 4, (k) => d.shape([[k / 4 + 0.02, 0.14], [k / 4 + 0.23, 0.14], [k / 4 + 0.125, 0.74]].map(([u, y]) => d.at(u, y)), ['#c8553d', '#e0a93b', '#5b9279', '#e9dcbc'][k % 4])); },
      corner(d) { d.square(0, 1, '#e9dcbc'); d.square(0.14, 0.92, '#22384a'); d.shape(at4(0.53, 0.53, 0.27, 0.27), '#e0a93b'); },
    },
    leather: {
      name: 'Stitched Leather', repeat: 0.34, bands: [[0, 1, '#7a4a2b'], [0, 0.05, '#4c2b17'], [0.05, 0.1, '#91603d'], [0.9, 0.95, '#91603d'], [0.95, 1, '#4c2b17']],
      run(d, n) { each(n, (i) => { for (const y of [0.25, 0.75]) { d.line([d.at(i + 0.22, y + 0.02), d.at(i + 0.78, y + 0.02)], 'rgba(40,20,8,0.45)', 0.06); d.line([d.at(i + 0.22, y), d.at(i + 0.78, y)], '#ecd9b0', 0.05); } }); },
      corner(d) {   // the outer row of stitches turns the corner; the inner one meets at a point
        for (const pts of [[[0.25, 0.9], [0.25, 0.72]], [[0.25, 0.55], [0.25, 0.37]], [[0.37, 0.25], [0.55, 0.25]], [[0.72, 0.25], [0.9, 0.25]], [[0.75, 0.94], [0.75, 0.84]], [[0.84, 0.75], [0.94, 0.75]]]) {
          d.line(pts.map(([x, y]) => [x, y + 0.02]), 'rgba(40,20,8,0.45)', 0.06); d.line(pts, '#ecd9b0', 0.05);
        }
      },
    },
    timber: {
      name: 'Timber', repeat: 2.6, bands: [[0, 1, '#a2743f'], [0, 0.07, '#5a3a1c'], [0.93, 1, '#5a3a1c']],
      run(d, n) {
        each(n, (i) => {
          for (const [y, u0, u1] of [[0.24, 0.06, 0.5], [0.38, 0.3, 0.92], [0.6, 0.08, 0.66], [0.76, 0.42, 0.94]]) d.line(d.curve((u) => y + 0.02 * Math.sin((u - i) * TAU), i + u0, i + u1, 20), '#7f5729', 0.028);
          for (const u of [0.05, 0.95]) for (const y of [0.24, 0.76]) if (n) d.dot(d.at(i + u, y), 0.045, '#3d2612');
        });
        for (let i = 1; i < n; i++) d.line([d.at(i, 0.07), d.at(i, 0.93)], '#5a3a1c', 0.045, 'butt');
      },
      corner(d) { d.square(0.02, 0.98, '#4a4f54', '#2e3236', 0.05); for (const [x, y] of [[0.24, 0.24], [0.76, 0.24], [0.24, 0.76], [0.76, 0.76]]) d.dot([x, y], 0.075, '#a9b0b5', '#2e3236', 0.03); },
    },
    mosaic: {
      name: 'Mosaic', repeat: 1, bands: [[0, 1, '#ece6d6'], [0, 0.07, '#1f4e5f'], [0.93, 1, '#1f4e5f']],
      run(d, n) {
        const tones = ['#2a7f93', '#8ec3c4', '#d9a441', '#2a7f93', '#1f4e5f'];
        each(n * 4, (k) => { for (let row = 0; row < 3; row++) d.shape([[0.02, 0.02], [0.23, 0.02], [0.23, 0.23], [0.02, 0.23]].map(([u, y]) => d.at(k / 4 + u, 0.125 + row * 0.25 + y)), row === 1 ? (k % 2 ? tones[2] : tones[4]) : tones[(k + row / 2) % 2 ? 1 : 0]); });
      },
      corner(d) { d.square(0, 1, '#1f4e5f'); d.square(0.12, 0.88, '#ece6d6'); d.square(0.2, 0.8, '#2a7f93'); d.shape(at4(0.5, 0.5, 0.28, 0.28), '#d9a441'); },
    },
    studs: {
      name: 'Iron Studs', repeat: 0.62, bands: [[0, 1, '#4b5359'], [0, 0.09, '#2b3034'], [0.09, 0.14, '#7d868c'], [0.86, 0.91, '#363c41'], [0.91, 1, '#2b3034']],
      run(d, n) { each(n, (i) => { const [x, y] = d.at(i + 0.5, 0.5); d.dot([x, y], 0.17, '#8d969c', '#2b3034', 0.04); d.dot([x, y], 0.09, '#b9c1c6'); }); },
      corner(d) { d.square(0.03, 0.97, '#5c656b', '#2b3034', 0.06); d.dot([0.5, 0.5], 0.27, '#8d969c', '#2b3034', 0.05); d.dot([0.5, 0.5], 0.15, '#b9c1c6'); },
    },
  };

  const STYLES = { ...SIMPLE, ...STYLIZED };

  // ---------- Drawing a side ----------

  // One side, along x from 0: its corner (0..1), then the run (1..1 + length)
  function drawSide(c, style, length) {
    for (const [from, to, colour] of style.bands) {
      c.fillStyle = tint(colour);
      c.beginPath();
      if (style.round) {   // a quarter circle about the map's own corner, then on to the end
        c.arc(1, 1, 1 - from, Math.PI, Math.PI * 1.5);
        c.lineTo(1 + length, from);
        c.lineTo(1 + length, to);
        c.lineTo(1, to);
        c.arc(1, 1, 1 - to, Math.PI * 1.5, Math.PI, true);
        c.closePath();
        c.fill();
        continue;
      }
      // in along the side before, round the corner, and on to the end
      [[from, 1], [from, from], [1 + length, from], [1 + length, to], [to, to], [to, 1]].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
    }
    c.save();
    c.beginPath();
    c.rect(0, 0, 1 + length, 1);
    c.clip();
    if (style.turn) {
      // One path from the bend straight into the run (and in from the side before), so nothing
      // is cut or kinked where they meet. u counts repeats: 0..k round the bend, then the run.
      const k = style.turn, whole = style.half ? 0.5 : 0;   // half: bend and run make whole repeats together
      const n = Math.max(1, Math.round(length / style.repeat + whole)) - whole, step = length / n;
      const d = pen(c, (u, y) => {
        if (u <= 0) return [y, 1 - u * step];
        if (u >= k) return [1 + (u - k) * step, y];
        // round a quarter circle about the map's own corner. It sets off and arrives at the
        // pace of the straight (a smooth curve between), whatever the radius
        if (style.ease && y > 0.5) y -= 0.2 * (y - 0.5) * Math.sin((Math.PI * u) / k) ** 2;
        const r = 1 - y, far = (r * Math.PI) / 2, pace = Math.min(k * step, 2.6 * far), t = u / k;
        const gone = pace * (t * t * t - 2 * t * t + t) + far * (3 * t * t - 2 * t * t * t) + pace * (t * t * t - t * t);
        const a = Math.PI + (far ? gone / r : 0);
        return [1 + r * Math.cos(a), 1 + r * Math.sin(a)];
      });
      d.turn = k;
      style.run(d, k + n);
      c.restore();
      return;
    }
    const n = Math.max(1, Math.round(length / style.repeat)), step = length / n;
    const box = (x, w, draw) => { c.save(); c.beginPath(); c.rect(x, 0, w, 1); c.clip(); draw(); c.restore(); };
    box(0, 1, () => style.corner(pen(c)));
    box(1, length, () => style.run(pen(c, (u, y) => [1 + u * step, y]), n));
    c.restore();
  }

  // The four sides of a w x h map with a border t thick: where each goes (from the map's top
  // left, outside it) and how its x and y lie. Clockwise from the top left corner.
  const sidesOf = (w, h, t) => [
    { x: -t, y: -t, w: t + w, h: t, run: w, turn: (c) => c.translate(0, 0) },
    { x: w, y: -t, w: t, h: t + h, run: h, turn: (c) => c.transform(0, 1, -1, 0, t, 0) },
    { x: 0, y: h, w: t + w, h: t, run: w, turn: (c) => c.transform(-1, 0, 0, -1, t + w, t) },
    { x: -t, y: 0, w: t, h: t + h, run: h, turn: (c) => c.transform(0, -1, 1, 0, 0, t + h) },
  ];

  // A small picture of a style round a piece of map, for the gallery
  // Every side at once, round an iw x ih picture whose top left is at (t, t)
  function drawFrame(c, style, iw, ih, t) {
    for (const s of sidesOf(iw, ih, t)) {
      c.save();
      c.translate(t + s.x, t + s.y);
      s.turn(c);
      c.scale(t, t);
      drawSide(c, style, s.run / t);
      c.restore();
    }
  }
  function thumbnail(style, art, region, w, h, t, colour = PAPER) {
    paper = colour;
    const dpr = Math.min(3, window.devicePixelRatio || 1) * 1.5;
    const canvas = document.createElement('canvas');
    canvas.width = w = Math.round(w * dpr);
    canvas.height = h = Math.round(h * dpr);
    t = Math.round(t * dpr);   // whole pixels, so the sides meet the corners exactly
    const c = canvas.getContext('2d');
    c.fillStyle = '#4f7377';
    c.fillRect(0, 0, w, h);
    if (!style) t = 0;
    const iw = w - 2 * t, ih = h - 2 * t;
    if (art) {   // the middle of the map
      const k = Math.min(art.naturalWidth / iw, art.naturalHeight / ih) * 0.45;
      const x0 = (art.naturalWidth - iw * k) / 2, y0 = (art.naturalHeight - ih * k) / 2;
      c.drawImage(art, x0, y0, iw * k, ih * k, t, t, iw, ih);
      // under the DM's fog, as on the map: a thumbnail mustn't show what it hides
      c.save();
      c.beginPath(); c.rect(t, t, iw, ih); c.clip();
      const s = art.naturalWidth / region.width;
      for (const f of typeof FogLayer !== 'undefined' ? FogLayer.fogs() : []) {
        c.fillStyle = f.color;
        for (const area of f.areas) {
          c.beginPath();
          area.forEach(([lat, lng], i) => { const x = t + (lng * s - x0) / k, y = t + ((region.height - lat) * s - y0) / k; i ? c.lineTo(x, y) : c.moveTo(x, y); });
          c.closePath();
          c.fill();
        }
      }
      c.restore();
    }
    if (style) drawFrame(c, style, iw, ih, t);
    return canvas;
  }

  // ---------- On the map ----------

  let current = null;    // { key, sides(level) } for the border shown

  function build({ key, width: percent, colour }, region) {
    const { width: W, height: H } = region;
    const t = Math.max(8, Math.round((Math.min(W, H) * THICKNESS * percent) / 800) * 8);   // whole pixels at every level
    const made = {};
    const sides = (level) => (made[level] = made[level] || sidesOf(W, H, t).map((s) => {
      paper = colour;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(s.w * level);
      canvas.height = Math.round(s.h * level);
      const c = canvas.getContext('2d');
      c.scale(canvas.width / s.w, canvas.height / s.h);
      s.turn(c);
      c.scale(t, t);
      drawSide(c, STYLES[key], s.run / t);
      return { canvas, bounds: [[H - s.y - s.h, s.x], [H - s.y, s.x + s.w]] };   // lat goes up
    }));
    return { key, t, sides };
  }
  const levelFor = (zoom, sharper = 1) => {
    const want = Math.pow(2, zoom) * Math.min(2, window.devicePixelRatio || 1) * sharper;
    return LEVELS.find((l) => l >= want) || LEVELS[LEVELS.length - 1];
  };

  // ---------- What a visitor chose for a world ----------

  const REGIONS_DEFAULT = 'twine';   // on the Regions page, until the visitor picks one (the map starts with none)
  const keyFor = (what, world) => `map-border${what}:${world}`;
  function recall(world, otherwise = '') {
    const chosen = { key: otherwise, width: 100, colour: PAPER };
    try {
      const key = localStorage.getItem(keyFor('', world));
      if (STYLES[key]) chosen.key = key;
      else if (key === 'none') chosen.key = '';   // picked None, rather than never picked
      const w = Number(localStorage.getItem(keyFor('-width', world)));
      if (w >= WIDTHS.min && w <= WIDTHS.max) chosen.width = Math.round(w);
      const colour = localStorage.getItem(keyFor('-paper', world));
      if (/^#[0-9a-f]{6}$/i.test(colour || '')) chosen.colour = colour;
    } catch { /* nothing remembered */ }
    return chosen;
  }
  const remember = (what, world, value) => {
    try { value ? localStorage.setItem(keyFor(what, world), value) : localStorage.removeItem(keyFor(what, world)); } catch { /* this visit only */ }
  };

  // ---------- The button and its gallery ----------

  // The Map Border button for one world, with its gallery. chosen is what the visitor has now
  // (recall), kept up to date here.
  //   otherwise the style it has until one is picked
  //   id        the panel's id
  //   art()     the picture to show in the gallery, or null until it's loaded
  //   draw()    show the border as chosen says; settled() after a style is picked or the width let go
  //   fit(panel, box)  keep the open panel where there's room for it
  //   opening() before it opens
  function gallery({ world, region, chosen, otherwise = '', id, art, draw, settled = () => {}, fit, opening = () => {} }) {
    const box = makeEl('div', 'leaflet-bar measure-control border-control');
    const button = makeEl('button', 'measure-btn icon-only border-btn');
    button.type = 'button';
    button.append(icon('frame'));
    button.setAttribute('aria-label', 'Map Border');
    button.setAttribute('aria-expanded', 'false');
    const panel = makeEl('div', 'faction-panel border-panel');
    panel.id = id;
    panel.hidden = true;
    button.setAttribute('aria-controls', panel.id);
    const close = makeEl('button', 'faction-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => open(false));

    const thumbs = new Map();
    const choice = (key, name) => {
      const b = makeEl('button', 'border-choice');
      b.type = 'button';
      if (key) b.append(makeEl('span', 'border-thumb'));
      b.append(makeEl('span', 'border-name', name));
      b.addEventListener('click', () => { chosen.key = key; update(); settled(); remember('', world, key || 'none'); });
      thumbs.set(key, b);
      return b;
    };
    const section = (title, styles) => {
      const grid = makeEl('div', 'border-grid');
      grid.append(...Object.keys(styles).map((key) => choice(key, styles[key].name)));
      return [makeEl('div', 'border-heading', title), grid];
    };

    // The width: the border follows as the slider moves, and the view once it's let go
    const slider = makeEl('input');
    slider.type = 'range';
    slider.min = WIDTHS.min; slider.max = WIDTHS.max; slider.step = WIDTHS.step;
    const readout = makeEl('span', 'border-width-value');
    let frame = 0;
    const soon = (fn) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fn); };
    slider.addEventListener('input', () => { chosen.width = Number(slider.value); showSettings(); soon(draw); });
    slider.addEventListener('change', () => { remember('-width', world, chosen.width === 100 ? '' : String(chosen.width)); requestAnimationFrame(settled); });
    const widthRow = makeEl('label', 'border-width');
    widthRow.append(makeEl('span', null, 'Width'), slider, readout);
    const top = makeEl('div', 'border-top');
    top.append(choice('', 'None'), widthRow);

    // The simple ones' paper colour, and ↺ to go back to the usual one
    const colour = makeEl('button', 'border-colour-swatch');   // opens the picker (colour-picker.js)
    colour.type = 'button';
    colour.setAttribute('aria-label', "Simple borders' colour");
    const reset = makeEl('button', 'border-colour-reset', '↺');
    reset.type = 'button';
    reset.title = 'Original colour';
    reset.setAttribute('aria-label', 'Original colour');
    const setPaper = (value) => {
      chosen.colour = value;
      showSettings();
      soon(() => { if (SIMPLE[chosen.key]) draw(); drawThumbs(SIMPLE); });
    };
    const keepPaper = () => remember('-paper', world, chosen.colour === PAPER ? '' : chosen.colour);
    ColourPicker.attach(colour, { get: () => chosen.colour, onInput: setPaper, onChange: keepPaper });
    reset.addEventListener('click', () => { ColourPicker.close(); setPaper(PAPER); keepPaper(); });
    const colourRow = makeEl('span', 'border-colour');
    colourRow.append(makeEl('span', null, 'Simple Colour'), colour, reset);

    // the title and settings stay put; the styles scroll under them
    const scroll = makeEl('div', 'border-scroll');
    scroll.append(...section('Simple', SIMPLE), ...section('Stylized', STYLIZED));
    panel.append(close, makeEl('div', 'faction-panel-title', 'Map Border'), top, colourRow, scroll);
    box.append(button, panel);
    hoverLabel(button, 'Map Border', 'right', box);

    function showSettings() {
      slider.value = chosen.width;
      readout.textContent = `${chosen.width}%`;
      slider.disabled = !chosen.key;
      colour.style.background = chosen.colour;
      reset.hidden = chosen.colour === PAPER;
      thumbs.forEach((b, key) => { b.classList.toggle('selected', key === chosen.key); b.setAttribute('aria-pressed', String(key === chosen.key)); });
    }
    function update() { showSettings(); draw(); }
    function drawThumbs(styles) {
      if (panel.hidden) return;
      const picture = art();
      for (const key of Object.keys(styles)) thumbs.get(key).firstChild.replaceChildren(thumbnail(styles[key], picture, region, 96, 72, 15, chosen.colour));
    }
    const refit = () => { if (!panel.hidden && !panel.dataset.sized) fit(panel, box); };   // (data-sized: resized by hand, resizable.js)
    function open(on) {
      if (on === !panel.hidden) return;
      if (!on) ColourPicker.close();
      else opening();
      panel.hidden = !on;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-expanded', String(on));
      if (!on) return;
      drawThumbs(STYLES);
      refit();
    }
    window.addEventListener('resize', refit);
    button.addEventListener('click', () => open(panel.hidden));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open(false); });
    // Changed on the other page, in another tab or before coming Back to this one
    const again = () => { if (box.isConnected) { Object.assign(chosen, recall(world, otherwise)); update(); drawThumbs(SIMPLE); } };
    window.addEventListener('pageshow', (e) => { if (e.persisted) again(); });
    window.addEventListener('storage', (e) => { if (e.key === null || ['', '-width', '-paper'].some((w) => e.key === keyFor(w, world))) again(); });

    showSettings();
    return { box, open, refit };
  }

  // ---------- On the world map ----------

  function add(map, region, world) {
    const chosen = recall(world);
    const pane = map.createPane('map-border');
    pane.style.zIndex = 660;   // over everything on the map: fog and its outlines, factions, trails, markers and labels
    pane.style.pointerEvents = 'none';
    const reach = (t) => L.latLngBounds([[-t, -t], [region.height + t, region.width + t]]);   // the map and its border

    let overlays = [], level = 0;
    function show(force) {
      const want = current ? levelFor(map.getZoom()) : 0;
      if (!force && want === level) return;
      level = want;
      const old = overlays;
      overlays = current ? current.sides(level).map((s) => canvasOverlay(s.canvas, s.bounds, { pane: 'map-border', interactive: false }).addTo(map)) : [];
      old.forEach((o) => { if (!overlays.some((n) => n.getElement() === o.getElement())) map.removeLayer(o); });
    }
    map.on('zoomend', () => show());
    const draw = () => { current = chosen.key ? build(chosen, region) : null; show(true); };

    // The map and its border as large as the window allows: any zoom, not only the usual steps
    function fitFrame(how, options) {
      const snap = map.options.zoomSnap;
      map.options.zoomSnap = 0;
      map[how](reach(current.t * 1.15), options);
      map.options.zoomSnap = snap;
    }
    // Picking one shows it: if the whole map is in view, or none of the border is, zoom out to fit both
    function settled() {
      if (!current) return;
      const view = map.getBounds(), art = L.latLngBounds([[0, 0], [region.height, region.width]]);
      if (view.pad(0.02).contains(art) || art.contains(view)) fitFrame('flyToBounds', { duration: 0.6 });
    }
    // A tidy height, or less if the map is shorter: the styles scroll
    function fit(panel, box) {
      const area = map.getContainer().getBoundingClientRect(), b = box.getBoundingClientRect();
      panel.style.maxWidth = `${area.right - b.right - 18}px`;
      panel.style.maxHeight = `${Math.min(540, Math.max(120, b.bottom - Math.max(area.top, 0) - 10))}px`;
    }

    const { box, open, refit } = gallery({
      world, region, chosen, id: 'borderPanel', draw, settled, fit,
      art: () => { const img = map.getContainer().querySelector('img.leaflet-image-layer'); return img && img.complete && img.naturalWidth ? img : null; },
      opening: () => document.querySelector('.faction-panel:not(.border-panel):not([hidden]) .faction-close')?.click(),   // they'd overlap
    });
    ['click', 'dblclick', 'mousedown', 'wheel', 'pointerdown', 'touchstart'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
    map.on('resize', refit);
    map.on('click', () => open(false));
    document.addEventListener('click', (e) => { if (e.target.closest?.('.faction-btn')) open(false); }, true);
    const Control = L.Control.extend({ options: { position: 'bottomleft' }, onAdd: () => box });
    map.addControl(new Control());

    draw();
    if (current) fitFrame('fitBounds', { animate: false });   // start with all of it in view
  }

  // For Save image: the sides, sharp enough for a picture at this zoom (none without a border)
  const pictures = (zoom, sharper) => (current ? current.sides(levelFor(zoom, sharper)) : []);

  // ---------- On the Regions page ----------

  // card is the link holding a world's picture (img). The border goes inside the card, round the
  // picture, which gives up the room for it. -> the button and gallery, to put beside the card
  function addToCard(card, img, region, world) {
    const chosen = recall(world, REGIONS_DEFAULT);
    const canvas = makeEl('canvas', 'region-border');
    card.append(canvas);
    let drawn = '';
    function draw(force = true) {
      const t = chosen.key ? (Math.min(region.width, region.height) / region.width) * THICKNESS * (chosen.width / 100) : 0;   // as a part of the picture's width
      const w = card.clientWidth, px = Math.round((w * t) / (1 + 2 * t));
      card.style.padding = px ? `${px}px` : '';
      card.parentElement?.style.setProperty('--border', `${px}px`);
      card.classList.toggle('has-border', !!px);
      const h = card.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.hidden = !px || !img.clientHeight;
      const now = [w, h, dpr].join();
      if (canvas.hidden || (!force && now === drawn)) return;
      drawn = now;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      paper = chosen.colour;
      const T = Math.max(1, Math.round(px * dpr));
      drawFrame(canvas.getContext('2d'), STYLES[chosen.key], canvas.width - 2 * T, canvas.height - 2 * T, T);
    }
    new ResizeObserver(() => draw(false)).observe(card);   // once the picture loads, and as the window changes

    // Upwards from the button, or downwards if there's more room on screen that way
    function fit(panel, box) {
      const b = box.getBoundingClientRect(), above = b.bottom - 12, below = window.innerHeight - b.top - 12;
      const down = above < 400 && below > above;
      panel.style.top = down ? '0' : '';
      panel.style.bottom = down ? 'auto' : '';
      panel.style.maxWidth = `${document.documentElement.clientWidth - b.right - 18}px`;
      panel.style.maxHeight = `${Math.min(540, Math.max(160, down ? below : above))}px`;
    }
    const { box, open } = gallery({ world, region, chosen, otherwise: REGIONS_DEFAULT, id: `borderPanel-${world.replace(/\W+/g, '-')}`, draw, fit, art: () => (img.complete && img.naturalWidth ? img : null) });
    document.addEventListener('click', (e) => { if (!box.contains(e.target) && !e.target.closest?.('.colour-picker')) open(false); }, true);
    return box;
  }

  return { add, addToCard, pictures, styles: () => Object.keys(STYLES) };
})();
