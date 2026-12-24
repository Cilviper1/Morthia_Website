// History page shared by every region.
// Data: the region's history.json (made from Word with scripts/docx_to_history.py):
// { "title": "...", "eras": [ { "id", "name", "span", "summary",
//     "events": [ { "id", "year", "title", "body" } ] } ] }

// Each world is separate: this page only ever shows the world it was opened for.
// No world in the link (and none from the page you came from) = ask which world.

// A new element with a class and text (makeEl, regions.js)
const el = makeEl;

const REGION_KEY = pickRegionKey(null);
const REGION = REGION_KEY ? REGIONS[REGION_KEY] : null;
const HISTORY_PATH = REGION ? REGION.history : null;

const els = {
  eras: document.getElementById('eraBar'),
  list: document.getElementById('eventList'),
  text: document.getElementById('historyText'),
  search: document.getElementById('eventSearch'),
  eraHeading: document.getElementById('eraHeading'),
  eraSpan: document.getElementById('eraSpan'),
  count: document.getElementById('eventCount'),
};

let data = { title: '', eras: [] };
let publishedData = data;   // what the site currently serves (used to undo a preview)
let eraIndex = 0;
let eventIndex = -1;   // -1 = the era's overview

if (REGION) {
  document.title = `History of ${REGION.name}`;
  document.getElementById('titleLink').href = REGION.home;
  document.getElementById('mapLink').href = REGION.home;
  document.getElementById('exploreLink').href = `../explore/index.html?region=${encodeURIComponent(REGION_KEY)}`;
}

// ---------- Safe HTML: only the tags the Word converter produces ----------

const ALLOWED = new Set(['P', 'STRONG', 'EM', 'B', 'I', 'BR', 'UL', 'OL', 'LI', 'H4']);

function safeFragment(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const out = document.createDocumentFragment();
  (function copy(from, to) {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        to.append(node.textContent);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (ALLOWED.has(node.tagName)) {
          const el = document.createElement(node.tagName.toLowerCase());
          copy(node, el);
          to.append(el);
        } else if (!['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT'].includes(node.tagName)) {
          copy(node, to); // drop the tag, keep its text
        }
      }
    }
  })(doc.body.firstChild, out);
  return out;
}


// ---------- Rendering ----------

function renderEras() {
  els.eras.innerHTML = '';
  data.eras.forEach((era, i) => {
    const b = el('button', 'era-tab' + (i === eraIndex ? ' active' : ''));
    b.type = 'button';
    b.append(el('span', 'era-name', era.name));
    if (era.span) b.append(el('span', 'era-span', era.span));
    b.setAttribute('aria-pressed', i === eraIndex);
    b.addEventListener('click', () => select(i, -1));
    els.eras.append(b);
  });
}

function renderList() {
  const era = data.eras[eraIndex];
  els.list.innerHTML = '';
  if (!era) return;

  els.eraHeading.textContent = era.name;
  els.eraSpan.textContent = era.span || '';
  const q = els.search.value.trim().toLowerCase();
  const events = era.events
    .map((ev, i) => ({ i, year: ev.year, title: ev.title }))
    .filter(ev => !q || `${ev.year} ${ev.title}`.toLowerCase().includes(q));
  const n = era.events.length;
  els.count.textContent = q ? `${events.length} of ${n} events` : `${n} event${n === 1 ? '' : 's'}`;

  const items = [{ i: -1, year: '', title: 'Era overview', cls: 'overview' }, ...events];

  for (const item of items) {
    const li = el('li', item.cls || '');
    li.tabIndex = 0;
    if (item.i === eventIndex) li.classList.add('selected');
    if (item.year) li.append(el('span', 'event-year', item.year));
    li.append(el('span', 'place-name', item.title));
    li.addEventListener('click', () => select(eraIndex, item.i));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(eraIndex, item.i); }
    });
    els.list.append(li);
  }
  if (!era.events.length) {
    els.list.append(el('li', 'empty', 'No events in this era yet.'));
  } else if (!events.length) {
    els.list.append(el('li', 'empty', 'No events match your search.'));
  }
}

function neighbours() {
  // Step through every era overview and event in order
  const steps = [];
  data.eras.forEach((era, e) => {
    steps.push([e, -1]);
    era.events.forEach((_, i) => steps.push([e, i]));
  });
  const at = steps.findIndex(([e, i]) => e === eraIndex && i === eventIndex);
  return { prev: steps[at - 1], next: steps[at + 1] };
}

function labelFor([e, i]) {
  const era = data.eras[e];
  if (i === -1) return era.name;
  const ev = era.events[i];
  return ev.year ? `${ev.year} – ${ev.title}` : ev.title;
}

