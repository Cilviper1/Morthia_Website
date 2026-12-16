// Map editor: view, add, replace or remove a place's location map picture.
// The picture is the one the world map shows with "Show Map" (see renderMap.js):
// Location_images/<World>/<Place name>.<type>, else Location_images/<Place name>.<type>.
// Changes publish straight away through netlify/functions/location-image.mjs.
// Uses the editor's REGION_KEY, REGION, placesData and toast().

(() => {
  const PUBLISH_URL = '/.netlify/functions/location-image';
  const TYPES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'PNG', 'JPG', 'JPEG', 'WEBP'];  // as renderMap.js
  const SEND_AS_IS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
  const LIMIT = 3_900_000;        // bytes; with base64 this stays under Netlify's 6 MB request limit
  const MAX_PIXELS = 64_000_000;  // bigger pictures are scaled down first, so browsers can draw them

  const el = (id) => document.getElementById(id);
  const ui = {
    hint: el('locImgHint'), body: el('locImgBody'), for: el('locImgFor'),
    preview: el('locImgPreview'), pic: el('locImgPic'), status: el('locImgStatus'),
    add: el('locImgAddBtn'), replace: el('locImgReplaceBtn'), remove: el('locImgRemoveBtn'),
    file: el('locImgFile'),
  };
  const dialog = el('locImgDialog');

  // Changes published in this visit, shown until the site has caught up:
  // place name -> { url (or null when removed) }
  const published = new Map();
  let place = null;      // the place shown
  let found = null;      // { url, shared } or null
  let showing = 0;       // ignores late answers for a place no longer shown

  // ---------- Finding the picture ----------

  function loadsAsImage(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  async function findPicture(name) {
    const file = encodeURIComponent(name);
    const candidates = [
      ...TYPES.map((ext) => ({ url: `../Location_images/${encodeURIComponent(REGION_KEY)}/${file}.${ext}`, shared: false })),
      ...TYPES.map((ext) => ({ url: `../Location_images/${file}.${ext}`, shared: true })),
    ];
    const ok = await Promise.all(candidates.map((c) => loadsAsImage(c.url)));
    return candidates[ok.indexOf(true)] || null;   // the world folder wins, as on the map
  }

  // Mirrors the server: the name has to work as a file name
  function nameProblem(name) {
    if (name !== name.trim()) return "Its name starts or ends with a space, so it can't have a map picture.";
    if (/[/\\<>"`]|[\x00-\x1f\x7f]/.test(name)) return 'Names containing / or \\ can\'t have a map picture.';
    if (name.startsWith('.')) return "Names starting with . can't have a map picture.";
    if (name.length > 200) return 'Its name is too long for a map picture.';
    return null;
  }

  // ---------- Showing it ----------

  function setButtons({ add = false, replace = false, remove = false }) {
    ui.add.hidden = !add;
    ui.replace.hidden = !replace;
    ui.remove.hidden = !remove;
  }

  function render() {
    ui.preview.hidden = !(found && found.url);
    if (found && found.url) {
      ui.pic.src = found.url;
      ui.preview.href = found.url;
    }
    const pending = published.has(place);
    ui.status.classList.toggle('is-pending', pending);
    if (pending) {
      ui.status.textContent = found
        ? 'Published. It will show on the map in a minute or two, once the site updates.'
        : 'Removed. The map will stop showing it in a minute or two, once the site updates.';
    } else if (found) {
      ui.status.textContent = found.shared
        ? 'Shown with "Show Map" on the world map. This picture is in the shared Location_images folder.'
        : 'Shown with "Show Map" on the world map.';
    } else {
      ui.status.textContent = 'No map picture yet.';
    }
    setButtons({ add: !found, replace: !!found, remove: !!found });
  }

  async function show(key) {
    const token = ++showing;
    const info = key != null ? placesData[key] : null;
    if (!info) {
      place = null;
      found = null;
      ui.hint.hidden = false;
      ui.body.hidden = true;
      return;
    }
    place = info.place || key;
    ui.hint.hidden = true;
    ui.body.hidden = false;
    ui.for.textContent = `Map picture for “${place}”`;
    ui.preview.hidden = true;

    const problem = nameProblem(place);
    if (problem) {
      found = null;
      ui.status.textContent = problem;
      setButtons({});
      return;
    }
    if (published.has(place)) {
      const p = published.get(place);
      found = p.url ? { url: p.url, shared: false } : null;
      render();
      return;
    }
    ui.status.textContent = 'Checking…';
    setButtons({});
    const result = await findPicture(place);
    if (token !== showing) return;
    found = result;
    render();
  }

  // ---------- Preparing a picture ----------

  function toBlob(canvas, type, quality) {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), type, quality));
  }

  // Small enough pictures go as they are; bigger ones become WebP (JPEG if the browser can't)
  async function prepare(file) {
    const bmp = await createImageBitmap(file);
    try {
      if (file.size <= LIMIT && SEND_AS_IS[file.type] && bmp.width * bmp.height <= MAX_PIXELS) {
        return { blob: file, ext: SEND_AS_IS[file.type], width: bmp.width, height: bmp.height };
      }
      let scale = Math.min(1, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height)));
      for (;;) {
        const width = Math.max(1, Math.round(bmp.width * scale));
        const height = Math.max(1, Math.round(bmp.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, width, height);
        let blob;
        for (const q of [0.85, 0.7]) {
          blob = await toBlob(canvas, 'image/webp', q);
          if (blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', q);
          if (blob.size <= LIMIT) return { blob, ext: SEND_AS_IS[blob.type], width, height };
        }
        if (width * height < 10_000) throw new Error('cannot fit');
        // file size goes roughly with the number of pixels: jump close to the size that fits
        scale *= Math.min(0.9, Math.sqrt(LIMIT / blob.size) * 0.95);
      }
    } finally {
      bmp.close();
    }
  }

  function base64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  // ---------- Dialog ----------

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function openDialog(...children) {
    dialog.innerHTML = '';
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, ...children);
    if (!dialog.open) dialog.showModal();
  }
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  // Password form that sends one change; onDone runs after it's published
  function passwordForm(label, body, onDone) {
    const form = h('form', 'publish-form');
    const field = h('label', 'field');
    field.append(h('span', null, 'Upload password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    field.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', label);
    submit.type = 'submit';
    const cancel = h('button', 'btn btn-secondary', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const actions = h('div', 'dialog-actions');
    actions.append(submit, cancel);
    form.append(field, msg, actions);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      msg.hidden = true;
      const was = submit.textContent;
      submit.textContent = 'Publishing…';
      try {
        const res = await fetch(PUBLISH_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ password: pw.value, world: REGION_KEY, ...(await body()) }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(res.status === 413 ? 'The picture is too large to upload.' : out.error || `Publishing failed (error ${res.status}).`);
        dialog.close();
        onDone();
      } catch (err) {
        msg.textContent = err.message === 'Failed to fetch' ? "Couldn't reach the site. Check your connection and try again." : err.message;
        msg.hidden = false;
        submit.disabled = false;
        submit.textContent = was;
      }
    });
    setTimeout(() => pw.focus(), 0);
    return form;
  }

  // ---------- Add / replace / remove ----------

  function pickFile() {
    ui.file.value = '';
    ui.file.click();
  }
  ui.add.addEventListener('click', pickFile);
  ui.replace.addEventListener('click', pickFile);

  ui.file.addEventListener('change', async () => {
    const file = ui.file.files[0];
    if (!file || !place) return;
    const name = place;
    const replacing = !!found;
    const shared = found && found.shared;
    const title = h('h2', 'dialog-title', `${replacing ? 'Replace' : 'Add'} the map for ${name}`);
    openDialog(title, h('p', 'dialog-text', 'Preparing the picture…'));

    let pic;
    try {
      pic = await prepare(file);
    } catch {
      openDialog(title, h('p', 'dialog-error', "That file couldn't be used as a picture. Try a PNG, JPEG or WebP."));
      return;
    }
    const url = URL.createObjectURL(pic.blob);
    const preview = h('div', 'loc-img-new');
    const img = h('img');
    img.src = url;
    img.alt = `New map for ${name}`;
    const mb = (pic.blob.size / 1e6).toFixed(1);
    preview.append(img, h('span', 'dialog-text', `${pic.width} × ${pic.height}, ${mb} MB${pic.blob === file ? '' : ' (made smaller for upload)'}`));

    let text = `This publishes the picture to the live site straight away, as ${name}'s map in ${REGION.name}.`;
    if (shared) text += ` The current picture is in the shared Location_images folder; it will be removed, and any place called ${name} in another world will lose it too.`;

    openDialog(title, preview, h('p', 'dialog-text', text),
      passwordForm(replacing ? 'Replace' : 'Add', async () => ({
        place: name, action: 'upload', image: { ext: pic.ext, data: await base64(pic.blob) },
      }), () => {
        published.set(name, { url });
        toast(`Map for "${name}" published`, 'success');
        if (place === name) { found = { url, shared: false }; render(); }
      }));
  });

  ui.remove.addEventListener('click', () => {
    if (!place || !found) return;
    const name = place;
    let text = `This removes ${name}'s map picture from the live site straight away. It stays in the GitHub history.`;
    if (found.shared) text += ` The picture is in the shared Location_images folder, so any place called ${name} in another world will lose it too.`;
    openDialog(h('h2', 'dialog-title', `Remove the map for ${name}?`), h('p', 'dialog-text', text),
      passwordForm('Remove', async () => ({ place: name, action: 'remove' }), () => {
        published.set(name, { url: null });
        toast(`Map for "${name}" removed`, 'success');
        if (place === name) { found = null; render(); }
      }));
  });

  window.LocationImages = { show };
})();
