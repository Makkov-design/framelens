// The film retains its native controls until both the video and the measured reading are ready.
(() => {
  'use strict';
  const byId = (id) => document.getElementById(id);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  document.documentElement.classList.add('js');

  for (const sw of document.querySelectorAll('[data-switch]')) {
    const tabs = [...sw.querySelectorAll('[role="tab"]')];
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
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true); }
        else if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
        else if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length], true); }
      });
    });
  }

  let noticeTimer;
  const copy = async (text, source) => {
    const notice = byId('notice');
    try {
      await navigator.clipboard.writeText(text);
      notice.textContent = source ? 'Copied' : `Copied ${text}`;
    } catch {
      if (source) window.getSelection()?.selectAllChildren(source);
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

  // Keep the text selectable. Measure the resting letter positions only on entry.
  const heading = byId('hero-h');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  if (fine.matches && !reduce.matches) {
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
        finder.hidden = !!target.closest('pre, input, video[controls]');
        finder.classList.toggle('aim', !!target.closest('a, button, summary, h1'));
        finder.style.transform = `translate3d(${x}px,${y}px,0)`;
        if (!centers) return;
        const box = heading.getBoundingClientRect();
        letters.forEach((el, i) => {
          const [cx, cy, h] = centers[i];
          const dx = (cx + box.x - x) / h;
          const dy = (cy + box.y - y) / h;
          const weight = Math.exp(-1.6 * (dx * dx + dy * dy));
          el.style.transform = `translate(${dx * weight * .24}em, ${dy * weight * .31}em) rotate(${dx * weight * 17}deg) scale(${1 + .06 * weight}, ${1 + .32 * weight})`;
          el.style.textShadow = `${weight * 2.5}px 0 #ff925e, ${-weight * 2.5}px 0 #78bfff`;
        });
      });
    });
  }

  const rail = document.querySelector('.rail');
  const repeated = rail.firstElementChild.cloneNode(true);
  repeated.setAttribute('aria-hidden', 'true');
  rail.append(repeated);
  rail.classList.add('rolling');
  const toggle = document.querySelector('.toggle-rail');
  const railAccess = () => { rail.tabIndex = reduce.matches ? 0 : -1; };
  railAccess();
  reduce.addEventListener('change', railAccess);
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    const paused = rail.classList.toggle('paused');
    toggle.setAttribute('aria-label', paused ? 'Play client logos' : 'Pause client logos');
  });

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
    for (const el of document.querySelectorAll('.beats > div, .section h2, .section .lead, .split > .switch, .sheet img, .sources > *, .curve, .targets, .figures > div, article, .foot')) {
      reveal.observe(el);
    }
  }

  function editStory({ framePalettes, shots, cuts, timebase }, seek) {
    const edit = byId('edit');
    // These comparison stills come from the first cut of Lens Study.
    if (cuts[0]?.frame !== 48 || shots.length !== 4 || timebase.fps !== 24) return;
    const viewer = edit.querySelector('.viewer');
    const steps = [...edit.querySelectorAll('.beats > div')];
    const progress = edit.querySelectorAll('.progress i');
    const cut = cuts[0].frame;
    const colours = framePalettes[cut];
    const samples = edit.querySelector('.samples');
    const assembly = edit.querySelector('.assembly');
    colours.forEach((hex, i) => {
      const chip = document.createElement('span');
      chip.textContent = hex;
      chip.style.backgroundColor = hex;
      chip.style.setProperty('--i', i);
      samples.append(chip);
    });
    for (const [i, shot] of shots.entries()) {
      const item = document.createElement('figure');
      const img = new Image();
      // One thumbnail every eight frames in the hero strip.
      const midpoint = Math.round((shot.start + shot.end) * timebase.fps / 16);
      img.src = `assets/frames/${String(midpoint).padStart(2, '0')}.webp`;
      img.alt = '';
      img.style.setProperty('--i', i);
      const label = document.createElement('figcaption');
      label.textContent = `${shot.start}s – ${shot.end}s`;
      item.append(img, label);
      assembly.append(item);
    }
    byId('copy-palette').addEventListener('click', () => {
      const css = colours.map((hex, i) => `  --shot-${i + 1}: ${hex};`).join('\n');
      copy(`:root {\n${css}\n}`, samples);
    });
    const records = shots.map((s, i) => [i + 1, s.start, s.end, s.frames].join(','));
    byId('shot-list').href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(['shot,start_seconds,end_seconds,frames', ...records].join('\r\n'));
    byId('inspect').addEventListener('click', () => {
      seek(cut - 1);
      byId('next').focus({ preventScroll: true });
      film.scrollIntoView({ block: 'center' });
    });
    edit.hidden = false;
    document.querySelector('.intro .textlink').href = '#edit';
    let scheduled = false;
    const update = () => {
      scheduled = false;
      const rect = edit.getBoundingClientRect();
      if (rect.top > innerHeight || rect.bottom < 0) return;
      const stacked = getComputedStyle(edit).display === 'block';
      const center = stacked ? (viewer.getBoundingClientRect().bottom + innerHeight) / 2 : innerHeight / 2;
      const bounds = steps.map((step) => step.getBoundingClientRect());
      const scene = Math.max(0, bounds.filter((r) => r.top <= center).length - 1);
      const split = reduce.matches ? 50 : Math.min(68, Math.max(0, 100 * (bounds[0].bottom - center) / bounds[0].height));
      if (viewer.dataset.scene !== String(scene)) viewer.dataset.scene = scene;
      viewer.style.setProperty('--wipe', (scene ? 0 : split) + '%');
      progress.forEach((bar, i) => bar.classList.toggle('active', i === scene));
    };
    const request = () => {
      if (!scheduled) requestAnimationFrame(update);
      scheduled = true;
    };
    addEventListener('resize', request);
    reduce.addEventListener('change', request);
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        addEventListener('scroll', request, { passive: true });
        request();
      } else removeEventListener('scroll', request);
    }).observe(edit);
    update();
  }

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
    const expand = byId('expand');
    if (document.fullscreenEnabled) {
      expand.hidden = false;
      expand.addEventListener('click', async () => {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await film.closest('.hero').requestFullscreen();
      });
      document.addEventListener('fullscreenchange', () => {
        expand.setAttribute('aria-pressed', String(!!document.fullscreenElement));
      });
    }
    for (const img of document.querySelectorAll('.sheet img')) {
      const n = Number(img.dataset.frame);
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `Inspect frame ${n}`);
      button.addEventListener('click', () => {
        seek(n);
        scrub.focus({ preventScroll: true });
        film.scrollIntoView({ block: 'center' });
      });
      img.replaceWith(button);
      button.append(img);
    }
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
    editStory({ framePalettes, shots, cuts, timebase }, seek);
  };

  if (!reveal) return;
  fetch('assets/reading.json').then(async (response) => {
    if (!response.ok) return fallback();
    const reading = await response.json();
    if (!film.readyState) await new Promise((resolve) => film.addEventListener('loadedmetadata', resolve, { once: true }));
    if (!film.error) setup(reading);
  }).catch(fallback);
})();
