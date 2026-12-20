// Save what's on screen as a picture, for player handouts or Discord.
// A camera button ("Save image") in the map's bottom-right corner draws the current view
// into a JPEG: the map art, any factions the visitor has turned on (with a small
// legend), the party's trail and marker if published and not hidden, and the world's name.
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
    const navy = css('--navy-800', '#162d35');
    const gold = css('--gold', '#b67c00');

    // Background, then the map art where it sits on screen
    ctx.fillStyle = getComputedStyle(map.getContainer()).backgroundColor || '#4f7377';
    ctx.fillRect(0, 0, size.x, size.y);
    const onPage = map.getContainer().querySelector('img.leaflet-image-layer');
    const art = onPage && onPage.complete && onPage.naturalWidth ? onPage : await loadImage(region.image);
    const a = pt([region.height, 0]), b = pt([0, region.width]);   // top-left, bottom-right
    ctx.drawImage(art, a.x, a.y, b.x - a.x, b.y - a.y);

    // Factions the visitor has turned on
    // (a soft-edged faction is blurred like on screen; browsers without canvas blur get a plain edge)
    const FL = typeof FactionLayer !== 'undefined' ? FactionLayer : null;
    const pxPerUnit = Math.abs(pt([0, 1]).x - pt([0, 0]).x);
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

    // The party, if the DM has put them on the map
    let party = null;
    const partyHidden = typeof PartyLayer !== 'undefined' && PartyLayer.hidden();   // turned off with its button
    try {
      const res = partyHidden ? null : await fetch(region.party, { cache: 'no-cache' });
      if (res && res.ok) party = await res.json();
    } catch { /* no party */ }
    if (party && Array.isArray(party.location)) {
      const trail = [...(Array.isArray(party.route) ? party.route : []), party.location].map(pt);
      if (trail.length > 1) {
        ctx.beginPath();
        trail.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.strokeStyle = '#ffd166';
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.setLineDash([2, 8]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      const m = pt(party.location);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1d2b30';
      ctx.stroke();
      // the flag icon, as on the map (regions.js ICON_PATHS.flag, 24-unit box scaled to 15px)
      ctx.save();
      ctx.translate(m.x - 7.5, m.y - 7.5);
      ctx.scale(15 / 24, 15 / 24);
      ctx.strokeStyle = '#1d2b30';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D('M5 21V3.5'));
      ctx.stroke(new Path2D('M5 4h12.5l-2.5 4.5 2.5 4.5H5'));
      ctx.restore();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = party.label || 'The party';
      ctx.font = `13px ${fontLabel}`;
      const w = ctx.measureText(label).width + 16;
      roundRect(ctx, m.x - w / 2, m.y - 44, w, 22, 4);
      ctx.fillStyle = navy;
      ctx.fill();
      ctx.strokeStyle = gold;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(label, m.x, m.y - 32);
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
      ctx.fillStyle = 'rgba(22, 45, 53, 0.88)';
      ctx.fill();
      factions.forEach((f, i) => {
        const y = size.y - 12 - h + pad + i * rowH + 8;
        ctx.save();
        ctx.fillStyle = f.color;
        ctx.globalAlpha = 0.85;
        if (f.edge === 'soft' && 'filter' in ctx) ctx.filter = `blur(${1.5 * scale}px)`;
        ctx.fillRect(12 + pad, y - 7, 14, 14);
        ctx.restore();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff';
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
    iconLabel(button, 'camera');   // icon only: the name is its tooltip
    button.title = 'Save image: save what you see as a picture';
    button.setAttribute('aria-label', 'Save image');
    button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = '…';
      button.title = 'Saving…';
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
        button.title = 'Saved';
      } catch (err) {
        console.error(err);
        button.textContent = '✕';
        button.title = "Couldn't save the picture";
      }
      setTimeout(() => { iconLabel(button, 'camera'); button.title = 'Save image: save what you see as a picture'; button.disabled = false; }, 1800);
    });
    const box = document.createElement('div');
    box.className = 'leaflet-bar measure-control';
    box.append(button);
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
    const Control = L.Control.extend({ options: { position: 'bottomright' }, onAdd: () => box });
    map.addControl(new Control());
  }

  return { add, render };
})();
