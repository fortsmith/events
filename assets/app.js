(function () {
  'use strict';

  const state = { data: null, query: '' };

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  // "2026-12-18" -> all-day local date; "2026-12-18T19:00" -> local date-time
  function parseWhen(s) {
    if (!s) return null;
    const allDay = !s.includes('T');
    const [d, t] = s.split('T');
    const [y, m, day] = d.split('-').map(Number);
    const [hh, mm] = (t || '00:00').split(':').map(Number);
    return { date: new Date(y, m - 1, day, hh || 0, mm || 0), allDay };
  }

  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

  const fmtDay = new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtTime = new Intl.DateTimeFormat('en-CA', { hour: 'numeric', minute: '2-digit' });
  const fmtMonth = new Intl.DateTimeFormat('en-CA', { month: 'short' });

  function whenLabel(ev) {
    const s = ev._start;
    let label = fmtDay.format(s.date);
    if (!s.allDay) label += ' · ' + fmtTime.format(s.date);
    if (ev._end && startOfDay(ev._end.date) > startOfDay(s.date)) {
      label += ' – ' + fmtDay.format(ev._end.date);
    }
    return label;
  }

  function categoryName(id) {
    return (state.data.categories && state.data.categories[id]) || '';
  }

  function whereLabel(ev) {
    return [ev.venue, ev.price].filter(Boolean).join(' · ');
  }

  function matches(ev) {
    if (!state.query) return true;
    const hay = [ev.title, ev.venue, ev.organizer, ev.description, categoryName(ev.category)]
      .filter(Boolean).join(' ').toLowerCase();
    return state.query.split(/\s+/).every((w) => hay.includes(w));
  }

  function prepare(events) {
    return events
      .map((ev) => ({ ...ev, _start: parseWhen(ev.start), _end: parseWhen(ev.end) }))
      .filter((ev) => ev._start)
      .sort((a, b) => a._start.date - b._start.date);
  }

  function split() {
    const today = startOfDay(new Date());
    const weekEnd = new Date(today); weekEnd.setDate(weekEnd.getDate() + 7);
    const week = [], later = [];
    for (const ev of state.data._events) {
      if (!matches(ev)) continue;
      const lastDay = startOfDay((ev._end || ev._start).date);
      if (lastDay < today) continue; // past
      if (ev._start.date < weekEnd) week.push(ev); else later.push(ev);
    }
    return { week, later };
  }

  // ---------- Poster colours ----------
  // Pick a representative colour from a poster and a readable text colour for it.
  const paletteCache = new Map();
  const DARK = [22, 33, 28], LIGHT = [255, 255, 255];

  function lum(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  function toHsl(c) {
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function fromHsl(h, s, l) {
    if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const t = (x) => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    return [t(h + 1 / 3), t(h), t(h - 1 / 3)].map((v) => Math.round(v * 255));
  }

  function extractColour(img) {
    const size = 48, c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const px = ctx.getImageData(0, 0, size, size).data;
    const buckets = new Map();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 200) continue;
      const col = [px[i], px[i + 1], px[i + 2]];
      const [, s, l] = toHsl(col);
      // Favour vivid colours over paper-white and ink-black backgrounds.
      const w = (s > 0.35 && l > 0.15 && l < 0.85) ? 4 : (l > 0.92 || l < 0.08) ? 0.3 : 1;
      const key = (col[0] >> 4) << 8 | (col[1] >> 4) << 4 | (col[2] >> 4);
      const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0, n: 0 };
      b.w += w; b.r += col[0]; b.g += col[1]; b.b += col[2]; b.n++;
      buckets.set(key, b);
    }
    let best = null;
    buckets.forEach((b) => { if (!best || b.w > best.w) best = b; });
    if (!best) return null;
    return [best.r / best.n, best.g / best.n, best.b / best.n].map(Math.round);
  }

  function paletteFor(bg) {
    // Text: whichever of dark/white reads better; then nudge the background until it passes comfortably.
    const target = 5.5;
    let fg = contrast(bg, LIGHT) >= contrast(bg, DARK) ? LIGHT : DARK;
    let [h, s, l] = toHsl(bg), col = bg, guard = 0;
    while (contrast(col, fg) < target && guard++ < 40) {
      l = fg === LIGHT ? Math.max(0, l - 0.02) : Math.min(1, l + 0.02);
      col = fromHsl(h, s, l);
    }
    const rgb = (c) => 'rgb(' + c.join(',') + ')';
    return {
      bg: rgb(col),
      fg: rgb(fg),
      soft: fg === LIGHT ? 'rgba(255,255,255,0.18)' : 'rgba(22,33,28,0.12)'
    };
  }

  function applyPalette(node, p) {
    if (!node || !p) return;
    node.style.setProperty('--ev-bg', p.bg);
    node.style.setProperty('--ev-fg', p.fg);
    node.style.setProperty('--ev-soft', p.soft);
    node.classList.add('themed');
  }

  function withPalette(src, imgEl, cb) {
    if (!src) return;
    if (paletteCache.has(src)) { cb(paletteCache.get(src)); return; }
    const img = imgEl || new Image();
    const run = () => {
      try {
        const c = extractColour(img);
        const p = c ? paletteFor(c) : null;
        paletteCache.set(src, p); cb(p);
      } catch (e) { paletteCache.set(src, null); }
    };
    if (img.complete && img.naturalWidth) run();
    else img.addEventListener('load', run, { once: true });
    if (!imgEl) img.src = src;
  }

  function card(ev) {
    const b = el('button', 'card');
    b.type = 'button';
    if (ev.poster) {
      const img = el('img', 'poster');
      img.src = ev.poster; img.alt = ''; img.loading = 'lazy';
      b.append(img);
      withPalette(ev.poster, img, (p) => applyPalette(b, p));
    } else {
      b.append(el('div', 'poster blank', 'No poster'));
    }
    const body = el('div', 'body');
    body.append(el('p', 'when', whenLabel(ev)), el('h3', null, ev.title));
    const where = whereLabel(ev);
    if (where) body.append(el('p', 'muted', where));
    const cat = categoryName(ev.category);
    if (cat) body.append(el('span', 'tag ' + ev.category, cat));
    b.append(body);
    b.addEventListener('click', () => openEvent(ev));
    return b;
  }

  function row(ev) {
    const b = el('button', 'row');
    b.type = 'button';
    const date = el('div', 'date');
    date.append(el('div', 'm', fmtMonth.format(ev._start.date).toUpperCase().replace('.', '')), el('div', 'd', String(ev._start.date.getDate())));
    const info = el('div', 'info');
    info.append(el('div', 't', ev.title));
    const sub = [ev._start.allDay ? null : fmtTime.format(ev._start.date), whereLabel(ev)].filter(Boolean).join(' · ');
    if (sub) info.append(el('div', 's', sub));
    b.append(date, info);
    if (ev.poster) withPalette(ev.poster, null, (p) => applyPalette(date, p));
    const cat = categoryName(ev.category);
    if (cat) b.append(el('span', 'tag ' + ev.category, cat));
    b.addEventListener('click', () => openEvent(ev));
    return b;
  }

  function emptyMsg(text) { return el('div', 'empty', text); }

  function render() {
    const { week, later } = split();
    const q = state.query ? ' matching “' + state.query + '”' : '';


    const wl = $('week-list'); wl.replaceChildren();
    if (week.length) week.forEach((ev) => wl.append(card(ev)));
    else wl.append(emptyMsg('Nothing listed this week' + q + '.'));

    const ul = $('upcoming-list'); ul.replaceChildren();
    if (later.length) later.slice(0, 40).forEach((ev) => ul.append(row(ev)));
    else ul.append(emptyMsg('Nothing further out yet' + q + '.'));
  }

  function openEvent(ev) {
    const d = $('event-dialog');
    const img = $('dlg-poster');
    const info = d.querySelector('.dlg-info');
    info.classList.remove('themed');
    if (ev.poster) {
      img.src = ev.poster; img.alt = 'Poster for ' + ev.title; img.hidden = false;
      withPalette(ev.poster, null, (p) => applyPalette(info, p));
    } else { img.hidden = true; }
    $('dlg-when').textContent = whenLabel(ev);
    $('dlg-title').textContent = ev.title;
    $('dlg-where').textContent = [ev.venue, ev.price].filter(Boolean).join(' · ');
    $('dlg-desc').textContent = ev.description || '';
    $('dlg-org').textContent = ev.organizer ? 'Organized by ' + ev.organizer : '';
    const link = $('dlg-link');
    if (ev.link && /^https?:\/\//.test(ev.link)) { link.href = ev.link; link.hidden = false; } else { link.hidden = true; }
    d.showModal();
  }

  function applySite() {
    const s = state.data.site || {};
    if (s.name) { document.title = s.name; $('site-name').textContent = s.name; $('footer-name').textContent = s.name; }
    if (s.submitEmail) {
      $('submit-link').href = 'mailto:' + s.submitEmail + '?subject=' + encodeURIComponent('Event poster for ' + (s.name || 'the calendar'));
      $('submit').hidden = false;
    }
  }

  $('search-form').addEventListener('submit', (e) => { e.preventDefault(); });
  $('q').addEventListener('input', (e) => { state.query = e.target.value.trim().toLowerCase(); render(); });
  $('dlg-close').addEventListener('click', () => $('event-dialog').close());
  $('event-dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  fetch('data/events.json', { cache: 'no-cache' })
    .then((r) => r.json())
    .then((data) => {
      state.data = data;
      data._events = prepare(data.events || []);
      applySite();
      render();
    })
    .catch(() => {
      $('week-list').replaceChildren(emptyMsg('Events could not be loaded. Please refresh the page.'));
    });
})();
