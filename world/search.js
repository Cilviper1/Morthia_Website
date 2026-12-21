// Search box on a world map: type part of a place's name (or alias), pick it,
// and the map opens it (details, zoom, outline). It starts as a square 🔍 button that
// slides open into a text box when clicked (or when / is pressed), and closes again
// after a place is picked, on Esc, or when left empty.
// Used by renderMap.js: MapSearch.add(map, placesInfo, openPlace, isShown), where isShown(key),
// if given, says whether a place can be found right now (places under the DM's fog can't).

const MapSearch = (() => {
  const MAX = 8;
  // lower case, without accents, so "aerduluk" finds "Aërduluk"
  const fold = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function add(map, placesInfo, openPlace, isShown = () => true) {
    const entries = Object.entries(placesInfo).map(([key, p]) => ({
      key,
      name: p.place || key,
      alias: p.alias || '',
      meta: [p.type, p.region].filter(Boolean).join(' · '),
    }));
    entries.forEach((e) => { e.fName = fold(e.name); e.fAlias = fold(e.alias); });

    // Best matches first: name starts with it, a word in the name starts with it, then anywhere; aliases after
    function search(q) {
      const f = fold(q).trim();
      if (!f) return [];
      const rank = (e) => {
        if (e.fName.startsWith(f)) return 0;
        if (e.fName.split(/[\s'-]+/).some((w) => w.startsWith(f))) return 1;
        if (e.fName.includes(f)) return 2;
        if (e.fAlias && e.fAlias.includes(f)) return 3;
        return 9;
      };
      return entries.filter((e) => isShown(e.key)).map((e) => [rank(e), e]).filter(([r]) => r < 9)
        .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name))
        .slice(0, MAX).map(([, e]) => e);
    }

    // ---------- Box ----------
    const box = document.createElement('div');
    box.className = 'map-search';
    const field = document.createElement('div');
    field.className = 'map-search-field';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'map-search-toggle';
    const glass = document.createElement('span');
    glass.className = 'map-search-icon';
    glass.append(icon('search'));
    toggle.append(glass);
    toggle.setAttribute('aria-label', 'Find a place');
    toggle.setAttribute('aria-expanded', 'false');
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Start typing a place name…';
    input.tabIndex = -1;
    input.setAttribute('aria-label', 'Find a place on the map');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', 'mapSearchResults');
    input.autocomplete = 'off';
    const list = document.createElement('ul');
    list.className = 'map-search-results';
    list.id = 'mapSearchResults';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    field.append(input, toggle);
    box.append(field, list);
    hoverLabel(toggle, 'Search ( / )', 'left', box);   // flows out to the left on hover
    // keep clicks, scrolling and dragging in the box away from the map
    ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel', 'touchstart'].forEach((t) =>
      box.addEventListener(t, (e) => e.stopPropagation(), { passive: true }));

    let results = [];
    let current = -1;

    function show() {
      list.replaceChildren();
      results = search(input.value);
      current = results.length ? 0 : -1;
      if (!input.value.trim()) { close(); return; }
      if (!results.length) {
        const li = document.createElement('li');
        li.className = 'map-search-none';
        li.textContent = 'No place by that name';
        list.append(li);
      }
      results.forEach((e, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.id = `mapSearch-${i}`;
        const name = document.createElement('span');
        name.className = 'map-search-name';
        name.textContent = e.name;
        li.append(name);
        const sub = [e.meta, e.alias && !e.fName.includes(fold(input.value).trim()) ? `also ${e.alias}` : ''].filter(Boolean).join(' · ');
        if (sub) {
          const m = document.createElement('span');
          m.className = 'map-search-meta';
          m.textContent = sub;
          li.append(m);
        }
        li.addEventListener('mousedown', (ev) => ev.preventDefault());   // keep focus in the box
        li.addEventListener('click', () => choose(i));
        li.addEventListener('mousemove', () => highlight(i));
        list.append(li);
      });
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      highlight(current);
    }

    function highlight(i) {
      current = i;
      [...list.querySelectorAll('[role=option]')].forEach((li, n) => li.classList.toggle('is-current', n === i));
      if (i >= 0) input.setAttribute('aria-activedescendant', `mapSearch-${i}`);
      else input.removeAttribute('aria-activedescendant');
    }

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }

    // Open: slide out into a text box, ready to type. Shut: back to the square button.
    function expand() {
      box.classList.add('open');
      toggle.setAttribute('aria-expanded', 'true');
      input.tabIndex = 0;
      input.focus({ preventScroll: true });
    }
    function shut() {
      input.value = '';
      close();
      box.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
      input.tabIndex = -1;
      if (document.activeElement === input) input.blur();
    }

    function choose(i) {
      const e = results[i];
      if (!e) return;
      shut();
      openPlace(e.key);
    }

    toggle.addEventListener('mousedown', (e) => e.preventDefault());   // keep the text box's focus
    toggle.addEventListener('click', () => {
      if (!box.classList.contains('open')) expand();
      else if (input.value.trim()) choose(current);   // the magnifying glass acts like Enter
      else shut();
    });
    input.addEventListener('input', show);
    input.addEventListener('focus', () => { if (input.value.trim()) show(); });
    input.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement === input) return;
      if (!input.value.trim()) shut(); else close();
    }, 150));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && results.length) { e.preventDefault(); highlight((current + 1) % results.length); }
      else if (e.key === 'ArrowUp' && results.length) { e.preventDefault(); highlight((current - 1 + results.length) % results.length); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(current); }
      else if (e.key === 'Escape') shut();
    });
    // "/" anywhere on the page jumps to the box
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      expand();
    });

    const Control = L.Control.extend({ options: { position: 'topright' }, onAdd: () => box });
    map.addControl(new Control());
  }

  return { add };
})();
