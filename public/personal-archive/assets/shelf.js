(() => {
  'use strict';

  const shelf = document.querySelector('.shelf');
  const stage = shelf.querySelector('.stage');
  const opener = document.getElementById('open-volume');
  const actionText = opener?.querySelector('[data-action-label]') || opener;
  const previousButton = document.getElementById('prev');
  const nextButton = document.getElementById('next');
  const total = document.getElementById('book-total');
  const labels = ['n', 'name', 'meta', 'summary'].map(key => document.getElementById('current-' + key));
  const selectionKey = 'franspace-shelf-current';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const smooth = v => v * v * (3 - 2 * v);
  const modulo = (value, count) => ((value % count) + count) % count;
  let books = [], slots = [];
  const art = new Map();
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;width:0;height:var(--book-h);visibility:hidden;pointer-events:none';
  shelf.append(probe);

  let width = 0, height = 0, spineWidth = 0, coverWidth = 0;
  let perspective = 2000, gap = 0, inputPitch = 0;
  let centerX = 0, centerY = 0;
  let position = 0, goal = 0, previousIndex = -1;
  let drag = null, suppressClickUntil = 0;
  let wheelTimer = 0, wheelStart = 0;
  let hover = null, pointer = null, pitchTilt = 0, yawTilt = 0;
  let frameId = 0, lastFrame = 0, needsLayout = true, fittedPosition = NaN;
  let restoreStageFocus = false;
  let savedId = null;
  try { savedId = sessionStorage.getItem(selectionKey); } catch { /* Storage is optional. */ }

  function itemIndex(logical) { return modulo(logical, books.length); }
  function slotAt(logical) { return slots[modulo(logical, slots.length)]; }

  function remember(item) {
    if (!item || item.id === savedId) return;
    savedId = item.id;
    try { sessionStorage.setItem(selectionKey, savedId); } catch { /* Browsing still works without storage. */ }
  }

  function schedule() {
    if (!frameId) frameId = requestAnimationFrame(render);
  }
  function cancelWheelSnap() {
    clearTimeout(wheelTimer);
    wheelTimer = 0;
  }
  function useGoal(value) {
    cancelWheelSnap();
    goal = value;
    schedule();
  }
  function step(dir) {
    if (dir && books.length) useGoal(Math.round(goal) + Math.sign(dir));
  }
  function snapTo(logical) {
    useGoal(logical);
    position = logical;
    updateCaption(0);
    if (slots.length) {
      fitWindow();
      drawBooks(1, true);
    }
    remember(books[itemIndex(logical)]);
  }
  function goTo(index, instant = false) {
    if (!Number.isInteger(index) || index < 0 || index >= books.length) return;
    const nearest = index + books.length * Math.round((position - index) / books.length);
    if (instant) snapTo(nearest);
    else useGoal(nearest);
  }
  function openCurrent() {
    if (!books.length) return;
    snapTo(Math.round(position));
    window.openFeaturedBook(books[itemIndex(position)]);
  }

  function createSlot() {
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'volume tape';
    box.tabIndex = -1;
    const slot = {box, item: -1, logical: NaN, x: 0, width: 0, lift: 0,
      selected: null, visible: null, r: NaN, cover: null, spine: null};
    box.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { hover = slot; schedule(); }
    });
    box.addEventListener('pointerleave', () => {
      if (hover === slot) { hover = null; schedule(); }
    });
    box.addEventListener('click', event => {
      if (event.detail && performance.now() < suppressClickUntil) return;
      if (slot.logical === Math.round(position)) openCurrent();
      else useGoal(slot.logical);
    });
    stage.append(box);
    return slot;
  }

  // Pool cells keep their button and handlers. Artwork is made once per distinct entry and cloned off-screen.
  function assign(slot, logical) {
    if (slot.logical === logical) return;
    if (hover === slot) hover = null;
    slot.logical = logical;
    slot.box.dataset.logical = String(logical);
    slot.lift = 0;
    slot.r = NaN;
    const index = itemIndex(logical);
    if (slot.item === index) return;
    slot.item = index;
    slot.selected = null;
    slot.box.dataset.id = books[index].id;
    if (!art.has(index)) art.set(index, window.createVolumeFaces(books[index], index));
    const faces = art.get(index);
    slot.spine = faces.spine.cloneNode(true);
    slot.cover = faces.cover.cloneNode(true);
    slot.box.replaceChildren(slot.spine, slot.cover);
    if (faces.edge) slot.box.append(faces.edge.cloneNode(true));
  }

  const radians = degrees => degrees * Math.PI / 180;
  const closedYaw = -2.5;
  function projectedWidth(open) {
    const yaw = radians(closedYaw + (-90 - closedYaw) * open);
    const roll = radians(3.7 * open);
    const face = spineWidth * Math.cos(yaw) + coverWidth * Math.abs(Math.sin(yaw));
    const scale = perspective / (perspective - height * .48 * open);
    return (face * Math.cos(roll) + height * Math.sin(roll)) * scale;
  }
  function measure() {
    const rect = shelf.getBoundingClientRect();
    width = rect.width;
    height = probe.getBoundingClientRect().height;
    if (!width || !height || !books.length) return;
    centerX = rect.left + width / 2;
    centerY = rect.top + rect.height / 2;
    perspective = parseFloat(getComputedStyle(shelf).perspective) || 2000;
    spineWidth = height * .19;
    coverWidth = height * .68;
    gap = Math.max(3, height * .021);
    inputPitch = projectedWidth(0) + gap;
    shelf.style.setProperty('--spine-w', spineWidth + 'px');
    shelf.style.setProperty('--cover-w', coverWidth + 'px');

    // A viewport-sized window and two spare slots on each side keep recycling outside the clipped shelf.
    const needed = 2 * Math.ceil(width / (2 * inputPitch)) + 5;
    const n = books.length;
    const capacity = n <= needed / 2 ? Math.ceil(needed / n) * n : needed;
    if (capacity !== slots.length) restoreStageFocus ||= stage.contains(document.activeElement);
    while (slots.length < capacity) slots.push(createSlot());
    while (slots.length > capacity) slots.pop().box.remove();
    fittedPosition = NaN;
  }

  function fitWindow() {
    if (fittedPosition === position || !slots.length) return;
    fittedPosition = position;
    const first = Math.round(position) - Math.floor(slots.length / 2);
    let extent = 0;
    for (let logical = first; logical < first + slots.length; logical++) {
      const slot = slotAt(logical);
      assign(slot, logical);
      const open = smooth(Math.max(0, 1 - Math.abs(logical - position)));
      slot.width = projectedWidth(open);
      slot.x = extent + slot.width / 2;
      extent += slot.width + gap;
    }
    const left = Math.floor(position), right = Math.ceil(position);
    const anchor = slotAt(left).x + (slotAt(right).x - slotAt(left).x) * (position - left);
    for (const slot of slots) slot.x -= anchor;
  }

  function updateCaption(direction) {
    const index = itemIndex(Math.round(position));
    if (index === previousIndex) return;
    const item = books[index];
    const values = [String(index + 1).padStart(2, '0'), item.title, [item.section, item.meta].filter(Boolean).join(' / '), item.description];
    const animate = previousIndex >= 0 && direction !== 0 && !reducedMotion.matches;
    labels.forEach((label, i) => {
      if (!label) return;
      const text = document.createElement('span');
      text.style.display = 'block';
      text.textContent = values[i];
      label.replaceChildren(text);
      if (animate) {
        text.animate([{transform: 'translateY(' + (direction * 104) + '%)'}, {transform: 'none'}], {
          duration: 430, easing: 'cubic-bezier(.2,.8,.2,1)'
        });
      }
    });
    if (opener) {
      const action = item.actionLabel || '查看详情';
      actionText.textContent = action;
      opener.setAttribute('aria-label', action + '，' + item.title);
    }
    previousIndex = index;
  }

  function drawBooks(liftRate, force) {
    const center = slotAt(Math.round(position));
    const focusFollows = restoreStageFocus || stage.contains(document.activeElement);
    let moving = false;
    for (const slot of slots) {
      const selected = slot === center;
      if (slot.selected !== selected) {
        slot.selected = selected;
        slot.box.tabIndex = selected ? 0 : -1;
        slot.box.classList.toggle('active', selected);
        slot.box.setAttribute('aria-pressed', String(selected));
        if (selected) slot.box.removeAttribute('aria-hidden');
        const item = books[slot.item];
        const action = selected ? (item.actionLabel || '查看详情') : '选择第' + (slot.item + 1) + '项';
        slot.box.setAttribute('aria-label', action + '，' + item.title);
      }
      const visible = Math.abs(slot.x) < width / 2 + slot.width / 2 + 3;
      if (slot.visible !== visible) {
        slot.box.style.visibility = visible ? 'visible' : 'hidden';
        slot.visible = visible;
      }
      if (!visible) { slot.r = NaN; slot.lift = 0; continue; }
      const r = slot.logical - position, abs = Math.abs(r);
      const desiredLift = hover === slot && !selected && !drag?.moved ? 1 : 0;
      const previousLift = slot.lift;
      slot.lift += (desiredLift - slot.lift) * liftRate;
      if (Math.abs(desiredLift - slot.lift) < .001) slot.lift = desiredLift;
      else moving = true;
      if (!force && r === slot.r && slot.lift === previousLift && abs >= 1) continue;
      const open = smooth(Math.max(0, 1 - abs));
      const y = -height * (open * .035 + slot.lift * .045);
      const z = height * .48 * open;
      const worldX = slot.x * (1 - z / perspective);
      const viewAngle = -Math.atan2(slot.x, perspective) * 180 / Math.PI;
      const yaw = viewAngle + closedYaw + (-90 + yawTilt - closedYaw) * open;
      slot.box.style.transform = 'translate3d(' + worldX + 'px,' + y + 'px,' + z + 'px) rotateZ(' + (-3.7 * open) + 'deg) rotateX(' + (pitchTilt * open) + 'deg) rotateY(' + yaw + 'deg)';
      if (r !== slot.r || force) {
        slot.box.style.zIndex = String(1000 - Math.round(abs * 6));
        slot.spine.style.setProperty('--shade', String(open * .38));
        slot.cover.style.setProperty('--shade', String((1 - open) * .34));
        slot.r = r;
      }
    }
    if (focusFollows && document.activeElement !== center.box) center.box.focus({preventScroll: true});
    restoreStageFocus = false;
    // Only the central instance belongs in the accessibility tree. All duplicate spines are pointer shortcuts.
    for (const slot of slots) if (slot !== center && !slot.box.hasAttribute('aria-hidden')) slot.box.setAttribute('aria-hidden', 'true');
    return moving;
  }

  function render(now) {
    frameId = 0;
    const dt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
    lastFrame = now;
    const rate = damping => reducedMotion.matches ? 1 : -Math.expm1(-damping * dt);
    const resized = needsLayout;
    if (resized) { needsLayout = false; measure(); }
    if (!height || !slots.length) { lastFrame = 0; return; }
    const previous = position;
    position += (goal - position) * rate(drag?.moved ? 22 : 7);
    if (Math.abs(goal - position) < .0002) position = goal;
    const direction = Math.sign(position - previous);
    fitWindow();
    const center = slotAt(Math.round(position));
    const canTilt = pointer && hover === center && Math.abs(position - goal) < .3 && !drag?.moved && !reducedMotion.matches;
    const desiredYaw = canTilt ? clamp((pointer.x - centerX - center.x) / (coverWidth / 2), -1, 1) * 4 : 0;
    const desiredPitch = canTilt ? clamp((centerY - pointer.y) / (height / 2), -1, 1) * 3 : 0;
    yawTilt += (desiredYaw - yawTilt) * rate(10);
    pitchTilt += (desiredPitch - pitchTilt) * rate(10);
    updateCaption(direction);
    const liftMoving = drawBooks(rate(14), resized);
    const tiltMoving = Math.abs(yawTilt - desiredYaw) + Math.abs(pitchTilt - desiredPitch) > .005;
    if (position !== goal || tiltMoving || liftMoving) schedule();
    else {
      lastFrame = 0;
      if (Number.isInteger(position)) remember(books[itemIndex(position)]);
    }
  }

  previousButton.addEventListener('click', () => step(-1));
  nextButton.addEventListener('click', () => step(1));
  opener?.addEventListener('click', openCurrent);
  document.addEventListener('keydown', event => {
    if (!books.length || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target !== document.body && !shelf.contains(event.target) && ![previousButton, nextButton, opener].includes(event.target)) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.target === document.body && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openCurrent();
    }
  });
  shelf.addEventListener('wheel', event => {
    if (!books.length || !inputPitch || drag || !event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    if (!wheelTimer) wheelStart = Math.round(goal);

    // Trackpads send pixel streams; mouse wheels can also send whole lines or pages.
    let turns = delta / clamp(inputPitch, 85, 115);
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) turns = Math.sign(delta) * Math.ceil(Math.abs(delta) / 3);
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) turns = delta;
    useGoal(goal + clamp(turns, -3, 3));
    wheelTimer = setTimeout(() => {
      const travel = goal - wheelStart;
      // A short intentional stroke advances once, while tiny residual deltas settle back.
      const steps = Math.abs(travel) < .22 ? 0 : Math.max(1, Math.round(Math.abs(travel)));
      useGoal(wheelStart + Math.sign(travel) * steps);
    }, 160);
  }, {passive: false});

  shelf.addEventListener('pointerdown', event => {
    if (!books.length || !event.isPrimary || event.button !== 0 || !inputPitch || opener?.contains(event.target)) return;
    if (event.pointerType === 'mouse' && event.target.closest('.volume')?.tabIndex < 0) event.preventDefault();
    cancelWheelSnap();
    suppressClickUntil = 0;
    drag = {id: event.pointerId, origin: goal, startX: event.clientX, startY: event.clientY,
      lastX: event.clientX, lastTime: event.timeStamp, velocity: 0, moved: false};
  });
  function track(event) {
    if (event.pointerType !== 'touch') pointer = {x: event.clientX, y: event.clientY};
    if (!drag || drag.id !== event.pointerId) { if (hover !== null) schedule(); return; }
    const dx = event.clientX - drag.startX;
    if (!drag.moved) {
      const dy = event.clientY - drag.startY;
      if (event.pointerType === 'touch' && Math.abs(dy) > Math.max(6, Math.abs(dx))) { drag = null; return; }
      if (Math.abs(dx) <= 5) return;
      drag.moved = true;
      shelf.setPointerCapture(event.pointerId);
      shelf.classList.add('dragging');
      hover = null;
    }
    const elapsed = Math.max(1, event.timeStamp - drag.lastTime);
    const speed = (drag.lastX - event.clientX) / (inputPitch * elapsed);
    drag.velocity += (speed - drag.velocity) * -Math.expm1(-elapsed / 36);
    drag.lastX = event.clientX;
    drag.lastTime = event.timeStamp;
    useGoal(drag.origin - dx / inputPitch);
  }
  document.addEventListener('pointermove', track, {passive: true});
  function release(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const gesture = drag;
    drag = null;
    if (shelf.hasPointerCapture(event.pointerId)) shelf.releasePointerCapture(event.pointerId);
    shelf.classList.remove('dragging');
    if (gesture.moved) {
      suppressClickUntil = performance.now() + 350;
      const recent = event.type === 'pointerup' && event.timeStamp - gesture.lastTime < 100;
      const glide = recent && !reducedMotion.matches ? clamp(gesture.velocity * 105, -1.8, 1.8) : 0;
      useGoal(Math.round(goal + glide));
    } else useGoal(Math.round(goal));
  }
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
  shelf.addEventListener('lostpointercapture', event => { if (event.target === shelf) release(event); });
  shelf.addEventListener('pointerleave', () => { pointer = null; hover = null; schedule(); });
  window.addEventListener('blur', () => {
    if (drag) release({pointerId: drag.id});
    pointer = null; hover = null; schedule();
  });
  const resize = () => { needsLayout = true; schedule(); };
  new ResizeObserver(resize).observe(shelf);
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', () => {
    const rect = shelf.getBoundingClientRect();
    centerX = rect.left + rect.width / 2;
    centerY = rect.top + rect.height / 2;
  }, {passive: true});
  reducedMotion.addEventListener('change', schedule);

  function replaceBooks(list) {
    const previous = books.length ? itemIndex(Math.round(position)) : 0;
    const currentId = books[previous]?.id || savedId;
    restoreStageFocus = stage.contains(document.activeElement);
    if (drag) release({pointerId: drag.id});
    cancelWheelSnap();
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    lastFrame = 0;
    const seen = new Set();
    books = [];
    for (const item of list || []) {
      if (item.id && !seen.has(item.id)) {
        seen.add(item.id);
        books.push(item);
      }
    }
    art.clear();
    slots = [];
    stage.replaceChildren();
    if (total) total.textContent = String(books.length).padStart(2, '0');
    const retained = books.findIndex(item => item.id === currentId);
    position = retained >= 0 ? retained : Math.min(previous, Math.max(0, books.length - 1));
    goal = position;
    previousIndex = -1;
    fittedPosition = NaN;
    hover = null; pointer = null; pitchTilt = 0; yawTilt = 0; suppressClickUntil = 0;
    previousButton.disabled = nextButton.disabled = !books.length;
    if (opener) opener.disabled = !books.length;
    if (!books.length) {
      for (const label of labels) if (label) label.replaceChildren();
      opener?.removeAttribute('aria-label');
      restoreStageFocus = false;
      return;
    }
    needsLayout = true;
    updateCaption(0);
    render(performance.now());
  }

  window.shelfApi = {
    goTo, step, replaceBooks,
    get index() { return books.length ? itemIndex(Math.round(position)) : -1; },
    get coverRect() { return slots.length ? slotAt(Math.round(position)).cover?.getBoundingClientRect() : undefined; }
  };
  replaceBooks(window.featuredBooks);
})();
