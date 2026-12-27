// Map editor: view, add, replace or remove a place's location map picture.
// The picture is the one the world map shows with "Show Map" (see renderMap.js):
// worlds/<World>/locations/<Place name>.<type>. Each world only reads its own folder.
// Changes publish straight away through netlify/functions/location-image.mjs.
// Uses the editor's REGION_KEY, REGION, placesData and toast().

(() => {
  const PUBLISH_URL = '/.netlify/functions/location-image';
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
  let found = null;      // { url } or null
  let showing = 0;       // ignores late answers for a place no longer shown

  // ---------- Finding the picture ----------

  const findPicture = async (name) => { const url = await findLocationMap(REGION, name); return url && { url }; };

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
      ui.status.textContent = 'Shown with "Show Map" on the world map.';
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
      found = p.url ? { url: p.url } : null;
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

  // Small enough pictures go as they are; bigger ones become WebP (JPEG if the browser can't)
  async function prepare(file) {
    const bmp = await createImageBitmap(file);
    try {
      const ext = Pictures.extOf(file.type);
      if (file.size <= LIMIT && ext && bmp.width * bmp.height <= MAX_PIXELS) {
        return { blob: file, ext, width: bmp.width, height: bmp.height };
      }
      const pic = await Pictures.shrinkToFit(bmp, Math.min(1, Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height))), LIMIT, [0.85, 0.7]);
      return { ...pic, ext: Pictures.extOf(pic.blob.type) };
    } finally {
      bmp.close();
    }
  }

  // ---------- Dialog ----------

  const h = makeEl;

  const openDialog = (...content) => DMAuth.openDialog(dialog, ...content);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  // The form that publishes one change as the logged-in DM; onDone runs after it's live
  function publishForm(label, body, onDone) {
    const { form, submit } = DMAuth.actionForm({
      label,
      onCancel: () => dialog.close(),
      action: async () => DMAuth.post(PUBLISH_URL, { world: REGION_KEY, ...(await body()) }),
      onDone: () => { dialog.close(); onDone(); },
    });
    setTimeout(() => submit.focus(), 0);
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

    const text = `This publishes the picture to the live site straight away, as ${name}'s map in ${REGION.name}.`;

    openDialog(title, preview, h('p', 'dialog-text', text),
      publishForm(replacing ? 'Replace' : 'Add', async () => ({
        place: name, action: 'upload', image: { ext: pic.ext, data: await Pictures.toBase64(pic.blob) },
      }), () => {
        published.set(name, { url });
        toast(`Map for "${name}" published`, 'success');
        if (place === name) { found = { url }; render(); }
      }));
  });

  ui.remove.addEventListener('click', () => {
    if (!place || !found) return;
    const name = place;
    const text = `This removes ${name}'s map picture from the live site straight away. It stays in the GitHub history.`;
    openDialog(h('h2', 'dialog-title', `Remove the map for ${name}?`), h('p', 'dialog-text', text),
      publishForm('Remove', async () => ({ place: name, action: 'remove' }), () => {
        published.set(name, { url: null });
        toast(`Map for "${name}" removed`, 'success');
        if (place === name) { found = null; render(); }
      }));
  });

  window.LocationImages = { show };
})();
