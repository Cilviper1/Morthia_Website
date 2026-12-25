// Manage regions page (DM only): add, rename, re-map and delete regions.
// Every change publishes straight away through netlify/functions/manage-regions.mjs as
// the logged-in DM (DMAuth, dm-login.js), then this page watches the live regions.js
// until the change is on the site.

(function () {
  const PUBLISH_URL = '/.netlify/functions/manage-regions';
  const MAP_LIMIT = 16_000_000;    // bytes; a bigger file is saved again at the same size in pixels, a little more compressed
  const PIECE = 3_900_000;         // bytes sent at a time (a multiple of 3); with base64 this stays under Netlify's 6 MB request limit
  const COPIES = [['small', 2048, 900_000], ['medium', 4096, 3_000_000]];   // lighter copies for when zoomed out: pixels wide, bytes
  const THUMB_LIMIT = 300_000;
  const THUMB_WIDTH = 1200;
  const MAX_PIXELS = 64_000_000;   // bigger pictures are scaled down first, so browsers can draw them
  const NAME_RULE = /^[A-Za-z0-9_-]{1,60}$/;
  const LIVE_CHECK_MS = 5000;
  const LIVE_GIVE_UP_MS = 10 * 60 * 1000;

  let regions = REGION_DATA.regions;  // what this page shows; updated after each publish
  let busy = false;

  const els = {
    status: document.getElementById('status'),
    list: document.getElementById('regionList'),
    template: document.getElementById('regionTemplate'),
    newName: document.getElementById('newName'),
    newMap: document.getElementById('newMap'),
    createBtn: document.getElementById('createBtn'),
  };

  // ---------- Status line ----------

  function showStatus(text, kind = '', link) {
    els.status.hidden = false;
    els.status.className = 'manage-status' + (kind ? ` is-${kind}` : '');
    els.status.textContent = text;
    if (link) {
      const a = document.createElement('a');
      a.href = link.href;
      a.textContent = link.text;
      els.status.append(' ', a);
    }
  }

  function setBusy(on) {
    busy = on;
    document.querySelectorAll('main button, main input').forEach(el => {
      if (on) { el.dataset.wasDisabled = el.disabled ? '1' : ''; el.disabled = true; }
      else if ('wasDisabled' in el.dataset) { el.disabled = el.dataset.wasDisabled === '1'; delete el.dataset.wasDisabled; }
    });
  }

  // ---------- Region list ----------

  function render() {
    els.list.replaceChildren();
    for (const [name, region] of Object.entries(regions)) {
      const card = els.template.content.firstElementChild.cloneNode(true);
      const q = `?region=${encodeURIComponent(name)}`;
      const thumb = card.querySelector('.region-thumb');
      thumb.src = `../worlds/${encodeURIComponent(name)}/${encodeURIComponent(region.thumb)}`;
      thumb.addEventListener('error', () => { thumb.style.visibility = 'hidden'; }, { once: true });
      const link = card.querySelector('.region-name');
      link.textContent = name;
      link.href = `../world/index.html${q}`;
      card.querySelector('.region-size').textContent = `Map size ${region.width} × ${region.height}${region.dmOnly ? ' · only you can see it' : ''}`;

      card.querySelector('.region-delete-note').textContent =
        `This removes ${name}'s map, places, history and location maps from the site. ` +
        `Its Word history is kept in Documents/${name} (not shown on the site). Everything stays in the GitHub history.`;
      card.querySelector('.region-confirm-label').textContent = `Type ${name} to confirm`;
      card.querySelector('[data-form="rename"] input[name="to"]').value = name;

      wireCard(card, name, region);
      els.list.append(card);
    }
  }

  function wireCard(card, name, region) {
    const buttons = card.querySelectorAll('[data-open]');
    const forms = card.querySelectorAll('[data-form]');
    buttons.forEach(btn => {
      btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', () => {
        const opening = btn.getAttribute('aria-expanded') !== 'true';
        buttons.forEach(b => b.setAttribute('aria-expanded', String(opening && b === btn)));
        forms.forEach(f => { f.hidden = !(opening && f.dataset.form === btn.dataset.open); });
      });
    });

    // Rename
    const renameForm = card.querySelector('[data-form="rename"]');
    renameForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const to = renameForm.elements.to.value.trim();
      const problem = nameProblem(to, name);
      if (problem) return showStatus(problem, 'error');
      publish({ action: 'rename', from: name, to }, `Renamed ${name} to ${to}.`);
    });

    // New map
    const mapForm = card.querySelector('[data-form="map"]');
    const shapeNote = card.querySelector('.region-shape-note');
    let picked = null;
    mapForm.elements.file.addEventListener('change', async () => {
      picked = null;
      shapeNote.hidden = true;
      const file = mapForm.elements.file.files[0];
      if (!file) return;
      try {
        const size = await pictureSize(file);
        picked = file;
        const oldRatio = region.width / region.height;
        const newRatio = size.width / size.height;
        shapeNote.hidden = false;
        shapeNote.textContent = Math.abs(newRatio / oldRatio - 1) > 0.01
          ? `This picture is ${size.width} × ${size.height}, a different shape from the current map ` +
            `(${region.width} × ${region.height}). Keeping shapes stretches the picture to the old outline; ` +
            `stretching shapes moves every place to match the new picture.`
          : `This picture is ${size.width} × ${size.height}, the same shape as the current map.`;
      } catch {
        showStatus("That file couldn't be opened as a picture.", 'error');
      }
    });
    mapForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!picked) return showStatus('Choose a map picture first.', 'error');
      const rescale = mapForm.elements.rescale.value === 'stretch';
      const pictures = await preparePictures(picked);
      if (!pictures) return;
      publish({ action: 'map', name, rescale, ...pictures }, `${name} has its new map.`);
    });

    // Delete
    const deleteForm = card.querySelector('[data-form="delete"]');
    const deleteBtn = deleteForm.querySelector('button');
    deleteForm.elements.confirm.addEventListener('input', () => {
      deleteBtn.disabled = deleteForm.elements.confirm.value !== name;
    });
    deleteForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (deleteForm.elements.confirm.value !== name) return;
      if (Object.keys(regions).length < 2) return showStatus("The last region can't be deleted.", 'error');
      publish({ action: 'delete', name, confirm: name }, `Deleted ${name}.`);
    });
  }

  function nameProblem(name, except) {
    if (!NAME_RULE.test(name)) return 'Region names can only use letters, numbers, - and _ (no spaces), up to 60 characters.';
    if (name === except) return 'That is already its name.';
    const lower = name.toLowerCase();
    if (Object.keys(regions).some(n => n.toLowerCase() === lower && n !== except)) return `There's already a region called ${name}.`;
    return null;
  }

  // ---------- Add a region ----------

  els.createBtn.addEventListener('click', async () => {
    const name = els.newName.value.trim();
    const problem = nameProblem(name);
    if (problem) return showStatus(problem, 'error');
    const file = els.newMap.files[0];
    if (!file) return showStatus('Choose a map picture for the new region.', 'error');
    const pictures = await preparePictures(file);
    if (!pictures) return;
    const done = await publish({ action: 'create', name, ...pictures }, `Added ${name}.`);
    if (done) { els.newName.value = ''; els.newMap.value = ''; }
  });

  // ---------- Pictures ----------

  async function pictureSize(file) {
    const bmp = await createImageBitmap(file);
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    return size;
  }

  function toBlob(canvas, type, quality) {
    return new Promise((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality));
  }

  function draw(bmp, width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, width, height);
    return canvas;
  }

  // WebP where the browser can make it, JPEG otherwise.
  // Returns { fit } (a blob within the limit) or { smallest } (the smallest blob tried).
  async function encodeUnder(canvas, limit, qualities) {
    let last;
    for (const q of qualities) {
      last = await toBlob(canvas, 'image/webp', q);
      if (last.type !== 'image/webp') last = await toBlob(canvas, 'image/jpeg', q);
      if (last.size <= limit) return { fit: last };
    }
    return { smallest: last };
  }

  // Draw the picture as large as allowed, making it smaller until it fits the byte limit
  async function shrinkToFit(bmp, scale, limit, qualities, onStep) {
    for (;;) {
      const width = Math.max(1, Math.round(bmp.width * scale));
      const height = Math.max(1, Math.round(bmp.height * scale));
      if (onStep) await onStep(width, height);
      const { fit, smallest } = await encodeUnder(draw(bmp, width, height), limit, qualities);
      if (fit) return { blob: fit, width, height };
      if (width * height < 10_000) throw new Error('cannot fit');
      // file size goes roughly with the number of pixels: jump close to the size that fits
      scale *= Math.min(0.9, Math.sqrt(limit / smallest.size) * 0.95);
    }
  }

  function extOf(type) {
    return { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[type];
  }

  function base64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  // Send one picture, in pieces. The function puts it on GitHub (not on the site yet) -> what to publish it with
  async function sendPicture({ blob, width, height }, onSent) {
    const ext = extOf(blob.type), upload = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    const count = Math.ceil(blob.size / PIECE);
    let sha;
    for (let index = 0; index < count; index++) {
      const piece = blob.slice(index * PIECE, (index + 1) * PIECE);
      ({ sha } = await DMAuth.post(PUBLISH_URL, { action: 'picture', upload, index, count, ext, data: await base64(piece) }));
      onSent(piece.size);
    }
    return { ext, width, height, sha };
  }

  // The map at full size, its lighter copies and a landing-page picture: made here, then sent
  async function preparePictures(file) {
    let bmp;
    try {
      bmp = await createImageBitmap(file);
    } catch {
      showStatus("That file couldn't be opened as a picture.", 'error');
      return null;
    }
    setBusy(true);
    try {
      const width = bmp.width, height = bmp.height;
      const pictures = {};
      if (file.size <= MAP_LIMIT && extOf(file.type) && width * height <= MAX_PIXELS) {
        pictures.image = { blob: file, width, height };   // send it as it is, with no loss of quality
      } else {
        // (every one of these keeps all the pixels; it's only made smaller if none of them fits)
        pictures.image = await shrinkToFit(bmp, Math.min(1, Math.sqrt(MAX_PIXELS / (width * height))), MAP_LIMIT, [0.95, 0.92, 0.88, 0.8],
          async (w, h) => {
            showStatus(`Preparing the map (${w} × ${h})… this can take a minute for a large map.`);
            await new Promise(r => setTimeout(r, 30));   // let the message show
          });
      }

      for (const [key, wide, limit] of COPIES) {
        if (width > wide * 1.2) pictures[key] = await shrinkToFit(bmp, wide / width, limit, [0.85, 0.75, 0.65]);
      }
      pictures.thumb = await shrinkToFit(bmp, Math.min(1, THUMB_WIDTH / bmp.width), THUMB_LIMIT, [0.8, 0.6]);

      const total = Object.values(pictures).reduce((n, p) => n + p.blob.size, 0);
      let sent = 0;
      const progress = (bytes) => { sent += bytes; showStatus(`Uploading the map… ${Math.floor((sent / total) * 100)}%`); };
      progress(0);
      const ready = {};
      try {
        for (const [key, p] of Object.entries(pictures)) ready[key] = await sendPicture(p, progress);
      } catch (err) {
        showStatus(err.message, 'error');   // (nothing on the site has changed)
        return null;
      }
      return ready;
    } catch {
      showStatus("Sorry, the picture couldn't be prepared in this browser. Try a smaller picture or another browser.", 'error');
      return null;
    } finally {
      bmp.close();
      setBusy(false);
    }
  }

  // ---------- Publishing ----------

  async function publish(body, doneText) {
    if (busy) return false;
    setBusy(true);
    showStatus('Publishing…');
    try {
      const result = await DMAuth.post(PUBLISH_URL, body);
      regions = result.regions.regions;
      render();
      showStatus(`${doneText} The site is updating — this usually takes a minute or two…`, '',
        result.commit ? { href: result.commit, text: 'See the change on GitHub' } : null);
      waitUntilLive(result.regions, doneText);
      return true;
    } catch (err) {
      showStatus(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Watch the live regions.js until it shows this change
  let liveWatch = 0;
  async function waitUntilLive(expected, doneText) {
    const watch = ++liveWatch;
    const want = JSON.stringify(expected);
    const started = Date.now();
    while (watch === liveWatch && Date.now() - started < LIVE_GIVE_UP_MS) {
      await new Promise(r => setTimeout(r, LIVE_CHECK_MS));
      if (watch !== liveWatch) return;
      try {
        const text = await (await fetch('../regions.js', { cache: 'no-store' })).text();
        const m = text.match(/\/\/ BEGIN REGION DATA\n\s*const REGION_DATA = ([\s\S]*?);\s*\n\/\/ END REGION DATA/);
        if (m && JSON.stringify(JSON.parse(m[1])) === want) {
          showStatus(`${doneText} It's live on the site now.`, 'done', { href: '../index.html', text: 'Open the regions page' });
          return;
        }
      } catch { /* try again */ }
    }
    if (watch === liveWatch) {
      showStatus(`${doneText} It's published, but the site hasn't updated yet. Check the deploy in Netlify.`, 'error');
    }
  }

  render();
})();
