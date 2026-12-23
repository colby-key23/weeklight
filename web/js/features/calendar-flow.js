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
      setX(daysBetween(start, first) * w);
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
    if (!isTime() || settling || anim) return;
    const start = WeeklightFlow.start;
    if (!start) return;
    const index = Math.round(flowX / dayWidth());
    const first = new Date(start);
    first.setDate(first.getDate() + index);
    const nearEdge = index < 7 || index > WeeklightFlow.days - 7 - WeeklightFlow.viewDays();
    if (WeeklightFlow.first && daysBetween(WeeklightFlow.first, first) === 0 && !nearEdge) return;
    WeeklightFlow.setFirst(first, nearEdge);
  };
  // ---- Where the row of days sits sideways ----
  // The days slide with a CSS transform rather than by scrolling the box sideways. On the iPhone,
  // scrolling the hours up and down could quietly reset a sideways scroll position, which threw
  // the calendar back two weeks at a time; a transform can't be touched by up/down scrolling.
  let flowX = 0;
  const maxX = () => Math.max(0, WeeklightFlow.days * dayWidth() - (scroller.clientWidth - TIME_COL()));
  function setX(v) {
    flowX = Math.max(0, Math.min(v, maxX()));
    grid.style.setProperty('--flow-x', `${-flowX}px`);
    if (scroller.scrollLeft) scroller.scrollLeft = 0;
    onHMove();
  }
  function onHMove() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(onSettled, anim ? 400 : 100);
    // Repaint the date strip only when the first day on screen changes (keeps scrolling smooth).
    const at = Math.round(flowX / dayWidth());
    if (at !== lastStripAt) {
      lastStripAt = at;
      paintStrip();
    }
  }
  // The box itself never scrolls sideways (the browser can try, e.g. when a field gets focus).
  scroller.addEventListener('scroll', () => {
    if (scroller.scrollLeft) scroller.scrollLeft = 0;
  });

  // ---- Our own quick glide (the browser's built-in smooth scroll is slow on the Mac and iPhone) ----
  let anim = 0,
    lastStripAt = -1;
  function glideLeft(target) {
    cancelAnimationFrame(anim);
    target = Math.max(0, Math.min(target, maxX()));
    const from = flowX,
      dist = target - from;
    if (Math.abs(dist) < 1) {
      anim = 0;
      setX(target);
      return;
    }
    // Short hops are quicker; a whole week still lands in about a quarter second.
    const ms = Math.min(300, 140 + Math.abs(dist) / 12),
      t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms),
        ease = 1 - Math.pow(1 - t, 3); // fast start, gentle landing
      setX(from + dist * ease);
      if (t < 1) anim = requestAnimationFrame(step);
      else {
        anim = 0;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(onSettled, 30);
      }
    };
    anim = requestAnimationFrame(step);
  }

  // ---- Swiping sideways turns a page; up and down only ever scrolls the hours ----
  // The browser never scrolls the days by itself (overflow-x is hidden in calendar-flow.css), so a
  // slightly slanted swipe can't drift the days. Each sideways swipe moves exactly one page and
  // always lands with whole days lined up: 1 day in Day view, the days on screen in Week view.
  const pageSize = () => WeeklightFlow.viewDays();
  let paging = false;
  function page(dir) {
    const start = WeeklightFlow.start;
    if (!start || !isTime()) return;
    paging = true;
    glide((glideTo ?? nowDay()) + dir * pageSize());
    setTimeout(() => (paging = false), 450);
  }
  window.WeeklightFlow.page = page;
  // Trackpad and mouse: the days follow your fingers, then glide to the next page when you let go.
  // Each swipe picks its direction once, so a slanted up/down swipe only scrolls the hours.
  // A Mac keeps sending scroll events after the fingers lift (coasting); once those start fading
  // the swipe counts as finished, and a new swipe that starts while it is still coasting is noticed.
  let wheel = null;
  // Positions are kept as day numbers, so they stay right when more days are drawn mid-swipe.
  const dayNum = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  const pxOf = (n) => (n - dayNum(WeeklightFlow.start)) * dayWidth();
  const nowDay = () => dayNum(WeeklightFlow.start) + Math.round(flowX / dayWidth());
  let glideTo = null; // the page a glide is heading for, until it lands
  const glide = (n) => {
    glideTo = n;
    // Heading past the days drawn so far: redraw around where we are first, then glide.
    if (pxOf(n) < 0 || pxOf(n) > maxX()) {
      const here = new Date(WeeklightFlow.start);
      here.setDate(here.getDate() + Math.round(flowX / dayWidth()));
      const offset = flowX - Math.round(flowX / dayWidth()) * dayWidth();
      settling = true;
      WeeklightFlow.setFirst(here, true);
      layout();
      setX(flowX + offset);
      settling = false;
    }
    glideLeft(Math.max(0, pxOf(n)));
    clearTimeout(glide.timer);
    glide.timer = setTimeout(() => (glideTo = null), 500);
  };
  const finishWheel = () => {
    if (!wheel || wheel.done || wheel.axis !== 'x') return;
    wheel.done = true;
    clearTimeout(wheel.timer);
    const span = dayWidth() * pageSize();
    const dir = Math.abs(wheel.acc) > Math.min(50, span * 0.15) ? Math.sign(wheel.acc) : 0;
    settling = false;
    glide(wheel.base + dir * pageSize());
  };
  scroller.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || !isTime()) return; // ctrl + wheel is a trackpad pinch
      const shiftSide = e.shiftKey && !e.deltaX;
      const dx = (shiftSide ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 16 : 1),
        dy = shiftSide ? 0 : e.deltaY;
      const now = performance.now();
      // A pause ends a swipe; a finished swipe keeps soaking up its coasting for a while.
      if (wheel && now - wheel.at > (wheel.done ? 600 : 140)) wheel = null;
      // Still coasting from the last swipe: a clear speed-up means a new swipe has started.
      if (wheel?.done && Math.abs(dx) > Math.max(6, wheel.lastAbs * 1.6)) wheel = null;
      if (!wheel) {
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        wheel = { axis: Math.abs(dx) > Math.abs(dy) ? 'x' : 'y', at: now, acc: 0, peak: 0, fading: 0, lastAbs: 0, done: false };
        wheel.base = glideTo ?? nowDay(); // a swipe during a glide starts from where it's heading
      }
      wheel.at = now;
      if (wheel.axis === 'y') return; // the browser scrolls the hours; days can't move (overflow-x hidden)
      e.preventDefault();
      wheel.lastAbs = Math.abs(dx);
      if (wheel.done) return;
      const span = dayWidth() * pageSize();
      wheel.acc = Math.max(-span, Math.min(span, wheel.acc + dx));
      settling = true;
      glideTo = null;
      cancelAnimationFrame(anim);
      anim = 0;
      setX(pxOf(wheel.base) + wheel.acc); // follow the fingers
      wheel.peak = Math.max(wheel.peak, Math.abs(dx));
      wheel.fading = wheel.peak > 6 && Math.abs(dx) < wheel.peak * 0.45 ? wheel.fading + 1 : 0;
      clearTimeout(wheel.timer);
      if (wheel.fading >= 3) finishWheel(); // fingers lifted; it's coasting now
      else wheel.timer = setTimeout(finishWheel, 120);
    },
    { passive: false },
  );
  // Touch: decide once per swipe whether it is sideways or up/down.
  let swipe = null;
  scroller.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || !isTime()) return (swipe = null);
      swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), left: flowX, axis: null };
      swipe.fromDay = glideTo ?? nowDay(); // a swipe during a glide starts from where it's heading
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
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        // Only a clearly sideways swipe moves the days; anything slanted scrolls the hours.
        swipe.axis = Math.abs(dx) > Math.abs(dy) * 2 ? 'x' : 'y';
      }
      if (swipe.axis !== 'x') return;
      e.preventDefault(); // the hours stay still while the days follow the finger
      cancelAnimationFrame(anim);
      anim = 0;
      settling = true;
      setX(swipe.left - dx);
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
    const w = dayWidth();
    // Far enough or quick enough: next page. Otherwise spring back.
    const dir = Math.abs(dx) > Math.min(80, (w * pageSize()) / 4) || (fast && Math.abs(dx) > 25) ? -Math.sign(dx) : 0;
    glide(s.fromDay + dir * pageSize());
  });
  scroller.addEventListener('touchcancel', () => {
    if (swipe?.axis === 'x') {
      settling = false;
      const w = dayWidth();
      glideLeft(Math.round(swipe.left / w) * w);
    }
    swipe = null;
  });

  // ---- Pinch on a touch screen: 1 to 7 days ----
  let pinch = null;
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  scroller.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 2 || mode !== 'week' || window.weeklightWeekOverview) return; // only the days view pinches
      const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - scroller.getBoundingClientRect().left - TIME_COL();
      pinch = { gap: gap(e.touches), days: WeeklightFlow.viewDays(), focus: (flowX + mid) / dayWidth(), mid };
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
      settling = true;
      const w = Math.max(40, Math.floor((scroller.clientWidth - TIME_COL()) / WeeklightFlow.viewDays()));
      grid.style.setProperty('--day-w', `${w}px`);
      grid.dataset.days = WeeklightFlow.viewDays();
      setX(Math.max(0, pinch.focus * w - pinch.mid)); // keep the day under the fingers in place
      requestAnimationFrame(() => (settling = false));
      paintHead();
    },
    { passive: false },
  );
  scroller.addEventListener('touchend', (e) => {
    if (!pinch || e.touches.length >= 2) return;
    pinch = null;
    const w = dayWidth();
    glideLeft(Math.round(flowX / w) * w);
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
    '<button type="button" class="fh-view" aria-label="Change view" aria-expanded="false"><span class="fh-view-label">Day</span> <span aria-hidden="true">▾</span></button>' +
    '<div class="fh-view-menu" hidden>' +
    [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year'], ['list', 'List']]
      .map(([v, l]) => `<button type="button" data-fh-view="${v}">${l}</button>`)
      .join('') +
    '</div>' +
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
  const viewMenu = head.querySelector('.fh-view-menu');
  const viewButton = head.querySelector('.fh-view');
  // iPhone view names: "Day" is the days view (pinch 1–7 days), "Week" is all seven days.
  const phoneView = () => (mode === 'week' ? (window.weeklightWeekOverview ? 'week' : 'day') : mode === 'day' ? 'day' : mode);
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
    d.setDate(d.getDate() + Math.round(flowX / dayWidth()));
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
    const pv = phoneView();
    head.querySelector('.fh-view-label').textContent = pv[0].toUpperCase() + pv.slice(1);
    viewMenu.querySelectorAll('[data-fh-view]').forEach((b) => b.classList.toggle('active', b.dataset.fhView === pv));
    // Back arrow (iPhone only, like Apple's): out to the month, then the year.
    const back =
      !phone.matches || mode === 'year'
        ? null
        : mode === 'month'
          ? String(anchorDate.getFullYear())
          : first.toLocaleString('en-US', { month: 'long' });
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
  // iPhone: tapping a date (in the week overview or Month) goes back into the days view on that date.
  document.addEventListener(
    'click',
    (e) => {
      if (!phone.matches) return;
      const cell = e.target.closest?.('[data-open-day]');
      if (!cell || !document.getElementById('calendar-view')?.contains(cell)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const [y, m, d] = cell.dataset.openDay.split('-').map(Number);
      anchorDate = new Date(y, m - 1, d);
      window.weeklightWeekOverview = false;
      go('week');
    },
    true,
  );
  head.addEventListener('click', (e) => {
    const step = e.target.closest('[data-fh-step]');
    if (step) {
      if (isTime()) return page(Number(step.dataset.fhStep));
      return stepCalendar(Number(step.dataset.fhStep)), paintHead();
    }
    const m = e.target.closest('[data-fh-mode]');
    if (m) return go(m.dataset.fhMode);
    if (e.target.closest('[data-fh-today]')) return today.click();
    if (e.target.closest('.fh-view')) {
      viewMenu.hidden = !viewMenu.hidden;
      viewButton.setAttribute('aria-expanded', String(!viewMenu.hidden));
      return;
    }
    const pick = e.target.closest('[data-fh-view]');
    if (pick) {
      viewMenu.hidden = true;
      viewButton.setAttribute('aria-expanded', 'false');
      const v = pick.dataset.fhView;
      if (v === 'day' || v === 'week') {
        if (isTime()) anchorDate = liveFirst();
        else if (mode === 'month' || mode === 'year') anchorDate = new Date();
        window.weeklightWeekOverview = v === 'week';
        return go('week', true);
      }
      return go(v);
    }
    if (e.target.closest('.fh-back')) {
      // iPhone, like Apple's: Day or Week → Month → Year.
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
        glideLeft(daysBetween(start, d) * dayWidth());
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
  function go(next, keepOverview) {
    if (next !== 'week' || !keepOverview) window.weeklightWeekOverview = next === 'week' && keepOverview ? window.weeklightWeekOverview : false;
    if (next === 'day' || next === 'week') lastTimeMode = next;
    if (isTime() && next !== mode) anchorDate = liveFirst();
    setMode(next);
    paintHead();
    fitHeight();
  }
  document.addEventListener('click', (e) => {
    if (!viewMenu.hidden && !head.contains(e.target)) viewMenu.hidden = true;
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
      glideLeft(flowX + (dx < 0 ? 7 : -7) * w);
    } else stepCalendar(dx < 0 ? 1 : -1);
  });

  // ---- Today button, bottom corner on every device ----
  const today = document.createElement('button');
  today.type = 'button';
  today.className = 'flow-today';
  today.setAttribute('aria-label', 'Go to today');
  document.body.append(today);
  function updateToday() {
    const now = new Date();
    // Colby: keep it in the corner on every device, in Weeklight's own glass look (not a calendar icon).
    today.innerHTML = '<span class="flow-today-dot"></span>Today';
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
        glideLeft(offset * dayWidth());
        return;
      }
      WeeklightFlow.setFirst(ws, true);
    } else render();
    paintHead();
  });
  document.querySelectorAll('.nav-item[data-view]').forEach((n) => n.addEventListener('click', () => requestAnimationFrame(() => (updateToday(), fitHeight()))));
  setInterval(updateToday, 60 * 1000);

  // ---- Mac keyboard shortcuts, like Apple's Calendar ----
  // ⌘1 Day · ⌘2 Week · ⌘3 Month · ⌘4 Year · ⌘T Today · ⌘← / ⌘→ back or forward
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (document.getElementById('calendar-view')?.classList.contains('hidden')) return;
    if (document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const views = { 1: 'day', 2: 'week', 3: 'month', 4: 'year' };
    if (views[e.key]) {
      e.preventDefault();
      return go(views[e.key]);
    }
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      return today.click();
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (isTime()) page(dir);
      else stepCalendar(dir), paintHead();
    }
  });

  // ---- The calendar fills the window down to the bottom (or the iPhone's tab bar) ----
  function fitHeight() {
    const tabs = document.querySelector('.phone-tabs')?.getBoundingClientRect().height || 0;
    for (const el of [scroller, document.getElementById('month-grid'), document.getElementById('year-grid'), document.getElementById('list-view')]) {
      if (!el || el.classList.contains('hidden')) continue;
      const top = el.getBoundingClientRect().top;
      const h = Math.max(280, innerHeight - top - tabs - (phone.matches ? 0 : 16));
      if (el.style.height === `${h}px`) continue;
      el.style.height = `${h}px`;
      el.style.maxHeight = `${h}px`;
      // Month boxes are sized from this height, so put the month back in the middle.
      if (el.id === 'month-grid' && typeof scrollToAnchorMonth === 'function') scrollToAnchorMonth('auto');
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
