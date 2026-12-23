// The calendar, made to move like a phone calendar on every device:
// - Day and Week views are one long row of days. Up and down scrolls the hours; sideways glides
//   from day to day with no stop at the end of a week (app.js draws the days, this file sizes and
//   scrolls them, and asks for more days near the edge).
// - On touch screens, pinch to show 1 to 7 days (the iPhone remembers the count).
// - A header with a back arrow: Day/Week/List → Month → Year. Tap a date or month to go back in.
// - A Today button that stays in the bottom corner.
(() => {
  const card = document.querySelector('.calendar-card');
  const scroller = document.querySelector('.calendar-scroll');
  const grid = document.getElementById('calendar-grid');
  if (!card || !scroller || !grid || !window.WeeklightFlow) return;
  const phone = matchMedia('(max-width: 700px)');
  const TIME_COL = () => (phone.matches ? 45 : 58);
  const DAY_MS = 86400000;
  const isTime = () => mode === 'day' || mode === 'week';
  const dayWidth = () => parseFloat(grid.style.getPropertyValue('--day-w')) || 1;
  const parseKey = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const daysBetween = (a, b) => Math.round((b - a) / DAY_MS);

  // ---- Size the day columns and scroll to the first day on screen ----
  let settling = false;
  function layout() {
    if (!isTime()) return;
    const w = Math.max(40, Math.floor((scroller.clientWidth - TIME_COL()) / WeeklightFlow.viewDays()));
    grid.style.setProperty('--day-w', `${w}px`);
    grid.dataset.days = WeeklightFlow.viewDays();
    const start = WeeklightFlow.start,
      first = WeeklightFlow.first;
    if (start && first) {
      settling = true;
      scroller.scrollLeft = daysBetween(start, first) * w;
      requestAnimationFrame(() => (settling = false));
    }
  }
  window.addEventListener('weeklight-flow-rendered', () => requestAnimationFrame(layout));
  window.addEventListener('resize', () => {
    fitHeight();
    layout();
  });

  // ---- As it scrolls: keep track of the first day on screen; draw more days near the edge ----
  let settleTimer = 0;
  const onSettled = () => {
    if (!isTime() || settling) return;
    const start = WeeklightFlow.start;
    if (!start) return;
    const index = Math.round(scroller.scrollLeft / dayWidth());
    const first = new Date(start);
    first.setDate(first.getDate() + index);
    const nearEdge = index < 7 || index > WeeklightFlow.days - 7 - WeeklightFlow.viewDays();
    if (WeeklightFlow.first && daysBetween(WeeklightFlow.first, first) === 0 && !nearEdge) return;
    WeeklightFlow.setFirst(first, nearEdge);
  };
  scroller.addEventListener('scroll', () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(onSettled, 140);
    paintStrip();
  });

  // ---- Swiping sideways turns a page; up and down only ever scrolls the hours ----
  // The browser never scrolls the days by itself (overflow-x is hidden in calendar-flow.css), so a
  // slightly slanted swipe can't drift the days. Each sideways swipe moves exactly one page and
  // always lands with whole days lined up: 1 day in Day view, the days on screen in Week view.
  const pageSize = () => WeeklightFlow.viewDays();
  let paging = false;
  function page(dir) {
    const start = WeeklightFlow.start;
    if (!start || !isTime()) return;
    const w = dayWidth();
    const index = Math.round(scroller.scrollLeft / w) + dir * pageSize();
    paging = true;
    scroller.scrollTo({ left: Math.max(0, index * w), behavior: 'smooth' });
    setTimeout(() => (paging = false), 450);
  }
  window.WeeklightFlow.page = page;
  // Trackpad and mouse: one sideways swipe = one page, however long it coasts.
  let wheelTotal = 0,
    wheelUsed = false,
    wheelQuiet = 0;
  scroller.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || !isTime()) return; // ctrl + wheel is a trackpad pinch
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      // Mostly up and down: leave it to the browser, which only scrolls the hours.
      if (Math.abs(dx) <= Math.abs(e.deltaY) && !(e.shiftKey && !e.deltaX)) return;
      e.preventDefault();
      clearTimeout(wheelQuiet);
      wheelQuiet = setTimeout(() => {
        wheelTotal = 0;
        wheelUsed = false;
      }, 220);
      if (wheelUsed) return;
      wheelTotal += dx * (e.deltaMode === 1 ? 16 : 1);
      if (Math.abs(wheelTotal) >= 40) {
        wheelUsed = true;
        page(Math.sign(wheelTotal));
      }
    },
    { passive: false },
  );
  // Touch: decide once per swipe whether it is sideways or up/down.
  let swipe = null;
  scroller.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || !isTime()) return (swipe = null);
      swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), left: scroller.scrollLeft, axis: null };
    },
    { passive: true },
  );
  scroller.addEventListener(
    'touchmove',
    (e) => {
      if (!swipe || e.touches.length !== 1) return;
      if (document.querySelector('.schedule-block.is-dragging')) return (swipe = null);
      const dx = e.touches[0].clientX - swipe.x,
        dy = e.touches[0].clientY - swipe.y;
      if (!swipe.axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        swipe.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      }
      if (swipe.axis !== 'x') return;
      e.preventDefault(); // the hours stay still while the days follow the finger
      settling = true;
      scroller.scrollLeft = swipe.left - dx;
    },
    { passive: false },
  );
  scroller.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const s = swipe;
    swipe = null;
    if (s.axis !== 'x') return;
    settling = false;
    const dx = e.changedTouches[0].clientX - s.x,
      fast = Math.abs(dx) / Math.max(1, Date.now() - s.t) > 0.35;
    const w = dayWidth(),
      from = Math.round(s.left / w);
    // Far enough or quick enough: next page. Otherwise spring back.
    const dir = Math.abs(dx) > Math.min(80, (w * pageSize()) / 4) || (fast && Math.abs(dx) > 25) ? -Math.sign(dx) : 0;
    scroller.scrollTo({ left: Math.max(0, (from + dir * pageSize()) * w), behavior: 'smooth' });
  });
  scroller.addEventListener('touchcancel', () => {
    if (swipe?.axis === 'x') {
      settling = false;
      const w = dayWidth();
      scroller.scrollTo({ left: Math.round(swipe.left / w) * w, behavior: 'smooth' });
    }
    swipe = null;
  });

  // ---- Pinch on a touch screen: 1 to 7 days ----
  let pinch = null;
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  scroller.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 2 || !isTime()) return;
      const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - scroller.getBoundingClientRect().left - TIME_COL();
      pinch = { gap: gap(e.touches), days: WeeklightFlow.viewDays(), focus: (scroller.scrollLeft + mid) / dayWidth(), mid };
    },
    { passive: true },
  );
  scroller.addEventListener(
    'touchmove',
    (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault(); // no page zoom
      const next = Math.min(7, Math.max(1, Math.round(pinch.days / (gap(e.touches) / pinch.gap))));
      if (next === WeeklightFlow.viewDays()) return;
      localStorage.setItem('weeklight-phone-week-days-v1', String(next));
      if (mode === 'day' && next > 1) {
        mode = 'week'; // the same days, just more of them; setMode would redraw mid-pinch
        document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x.dataset.mode === mode));
      }
      settling = true;
      const w = Math.max(40, Math.floor((scroller.clientWidth - TIME_COL()) / WeeklightFlow.viewDays()));
      grid.style.setProperty('--day-w', `${w}px`);
      grid.dataset.days = WeeklightFlow.viewDays();
      scroller.scrollLeft = Math.max(0, pinch.focus * w - pinch.mid); // keep the day under the fingers in place
      requestAnimationFrame(() => (settling = false));
      paintHead();
    },
    { passive: false },
  );
  scroller.addEventListener('touchend', (e) => {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    const w = dayWidth();
    scroller.scrollTo({ left: Math.round(scroller.scrollLeft / w) * w, behavior: 'smooth' });
  });
  scroller.addEventListener('gesturestart', (e) => e.preventDefault()); // Safari's own page zoom

  // ---- Header: back arrow, title, views, date strip, ⋯ menu ----
  const head = document.createElement('div');
  head.className = 'flow-head';
  head.innerHTML =
    '<div class="fh-top">' +
    '<button type="button" class="fh-back" hidden><span aria-hidden="true">‹</span> <span class="fh-back-label"></span></button>' +
    '<h2 class="fh-title"></h2>' +
    '<div class="fh-modes" role="group" aria-label="View">' +
    ['day', 'week', 'month', 'year', 'list'].map((m) => `<button type="button" data-fh-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('') +
    '</div>' +
    '<button type="button" class="fh-arrow" data-fh-step="-1" aria-label="Previous">‹</button>' +
    '<button type="button" class="fh-arrow" data-fh-step="1" aria-label="Next">›</button>' +
    '<button type="button" class="fh-list" aria-label="List view" title="List view">☰</button>' +
    '<button type="button" class="fh-more" aria-label="More" aria-expanded="false">⋯</button>' +
    '<div class="fh-menu" hidden>' +
    '<button type="button" data-fh-click="week-template">＋ Add event</button>' +
    '<button type="button" data-fh-click="vacation-add-button">＋ Add vacation</button>' +
    '<button type="button" data-fh-click="zoom-work">Show work hours</button>' +
    '<button type="button" data-fh-click="zoom-out">Show more hours</button>' +
    '<button type="button" data-fh-click="zoom-in">Show fewer hours</button>' +
    '</div></div>' +
    '<div class="fh-strip" role="group" aria-label="Days of this week"></div>';
  card.prepend(head);
  const strip = head.querySelector('.fh-strip');
  const menu = head.querySelector('.fh-menu');
  const more = head.querySelector('.fh-more');
  const backButton = head.querySelector('.fh-back');
  const sundayStart = () => true; // every device, like app.js
  const weekStart = (d) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - (sundayStart() ? x.getDay() : (x.getDay() + 6) % 7));
    return x;
  };
  // The first day on screen, read from the scroll position (it moves before WeeklightFlow settles).
  function liveFirst() {
    if (!isTime() || !WeeklightFlow.start) return new Date(anchorDate);
    const d = WeeklightFlow.start;
    d.setDate(d.getDate() + Math.round(scroller.scrollLeft / dayWidth()));
    return d;
  }
  function paintStrip() {
    if (!phone.matches || mode === 'month' || mode === 'year') {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    const first = liveFirst();
    const last = new Date(first);
    last.setDate(last.getDate() + (isTime() ? WeeklightFlow.viewDays() - 1 : 0));
    const ws = weekStart(first);
    const letters = sundayStart() ? 'SMTWTFS' : 'MTWTFSS';
    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = new Date(ws);
      d.setDate(d.getDate() + i);
      const key = dateKey(d);
      const shown = d >= first && d <= last;
      const prevShown = i > 0 && new Date(d.getTime() - DAY_MS) >= first && new Date(d.getTime() - DAY_MS) <= last;
      const nextShown = i < 6 && new Date(d.getTime() + DAY_MS) >= first && new Date(d.getTime() + DAY_MS) <= last;
      const cls = ['fh-day', key === todayKey() ? 'today' : '', shown ? 'shown' : '', shown && !prevShown ? 'first' : '', shown && !nextShown ? 'last' : '', d.getDay() === 0 || d.getDay() === 6 ? 'weekend' : '']
        .filter(Boolean)
        .join(' ');
      html += `<button type="button" class="${cls}" data-fh-day="${key}" aria-label="${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}"><span class="fh-letter">${letters[i]}</span><span class="fh-num"><span class="fh-n">${d.getDate()}</span></span></button>`;
    }
    strip.innerHTML = html;
    // The title follows the days on screen while scrolling.
    head.querySelector('.fh-title').innerHTML = titleFor(first);
  }
  function titleFor(first) {
    if (mode === 'year') return ''; // each year is labeled in the list
    if (mode === 'month') return `${anchorDate.toLocaleString('en-US', { month: 'long' })} <span>${anchorDate.getFullYear()}</span>`;
    if (phone.matches) return ''; // the back arrow and date strip already name the month
    // Big screens: the dates on screen, e.g. "Dec 21 – 27, 2026".
    const last = new Date(first);
    last.setDate(last.getDate() + (isTime() ? WeeklightFlow.viewDays() - 1 : 0));
    const md = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (mode === 'list' || dateKey(first) === dateKey(last))
      return `${first.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} <span>${first.getFullYear()}</span>`;
    const end = first.getMonth() === last.getMonth() ? last.getDate() : md(last);
    return `${md(first)} – ${end} <span>${last.getFullYear()}</span>`;
  }
  function paintHead() {
    const first = liveFirst();
    head.querySelector('.fh-title').innerHTML = titleFor(first);
    head.querySelectorAll('[data-fh-mode]').forEach((b) => b.classList.toggle('active', b.dataset.fhMode === mode));
    head.querySelector('.fh-list').classList.toggle('active', mode === 'list');
    // Back arrow: out to the month, then the year.
    const back = mode === 'year' ? null : mode === 'month' ? String(anchorDate.getFullYear()) : first.toLocaleString('en-US', { month: 'long' });
    backButton.hidden = !back;
    head.querySelector('.fh-back-label').textContent = back || '';
    head.dataset.mode = mode;
    // On the iPhone the page itself never scrolls on the calendar; only the calendar does.
    if (phone.matches && !document.getElementById('calendar-view')?.classList.contains('hidden') && scrollY) scrollTo(0, 0);
    paintStrip();
    updateToday();
  }
  window.addEventListener('weeklight-flow-rendered', () => requestAnimationFrame(paintHead));
  window.addEventListener('weeklight-flow-moved', paintHead);
  new MutationObserver(paintHead).observe(card, { attributes: true, attributeFilter: ['class'] });
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => requestAnimationFrame(paintHead)));

  let lastTimeMode = mode === 'list' ? 'week' : mode;
  head.addEventListener('click', (e) => {
    const step = e.target.closest('[data-fh-step]');
    if (step) {
      if (isTime()) return page(Number(step.dataset.fhStep));
      return stepCalendar(Number(step.dataset.fhStep)), paintHead();
    }
    const m = e.target.closest('[data-fh-mode]');
    if (m) return go(m.dataset.fhMode);
    if (e.target.closest('.fh-list')) return go(mode === 'list' ? lastTimeMode : 'list');
    if (e.target.closest('.fh-back')) {
      if (isTime() || mode === 'list') {
        anchorDate = new Date(liveFirst().getFullYear(), liveFirst().getMonth(), 1);
        return go('month');
      }
      if (mode === 'month') return go('year');
      return;
    }
    const day = e.target.closest('[data-fh-day]');
    if (day) {
      const d = parseKey(day.dataset.fhDay);
      if (isTime()) {
        const start = WeeklightFlow.start;
        scroller.scrollTo({ left: daysBetween(start, d) * dayWidth(), behavior: 'smooth' });
      } else {
        anchorDate = d;
        render();
      }
      return;
    }
    if (e.target.closest('.fh-more')) {
      menu.hidden = !menu.hidden;
      more.setAttribute('aria-expanded', String(!menu.hidden));
      return;
    }
    const item = e.target.closest('[data-fh-click]');
    if (item) {
      menu.hidden = true;
      more.setAttribute('aria-expanded', 'false');
      document.getElementById(item.dataset.fhClick)?.click();
    }
  });
  function go(next) {
    if (next === 'day' || next === 'week') lastTimeMode = next;
    if (isTime() && next !== mode) anchorDate = liveFirst();
    setMode(next);
    paintHead();
    fitHeight();
  }
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !head.contains(e.target)) {
      menu.hidden = true;
      more.setAttribute('aria-expanded', 'false');
    }
  });
  // Swipe the date strip sideways to move a week.
  let sx = null;
  strip.addEventListener('touchstart', (e) => (sx = e.touches.length === 1 ? e.touches[0].clientX : null), { passive: true });
  strip.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx;
    sx = null;
    if (Math.abs(dx) < 50) return;
    if (isTime()) {
      const w = dayWidth();
      scroller.scrollTo({ left: scroller.scrollLeft + (dx < 0 ? 7 : -7) * w, behavior: 'smooth' });
    } else stepCalendar(dx < 0 ? 1 : -1);
  });

  // ---- Today button, always in the bottom corner ----
  const today = document.createElement('button');
  today.type = 'button';
  today.className = 'flow-today';
  today.setAttribute('aria-label', 'Go to today');
  document.body.append(today);
  function updateToday() {
    const now = new Date();
    today.innerHTML = `<span>${now.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span><b>${now.getDate()}</b>`;
    const onCalendar = !document.getElementById('calendar-view')?.classList.contains('hidden');
    today.hidden = !onCalendar;
  }
  today.addEventListener('click', () => {
    anchorDate = new Date();
    if (isTime()) {
      const start = WeeklightFlow.start;
      const ws = WeeklightFlow.viewDays() === 7 ? weekStart(new Date()) : new Date(new Date().setHours(0, 0, 0, 0));
      const offset = start ? daysBetween(start, ws) : -1;
      if (offset >= 0 && offset <= WeeklightFlow.days - WeeklightFlow.viewDays()) {
        scroller.scrollTo({ left: offset * dayWidth(), behavior: 'smooth' });
        return;
      }
      WeeklightFlow.setFirst(ws, true);
    } else render();
    paintHead();
  });
  document.querySelectorAll('.nav-item[data-view]').forEach((n) => n.addEventListener('click', () => requestAnimationFrame(() => (updateToday(), fitHeight()))));
  setInterval(updateToday, 60 * 1000);

  // ---- The calendar fills the window down to the bottom (or the iPhone's tab bar) ----
  function fitHeight() {
    const tabs = document.querySelector('.phone-tabs')?.getBoundingClientRect().height || 0;
    for (const el of [scroller, document.getElementById('month-grid'), document.getElementById('year-grid'), document.getElementById('list-view')]) {
      if (!el || el.classList.contains('hidden')) continue;
      const top = el.getBoundingClientRect().top;
      const h = Math.max(280, innerHeight - top - tabs - (phone.matches ? 0 : 16));
      el.style.height = `${h}px`;
      el.style.maxHeight = `${h}px`;
    }
  }
  new MutationObserver(() => requestAnimationFrame(fitHeight)).observe(card, { attributes: true, subtree: true, attributeFilter: ['class'] });

  // The iPhone opens on today rather than the start of the week.
  if (WeeklightFlow.viewDays() < 7) {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    WeeklightFlow.setFirst(t, true);
  }
  requestAnimationFrame(() => {
    scrollTo(0, 0);
    fitHeight();
    layout();
    paintHead();
  });
})();
