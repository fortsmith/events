(function () {
  'use strict';

  const state = { data: null, query: '', type: null, venue: null, org: null, openId: null };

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
    if (state.type && ev.category !== state.type) return false;
    if (state.venue && ev.venue !== state.venue) return false;
    if (state.org && ev.organizer !== state.org) return false;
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

  function isUpcoming(ev) {
    return startOfDay((ev._end || ev._start).date) >= startOfDay(new Date());
  }

  // ---------- Filters (one button that morphs into a menu) ----------
  const FILTER_KINDS = [
    { key: 'type', title: 'Event type', of: (e) => e.category, label: (v) => categoryName(v) || v },
    { key: 'venue', title: 'Venue', of: (e) => e.venue, label: (v) => v },
    { key: 'org', title: 'Organizer', of: (e) => e.organizer, label: (v) => v }
  ];

  function filterOptions(kind) {
    const counts = new Map();
    state.data._events.filter(isUpcoming).forEach((e) => {
      const v = kind.of(e); if (v) counts.set(v, (counts.get(v) || 0) + 1);
    });
    let keys = [...counts.keys()];
    if (kind.key === 'type') {
      const order = Object.keys(state.data.categories || {});
      keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    } else {
      keys.sort((a, b) => kind.label(a).localeCompare(kind.label(b)));
    }
    const cur = state[kind.key];
    if (cur && !counts.has(cur)) { keys.unshift(cur); counts.set(cur, 0); }
    return keys.map((v) => ({ value: v, label: kind.label(v), count: counts.get(v) }));
  }

  function activeFilters() {
    return FILTER_KINDS.filter((k) => state[k.key]).map((k) => k.label(state[k.key]));
  }

  function renderFilterButton() {
    const active = activeFilters();
    const label = $('filter-label');
    const wrap = $('filter-wrap');
    if (!active.length) {
      label.textContent = 'Filters';
      wrap.classList.remove('has-filter');
      $('filter-btn').setAttribute('aria-label', 'Filters');
    } else {
      label.textContent = active.length === 1 ? active[0] : active.length + ' filters';
      wrap.classList.add('has-filter');
      $('filter-btn').setAttribute('aria-label', 'Filters: ' + active.join(', '));
    }
    $('filter-clear').hidden = !active.length;
  }

  function buildFilterPanel() {
    const body = $('filter-body'); body.replaceChildren();
    FILTER_KINDS.forEach((kind) => {
      const opts = filterOptions(kind);
      if (!opts.length) return;
      const sec = el('div', 'fsec');
      const id = 'fsec-' + kind.key;
      const h = el('p', 'fsec-h', kind.title); h.id = id;
      const list = el('div', 'fsec-list'); list.setAttribute('role', 'group'); list.setAttribute('aria-labelledby', id);
      const opt = (value, text, count) => {
        const b = el('button', value == null ? 'fopt fopt-any' : 'fopt'); b.type = 'button';
        const on = (state[kind.key] || null) === value;
        b.setAttribute('aria-pressed', String(on));
        b.append(el('span', 'fopt-t', text));
        if (count != null) b.append(el('span', 'fopt-n', String(count)));
        b.addEventListener('click', () => {
          state[kind.key] = value;
          closeFilters(true);
          render();
        });
        return b;
      };
      list.append(opt(null, 'Any'));
      opts.forEach((o) => list.append(opt(o.value, o.label, o.count)));
      sec.append(h, list);
      body.append(sec);
    });
  }

  function openFilters() {
    const wrap = $('filter-wrap');
    if (wrap.classList.contains('open')) return;
    buildFilterPanel();
    // Start the panel at the button's size so it appears to grow out of it.
    const btn = $('filter-pill').getBoundingClientRect();
    const panel = $('filter-panel');
    panel.style.setProperty('--bw', btn.width + 'px');
    panel.style.setProperty('--bh', btn.height + 'px');
    wrap.classList.add('open');
    $('filter-btn').setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      panel.classList.add('grown');
      const first = panel.querySelector('.fopt[aria-pressed="true"]') || panel.querySelector('.fopt');
      if (first) first.focus({ preventScroll: true });
    }));
  }

  function closeFilters(returnFocus) {
    const wrap = $('filter-wrap'), panel = $('filter-panel');
    if (!wrap.classList.contains('open')) return;
    wrap.classList.remove('open');
    panel.classList.remove('grown');
    $('filter-btn').setAttribute('aria-expanded', 'false');
    const done = () => { if (!wrap.classList.contains('open')) panel.hidden = true; };
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) done(); else setTimeout(done, 260);
    if (returnFocus) $('filter-btn').focus({ preventScroll: true });
  }

  $('filter-btn').addEventListener('click', () => {
    if ($('filter-wrap').classList.contains('open')) closeFilters(true); else openFilters();
  });
  $('filter-close').addEventListener('click', () => closeFilters(true));
  $('filter-clear').addEventListener('click', () => {
    state.type = null; state.venue = null; state.org = null;
    closeFilters(false); render();
  });
  document.addEventListener('click', (e) => {
    if ($('filter-wrap').classList.contains('open') && !$('filter-wrap').contains(e.target)) closeFilters(false);
  });
  $('filter-wrap').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('filter-wrap').classList.contains('open')) { e.stopPropagation(); closeFilters(true); }
  });

  function syncUrl() {
    const url = new URL(location.href);
    const set = (k, v) => { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); };
    set('type', state.type); set('venue', state.venue); set('org', state.org);
    if (!document.body.dataset.event) set('event', state.openId);
    history.replaceState(null, '', url);
  }

  function filterBy(kind, value) {
    $('event-dialog').close();
    state[kind] = value;
    render();
    $('this-week').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function render() {
    renderFilterButton(); syncUrl();
    const { week, later } = split();
    const filtered = state.query || state.type || state.venue || state.org;
    const q = filtered ? ' that matches your filters' : '';


    const wl = $('week-list'); wl.replaceChildren();
    if (week.length) week.forEach((ev) => wl.append(card(ev)));
    else wl.append(emptyMsg('Nothing listed this week' + q + '.'));

    const ul = $('upcoming-list'); ul.replaceChildren();
    if (later.length) later.slice(0, 40).forEach((ev) => ul.append(row(ev)));
    else ul.append(emptyMsg('Nothing further out yet' + q + '.'));
  }

  function linkButton(text, onClick) {
    const b = el('button', 'textlink', text); b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function shareUrl(ev) {
    return new URL('e/' + encodeURIComponent(ev.id) + '/', document.baseURI).href;
  }

  async function shareEvent(ev) {
    const url = shareUrl(ev), btn = $('dlg-share');
    const label = btn.querySelector('span');
    if (navigator.share) {
      try { await navigator.share({ title: ev.title, text: ev.title + ' · ' + whenLabel(ev), url: url }); } catch (e) { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      label.textContent = 'Link copied';
    } catch (e) {
      label.textContent = url;
    }
    setTimeout(() => { label.textContent = 'Share'; }, 2500);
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

    const where = $('dlg-where'); where.replaceChildren();
    if (ev.venue) where.append(linkButton(ev.venue, () => filterBy('venue', ev.venue)));
    if (ev.price) where.append(document.createTextNode((ev.venue ? ' · ' : '') + ev.price));
    where.hidden = !where.childNodes.length;

    $('dlg-desc').textContent = ev.description || '';

    const org = $('dlg-org'); org.replaceChildren();
    if (ev.organizer) org.append('Organized by ', linkButton(ev.organizer, () => filterBy('org', ev.organizer)));
    org.hidden = !ev.organizer;

    const link = $('dlg-link');
    if (ev.link && /^https?:\/\//.test(ev.link)) { link.href = ev.link; link.hidden = false; } else { link.hidden = true; }

    const share = $('dlg-share');
    share.onclick = () => shareEvent(ev);
    share.querySelector('span').textContent = 'Share';

    state.openId = ev.id; syncUrl();
    if (!d.open) d.showModal();
  }

  // Must match CONSENT_TEXT in worker/src/index.js (it's the wording saved with each signup).
  const CONSENT_TEXT = 'Receive updates from Are You Going? Message and data rates may apply. Reply STOP to cancel anytime.';

  function setupTexts(url) {
    $('text-consent-text').textContent = CONSENT_TEXT;
    $('texts').hidden = false;
    const form = $('text-form'), status = $('text-status'), btn = $('text-submit');
    const say = (msg, isError) => { status.textContent = msg; status.classList.toggle('error', !!isError); };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const digits = $('text-phone').value.replace(/\D/g, '');
      if (!(digits.length === 10 || (digits.length === 11 && digits[0] === '1'))) { say('Enter a 10-digit number, like 867-555-1234.', true); $('text-phone').focus(); return; }
      if (!$('text-consent').checked) { say('Tick the box to agree to the texts.', true); return; }
      btn.disabled = true; say('Signing you up…');
      try {
        const r = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: $('text-phone').value, consent: true, community: 'fort-smith', website: $('text-website').value })
        });
        const res = await r.json().catch(() => ({}));
        if (!r.ok || !res.ok) throw new Error(res.error || 'Something went wrong. Please try again.');
        form.reset();
        say(res.status === 'already' ? 'You’re already signed up. See you Monday!' : 'You’re in! Watch for a welcome text.');
      } catch (err) {
        say(err.message && !/fetch/i.test(err.message) ? err.message : 'Couldn’t reach the signup. Check your connection and try again.', true);
      } finally { btn.disabled = false; }
    });
  }

  function applySite() {
    const s = state.data.site || {};
    if (s.name && !document.body.dataset.event) document.title = s.name + ' · Fort Smith events';
    if (s.submitEmail) {
      $('submit-link').href = 'mailto:' + s.submitEmail + '?subject=' + encodeURIComponent('Event poster for ' + (s.name || 'the calendar'));
      $('submit').hidden = false;
    }
    if (s.textSignupUrl) setupTexts(s.textSignupUrl);
  }

  $('search-form').addEventListener('submit', (e) => { e.preventDefault(); });
  $('q').addEventListener('input', (e) => { state.query = e.target.value.trim().toLowerCase(); render(); });
  $('dlg-close').addEventListener('click', () => $('event-dialog').close());
  $('event-dialog').addEventListener('close', () => {
    state.openId = null;
    if (document.body.dataset.event) {
      // Leaving a shared event page: go back to the main page address without reloading.
      delete document.body.dataset.event;
      history.replaceState(null, '', new URL('./', document.baseURI).href + location.search);
    }
    syncUrl();
  });
  $('event-dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

  fetch('data/events.json', { cache: 'no-cache' })
    .then((r) => r.json())
    .then((data) => {
      state.data = data;
      data._events = prepare(data.events || []);
      applySite();
      const params = new URLSearchParams(location.search);
      state.type = params.get('type'); state.venue = params.get('venue'); state.org = params.get('org');
      render();
      const want = document.body.dataset.event || params.get('event');
      const ev = want && data._events.find((e) => e.id === want);
      if (ev) openEvent(ev);
    })
    .catch(() => {
      $('week-list').replaceChildren(emptyMsg('Events could not be loaded. Please refresh the page.'));
    });
})();
