(function () {
  'use strict';

  const STORE_KEY = 'sse-community';
  const ALL = 'all';
  const state = { data: null, community: null, query: '' };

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

  function communityName(id) {
    if (id === ALL) return 'the South Slave';
    const c = state.data.communities.find((x) => x.id === id);
    return c ? c.name : id;
  }

  function categoryName(id) {
    return (state.data.categories && state.data.categories[id]) || '';
  }

  function whereLabel(ev) {
    const parts = [];
    if (ev.venue) parts.push(ev.venue);
    if (state.community === ALL || ev.community !== state.community) parts.push(communityName(ev.community));
    if (ev.price) parts.push(ev.price);
    return parts.join(' · ');
  }

  function matches(ev) {
    if (state.community !== ALL && ev.community !== state.community) return false;
    if (!state.query) return true;
    const hay = [ev.title, ev.venue, ev.organizer, ev.description, communityName(ev.community), categoryName(ev.category)]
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

  function card(ev) {
    const b = el('button', 'card');
    b.type = 'button';
    if (ev.poster) {
      const img = el('img', 'poster');
      img.src = ev.poster; img.alt = ''; img.loading = 'lazy';
      b.append(img);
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
    const cat = categoryName(ev.category);
    if (cat) b.append(el('span', 'tag ' + ev.category, cat));
    b.addEventListener('click', () => openEvent(ev));
    return b;
  }

  function emptyMsg(text) { return el('div', 'empty', text); }

  function render() {
    const { week, later } = split();
    const place = communityName(state.community);
    const q = state.query ? ' matching “' + state.query + '”' : '';

    $('this-week-sub').textContent = state.community === ALL ? 'Across the South Slave' : 'In ' + place;
    $('showing').textContent = 'Showing events in ' + place;

    const wl = $('week-list'); wl.replaceChildren();
    if (week.length) week.forEach((ev) => wl.append(card(ev)));
    else wl.append(emptyMsg('Nothing listed in ' + place + ' this week' + q + '.'));

    const ul = $('upcoming-list'); ul.replaceChildren();
    if (later.length) later.slice(0, 40).forEach((ev) => ul.append(row(ev)));
    else ul.append(emptyMsg('Nothing further out yet' + q + '.'));

    document.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p.dataset.id === state.community)));
  }

  function setCommunity(id) {
    state.community = id;
    try { localStorage.setItem(STORE_KEY, id); } catch (e) { /* storage unavailable */ }
    const url = new URL(location.href);
    url.searchParams.set('c', id);
    history.replaceState(null, '', url);
    render();
  }

  function buildPills() {
    const wrap = $('community-pills');
    const list = [...state.data.communities, { id: ALL, name: 'All South Slave' }];
    list.forEach((c) => {
      const b = el('button', 'pill', c.name);
      b.type = 'button'; b.dataset.id = c.id;
      b.addEventListener('click', () => setCommunity(c.id));
      wrap.append(b);
    });
  }

  function openEvent(ev) {
    const d = $('event-dialog');
    const img = $('dlg-poster');
    if (ev.poster) { img.src = ev.poster; img.alt = 'Poster for ' + ev.title; img.hidden = false; }
    else { img.hidden = true; }
    $('dlg-when').textContent = whenLabel(ev);
    $('dlg-title').textContent = ev.title;
    $('dlg-where').textContent = [ev.venue, communityName(ev.community), ev.price].filter(Boolean).join(' · ');
    $('dlg-desc').textContent = ev.description || '';
    $('dlg-org').textContent = ev.organizer ? 'Organized by ' + ev.organizer : '';
    const link = $('dlg-link');
    if (ev.link && /^https?:\/\//.test(ev.link)) { link.href = ev.link; link.hidden = false; } else { link.hidden = true; }
    d.showModal();
  }

  function initialCommunity() {
    const ids = new Set([ALL, ...state.data.communities.map((c) => c.id)]);
    const fromUrl = new URLSearchParams(location.search).get('c');
    if (fromUrl && ids.has(fromUrl)) return fromUrl;
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved && ids.has(saved)) return saved;
    } catch (e) { /* storage unavailable */ }
    return state.data.site.defaultCommunity || state.data.communities[0].id;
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
      buildPills();
      state.community = initialCommunity();
      render();
    })
    .catch(() => {
      $('week-list').replaceChildren(emptyMsg('Events could not be loaded. Please refresh the page.'));
    });
})();
