(() => {
  'use strict';

  const collections = window.archiveCollections;
  const shelf = document.querySelector('.shelf');
  const stage = shelf.querySelector('.stage');
  const opener = document.getElementById('open-volume');
  const tabs = Array.from(document.querySelectorAll('.collection-tab[data-id]'));
  const labels = ['n', 'name', 'zh', 'summary'].map(key => document.getElementById('current-' + key));
  const count = collections.length;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const wrap = (v, n) => ((v % n) + n) % n;
  const wrapDistance = (v, n) => wrap(v + n / 2, n) - n / 2;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const smooth = v => v * v * (3 - 2 * v);
  const hasModal = () => Boolean(document.querySelector('dialog[open]'));
  const volumes = [];
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;width:0;height:var(--book-h);visibility:hidden;pointer-events:none';
  shelf.append(probe);

  let width = 0, height = 0, spineWidth = 0, coverWidth = 0, pitch = 0;
  let centerX = 0, centerY = 0;
  let position = Math.max(0, collections.findIndex(item => item.id === 'notes'));
  let goal = position, previousIndex = -1;
  let drag = null, suppressClickUntil = 0, wheelTimer = 0;
  let hover = -1, pointer = null, pitchTilt = 0, yawTilt = 0;
  let frameId = 0, lastFrame = 0, needsLayout = true;

  function schedule() {
    if (!frameId) frameId = requestAnimationFrame(render);
  }

  function useGoal(value) {
    clearTimeout(wheelTimer);
    goal = value;
    schedule();
  }

  function step(dir) {
    if (dir) useGoal(Math.round(goal) + Math.sign(dir));
  }

  function goTo(index, instant = false) {
    if (!Number.isInteger(index) || index < 0 || index >= count) return;
    useGoal(Math.round(position + wrapDistance(index - position, count)));
    if (instant || hasModal()) {
      position = goal;
      updateCaption(0);
      drawBooks(1, true);
    }
  }

  function selectedVolume() {
    return volumes[wrap(Math.round(position), volumes.length)];
  }

  function openCurrent(trigger) {
    if (hasModal()) return;
    const index = wrap(Math.round(position), count);
    goTo(index, true);
    window.openCollection(index, trigger || opener);
  }

  function createVolume(slot) {
    const index = slot % count;
    const item = collections[index];
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'volume tape';
    box.dataset.id = item.id;
    box.tabIndex = -1;
    box.setAttribute('aria-label', item.zh + ' · ' + item.title);
    const {spine, cover, edge} = window.createVolumeFaces(item, index);
    const faces = edge ? [spine, cover, edge] : [spine, cover];
    faces.forEach(face => face.setAttribute('aria-hidden', 'true'));
    box.append(...faces);
    stage.append(box);
    box.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') { hover = slot; schedule(); }
    });
    box.addEventListener('pointerleave', () => {
      if (hover === slot) { hover = -1; schedule(); }
    });
    box.addEventListener('click', event => {
      if (hasModal() || (event.detail && performance.now() < suppressClickUntil)) return;
      const r = wrapDistance(slot - position, volumes.length);
      if (Math.abs(r) < 0.5) openCurrent(box);
      else useGoal(Math.round(position + r));
    });
    return {box, cover, spine, lift: 0, selected: null, visible: null, r: NaN};
  }

  function measure() {
    const rect = shelf.getBoundingClientRect();
    width = rect.width;
    height = probe.getBoundingClientRect().height;
    if (!width || !height) return;
    centerX = rect.left + width / 2;
    centerY = rect.top + rect.height / 2;
    spineWidth = height * 0.19;
    coverWidth = height * 0.68;
    pitch = spineWidth + height * 0.028;
    shelf.style.setProperty('--spine-w', spineWidth + 'px');
    shelf.style.setProperty('--cover-w', coverWidth + 'px');
    // Keep all wrapping behind the viewport, even on an ultrawide display.
    const groups = Math.max(3, Math.ceil((width + 2 * coverWidth) / (pitch * count)));
    while (volumes.length < groups * count) volumes.push(createVolume(volumes.length));
  }

  function updateCaption(direction) {
    const index = wrap(Math.round(position), count);
    if (index === previousIndex) return;
    const item = collections[index];
    const values = [String(index + 1).padStart(2, '0'), item.title, item.zh, item.description];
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
    tabs.forEach(tab => {
      const selected = tab.dataset.id === item.id;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-pressed', String(selected));
    });
    if (opener) opener.setAttribute('aria-label', '打开栏目 · ' + item.zh);
    previousIndex = index;
  }

  function drawBooks(liftRate, force) {
    const selected = wrap(Math.round(position), volumes.length);
    let moving = false;
    for (let slot = 0; slot < volumes.length; slot++) {
      const volume = volumes[slot];
      const r = wrapDistance(slot - position, volumes.length);
      const abs = Math.abs(r);
      const selectedNow = slot === selected;
      if (volume.selected !== selectedNow) {
        volume.selected = selectedNow;
        volume.box.tabIndex = selectedNow ? 0 : -1;
        volume.box.classList.toggle('active', selectedNow);
        volume.box.setAttribute('aria-hidden', String(!selectedNow));
      }
      const bend = abs < 1 ? (r + Math.sin(Math.PI * r) / Math.PI) / 2 : Math.sign(r) / 2;
      const x = r * pitch + (coverWidth - spineWidth + height * .072) * bend;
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
      volume.box.style.transform = 'translate3d(' + x + 'px,' + y + 'px,' + z + 'px) rotateZ(' + (-3.7 * open) + 'deg) rotateX(' + (pitchTilt * open) + 'deg) rotateY(' + ((-86 + yawTilt) * open) + 'deg)';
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
    if (Math.abs(position) > volumes.length * 4) {
      const offset = Math.trunc(position / volumes.length) * volumes.length;
      position -= offset;
      goal -= offset;
      if (drag) drag.origin -= offset;
    }
    const canTilt = pointer && hover === wrap(Math.round(position), volumes.length)
      && Math.abs(position - goal) < .3 && !drag?.moved && !hasModal() && !reducedMotion.matches;
    const desiredYaw = canTilt ? clamp((pointer.x - centerX) / (coverWidth / 2), -1, 1) * 4 : 0;
    const desiredPitch = canTilt ? clamp((centerY - pointer.y) / (height / 2), -1, 1) * 3 : 0;
    yawTilt += (desiredYaw - yawTilt) * rate(10);
    pitchTilt += (desiredPitch - pitchTilt) * rate(10);
    updateCaption(direction);
    const liftMoving = drawBooks(rate(14), resized);
    const tiltMoving = Math.abs(yawTilt - desiredYaw) + Math.abs(pitchTilt - desiredPitch) > .005;
    if (position !== goal || tiltMoving || liftMoving) schedule();
    else lastFrame = 0;
  }

  tabs.forEach(tab => tab.addEventListener('click', () => {
    goTo(collections.findIndex(item => item.id === tab.dataset.id));
  }));
  document.getElementById('prev')?.addEventListener('click', () => step(-1));
  document.getElementById('next')?.addEventListener('click', () => step(1));
  opener?.addEventListener('click', () => openCurrent(opener));
  document.addEventListener('keydown', event => {
    if (hasModal() || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      if (event.target.closest('.volume')) opener?.focus({preventScroll: true});
      step(event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.target === document.body && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openCurrent(opener);
    }
  });
  shelf.addEventListener('wheel', event => {
    if (hasModal() || event.ctrlKey || drag || !pitch) return;
    event.preventDefault();
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
    useGoal(goal + clamp(delta * unit / pitch * .55, -2, 2));
    wheelTimer = setTimeout(() => useGoal(Math.round(goal)), 155);
  }, {passive: false});

  shelf.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !pitch || hasModal() || opener?.contains(event.target)) return;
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
    const speed = (drag.lastX - event.clientX) / (pitch * elapsed);
    drag.velocity += (speed - drag.velocity) * -Math.expm1(-elapsed / 36);
    drag.lastX = event.clientX;
    drag.lastTime = event.timeStamp;
    useGoal(drag.origin - dx / pitch);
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
  window.shelfApi = {
    goTo, step,
    get index() { return wrap(Math.round(position), count); },
    get coverRect() { return selectedVolume()?.cover.getBoundingClientRect(); }
  };
  render(performance.now());
})();
