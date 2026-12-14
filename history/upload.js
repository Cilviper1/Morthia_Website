// Upload a Word history document on a world's History page:
// check it -> preview it on the page -> publish it for everyone (password-protected).
// Publishing goes through the Netlify Function in netlify/functions/upload-history.mjs.

(() => {
  if (!REGION) return; // the world chooser page has nothing to upload to

  const PUBLISH_URL = '/.netlify/functions/upload-history';
  const TEMPLATE_URL = `../Documents/${encodeURIComponent(REGION_KEY)}/History%20of%20${encodeURIComponent(REGION_KEY)}.docx`;

  const dialog = document.getElementById('uploadDialog');
  const banner = document.getElementById('previewBanner');
  const main = document.querySelector('main.history');
  let pending = null; // { file, result }

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function button(label, cls, onClick) {
    const b = h('button', `btn ${cls || ''}`.trim(), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function openDialog(...children) {
    dialog.innerHTML = '';
    const close = h('button', 'dialog-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => dialog.close());
    dialog.append(close, ...children);
    if (!dialog.open) dialog.showModal();
  }

  // ---------- Step 1: choose a file ----------

  function chooseStep() {
    const title = h('h2', 'dialog-title', `Upload ${REGION.name}'s history`);
    title.id = 'uploadTitle';

    const intro = h('p', 'dialog-text');
    intro.append(`Choose a Word document (.docx) written in the history format. It's checked first, then you can preview it here before publishing. `);
    const tpl = h('a', null, `Download the ${REGION.name} template`);
    tpl.href = TEMPLATE_URL;
    tpl.setAttribute('download', '');
    intro.append(tpl, '.');

    const rules = h('ul', 'format-list');
    for (const [style, meaning] of [
      ['Title', `History of ${REGION.name}`],
      ['Heading 1', 'an era, e.g. The First Era (0 – 500)'],
      ['Heading 2', 'an event, e.g. 312 – The Founding of Kinall City'],
      ['Normal', 'the text for the era or event above it'],
    ]) {
      const li = h('li');
      li.append(h('strong', null, style), ` — ${meaning}`);
      rules.append(li);
    }

    const input = h('input');
    input.type = 'file';
    input.accept = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    input.className = 'file-input';
    input.id = 'historyFile';
    const pick = h('label', 'btn btn-primary file-pick', 'Choose .docx file…');
    pick.htmlFor = 'historyFile';

    const drop = h('div', 'drop-zone');
    drop.append(pick, h('span', 'drop-hint', 'or drop the file here'), input);
    input.addEventListener('change', () => input.files[0] && checkStep(input.files[0]));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      if (e.dataTransfer.files[0]) checkStep(e.dataTransfer.files[0]);
    });

    openDialog(title, intro, rules, drop);
  }

  // ---------- Step 2: check it ----------

  async function checkStep(file) {
    openDialog(h('h2', 'dialog-title', 'Checking…'), h('p', 'dialog-text', file.name));
    const result = await DocxHistory.read(file, REGION_KEY, Object.keys(REGIONS));
    pending = { file, result };

    const ok = !result.errors.length;
    const title = h('h2', 'dialog-title', ok ? 'Looks good' : 'This document needs fixing');
    title.id = 'uploadTitle';
    const name = h('p', 'dialog-file', file.name);

    const list = h('ul', 'check-list');
    const add = (cls, text) => list.append(h('li', cls, text));
    if (result.data) {
      const d = result.data;
      const nEvents = d.eras.reduce((n, e) => n + e.events.length, 0);
      if (d.title) add(ok || d.title.toLowerCase().includes(REGION_KEY.toLowerCase()) ? 'pass' : 'fail', `Title: ${d.title}`);
      if (d.eras.length) add('pass', `${d.eras.length} era${d.eras.length === 1 ? '' : 's'}, ${nEvents} event${nEvents === 1 ? '' : 's'}`);
      for (const era of d.eras.slice(0, 8)) {
        add('detail', `${era.name}${era.span ? ` (${era.span})` : ''} — ${era.events.length} event${era.events.length === 1 ? '' : 's'}`);
      }
      if (d.eras.length > 8) add('detail', `…and ${d.eras.length - 8} more`);
    }
    for (const e of result.errors) add('fail', e);
    for (const w of result.warnings.slice(0, 10)) add('warn', w);
    if (result.warnings.length > 10) add('warn', `…and ${result.warnings.length - 10} more notes`);

    const actions = h('div', 'dialog-actions');
    if (ok) actions.append(button('Preview on page', 'btn-primary', previewStep));
    actions.append(button('Choose another file', 'btn-secondary', chooseStep));

    const note = ok && result.warnings.length
      ? h('p', 'dialog-note', 'The notes above won\'t stop the upload, but you may want to fix them in Word first.')
      : null;
    openDialog(title, name, list, ...(note ? [note] : []), actions);
  }

  // ---------- Step 3: preview ----------

  function setBanner(kind, ...children) {
    banner.className = `preview-banner ${kind}`;
    banner.innerHTML = '';
    banner.append(...children);
    banner.hidden = false;
    main.classList.add('has-banner');
  }

  function hideBanner() {
    banner.hidden = true;
    main.classList.remove('has-banner');
  }

  function previewStep() {
    dialog.close();
    showHistoryData(pending.result.data);
    const text = h('span', 'banner-text');
    text.append(h('strong', null, 'Preview — not published yet. '), `Only you can see "${pending.file.name}".`);
    const actions = h('span', 'banner-actions');
    actions.append(
      button('Publish to site', 'btn-primary', publishStep),
      button('Discard preview', 'btn-secondary', () => { showHistoryData(publishedData); hideBanner(); pending = null; }),
    );
    setBanner('preview', text, actions);
  }

  // ---------- Step 4: publish ----------

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(new Error('Could not read the file'));
      r.readAsDataURL(file);
    });
  }

  function publishStep() {
    const title = h('h2', 'dialog-title', `Publish ${REGION.name}'s history`);
    title.id = 'uploadTitle';
    const text = h('p', 'dialog-text', `This replaces the history everyone sees on ${REGION.name}'s History page. The Word file is saved to the site too.`);

    const form = h('form', 'publish-form');
    const label = h('label', 'field');
    label.append(h('span', null, 'Upload password'));
    const pw = h('input');
    pw.type = 'password';
    pw.autocomplete = 'current-password';
    pw.required = true;
    label.append(pw);
    const msg = h('p', 'dialog-error');
    msg.hidden = true;
    const submit = h('button', 'btn btn-primary', 'Publish');
    submit.type = 'submit';
    const actions = h('div', 'dialog-actions');
    actions.append(submit, button('Cancel', 'btn-secondary', () => dialog.close()));
    form.append(label, msg, actions);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submit.disabled = true;
      submit.textContent = 'Publishing…';
      msg.hidden = true;
      try {
        const res = await fetch(PUBLISH_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            world: REGION_KEY,
            password: pw.value,
            history: pending.result.data,
            docxBase64: await fileToBase64(pending.file),
          }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(out.error || (res.status === 404
            ? 'Publishing isn\'t available here. It works on the Netlify site once uploads are set up.'
            : `Publishing failed (${res.status}).`));
        }
        publishedData = pending.result.data;
        await Freshness.markPublished(HISTORY_PATH, pending.result.data);
        pending = null;
        dialog.close();
        const done = h('span', 'banner-text');
        done.append(h('strong', null, 'Published. '),
          `Netlify is updating the site — everyone will see this history in a minute or two. `);
        if (out.url) {
          const a = h('a', null, 'View the change on GitHub');
          a.href = out.url;
          a.target = '_blank';
          a.rel = 'noopener';
          done.append(a);
        }
        setBanner('published', done, button('Dismiss', 'btn-secondary', hideBanner));
      } catch (err) {
        msg.textContent = err.message;
        msg.hidden = false;
        submit.disabled = false;
        submit.textContent = 'Publish';
        pw.select();
      }
    });

    openDialog(title, text, form);
    pw.focus();
  }

  document.getElementById('uploadBtn').addEventListener('click', chooseStep);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
})();
