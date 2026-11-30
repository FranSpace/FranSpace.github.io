(() => {
  'use strict';
  const host = window.frameElement;
  // Direct links to the shelf should open it inside the site's regular navigation.
  if (!host) {
    if (/^https?:$/.test(location.protocol)) location.replace(new URL('../#/', location.href));
    window.featuredBooks = [];
    return;
  }

  // Size the artwork against the outer viewport, then fit the frame to the actual content.
  const home = document.querySelector('.home');
  const root = document.documentElement;
  const header = parent.document.querySelector('.site-header');
  function readViewport() {
    const available = Math.max(1, parent.innerHeight - (header?.offsetHeight || 0));
    root.style.setProperty('--host-vh', (available / 100) + 'px');
    root.toggleAttribute('data-short-viewport', available <= 760);
  }
  function fitContent() {
    const height = Math.ceil(home.getBoundingClientRect().height);
    if (!height) return;
    const cssHeight = height + 'px';
    if (host.style.height !== cssHeight) host.style.height = cssHeight;
    if (!host.dataset.sized) {
      host.dataset.sized = 'true';
      host.dispatchEvent(new parent.Event('archive-sized'));
    }
  }
  const contentSize = new ResizeObserver(fitContent);
  const headerSize = new ResizeObserver(readViewport);
  function observeSize() {
    readViewport();
    contentSize.observe(home);
    if (header) headerSize.observe(header);
    parent.addEventListener('resize', readViewport);
  }
  function stopObservingSize() {
    contentSize.disconnect();
    headerSize.disconnect();
    parent.removeEventListener('resize', readViewport);
  }
  observeSize();
  window.addEventListener('pagehide', stopObservingSize);
  window.addEventListener('pageshow', observeSize);

  function readSelection() {
    try {
      const items = JSON.parse(host.dataset.featuredBooks || '[]');
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }

  function showSelection(items) {
    window.featuredBooks = items;
    document.getElementById('featured-shelf').hidden = items.length === 0;
    document.getElementById('empty-home').hidden = items.length > 0;
    window.shelfApi?.replaceBooks(items);
  }

  function siteRoute(path) {
    const url = new URL(parent.location.href);
    url.hash = path;
    return url.href;
  }

  window.openFeaturedBook = book => {
    if (book?.to) parent.location.assign(siteRoute(book.to));
  };
  document.getElementById('empty-browse').href = siteRoute('/notes');
  showSelection(readSelection());
  // React updates this attribute when the selection changes in a sibling tab.
  new MutationObserver(() => showSelection(readSelection()))
    .observe(host, {attributes: true, attributeFilter: ['data-featured-books']});
})();
