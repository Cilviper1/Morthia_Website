// Save what's on screen as a picture, for player handouts or Discord.
// A camera button ("Save image") in the map's bottom-right corner draws the current view
// into a JPEG: the map art, any factions the visitor has turned on (with a small
// legend), the DM's fog (always as players see it), the map's border if one is on, the party's groups and trails unless
// hidden, and the world's name.
// Only what visitors can already see goes in. Used by renderMap.js:
// SaveView.add(map, region, worldKey, shownFactions), where shownFactions() lists
// the factions currently on the map (FactionLayer.shown).

const SaveView = (() => {
  const SCALE = 2;          // pixels per screen pixel, for a sharp picture
  const MAX_SIDE = 4096;    // keep the file a sensible size on big screens

  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Couldn't load the map picture"));
      img.src = src;
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  async function render(map, region, factions) {
    const size = map.getSize();
    const scale = Math.min(SCALE, MAX_SIDE / Math.max(size.x, size.y));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(size.x * scale);
    canvas.height = Math.round(size.y * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    const pt = (ll) => map.latLngToContainerPoint(Array.isArray(ll) ? { lat: ll[0], lng: ll[1] } : ll);

    const fontLabel = css('--font-label', 'serif');
    const fontDisplay = css('--font-display', 'serif');
    const tile = css('--tile', '#162d35');
    const text = css('--text', '#ffffff');
    const gold = css('--gold', '#b67c00');

    // Background, then the map art where it sits on screen
    ctx.fillStyle = getComputedStyle(map.getContainer()).backgroundColor || '#4c7176';
    ctx.fillRect(0, 0, size.x, size.y);
    // the full map picture (the page may only have loaded a lighter size so far: regions.js)
    const onPage = map.mapPicture ? map.mapPicture.full() : map.getContainer().querySelector('img.leaflet-image-layer');
    const art = onPage && onPage.complete && onPage.naturalWidth ? onPage : await loadImage(region.image);
    const a = pt([region.height, 0]), b = pt([0, region.width]);   // top-left, bottom-right
    ctx.drawImage(art, a.x, a.y, b.x - a.x, b.y - a.y);
    // what's drawn on it stays inside it, as on screen (regions.js trimToMap)
    ctx.save();
    ctx.beginPath();
    ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.clip();

    // Factions the visitor has turned on
    // (a soft-edged faction is blurred like on screen; browsers without canvas blur get a plain edge)
    const FL = typeof FactionLayer !== 'undefined' ? FactionLayer : null;
    // screen pixels per map unit, from the zoom (two map points' screen positions are rounded
    // to whole pixels, so their difference is 0 when zoomed out)
    const pxPerUnit = map.options.crs.scale(map.getZoom());
    for (const f of factions) {
      const soft = f.edge === 'soft';
      ctx.beginPath();
      for (const area of f.areas) {
        area.forEach((p, i) => { const q = pt(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
        ctx.closePath();
      }
      ctx.save();
      if (soft && FL && 'filter' in ctx) ctx.filter = `blur(${FL.blurRadius(FL.blurWidth(f), pxPerUnit) * scale}px)`;   // canvas pixels
      ctx.globalAlpha = soft ? 0.3 : 0.25;
      ctx.fillStyle = f.color;
      ctx.fill('nonzero');
      ctx.strokeStyle = f.color;
      if (!soft) {
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.stroke();
      }
      ctx.restore();
    }

    // The DM's fog, as players see it, so a saved picture never shows what's under it.
    // Each fog area is drawn solid on a canvas of its own, then laid on at its opacity (as on screen).
    const FG = typeof FogLayer !== 'undefined' ? FogLayer : null;
    for (const f of FG ? FG.fogs() : []) {
      const layer = document.createElement('canvas');
      layer.width = canvas.width;
      layer.height = canvas.height;
      const lc = layer.getContext('2d');
      const trace = (c, area) => {
        c.beginPath();
        area.forEach((p, i) => { const q = pt(p); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
        c.closePath();
      };
      // As on screen (fog.js): the whole shape solid and textured first, each area filled on its
      // own so overlapping areas join up, then the puffs; then blurred and faded as one picture
      const solid = document.createElement('canvas');
      solid.width = canvas.width;
      solid.height = canvas.height;
      const sc = solid.getContext('2d');
      sc.scale(scale, scale);
      const tile = FG.textureTile && FG.textureTile(f.color);   // the cloudy texture, as on screen
      sc.fillStyle = (tile && sc.createPattern(tile, 'repeat')) || f.color;
      for (const area of f.areas) { trace(sc, area); sc.fill(); }
      if (f.edge === 'cloud') {
        sc.beginPath();
        for (const puff of fogPuffs(f)) {
          const q = pt(puff.center);
          sc.moveTo(q.x + puff.r * pxPerUnit, q.y);
          sc.arc(q.x, q.y, puff.r * pxPerUnit, 0, Math.PI * 2);
        }
        sc.fill('nonzero');
      }
      const blur = FG.blurPx(f, pxPerUnit);
      if (blur && 'filter' in lc) lc.filter = `blur(${blur * scale}px)`;   // canvas pixels
      lc.drawImage(solid, 0, 0);
      lc.filter = 'none';
      if (fogFade(f) && FG.fadeIn) FG.fadeIn(layer, fogFade(f) * pxPerUnit * scale, solid);   // canvas pixels
      if (f.edge === 'dashed') {
        lc.scale(scale, scale);
        FG.dashedBorder(lc, f.areas, trace, FG.darker(f.color), 1);
      }
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = fogOpacity(f);
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    }

    // The party's groups as the map shows them (left out while hidden with the Party button)
    const PL = typeof PartyLayer !== 'undefined' ? PartyLayer : null;
    const partyGroups = PL && !PL.hidden() ? PL.groups() : [];
    for (const g of partyGroups) {
      const trail = [...g.route, g.location].map(pt);
      if (trail.length > 1) {
        ctx.beginPath();
        trail.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.strokeStyle = g.color || '#ffd166';
        ctx.globalAlpha = g.merged ? 0.6 : 0.9;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.setLineDash([2, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
        // where the trail begins: a ring in the trail's colour, as on the map
        ctx.beginPath();
        ctx.arc(trail[0].x, trail[0].y, 6, 0, Math.PI * 2);
        ctx.globalAlpha = g.merged ? 0.6 : 1;
        ctx.fillStyle = '#162d35';
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();   // the markers and labels aren't trimmed
    for (const g of partyGroups) {
      if (g.merged) continue;   // rejoined another group: its trail only
      const m = pt(g.location);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#162d35';
      ctx.stroke();
      // the flag icon, as on the map (regions.js ICON_PATHS.flag, 24-unit box scaled to 15px)
      ctx.save();
      ctx.translate(m.x - 7.5, m.y - 7.5);
      ctx.scale(15 / 24, 15 / 24);
      ctx.strokeStyle = '#162d35';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D('M5 21V3.5'));
      ctx.stroke(new Path2D('M5 4h12.5l-2.5 4.5 2.5 4.5H5'));
      ctx.restore();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = g.label || 'The party';
      ctx.font = `13px ${fontLabel}`;
      const w = ctx.measureText(label).width + 16;
      roundRect(ctx, m.x - w / 2, m.y - 44, w, 22, 4);
      ctx.fillStyle = tile;
      ctx.fill();
      ctx.strokeStyle = gold;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = text;
      ctx.fillText(label, m.x, m.y - 32);
    }

    // The border round the map, if the visitor has one on (borders.js): over everything on it
    if (typeof MapBorder !== 'undefined') {
      for (const side of MapBorder.pictures(map.getZoom(), scale)) {
        const p = pt([side.bounds[1][0], side.bounds[0][1]]), q = pt([side.bounds[0][0], side.bounds[1][1]]);   // top-left, bottom-right
        ctx.drawImage(side.canvas, p.x, p.y, q.x - p.x, q.y - p.y);
      }
    }

    // Legend for the factions shown (bottom left)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (factions.length) {
      ctx.font = `13px ${fontLabel}`;
      const rowH = 20, pad = 10;
      const w = Math.min(size.x - 24, Math.max(...factions.map((f) => ctx.measureText(f.name).width)) + 26 + pad * 2);
      const h = factions.length * rowH + pad * 2 - 4;
      roundRect(ctx, 12, size.y - 12 - h, w, h, 6);
      ctx.fillStyle = tile;
      ctx.globalAlpha = 0.88;
      ctx.fill();
      ctx.globalAlpha = 1;
      factions.forEach((f, i) => {
        const y = size.y - 12 - h + pad + i * rowH + 8;
        ctx.save();
        ctx.fillStyle = f.color;
        ctx.globalAlpha = 0.85;
        if (f.edge === 'soft' && 'filter' in ctx) ctx.filter = `blur(${1.5 * scale}px)`;
        ctx.fillRect(12 + pad, y - 7, 14, 14);
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.fillStyle = text;
        ctx.fillText(f.name, 12 + pad + 22, y + 1, w - pad * 2 - 22);
      });
    }

    // The world's name (bottom right)
    ctx.textAlign = 'right';
    ctx.font = `italic 22px ${fontDisplay}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.strokeText(region.name, size.x - 14, size.y - 22);
    ctx.fillStyle = '#fff';
    ctx.fillText(region.name, size.x - 14, size.y - 22);

    return canvas;
  }

  function add(map, region, world, shownFactions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'measure-btn icon-only save-view-btn';
    iconLabel(button, 'camera');   // icon only: its name flows out beside it on hover
    button.setAttribute('aria-label', 'Save image');
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = '…';
      try {
        const canvas = await render(map, region, shownFactions());
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (!blob) throw new Error('Your browser could not make the picture');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${world}-map.jpg`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        button.textContent = '✓';
      } catch (err) {
        console.error(err);
        button.textContent = '✕';
      }
      setTimeout(() => { iconLabel(button, 'camera'); button.disabled = false; }, 1800);
    });
    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control';
    box.append(button);
    hoverLabel(button, 'Save image', 'left', box);
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
    const Control = L.Control.extend({ options: { position: 'bottomright' }, onAdd: () => box });
    map.addControl(new Control());
  }

  return { add, render };
})();