function renderText() {
  const era = data.eras[eraIndex];
  els.text.innerHTML = '';
  els.text.scrollTop = 0;
  const inner = el('div', 'inner');

  if (!era) {
    inner.append(el('p', 'history-empty', `No history has been written for ${REGION.name} yet.`));
    els.text.append(inner);
    return;
  }

  const ev = eventIndex >= 0 ? era.events[eventIndex] : null;
  inner.append(el('p', 'history-eyebrow', ev
    ? [ev.year && `Year ${ev.year}`, era.name].filter(Boolean).join(' · ')
    : ['Era overview', era.span].filter(Boolean).join(' · ')));
  inner.append(el('h2', 'history-title', ev ? ev.title : era.name));

  const body = el('div', 'history-body');
  const html = ev ? ev.body : era.summary;
  if (html && html.trim()) body.append(safeFragment(html));
  else body.append(el('p', 'history-empty', 'Nothing has been written here yet.'));
  // places it mentions link to them on the world map (linked lore, regions.js)
  linkPlaceNames(body, loreIndex, { regionKey: REGION_KEY });
  inner.append(body);

  const { prev, next } = neighbours();
  if (prev || next) {
    const nav = el('div', 'history-nav');
    if (prev) {
      const b = el('button', 'btn btn-secondary prev', `← ${labelFor(prev)}`);
      b.type = 'button';
      b.addEventListener('click', () => select(...prev));
      nav.append(b);
    }
    if (next) {
      const b = el('button', 'btn btn-secondary next', `${labelFor(next)} →`);
      b.type = 'button';
      b.addEventListener('click', () => select(...next));
      nav.append(b);
    }
    inner.append(nav);
  }
  els.text.append(inner);
}

function syncUrl() {
  const params = new URLSearchParams({ region: REGION_KEY });
  const era = data.eras[eraIndex];
  if (era) params.set('era', era.id);
  if (era && eventIndex >= 0) params.set('event', era.events[eventIndex].id);
  history.replaceState(null, '', `?${params}`);
}

els.search.addEventListener('input', renderList);

function select(e, i) {
  if (e !== eraIndex) els.search.value = '';
  eraIndex = e;
  eventIndex = i;
  renderEras();
  renderList();
  renderText();
  syncUrl();
  const sel = els.list.querySelector('li.selected');
  if (sel) sel.scrollIntoView({ block: 'nearest' });
}

// ---------- Start ----------

function showWorldChooser() {
  document.title = 'History';
  document.querySelectorAll('#mapLink, #exploreLink').forEach(a => a.closest('ul').remove());
  els.eras.remove();
  els.list.closest('aside').remove();
  els.text.innerHTML = '';
  const inner = el('div', 'inner');
  inner.append(el('p', 'history-eyebrow', 'Choose a world'));
  inner.append(el('h2', 'history-title', 'Whose history?'));
  const list = el('ul', 'place-list');
  for (const [key, world] of Object.entries(REGIONS)) {
    if (!worldShown(key)) continue;   // DM-only worlds: just for the DM
    const li = el('li');
    const a = el('a', 'place-name', `History of ${world.name}`);
    a.href = `?region=${encodeURIComponent(key)}`;
    a.style.textDecoration = 'none';
    li.append(a);
    li.addEventListener('click', () => { if (window.PageFade) PageFade.go(a.href); else location.href = a.href; });
    list.append(li);
  }
  inner.append(list);
  els.text.append(inner);
  els.text.closest('main').style.gridTemplateColumns = '1fr';
  els.text.closest('main').style.gridTemplateRows = '1fr';
}

// Show a different history on the page (an uploaded preview, or the published one)
function showHistoryData(newData) {
  data = newData;
  if (!Array.isArray(data.eras)) data.eras = [];
  document.title = data.title || (REGION ? `History of ${REGION.name}` : 'History');
  eraIndex = -1; // so select() clears the event search
  select(0, -1);
}

// Place names in the history link to the world map (loaded alongside the history)
let loreIndex = null;
async function loadLoreIndex() {
  try {
    const res = await fetch(REGION.places, { cache: 'no-cache' });
    // places under the DM's fog aren't linked for players (regions.js)
    if (res.ok) loreIndex = placeNameIndex(await placesOutsideFog(await res.json(), REGION));
  } catch { /* no links, then */ }
}

const started = (async function start() {
  if (!REGION) { showWorldChooser(); return; }
  const lore = loadLoreIndex();
  try {
    data = await Freshness.load(HISTORY_PATH);   // waits for a just-published version
    // A history file labelled for another world is never shown here
    if (data.world && data.world !== REGION_KEY) {
      console.warn(`${HISTORY_PATH} is the history of ${data.world}, not ${REGION_KEY}; not showing it.`);
      data = { title: '', eras: [] };
    }
    if (!Array.isArray(data.eras)) data.eras = [];
  } catch (err) {
    console.warn(`Could not load history from ${HISTORY_PATH}:`, err.message);
  }
  publishedData = data;
  if (data.title) document.title = data.title;
  await lore;

  // Open the era/event named in the link, if any
  const params = new URLSearchParams(location.search);
  const e = Math.max(0, data.eras.findIndex(x => x.id === params.get('era')));
  const i = data.eras[e] ? data.eras[e].events.findIndex(x => x.id === params.get('event')) : -1;
  select(e, i);
})();
if (window.PageFade) PageFade.wait(started);   // shown once the history is up (page-fade.js)
