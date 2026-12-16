// The film retains its native controls until both the video and the measured reading are ready.
(() => {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  document.documentElement.classList.add('js');

  for (const sw of document.querySelectorAll('[data-switch]')) {
    const tabs = [...sw.querySelectorAll('[role="tab"]')];
    const vertical = sw.querySelector('[aria-orientation="vertical"]');
    const select = (tab, focus) => {
      for (const t of tabs) {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      }
      if (focus) tab.focus();
    };
    select(sw.querySelector('[aria-selected="true"]') ?? tabs[0], false);
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab, false));
      tab.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' || (vertical && e.key === 'ArrowDown') ? 1
          : e.key === 'ArrowLeft' || (vertical && e.key === 'ArrowUp') ? -1 : 0;
        if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true); }
        else if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
        else if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length], true); }
      });
    });
    if (sw.matches('.library') && 'IntersectionObserver' in window) videoExamples(tabs, select);
  }

  function videoExamples(tabs, select) {
    const clips = tabs.map((tab) => byId(tab.getAttribute('aria-controls')).querySelector('video'));
    const library = document.querySelector('.library');
    const template = byId('clip-tools');
    const visible = new Set();
    let paused = false;
    const canPlay = (clip) => visible.has(clip) && !document.hidden && !clip.closest('[hidden]');
    const sync = () => {
      for (const clip of clips) {
        if (!canPlay(clip)) {
          clip.pause();
          if (!clip.muted) clip.parentElement.querySelector('.clip-sound').click();
        }
        else if (!paused && !reduce.matches && !navigator.connection?.saveData) clip.play().catch(() => {});
      }
    };
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio >= .45) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      sync();
    }, { threshold: .45 });
    clips.forEach((clip, i) => {
      const box = clip.parentElement;
      box.append(template.content.cloneNode(true));
      const toggle = box.querySelector('.clip-toggle');
      const sound = box.querySelector('.clip-sound');
      clip.controls = false;
      const status = () => {
        box.classList.toggle('playing', !clip.paused);
        toggle.setAttribute('aria-label', clip.paused ? 'Play clip' : 'Pause clip');
      };
      clip.addEventListener('play', status);
      clip.addEventListener('pause', status);
      toggle.addEventListener('click', () => {
        paused = !clip.paused;
        if (paused) clip.pause();
        else clip.play().catch(status);
      });
      if (clip.hasAttribute('data-audio')) {
        sound.addEventListener('click', () => {
          clip.muted = !clip.muted;
          box.classList.toggle('listening', !clip.muted);
          sound.setAttribute('aria-label', clip.muted ? 'Unmute clip' : 'Mute clip');
        });
      } else sound.remove();
      clip.addEventListener('timeupdate', () => {
        if (clip.duration) tabs[i].style.setProperty('--played', clip.currentTime / clip.duration);
      });
      clip.addEventListener('ended', () => {
        if (paused || reduce.matches || !canPlay(clip)) return;
        if (library.matches(':focus-within') || tabs[i].matches(':hover') || !clip.muted) clip.play().catch(status);
        else select(tabs[(i + 1) % tabs.length], false);
      });
      observer.observe(clip);
    });
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', () => {
      if (reduce.matches) clips.forEach((clip) => clip.pause());
      else sync();
    });
  }

  let noticeTimer;
  const copy = async (text, source) => {
    const notice = byId('notice');
    try {
      await navigator.clipboard.writeText(text);
      notice.textContent = source ? 'Copied' : `Copied ${text}`;
    } catch {
      if (source) {
        source.hidden = false;
        window.getSelection()?.selectAllChildren(source);
      }
      notice.textContent = source ? 'Use your device’s Copy command' : text;
    }
    notice.classList.add('show');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.remove('show'), 1800);
  };
  for (const btn of document.querySelectorAll('[data-copy]')) {
    btn.addEventListener('click', () => {
      const snippet = btn.closest('.targets')?.querySelector('[role="tabpanel"]:not([hidden])');
      const source = snippet ?? byId(btn.dataset.copy);
      copy(source.textContent.trim(), source);
    });
  }

  // Sample a capsule by arc length. Only the rim nearest the pointer follows it.
  function liquidButton(link) {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    link.prepend(canvas);
    const ctx = canvas.getContext('2d');
    let rim = [], width, height, x, y, start, startX, startY, entry, frame, last;
    let pull = 0, target = 0, fill = 0;
    const paint = (time) => {
      frame = 0;
      // A resize can paint after the next animation frame's timestamp.
      const dt = last === undefined ? 16 : Math.max(0, Math.min(50, time - last));
      last = time;
      pull += (target - pull) * (1 - Math.exp(-dt / (target ? 52 : 95)));
      fill = entry ? Math.max(0, Math.min(1, (time - start) / 510)) : Math.max(0, fill - dt / 240);
      ctx.clearRect(-24, -24, width + 48, height + 48);
      ctx.beginPath();
      for (const [px, py, nx, ny] of rim) {
        const d = ((px - x) ** 2 + (py - y) ** 2) / 250;
        const bump = pull * (13 * Math.exp(-d) + 4 * Math.exp(-d * .22));
        ctx.lineTo(px + nx * bump, py + ny * bump);
      }
      ctx.closePath();
      ctx.fillStyle = '#f5f5f6';
      ctx.fill();
      if (fill) {
        ctx.save();
        ctx.clip();
        const radius = (width + height) * (1 - (1 - fill) ** 1.65);
        const wave = ctx.createRadialGradient(startX, startY, 0, startX, startY, radius);
        wave.addColorStop(0, '#ffb28a');
        wave.addColorStop(.8, '#ffa77a');
        wave.addColorStop(.98, '#ffdda9');
        wave.addColorStop(1, '#ffdda900');
        ctx.fillStyle = wave;
        ctx.fillRect(-24, -24, width + 48, height + 48);
        ctx.restore();
      }
      if (Math.abs(target - pull) > .001 || (entry ? fill < 1 : fill > 0)) schedule();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    new ResizeObserver(() => {
      width = link.offsetWidth;
      height = link.offsetHeight;
      canvas.width = (width + 48) * 2;
      canvas.height = (height + 48) * 2;
      ctx.setTransform(2, 0, 0, 2, 48, 48);
      const r = height / 2;
      rim = [];
      for (const side of [1, -1]) {
        const cx = side > 0 ? width - r : r;
        for (let a = -48; a < 48; a++) {
          const nx = side * Math.cos(a * Math.PI / 96), ny = side * Math.sin(a * Math.PI / 96);
          rim.push([cx + nx * r, r + ny * r, nx, ny]);
        }
        for (let i = 0; i < width - height; i++) rim.push([cx - i * side, r + side * r, 0, side]);
      }
      x = y = -100;
      cancelAnimationFrame(frame);
      paint(performance.now());
      link.classList.add('liquid');
    }).observe(link);
    const reset = () => { target = 0; entry = false; schedule(); };
    link.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || reduce.matches) return;
      const rect = link.getBoundingClientRect();
      startX = e.clientX - rect.left;
      startY = e.clientY - rect.top;
      start = performance.now();
      entry = true;
      schedule();
    });
    link.addEventListener('pointerleave', () => { entry = false; schedule(); });
    window.addEventListener('blur', reset);
    window.addEventListener('scroll', () => { if (entry || target) reset(); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', reset);
    reduce.addEventListener('change', reset);
    return (clientX, clientY) => {
      const r = link.getBoundingClientRect();
      if (clientX < r.left - 36 || clientX > r.right + 36 || clientY < r.top - 36 || clientY > r.bottom + 36) {
        if (target) { target = 0; schedule(); }
        return;
      }
      x = clientX - r.left;
      y = clientY - r.top;
      target = 1;
      schedule();
    };
  }

  // Keep the text selectable. Measure the resting letter positions only on entry.
  const heading = byId('hero-h');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  if (fine.matches && !reduce.matches) {
    const attract = liquidButton(document.querySelector('.actions .primary'));

    const finder = document.createElement('div');
    finder.className = 'finder';
    finder.hidden = true;
    document.body.append(finder);
    const letters = [];
    for (const line of heading.children) {
      const text = line.firstChild;
      const chars = Array.from(text.data, (c) => {
        const letter = document.createElement('b');
        letter.textContent = c;
        return letter;
      });
      text.replaceWith(...chars);
      letters.push(...chars);
    }
    let centers;
    heading.addEventListener('pointerenter', () => {
      if (reduce.matches) return;
      const bounds = heading.getBoundingClientRect();
      centers = letters.map((el) => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2 - bounds.x, r.top + r.height / 2 - bounds.y, r.height];
      });
      heading.classList.add('refracting');
    });
    const restore = () => {
      heading.classList.remove('refracting');
      for (const el of letters) {
        el.style.transform = '';
        el.style.textShadow = '';
      }
      centers = null;
    };
    heading.addEventListener('pointerleave', restore);
    const hide = () => { finder.hidden = true; restore(); };
    document.documentElement.addEventListener('pointerleave', hide);
    window.addEventListener('blur', hide);
    reduce.addEventListener('change', hide);
    let queued = false;
    let pointer;
    document.addEventListener('pointermove', (e) => {
      pointer = e;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const { target, clientX: x, clientY: y, pointerType } = pointer;
        if (reduce.matches || pointerType === 'touch') return;
        attract(x, y);
        const player = target.closest('.clip-toggle');
        finder.hidden = !!target.closest('pre, input, video[controls], .clip-toggle');
        if (player) {
          const rect = player.getBoundingClientRect();
          player.style.setProperty('--x', x - rect.left + 'px');
          player.style.setProperty('--y', y - rect.top + 'px');
        }
        finder.classList.toggle('aim', !!target.closest('a, button, h1'));
        finder.style.transform = `translate3d(${x}px,${y}px,0)`;
        if (!centers) return;
        const box = heading.getBoundingClientRect();
        letters.forEach((el, i) => {
          const [cx, cy, h] = centers[i];
          const dx = (cx + box.x - x) / h;
          const dy = (cy + box.y - y) / h;
          const weight = Math.exp(-1.28 * (dx * dx + dy * dy));
          el.style.transform = `translate(${dx * weight * .24}em, ${dy * weight * .31}em) rotate(${dx * weight * 17}deg) scale(${1 + .06 * weight}, ${1 + .32 * weight})`;
          const split = weight * h * .115;
          el.style.textShadow = `${split}px ${split * .21}px #ff5934, ${-split}px ${-split * .21}px #22dcff, 0 0 ${split * 2.4}px rgb(100 134 255 / ${weight * .38})`;
        });
      });
    });
  }

  const rail = document.querySelector('.rail');
  const repeated = rail.firstElementChild.cloneNode(true);
  repeated.setAttribute('aria-hidden', 'true');
  rail.append(repeated);
  rail.classList.add('rolling');

  // Reveal individual elements, never the sticky container or its ancestors.
  const curve = document.querySelector('.curve');
  byId('replay').addEventListener('click', () => {
    curve.classList.remove('running');
    void curve.offsetWidth;
    curve.classList.add('running');
  });
  const reveal = 'IntersectionObserver' in window && new IntersectionObserver((entries) => {
    let order = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      if (!reduce.matches) {
        el.style.setProperty('--delay', Math.min(4, order++) * 65 + 'ms');
        el.classList.add('in-view');
        if (el === curve) el.classList.add('running');
      }
      reveal.unobserve(el);
    }
  }, { rootMargin: '0px 0px -5%' });
  if (reveal) {
    for (const el of document.querySelectorAll('.beats > div, .section h2, .section .lead, .split > .switch, .sheet button, .library [role="tab"], .sources > *, .curve, .targets, .figures > div, .foot')) {
      reveal.observe(el);
    }
  }

  // Samples from Wikipedia's campaign have their own timebase, independent of the hero.
  const still = byId('still');
  const samples = [...document.querySelectorAll('.sheet img')];
  let selected = 0;
  const inspect = (index) => {
    selected = (index + samples.length) % samples.length;
    const img = samples[selected];
    const large = still.querySelector('img');
    large.src = img.src;
    large.alt = img.alt;
    byId('still-title').textContent = `Frame ${img.dataset.frame} · ${(img.dataset.frame / 24).toFixed(2)}s`;
  };
  samples.forEach((img, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Inspect frame ${img.dataset.frame}, ${img.alt}`);
    button.addEventListener('click', () => {
      inspect(i);
      still.showModal();
    });
    img.replaceWith(button);
    button.append(img);
  });
  const [back, forward, close] = still.querySelectorAll('button');
  back.addEventListener('click', () => inspect(selected - 1));
  forward.addEventListener('click', () => inspect(selected + 1));
  close.addEventListener('click', () => still.close());
  still.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') inspect(selected - 1);
    if (e.key === 'ArrowRight') inspect(selected + 1);
  });

  function editStory() {
    const edit = byId('edit');
    const viewer = edit.querySelector('.viewer');
    const steps = [...edit.querySelectorAll('.beats > div')];
    const bars = edit.querySelectorAll('.progress i');
    const drive = byId('drive');
    let scheduled = false, frame = 40;
    const seek = () => {
      if (!drive.readyState || drive.seeking) return;
      if (Math.floor(drive.currentTime * 24) !== frame) drive.currentTime = (frame + .5) / 24;
    };
    drive.addEventListener('loadeddata', seek);
    drive.addEventListener('seeked', () => { drive.classList.add('ready'); seek(); });
    const update = () => {
      scheduled = false;
      const stacked = getComputedStyle(edit).display === 'block';
      const center = stacked ? (viewer.getBoundingClientRect().bottom + innerHeight) / 2 : innerHeight / 2;
      const bounds = steps.map((step) => step.getBoundingClientRect());
      const scene = Math.max(0, bounds.filter((r) => r.top <= center).length - 1);
      const { top, height } = bounds[scene];
      const progress = reduce.matches ? .5 : Math.max(0, Math.min(1, (center - top) / height));
      if (viewer.dataset.scene !== String(scene)) viewer.dataset.scene = scene;
      steps.forEach((step, i) => {
        step.classList.toggle('current', i === scene);
        bars[i].style.setProperty('--read', i === scene ? progress : Number(i < scene));
      });
      // Hold the close-up for its measured palette. The last pass follows the soundtrack.
      frame = [Math.round(22 + progress * 37), 40, 40, Math.round(100 * progress)][scene];
      if (!scene) {
        byId('cut-frame').textContent = 'Frame ' + frame;
        byId('cut-time').textContent = '00:0' + Math.floor(frame / 24) + ':' + String(frame % 24).padStart(2, '0');
      }
      viewer.style.setProperty('--read', progress);
      seek();
    };
    const request = () => {
      if (!scheduled) requestAnimationFrame(update);
      scheduled = true;
    };
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        if (drive.preload === 'none') drive.preload = 'auto';
        addEventListener('scroll', request, { passive: true });
        request();
      } else removeEventListener('scroll', request);
    }, { rootMargin: '40% 0px' }).observe(edit);
    addEventListener('resize', request);
    reduce.addEventListener('change', request);
  }

  if (reveal) editStory();

  const film = byId('film');
  const deck = document.querySelector('.deck');
  const fallback = () => {
    deck.hidden = true;
    film.controls = true;
  };
  film.addEventListener('error', fallback);

  const setup = ({ timebase, frameTimes, framePalettes, cuts, shots }) => {
    const { fps, duration, width, height } = timebase;
    const play = byId('play');
    const scrub = byId('scrub');
    const timeline = document.querySelector('.timeline');
    const strip = timeline.querySelector('.strip');
    const scale = timeline.querySelector('.scale');
    const last = frameTimes.length - 1;
    const pad = (n) => String(n).padStart(2, '0');
    const clock = (n) => [Math.floor(n / fps / 60), Math.floor(n / fps) % 60, n % fps].map(pad).join(':');
    const percent = (seconds) => `${100 * seconds / duration}%`;
    scrub.max = last;
    byId('format').textContent = `${width} × ${height} · ${fps} fps`;
    byId('end').textContent = `/ ${clock(last + 1)}`;
    byId('cuts').textContent = `${cuts.length} cuts`;
    for (let i = 0; i < 24; i++) {
      const img = new Image();
      img.src = `assets/frames/${pad(i)}.webp`;
      img.alt = '';
      strip.append(img);
    }
    for (const cut of cuts) {
      const mark = document.createElement('i');
      mark.className = 'cut';
      mark.style.left = percent(cut.t);
      strip.append(mark);
    }
    for (let t = 0; t <= duration; t++) {
      const tick = document.createElement('span');
      tick.style.left = percent(t);
      tick.textContent = `${t}s`;
      scale.append(tick);
    }
    const swatches = framePalettes[0].map(() => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.addEventListener('click', () => copy(btn.title));
      byId('swatches').append(btn);
      return btn;
    });

    let frame = -1;
    const show = (n) => {
      n = Math.min(last, Math.max(0, n));
      if (frame === n) return;
      frame = n;
      scrub.value = n;
      scrub.setAttribute('aria-valuetext', `Frame ${n}, ${clock(n)}`);
      timeline.style.setProperty('--progress', n === last ? '100%' : percent(frameTimes[n]));
      byId('time').textContent = clock(n);
      byId('frame').textContent = `Frame ${String(n).padStart(3, '0')}`;
      byId('shot').textContent = `Shot ${pad(1 + shots.findIndex((s) => frameTimes[n] < s.end))}`;
      swatches.forEach((btn, i) => {
        const hex = framePalettes[n][i];
        btn.style.backgroundColor = hex;
        btn.title = hex;
        btn.setAttribute('aria-label', `Copy ${hex}`);
      });
    };

    let resume = true;
    const seek = (n) => {
      resume = false;
      film.pause();
      show(n);
      // Seek inside the frame so timestamp rounding in the WebM cannot land on the previous frame.
      film.currentTime = (frame + 0.5) / fps;
    };
    scrub.addEventListener('input', () => seek(Number(scrub.value)));
    byId('prev').addEventListener('click', () => seek(frame - 1));
    byId('next').addEventListener('click', () => seek(frame + 1));
    deck.addEventListener('keydown', (e) => {
      if (e.target === scrub || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      seek(frame + (e.key === 'ArrowLeft' ? -1 : 1));
    });

    const sync = () => {
      play.classList.toggle('playing', !film.paused);
      play.setAttribute('aria-label', film.paused ? 'Play film' : 'Pause film');
    };
    const start = () => film.play().catch(sync);
    play.addEventListener('click', () => {
      resume = film.paused;
      if (resume) start();
      else film.pause();
    });
    film.addEventListener('play', sync);
    film.addEventListener('pause', sync);
    if (film.requestVideoFrameCallback) {
      const paint = (_, { mediaTime }) => {
        if (!film.paused) show(Math.round(mediaTime * fps));
        film.requestVideoFrameCallback(paint);
      };
      film.requestVideoFrameCallback(paint);
    } else {
      const paint = () => {
        if (film.paused) return;
        show(Math.floor(film.currentTime * fps));
        requestAnimationFrame(paint);
      };
      film.addEventListener('play', paint);
    }
    show(Math.floor(film.currentTime * fps));
    sync();
    film.controls = false;
    deck.hidden = false;
    let visible = false;
    const update = () => {
      if (!visible || document.hidden || reduce.matches) film.pause();
      else if (resume) start();
    };
    document.addEventListener('visibilitychange', update);
    reduce.addEventListener('change', update);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }).observe(film);
  };

  if (!reveal) return;
  fetch('assets/reading.json').then(async (response) => {
    if (!response.ok) return fallback();
    const reading = await response.json();
    if (!film.readyState) await new Promise((resolve) => film.addEventListener('loadedmetadata', resolve, { once: true }));
    if (!film.error) setup(reading);
  }).catch(fallback);
})();
