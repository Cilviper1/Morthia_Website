// The links in every page's header: Home - Regions - Map | the page's title | Explore - History.
// Loaded straight after the header, so the links are there before anything is drawn. The
// page only says which one it is, and whether it's about one world:
//
//   <header data-page="explore" data-world> ... </header>
//   <script src="../site-header.js"></script>
//
// data-page: home, regions, map, explore or history shows that link as the current one; any
// other page just gets the links. data-world adds Map, Explore and History, whose addresses
// the page fills in for its world (#mapLink, #exploreLink, #historyLink).

(() => {
  const root = new URL('.', document.currentScript.src);   // the site's root folder
  const header = document.querySelector('header');
  const box = header.querySelector('.header-content');
  const here = header.dataset.page || '';

  function item(page, label, path, id) {
    const li = document.createElement('li');
    li.className = `nav-item${page === here ? ' active' : ''}`;
    if (page === here && page !== 'map') {
      li.setAttribute('aria-current', 'page');
      li.textContent = label;
    } else {
      const a = document.createElement('a');
      a.textContent = label;
      a.href = page === here ? 'index.html' : new URL(path, root).href;   // on the map itself: refreshes the page
      if (id) a.id = id;
      if (page === here) a.setAttribute('aria-current', 'page');
      li.append(a);
    }
    const ul = document.createElement('ul');
    ul.className = 'nav-menu';
    ul.append(li);
    return ul;
  }
  function side(cls, label, items) {
    const nav = document.createElement('nav');
    nav.className = `nav-side ${cls}`;
    nav.setAttribute('aria-label', label);
    nav.append(...items);
    return nav;
  }

  const world = 'world' in header.dataset;
  box.prepend(side('nav-left', 'Site', [
    item('home', 'Home', 'welcome/index.html'),
    item('regions', 'Regions', 'index.html'),
    ...(world ? [item('map', 'Map', 'index.html', 'mapLink')] : []),
  ]));
  box.append(side('nav-right', 'This world', world ? [
    item('explore', 'Explore', 'explore/index.html', 'exploreLink'),
    ...(here === 'history' ? [] : [item('history', 'History', 'history/index.html', 'historyLink')]),
  ] : []));
})();
