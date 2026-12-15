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

  const curve = document.querySelector('.curve');
  byId('replay').addEventListener('click', () => {
    curve.classList.remove('running');
    void curve.offsetWidth;
    curve.classList.add('running');
  });
  const enter = (el) => {
    if (el !== curve) el.classList.add('entered');
    else if (!reduce.matches) curve.classList.add('running');
  };
  const reveal = 'IntersectionObserver' in window && new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      enter(entry.target);
      reveal.unobserve(entry.target);
    }
  });
  for (const el of document.querySelectorAll('section.section, .curve')) {
    if (reveal) reveal.observe(el);
    else enter(el);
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
  };

  if (!reveal) return;
  fetch('assets/reading.json').then(async (response) => {
    if (!response.ok) return fallback();
    const reading = await response.json();
    if (!film.readyState) await new Promise((resolve) => film.addEventListener('loadedmetadata', resolve, { once: true }));
    if (!film.error) setup(reading);
  }).catch(fallback);
})();
