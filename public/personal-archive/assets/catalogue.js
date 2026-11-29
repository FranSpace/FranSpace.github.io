(() => {
  'use strict';

  const collections = window.archiveCollections;
  const dialog = document.getElementById('catalogue');
  const find = selector => dialog.querySelector(selector);
  const openIndex = document.getElementById('show-index');
  const closeButton = find('.close-button');
  const scroller = find('.drawer-scroll');
  const title = find('#catalogue-title');
  const kicker = find('.drawer-kicker');
  const description = find('.drawer-description');
  const binding = find('.mini-binding');
  const original = find('.original-link');
  const filters = find('.index-filters');
  const search = find('#query');
  const list = find('#entry-list');
  const empty = find('.empty');
  const counter = find('#entry-count');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canonical = 'https://franspace.github.io';
  const pinKey = 'franspace-featured-notes';
  const defaultPins = ['pinn-lecture-notes', 'continuum-strain-measures', 'hyperelasticity-material-models', 'numerical-methods'];
  let currentVolume = null;
  let filterId = 'all';
  let returnFocus = null;
  let originRect = null;
  let transition = null;
  let closing = false;

  // The same static files also run standalone or inside a private Site preview.
  function parentRouter() {
    if (window.parent === window || !/\/personal-archive\/(?:index\.html)?$/.test(location.pathname)) return null;
    try {
      const parentUrl = new URL(window.parent.location.href);
      return parentUrl.origin === location.origin && /^https?:$/.test(parentUrl.protocol) ? parentUrl : null;
    } catch {
      return null;
    }
  }

  const router = parentRouter();
  function sourceLink(anchor, href) {
    const url = new URL(href, canonical);
    if (router && url.origin === canonical && url.hash.startsWith('#/')) {
      const destination = new URL(router);
      destination.hash = url.hash;
      anchor.href = destination.href;
      anchor.target = '_parent';
    } else {
      anchor.href = url.href;
      anchor.target = router ? '_parent' : window.parent === window ? '_self' : '_blank';
    }
    if (anchor.target === '_blank') anchor.rel = 'noopener';
  }
  document.querySelectorAll('a[data-source][href]').forEach(anchor => sourceLink(anchor, anchor.getAttribute('href')));

  function readPins() {
    try {
      const raw = localStorage.getItem(pinKey);
      const value = raw === null ? defaultPins : JSON.parse(raw);
      return Array.isArray(value) ? value : defaultPins;
    } catch {
      return defaultPins;
    }
  }

  function rowsFor(collection) {
    const rows = collection.items.map(entry => ({entry, collection, pin: -1}));
    if (collection.id !== 'notes') return rows;
    const pins = readPins();
    for (const row of rows) {
      const topic = new URL(row.entry.url, canonical).hash.match(/^#\/notes\/([^/?#]+)\/?$/);
      if (topic) row.pin = pins.indexOf(topic[1]);
    }
    // Child chapters remain in archive order, beneath pinned top-level topics.
    const rank = row => row.pin < 0 ? pins.length : row.pin;
    return rows.sort((a, b) => rank(a) - rank(b));
  }

  function span(className, text) {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  }

  function entryRow({entry, collection, pin}, index) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'entry-link';
    sourceLink(link, entry.url);
    const number = span('entry-number', String(index + 1).padStart(2, '0'));
    number.setAttribute('aria-hidden', 'true');
    const copy = span('entry-copy', '');
    const meta = span('entry-meta', '');
    if (pin >= 0) meta.append(span('entry-pin', '已置顶'), ' · ');
    meta.append(currentVolume === null ? collection.zh + ' / ' + entry.meta : entry.meta);
    copy.append(span('entry-title', entry.title), span('entry-summary', entry.summary), meta);
    const arrow = span('entry-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(number, copy, arrow);
    row.append(link);
    return row;
  }

  function normalize(text) {
    return text.normalize('NFKC').toLocaleLowerCase('zh-CN');
  }

  function renderResults() {
    const scope = currentVolume !== null ? [collections[currentVolume]] :
      collections.filter(collection => filterId === 'all' || filterId === collection.id);
    const tokens = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const rows = scope.flatMap(rowsFor).filter(({entry, collection, pin}) => {
      const text = normalize([entry.title, entry.meta, entry.summary, collection.title, collection.zh,
        pin >= 0 ? '已置顶 pinned' : ''].join(' '));
      return tokens.every(token => text.includes(token));
    });
    list.replaceChildren(...rows.map(entryRow));
    counter.textContent = rows.length + ' 条';
    empty.hidden = rows.length > 0;
    clearInput.hidden = !search.value;
  }

  function markFilter() {
    for (const button of filters.children) {
      const active = button.dataset.filter === filterId;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  for (const item of [{id: 'all', zh: '全部'}, ...collections]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'filter-chip';
    button.dataset.filter = item.id;
    button.textContent = item.zh;
    button.addEventListener('click', () => {
      filterId = item.id;
      markFilter();
      renderResults();
    });
    filters.append(button);
  }
  const clearInput = document.createElement('button');
  clearInput.type = 'button';
  clearInput.className = 'search-clear';
  clearInput.setAttribute('aria-label', '清除搜索');
  clearInput.textContent = '×';
  clearInput.hidden = true;
  search.after(clearInput);
  function clearSearch() {
    search.value = '';
    renderResults();
    search.focus({preventScroll: true});
  }
  clearInput.addEventListener('click', clearSearch);
  find('#clear-search').addEventListener('click', clearSearch);
  search.addEventListener('input', renderResults);
  search.addEventListener('search', renderResults);

  function populate() {
    const item = currentVolume === null ? null : collections[currentVolume];
    dialog.dataset.mode = item ? 'volume' : 'index';
    title.textContent = item ? item.title : 'Catalogue';
    kicker.textContent = item ? 'VOLUME ' + String(currentVolume + 1).padStart(2, '0') + ' / ' + item.zh : 'FRANSPACE / 总目录';
    description.textContent = item ? item.description : '从五册档案中查找文章、项目和研究资料。';
    find('.contents-heading').textContent = item ? '卷内目录' : '全部条目';
    binding.hidden = !item;
    original.hidden = !item;
    filters.hidden = Boolean(item);
    binding.replaceChildren();
    if (item) {
      binding.append(window.createVolumeFaces(item, currentVolume).cover);
      original.textContent = '浏览完整' + item.zh + '栏目';
      sourceLink(original, item.url);
    } else {
      original.removeAttribute('href');
    }
    search.value = '';
    filterId = 'all';
    markFilter();
    renderResults();
  }

  function startMask() {
    const rect = originRect;
    const frame = dialog.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height || !frame.width || !frame.height) return null;
    const top = Math.max(0, rect.top - frame.top);
    const left = Math.max(0, rect.left - frame.left);
    const right = Math.max(0, frame.right - rect.right);
    const bottom = Math.max(0, frame.bottom - rect.bottom);
    if (top + bottom >= frame.height || left + right >= frame.width) return null;
    return 'inset(' + [top, right, bottom, left].map(value => value + 'px').join(' ') + ' round 3px)';
  }

  function turnPage(reverse) {
    transition?.cancel();
    transition = null;
    if (reduced.matches) return null;
    const clip = startMask() || 'inset(0 0 100% 0)';
    const frames = [{clipPath: clip}, {clipPath: 'inset(0 0 0 0 round 0px)'}];
    transition = dialog.animate(reverse ? frames.reverse() : frames, {
      duration: reverse ? 310 : 560, easing: 'cubic-bezier(.66,0,.21,1)', fill: 'both'
    });
    return transition;
  }

  function open(volumeIndex, trigger) {
    if (volumeIndex !== null && !collections[volumeIndex]) return;
    closing = false;
    currentVolume = volumeIndex;
    returnFocus = trigger || document.activeElement;
    originRect = volumeIndex !== null ? window.shelfApi?.coverRect : null;
    populate();
    if (!dialog.open) dialog.showModal();
    scroller.scrollTop = 0;
    dialog.scrollTop = 0;
    closeButton.focus({preventScroll: true});
    const animation = turnPage(false);
    if (animation) animation.onfinish = () => {
      animation.cancel();
      if (transition === animation) transition = null;
    };
  }

  function close() {
    if (!dialog.open || closing) return;
    closing = true;
    if (currentVolume !== null) originRect = window.shelfApi?.coverRect;
    const animation = turnPage(true);
    if (animation) animation.onfinish = () => dialog.close();
    else dialog.close();
  }

  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('close', () => {
    transition?.cancel();
    transition = null;
    closing = false;
    const fallback = currentVolume === null ? openIndex : document.getElementById('open-volume');
    (returnFocus?.isConnected ? returnFocus : fallback)?.focus({preventScroll: true});
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === '/' && event.target !== search && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      search.focus();
    }
  });
  window.addEventListener('storage', event => {
    if (dialog.open && (event.key === pinKey || event.key === null)) renderResults();
  });
  openIndex.addEventListener('click', () => open(null, openIndex));
  window.openCollection = (index, trigger) => {
    if (Number.isInteger(index)) open(index, trigger);
  };
})();
