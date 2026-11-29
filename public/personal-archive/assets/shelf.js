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
  let books = [], volumes = [];
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;width:0;height:var(--book-h);visibility:hidden;pointer-events:none';
  shelf.append(probe);

  let width = 0, height = 0, spineWidth = 0, coverWidth = 0;
  let perspective = 2000, gap = 0, inputPitch = 0;
  let centerX = 0, centerY = 0;
  let position = 0;
  let goal = position, previousIndex = -1;
  let drag = null, suppressClickUntil = 0, wheelTimer = 0;
  let hover = -1, pointer = null, pitchTilt = 0, yawTilt = 0;
  let frameId = 0, lastFrame = 0, needsLayout = true;
  let closedYaw = 0, fittedPosition = NaN;
  let savedId = null;
  try { savedId = sessionStorage.getItem(selectionKey); } catch { /* Storage is optional. */ }

  function remember(book) {
    if (!book || book.id === savedId) return;
    savedId = book.id;
    try { sessionStorage.setItem(selectionKey, savedId); } catch { /* Browsing still works without storage. */ }
  }

  function updateControls() {
    previousButton.disabled = Math.round(goal) <= 0;
    nextButton.disabled = Math.round(goal) >= books.length - 1;
    if (opener) opener.disabled = !books.length;
  }

  function schedule() {
    if (!frameId) frameId = requestAnimationFrame(render);
  }

  function useGoal(value) {
    clearTimeout(wheelTimer);
    goal = clamp(value, 0, Math.max(0, books.length - 1));
    updateControls();
    schedule();
  }

  function step(dir) {
    if (dir && books.length > 1) useGoal(Math.round(goal) + Math.sign(dir));
  }

  function goTo(index, instant = false) {
    if (!Number.isInteger(index) || index < 0 || index >= books.length) return;
    useGoal(index);
    if (instant) {
      position = goal;
      updateCaption(0);
      fitGroup();
      drawBooks(1, true);
      remember(books[index]);
    }
  }

  function openCurrent() {
    if (!books.length) return;
    const index = Math.round(position);
    goTo(index, true);
    window.openFeaturedBook(books[index]);
  }

  function createVolume(item, index) {
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'volume tape';
    box.dataset.id = item.id;
    box.tabIndex = -1;
    const {spine, cover, edge} = window.createVolumeFaces(item, index);
    const faces = edge ? [spine, cover, edge] : [spine, cover];
    faces.forEach(face => face.setAttribute('aria-hidden', 'true'));
    box.append(...faces);
    box.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { hover = index; schedule(); }
    });
    box.addEventListener('pointerleave', () => {
      if (hover === index) { hover = -1; schedule(); }
    });
    box.addEventListener('click', event => {
      if (event.detail && performance.now() < suppressClickUntil) return;
      if (Math.round(position) === index) openCurrent();
      else goTo(index);
    });
    return {box, cover, spine, x: 0, lift: 0, selected: null, visible: null, r: NaN};
  }

  const radians = degrees => degrees * Math.PI / 180;
  function projectedWidth(open) {
    const yaw = radians(closedYaw + (-86 - closedYaw) * open);
    const roll = radians(3.7 * open);
    const face = spineWidth * Math.cos(yaw) + coverWidth * Math.abs(Math.sin(yaw));
    const scale = perspective / (perspective - height * .48 * open);
    return (face * Math.cos(roll) + height * Math.sin(roll)) * scale;
  }

  function measure() {
    const rect = shelf.getBoundingClientRect();
    width = rect.width;
    height = probe.getBoundingClientRect().height;
    if (!width || !height) return;
    centerX = rect.left + width / 2;
    centerY = rect.top + rect.height / 2;
    perspective = parseFloat(getComputedStyle(shelf).perspective) || 2000;
    spineWidth = height * 0.19;
    coverWidth = height * 0.68;
    const availablePitch = (width * .925 - projectedWidth(1)) / Math.max(1, books.length - 1);
    // Four or more entries fill the display. A pair stays together, with the same spacing as a small group.
    let pitch = Math.max(height * .235, availablePitch);
    if (books.length < 4) pitch = Math.min(pitch, height * .94);
    const faceTarget = pitch - clamp(pitch * .14, height * .025, height * .12);
    const diagonal = Math.hypot(spineWidth, coverWidth);
    const yaw = Math.asin(clamp(faceTarget / diagonal, 0, 1)) - Math.atan2(spineWidth, coverWidth);
    closedYaw = -clamp(yaw * 180 / Math.PI, 2, 26);
    gap = Math.max(height * .018, pitch - projectedWidth(0));
    inputPitch = Math.min(pitch, height * .48);
    fittedPosition = NaN;
    shelf.style.setProperty('--spine-w', spineWidth + 'px');
    shelf.style.setProperty('--cover-w', coverWidth + 'px');
  }

  function fitGroup() {
    if (fittedPosition === position || !volumes.length) return;
    fittedPosition = position;
    let extent = 0;
    for (let i = 0; i < volumes.length; i++) {
      const open = smooth(Math.max(0, 1 - Math.abs(i - position)));
      const face = projectedWidth(open);
      volumes[i].x = extent + face / 2;
      extent += face + gap;
    }
    extent -= gap;
    const left = Math.floor(position), right = Math.ceil(position);
    const focus = volumes[left].x + (volumes[right].x - volumes[left].x) * (position - left);
    const room = Math.max(0, (width - projectedWidth(1)) / 2 - 12);
    // Centre short rows in full. For a long row, pan just enough to keep the selected item inside the display.
    const offset = clamp(focus - extent / 2, -room, room) - focus;
    for (const volume of volumes) volume.x += offset;
  }

  function updateCaption(direction) {
    const index = Math.round(position);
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
    const selected = Math.round(position);
    let moving = false;
    for (let slot = 0; slot < volumes.length; slot++) {
      const volume = volumes[slot];
      const r = slot - position;
      const abs = Math.abs(r);
      const selectedNow = slot === selected;
      if (volume.selected !== selectedNow) {
        volume.selected = selectedNow;
        volume.box.tabIndex = selectedNow ? 0 : -1;
        volume.box.classList.toggle('active', selectedNow);
        volume.box.setAttribute('aria-pressed', String(selectedNow));
        const item = books[slot];
        const action = selectedNow ? (item.actionLabel || '查看详情') : '选择第' + (slot + 1) + '项';
        volume.box.setAttribute('aria-label', action + '，' + item.title);
      }
      const x = volume.x;
      const visible = Math.abs(x) < width / 2 + coverWidth;
      if (volume.visible !== visible) {
        volume.box.style.visibility = visible ? 'visible' : 'hidden';
        volume.visible = visible;
      }
      if (!visible) { volume.r = NaN; volume.lift = 0; continue; }
      const desiredLift = hover === slot && !selectedNow && !drag?.moved ? 1 : 0;
      const previousLift = volume.lift;
      volume.lift += (desiredLift - volume.lift) * liftRate;
      if (Math.abs(desiredLift - volume.lift) < .001) volume.lift = desiredLift;
      else moving = true;
      // Pointer-only tilt never rewrites the transforms of the closed boxes.
      if (!force && r === volume.r && volume.lift === previousLift && abs >= 1) continue;
      const open = smooth(Math.max(0, 1 - abs));
      const y = -height * (open * .035 + volume.lift * .045);
      const z = height * .48 * open;
      // Place the centre at x in screen coordinates even when the selected object moves toward the viewer.
      const worldX = x * (1 - z / perspective);
      const viewAngle = -Math.atan2(x, perspective) * 180 / Math.PI;
      const yaw = viewAngle + closedYaw + (-86 + yawTilt - closedYaw) * open;
      volume.box.style.transform = 'translate3d(' + worldX + 'px,' + y + 'px,' + z + 'px) rotateZ(' + (-3.7 * open) + 'deg) rotateX(' + (pitchTilt * open) + 'deg) rotateY(' + yaw + 'deg)';
      if (r !== volume.r || force) {
        volume.box.style.zIndex = String(1000 - Math.round(abs * 6));
        volume.spine.style.setProperty('--shade', String(open * .38));
        volume.cover.style.setProperty('--shade', String((1 - open) * .34));
        volume.r = r;
      }
    }
    return moving;
  }

  function render(now) {
    frameId = 0;
    const dt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
    lastFrame = now;
    const rate = damping => reducedMotion.matches ? 1 : -Math.expm1(-damping * dt);
    const resized = needsLayout;
    if (resized) { needsLayout = false; measure(); }
    if (!height || !volumes.length) { lastFrame = 0; return; }
    const previous = position;
    position += (goal - position) * rate(drag?.moved ? 22 : 7);
    if (Math.abs(goal - position) < .0002) position = goal;
    const direction = Math.sign(position - previous);
    fitGroup();
    const index = Math.round(position);
    const canTilt = pointer && hover === index && Math.abs(position - goal) < .3 && !drag?.moved && !reducedMotion.matches;
    const coverCenter = centerX + volumes[index].x;
    const desiredYaw = canTilt ? clamp((pointer.x - coverCenter) / (coverWidth / 2), -1, 1) * 4 : 0;
    const desiredPitch = canTilt ? clamp((centerY - pointer.y) / (height / 2), -1, 1) * 3 : 0;
    yawTilt += (desiredYaw - yawTilt) * rate(10);
    pitchTilt += (desiredPitch - pitchTilt) * rate(10);
    updateCaption(direction);
    const liftMoving = drawBooks(rate(14), resized);
    const tiltMoving = Math.abs(yawTilt - desiredYaw) + Math.abs(pitchTilt - desiredPitch) > .005;
    if (position !== goal || tiltMoving || liftMoving) schedule();
    else {
      lastFrame = 0;
      if (Number.isInteger(position)) remember(books[index]);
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
      if (event.target.closest('.volume')) opener?.focus({preventScroll: true});
      step(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.target === document.body && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openCurrent();
    }
  });
  function pageScrollsVertically() {
    const scrolls = doc => {
      const root = doc.scrollingElement;
      return root && root.scrollHeight > root.clientHeight + 1;
    };
    if (scrolls(document)) return true;
    try { return window.parent !== window && scrolls(window.parent.document); }
    catch { return false; }
  }
  shelf.addEventListener('wheel', event => {
    if (books.length < 2 || event.ctrlKey || drag || !inputPitch) return;
    if (!event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX) && pageScrollsVertically()) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if ((delta < 0 && goal === 0) || (delta > 0 && goal === books.length - 1)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
    useGoal(goal + clamp(delta * unit / inputPitch * .55, -2, 2));
    wheelTimer = setTimeout(() => useGoal(Math.round(goal)), 155);
  }, {passive: false});

  shelf.addEventListener('pointerdown', event => {
    if (books.length < 2 || !event.isPrimary || event.button !== 0 || !inputPitch || opener?.contains(event.target)) return;
    clearTimeout(wheelTimer);
    suppressClickUntil = 0;
    drag = {id: event.pointerId, origin: goal, startX: event.clientX, startY: event.clientY,
      lastX: event.clientX, lastTime: event.timeStamp, velocity: 0, moved: false};
  });
  function track(event) {
    if (event.pointerType !== 'touch') pointer = {x: event.clientX, y: event.clientY};
    if (!drag || drag.id !== event.pointerId) { if (hover >= 0) schedule(); return; }
    const dx = event.clientX - drag.startX;
    if (!drag.moved) {
      const dy = event.clientY - drag.startY;
      if (event.pointerType === 'touch' && Math.abs(dy) > Math.max(6, Math.abs(dx))) { drag = null; return; }
      if (Math.abs(dx) <= 5) return;
      drag.moved = true;
      shelf.setPointerCapture(event.pointerId);
      shelf.classList.add('dragging');
      hover = -1;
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
  shelf.addEventListener('pointerleave', () => { pointer = null; hover = -1; schedule(); });
  window.addEventListener('blur', () => {
    if (drag) release({pointerId: drag.id});
    pointer = null; hover = -1; schedule();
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
    const previous = Math.round(position);
    const currentId = books[previous]?.id || savedId;
    const focusShelf = stage.contains(document.activeElement);
    if (drag) release({pointerId: drag.id});
    clearTimeout(wheelTimer);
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
    volumes = books.map(createVolume);
    stage.replaceChildren(...volumes.map(volume => volume.box));
    if (total) total.textContent = String(books.length).padStart(2, '0');
    const retained = books.findIndex(item => item.id === currentId);
    position = retained >= 0 ? retained : clamp(previous, 0, Math.max(0, books.length - 1));
    goal = position;
    previousIndex = -1;
    hover = -1; pointer = null; pitchTilt = 0; yawTilt = 0; suppressClickUntil = 0;
    updateControls();
    if (!books.length) {
      for (const label of labels) if (label) label.replaceChildren();
      opener?.removeAttribute('aria-label');
      return;
    }
    needsLayout = true;
    updateCaption(0);
    render(performance.now());
    if (focusShelf) volumes[position].box.focus({preventScroll: true});
  }

  window.shelfApi = {
    goTo, step, replaceBooks,
    get index() { return books.length ? Math.round(position) : -1; },
    get coverRect() { return volumes[Math.round(position)]?.cover.getBoundingClientRect(); }
  };
  replaceBooks(window.featuredBooks);
})();
