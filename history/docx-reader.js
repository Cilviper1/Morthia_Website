// Reads a Word history document (.docx) in the browser and turns it into the
// same history data that scripts/docx_to_history.py makes. No libraries needed.
//
// Format (see Documents/<World>/History of <World>.docx):
//   Title      -> "History of <World>"  (must name the world)
//   Heading 1  -> an era, optional date span in brackets: "The First Era (0 – 500)"
//   Heading 2  -> an event, "Year – Title"
//   Heading 3  -> a sub-heading inside the text
//   Normal     -> paragraphs (bold, italic and lists are kept)
// Anything before the first Heading 1 is ignored.

const DocxHistory = (() => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

  // ---------- Minimal .zip reader (a .docx is a zip file) ----------

  async function unzip(buffer, wanted) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);

    // Find the end-of-central-directory record
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This file is not a Word .docx document.');

    const count = view.getUint16(eocd + 10, true);
    let ptr = view.getUint32(eocd + 16, true);
    const out = {};
    const decoder = new TextDecoder();

    for (let n = 0; n < count; n++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (!wanted.includes(name)) continue;
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const start = localOffset + 30 + lNameLen + lExtraLen;
      const data = bytes.subarray(start, start + compSize);

      if (method === 0) {
        out[name] = decoder.decode(data);
      } else if (method === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('This browser is too old to read .docx files. Try a current Chrome, Edge, Firefox or Safari.');
        }
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        out[name] = await new Response(stream).text();
      } else {
        throw new Error('This .docx uses an unsupported compression method.');
      }
    }
    return out;
  }

  // ---------- Word XML helpers ----------

  const kids = (el, local) => Array.from(el.childNodes).filter(n => n.namespaceURI === W && n.localName === local);
  const kid = (el, local) => kids(el, local)[0] || null;
  const attr = (el, local) => (el ? el.getAttributeNS(W, local) || el.getAttribute(`w:${local}`) : null);

  function isOn(el) {
    if (!el) return false;
    const v = (attr(el, 'val') || 'true').toLowerCase();
    return !['false', '0', 'off', 'none'].includes(v);
  }

  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function paragraphParts(p) {
    let plain = '', rich = '';
    for (const r of p.getElementsByTagNameNS(W, 'r')) {
      const rpr = kid(r, 'rPr');
      const bold = rpr ? isOn(kid(rpr, 'b')) : false;
      const ital = rpr ? isOn(kid(rpr, 'i')) : false;
      for (const c of r.childNodes) {
        if (c.namespaceURI !== W) continue;
        if (c.localName === 't') {
          const t = c.textContent || '';
          plain += t;
          let piece = esc(t);
          if (ital) piece = `<em>${piece}</em>`;
          if (bold) piece = `<strong>${piece}</strong>`;
          rich += piece;
        } else if (c.localName === 'tab') {
          plain += ' '; rich += ' ';
        } else if (c.localName === 'br' || c.localName === 'cr') {
          plain += ' '; rich += '<br>';
        }
      }
    }
    rich = rich.trim().replaceAll('</strong><strong>', '').replaceAll('</em><em>', '');
    return { plain: plain.trim(), rich };
  }

  function styleNames(stylesXml) {
    const names = {};
    if (!stylesXml) return names;
    const doc = new DOMParser().parseFromString(stylesXml, 'application/xml');
    for (const st of doc.getElementsByTagNameNS(W, 'style')) {
      const id = attr(st, 'styleId');
      const name = kid(st, 'name');
      if (id && name) names[id] = (attr(name, 'val') || '').toLowerCase();
    }
    return names;
  }

  function paragraphKind(p, names) {
    const ppr = kid(p, 'pPr');
    let styleId = '', isList = false, ordered = false;
    if (ppr) {
      const ps = kid(ppr, 'pStyle');
      if (ps) styleId = attr(ps, 'val') || '';
      isList = !!kid(ppr, 'numPr');
    }
    const name = (names[styleId] || styleId).toLowerCase();
    const compact = name.replace(/ /g, '');
    if (compact === 'title') return 'title';
    for (const level of ['1', '2', '3']) if (compact === `heading${level}`) return `h${level}`;
    if (name.includes('list')) { isList = true; ordered = name.includes('number'); }
    if (isList) return ordered ? 'ol' : 'ul';
    return 'p';
  }

  // ---------- Same rules as scripts/docx_to_history.py ----------

  function splitEra(text) {
    const m = text.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (m && m[2].trim()) return [m[1].trim(), m[2].trim()];
    return [text.trim(), ''];
  }

  function splitEvent(text) {
    const m = text.match(/^\s*(.+?)\s*(?:[–—]|\s-\s|:)\s*(.+)$/);
    if (m) return [m[1].trim(), m[2].trim()];
    return ['', text.trim()];
  }

  function slugify(text, taken) {
    const base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
    let slug = base, n = 2;
    while (taken.has(slug)) slug = `${base}-${n++}`;
    taken.add(slug);
    return slug;
  }

  class Body {
    constructor() { this.blocks = []; this.listTag = null; this.items = []; }
    flush() {
      if (this.items.length) {
        this.blocks.push(`<${this.listTag}>${this.items.map(i => `<li>${i}</li>`).join('')}</${this.listTag}>`);
      }
      this.listTag = null; this.items = [];
    }
    add(kind, rich) {
      if (kind === 'ul' || kind === 'ol') {
        if (this.listTag !== kind) { this.flush(); this.listTag = kind; }
        this.items.push(rich);
      } else {
        this.flush();
        this.blocks.push(kind === 'h3' ? `<h4>${rich}</h4>` : `<p>${rich}</p>`);
      }
    }
    html() { this.flush(); return this.blocks.join('\n'); }
  }

  function convertXml(documentXml, stylesXml) {
    const names = styleNames(stylesXml);
    const doc = new DOMParser().parseFromString(documentXml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('The document could not be read. Is it a valid Word file?');

    let title = '';
    const eras = [];
    let era = null, event = null, body = null;
    const eraSlugs = new Set();

    const closeBody = () => {
      if (!body) return;
      if (event) event.body = body.html();
      else if (era) era.summary = body.html();
    };

    for (const p of doc.getElementsByTagNameNS(W, 'p')) {
      const kind = paragraphKind(p, names);
      const { plain, rich } = paragraphParts(p);
      if (!plain) continue;

      if (kind === 'title' && !eras.length) {
        title = plain;
      } else if (kind === 'h1') {
        closeBody();
        const [name, span] = splitEra(plain);
        era = { id: slugify(name, eraSlugs), name, span, summary: '', events: [], _slugs: new Set() };
        eras.push(era);
        event = null; body = new Body();
      } else if (!era) {
        continue; // instructions / notes before the first era
      } else if (kind === 'h2') {
        closeBody();
        const [year, evTitle] = splitEvent(plain);
        event = { id: slugify(`${year} ${evTitle}`, era._slugs), year, title: evTitle, body: '' };
        era.events.push(event);
        body = new Body();
      } else {
        body.add(kind, rich);
      }
    }
    closeBody();
    for (const e of eras) delete e._slugs;
    return { title, eras };
  }

  // ---------- Checks ----------

  // Returns { data, errors: [...], warnings: [...] }. Only publish when errors is empty.
  function check(data, worldKey, allWorlds) {
    const errors = [], warnings = [];
    const named = allWorlds.filter(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(data.title));

    if (!data.title) {
      errors.push(`The document has no Title line. Add one using Word's "Title" style, e.g. "History of ${worldKey}".`);
    } else if (!named.length) {
      errors.push(`The Title "${data.title}" doesn't name a world. Use "History of ${worldKey}".`);
    } else if (!named.includes(worldKey)) {
      errors.push(`This is the history of ${named.join(', ')}, but you're on ${worldKey}'s History page. Upload it on ${named[0]}'s page instead.`);
    }

    if (!data.eras.length) {
      errors.push('No eras were found. Each era needs a "Heading 1" line, e.g. "The First Era (0 – 500)".');
    }

    for (const era of data.eras) {
      if (!era.events.length) warnings.push(`"${era.name}" has no events (no "Heading 2" lines under it).`);
      for (const ev of era.events) {
        if (!ev.year) warnings.push(`"${ev.title}" in ${era.name} has no year. Write the heading as "Year – Title".`);
        if (!ev.body.trim()) warnings.push(`"${ev.year ? ev.year + ' – ' : ''}${ev.title}" has no text under it.`);
      }
    }

    data.world = worldKey;
    return { data, errors, warnings };
  }

  async function read(file, worldKey, allWorlds) {
    if (!/\.docx$/i.test(file.name)) {
      return { data: null, errors: ['Please choose a Word .docx file (in Word: File › Save As › Word Document).'], warnings: [] };
    }
    try {
      const parts = await unzip(await file.arrayBuffer(), ['word/document.xml', 'word/styles.xml']);
      if (!parts['word/document.xml']) throw new Error('This file is not a Word .docx document.');
      const data = convertXml(parts['word/document.xml'], parts['word/styles.xml']);
      return check(data, worldKey, allWorlds);
    } catch (err) {
      return { data: null, errors: [err.message], warnings: [] };
    }
  }

  return { read };
})();
