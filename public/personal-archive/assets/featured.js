(() => {
  'use strict';
  const host = window.frameElement;
  // Direct links to the shelf should open it inside the site's regular navigation.
  if (!host) {
    if (/^https?:$/.test(location.protocol)) location.replace(new URL('../#/', location.href));
    window.featuredBooks = [];
    return;
  }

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
    document.getElementById('shelf-hint').textContent = items.length === 1
      ? '点封面阅读' : '点书脊选书，点封面阅读';
    document.getElementById('shelf-hint').hidden = items.length === 0;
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
