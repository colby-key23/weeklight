// iPhone layout (screens 700px wide or less): a tab bar along the bottom instead of the
// side menu, a shorter top bar, and the Calendar opens on one day (Week and Month stay one tap away).
// Inside the Weeklight iPhone/iPad app the page also gets the class "in-ios-app".
(() => {
  const phone = matchMedia('(max-width: 700px)');
  // On the iPhone, weeks run Sunday to Saturday (app.js asks this when it draws the week).
  window.weeklightSundayFirst = () => phone.matches;
  if (phone.matches && typeof render === 'function') {
    render();
    window.dispatchEvent(new Event('resize')); // calendar-swipe.js re-checks the week layout
  }
  const sidebar = document.getElementById('sidebar');
  if (/WeeklightiOS/.test(navigator.userAgent)) document.documentElement.classList.add('in-ios-app');
  if (!sidebar) return;

  // ---- Bottom tab bar: the same tabs as the sidebar, kept in step with it ----
  const bar = document.createElement('nav');
  bar.className = 'phone-tabs';
  bar.setAttribute('aria-label', 'Pages');
  document.body.append(bar);

  const tabs = () =>
    [...sidebar.querySelectorAll('.nav-item[data-view]')].filter((b) => !b.classList.contains('hidden'));
  function build() {
    bar.innerHTML = '';
    for (const item of tabs()) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'phone-tab' + (item.classList.contains('selected') ? ' selected' : '');
      tab.dataset.view = item.dataset.view;
      const icon = item.querySelector('.nav-icon');
      const badge = item.querySelector('.nav-count');
      const name = [...item.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
      tab.innerHTML = `<span class="phone-tab-icon">${icon ? icon.innerHTML : ''}</span><span class="phone-tab-name"></span>`;
      tab.querySelector('.phone-tab-name').textContent = name || item.textContent.trim();
      if (badge && !badge.hidden && Number(badge.textContent)) {
        const dot = document.createElement('span');
        dot.className = 'phone-tab-badge';
        dot.textContent = badge.textContent.trim();
        tab.append(dot);
      }
      tab.addEventListener('click', () => item.click());
      bar.append(tab);
    }
  }
  build();
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      build();
    });
  }).observe(sidebar, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], childList: true, characterData: true });

  // ---- Week view on the phone: pinch to show 1 to 7 days; swipe sideways for the rest ----
  // Pinch fingers apart for fewer, bigger days; together for more. The count is remembered.
  const DAYS_KEY = 'weeklight-phone-week-days-v1';
  const TIME_COL = 45;
  const scroller = document.querySelector('.calendar-scroll');
  const grid = document.getElementById('calendar-grid');
  let days = Math.min(7, Math.max(1, Number(localStorage.getItem(DAYS_KEY)) || 2));
  const weekMode = () => grid && !grid.classList.contains('one-day') && !scroller.classList.contains('hidden');

  function fitDays(keepDay) {
    if (!scroller || !grid) return;
    const on = phone.matches && weekMode();
    grid.classList.toggle('phone-week', on);
    if (!on) {
      grid.style.removeProperty('--phone-day-w');
      return;
    }
    const oldW = parseFloat(grid.style.getPropertyValue('--phone-day-w')) || 0;
    const firstDay = keepDay ?? (oldW ? scroller.scrollLeft / oldW : null);
    const w = Math.floor((scroller.clientWidth - TIME_COL) / days);
    grid.style.setProperty('--phone-day-w', `${w}px`);
    grid.dataset.days = days;
    if (firstDay != null) scroller.scrollLeft = Math.round(firstDay) * w;
  }
  // Opening the week starts at today when today is in it.
  function showToday() {
    if (!phone.matches || !weekMode()) return;
    const cols = [...grid.querySelectorAll('.day-column')];
    const i = cols.findIndex((c) => c.classList.contains('today'));
    fitDays(i >= 0 ? Math.min(i, 7 - days) : 0);
  }
  if (scroller && grid) {
    new MutationObserver(() => fitDays()).observe(grid, { attributes: true, attributeFilter: ['class'] });
    document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => requestAnimationFrame(showToday)));
    window.addEventListener('resize', () => fitDays());
    requestAnimationFrame(showToday);

    let pinch = null;
    const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    scroller.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2 && phone.matches && weekMode()) {
          const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - scroller.getBoundingClientRect().left - TIME_COL;
          const w = parseFloat(grid.style.getPropertyValue('--phone-day-w')) || 1;
          pinch = { gap: gap(e.touches), days, focus: (scroller.scrollLeft + mid) / w, mid };
        }
      },
      { passive: true },
    );
    scroller.addEventListener(
      'touchmove',
      (e) => {
        if (!pinch || e.touches.length !== 2) return;
        e.preventDefault(); // no page zoom
        const next = Math.min(7, Math.max(1, Math.round(pinch.days / (gap(e.touches) / pinch.gap))));
        if (next === days) return;
        days = next;
        localStorage.setItem(DAYS_KEY, String(days));
        fitDays(null);
        // Keep the day under the fingers in place.
        const w = parseFloat(grid.style.getPropertyValue('--phone-day-w'));
        scroller.scrollLeft = Math.max(0, pinch.focus * w - pinch.mid);
      },
      { passive: false },
    );
    scroller.addEventListener('touchend', (e) => {
      if (pinch && e.touches.length < 2) {
        pinch = null;
        const w = parseFloat(grid.style.getPropertyValue('--phone-day-w')) || 1;
        scroller.scrollTo({ left: Math.round(scroller.scrollLeft / w) * w, behavior: 'smooth' });
      }
    });
    // Stops Safari's own page zoom from starting on the calendar.
    scroller.addEventListener('gesturestart', (e) => phone.matches && weekMode() && e.preventDefault());
  }

  // ---- Phone calendar header: month title, a strip of the week's dates, and a small menu ----
  // The big calendar controls (zoom, add event/vacation, Day/Week/Month) move into this header.
  const card = document.querySelector('.calendar-card');
  if (card && grid && scroller) {
    const head = document.createElement('div');
    head.className = 'phone-cal-head';
    head.innerHTML =
      '<div class="pch-top">' +
      '<h2 class="pch-title"></h2>' +
      '<div class="pch-modes" role="group" aria-label="View">' +
      '<button type="button" data-pch-mode="day">Day</button><button type="button" data-pch-mode="week">Week</button><button type="button" data-pch-mode="month">Month</button></div>' +
      '<button type="button" class="pch-more" aria-label="More" aria-expanded="false">⋯</button>' +
      '<div class="pch-menu" hidden>' +
      '<button type="button" data-pch-click="week-template">＋ Add event</button>' +
      '<button type="button" data-pch-click="vacation-add-button">＋ Add vacation</button>' +
      '<button type="button" data-pch-click="zoom-work">Show work hours</button>' +
      '<button type="button" data-pch-click="zoom-out">Show more hours</button>' +
      '<button type="button" data-pch-click="zoom-in">Show fewer hours</button>' +
      '</div></div>' +
      '<div class="pch-strip" role="group" aria-label="Days of this week"></div>';
    card.prepend(head);
    const strip = head.querySelector('.pch-strip');
    const menu = head.querySelector('.pch-menu');
    const more = head.querySelector('.pch-more');
    const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    // The strip shows Sunday to Saturday, the same week as the columns.
    const stripDate = (i) => {
      const d = new Date(anchorDate);
      d.setDate(d.getDate() - d.getDay() + i);
      return d;
    };

    // Which day columns are on screen right now (0 = Monday).
    const visible = () => {
      if (mode === 'day') return [anchorDate.getDay(), anchorDate.getDay()];
      const w = parseFloat(grid.style.getPropertyValue('--phone-day-w')) || 1;
      const first = Math.round(scroller.scrollLeft / w);
      return [first, Math.min(6, first + days - 1)];
    };
    function paint() {
      if (!phone.matches) return;
      const month = mode === 'month' ? anchorDate : stripDate(visible()[0]);
      head.querySelector('.pch-title').innerHTML = `${month.toLocaleString('en-US', { month: 'long' })} <span>${month.getFullYear()}</span>`;
      head.querySelectorAll('[data-pch-mode]').forEach((b) => b.classList.toggle('active', b.dataset.pchMode === mode));
      strip.hidden = mode === 'month';
      if (mode === 'month') return;
      const [a, b] = visible();
      strip.innerHTML = LETTERS.map((letter, i) => {
        const d = stripDate(i);
        const cls = ['pch-day', dateKey(d) === todayKey() ? 'today' : '', i >= a && i <= b ? 'shown' : '', i === a ? 'first' : '', i === b ? 'last' : '', i === 0 || i === 6 ? 'weekend' : '']
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="${cls}" data-pch-day="${i}" aria-label="${d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}"><span class="pch-letter">${letter}</span><span class="pch-num"><span class="pch-n">${d.getDate()}</span></span></button>`;
      }).join('');
    }
    paint();
    new MutationObserver(paint).observe(grid, { childList: true });
    new MutationObserver(paint).observe(document.getElementById('month-grid') || grid, { attributes: true, attributeFilter: ['class'] });
    let paintQueued = false;
    scroller.addEventListener('scroll', () => {
      if (paintQueued) return;
      paintQueued = true;
      requestAnimationFrame(() => {
        paintQueued = false;
        paint();
      });
    });

    head.addEventListener('click', (e) => {
      const step = e.target.closest('[data-pch-step]');
      if (step) {
        stepCalendar(Number(step.dataset.pchStep));
        return;
      }
      const m = e.target.closest('[data-pch-mode]');
      if (m) return document.querySelector(`.calendar-head [data-mode="${m.dataset.pchMode}"]`)?.click();
      const day = e.target.closest('[data-pch-day]');
      if (day) {
        const i = Number(day.dataset.pchDay);
        if (mode === 'day') {
          anchorDate = stripDate(i);
          render();
        } else {
          const w = parseFloat(grid.style.getPropertyValue('--phone-day-w')) || 1;
          scroller.scrollTo({ left: Math.min(i, 7 - days) * w, behavior: 'smooth' });
        }
        return;
      }
      if (e.target.closest('.pch-more')) {
        menu.hidden = !menu.hidden;
        more.setAttribute('aria-expanded', String(!menu.hidden));
        return;
      }
      const item = e.target.closest('[data-pch-click]');
      if (item) {
        menu.hidden = true;
        more.setAttribute('aria-expanded', 'false');
        document.getElementById(item.dataset.pchClick)?.click();
      }
    });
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
      anchorDate = new Date(anchorDate);
      anchorDate.setDate(anchorDate.getDate() + (dx < 0 ? 7 : -7));
      render();
    });

    // The calendar fills the screen down to the tab bar.
    const fitHeight = () => {
      if (!phone.matches) return scroller.style.removeProperty('max-height');
      const top = scroller.getBoundingClientRect().top + scrollY;
      const tabs = bar.getBoundingClientRect().height || 64;
      scroller.style.maxHeight = `${Math.max(280, innerHeight - (top - scrollY) - tabs)}px`;
      scroller.style.height = scroller.style.maxHeight;
    };
    window.addEventListener('resize', fitHeight);
    new MutationObserver(() => requestAnimationFrame(fitHeight)).observe(grid, { attributes: true, attributeFilter: ['class'] });
    requestAnimationFrame(() => {
      scrollTo(0, 0);
      fitHeight();
    });
    document.querySelectorAll('.nav-item[data-view="calendar"]').forEach((n) => n.addEventListener('click', () => requestAnimationFrame(fitHeight)));
  }


  // ---- Touch and hold a block: a bigger card shows all of it (calendar-interactions.js sends the hold) ----
  const peek = document.createElement('div');
  peek.className = 'block-peek';
  peek.hidden = true;
  peek.setAttribute('role', 'status');
  document.body.append(peek);
  const hidePeek = () => (peek.hidden = true);
  document.addEventListener('weeklight-block-hold', (e) => {
    const el = e.target.closest?.('.schedule-block');
    let block;
    try {
      block = (JSON.parse(localStorage.getItem('weeklight-planner-v1') || '{}').blocks || []).find((b) => String(b.id) === String(e.detail.id));
    } catch {}
    if (!el || !block) return;
    const time = el.querySelector('.block-time')?.firstChild?.textContent?.trim() || '';
    const tasks = Array.isArray(block.tasks) ? block.tasks : [];
    peek.innerHTML = '<div class="peek-title"></div><div class="peek-time"></div><div class="peek-notes"></div><ul class="peek-tasks"></ul><div class="peek-hint"></div>';
    peek.querySelector('.peek-title').textContent = block.title || 'Untitled block';
    peek.querySelector('.peek-time').textContent = time;
    const notes = peek.querySelector('.peek-notes');
    notes.textContent = block.notes || '';
    notes.hidden = !block.notes;
    const list = peek.querySelector('.peek-tasks');
    list.hidden = !tasks.length;
    for (const t of tasks) {
      const li = document.createElement('li');
      li.className = t.done ? 'done' : '';
      li.textContent = `${t.done ? '✓' : '○'} ${t.text}`;
      list.append(li);
    }
    const locked = el.classList.contains('meeting-locked') || el.querySelector('.meeting-anchor-badge');
    peek.querySelector('.peek-hint').textContent = locked ? 'Locked meeting · lift to open it' : 'Lift to open it · move your finger to drag it';
    peek.style.setProperty('--peek-color', getComputedStyle(el).borderLeftColor || 'var(--accent)');
    peek.hidden = false;
    // Sit above the finger's block, or below it when there's no room.
    const r = el.getBoundingClientRect();
    const h = peek.offsetHeight;
    const top = r.top - h - 10 > 60 ? r.top - h - 10 : Math.min(innerHeight - h - 80, r.bottom + 10);
    peek.style.top = `${Math.max(10, top)}px`;
  });
  // Lifting the finger without dragging opens the block to read or change it.
  document.addEventListener('weeklight-block-release', (e) => {
    hidePeek();
    if (!e.detail?.dragged && typeof openBlock === 'function') openBlock(e.detail.id);
  });
  document.addEventListener('weeklight-block-drag', hidePeek);

  // ---- Block popup on the phone: X in the top left, tap outside to close, Confirm saves ----
  // Closing after a change asks first, so changes aren't lost by accident.
  const blockDialog = document.getElementById('block-dialog');
  const blockForm = document.getElementById('block-form');
  if (blockDialog && blockForm) {
    let snapshot = '';
    const read = () => JSON.stringify([...new FormData(blockForm).entries()]);
    const dirty = () => phone.matches && blockDialog.open && snapshot && read() !== snapshot;
    const okToClose = () => !dirty() || confirm('Discard your changes to this block?');
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'phone-popup-x';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '✕';
    x.addEventListener('click', () => okToClose() && blockDialog.close('cancel'));
    blockDialog.querySelector('.modal-top')?.prepend(x);
    new MutationObserver(() => {
      if (!blockDialog.open) return (snapshot = '');
      setTimeout(() => {
        snapshot = read();
        const save = document.getElementById('block-save');
        if (phone.matches && save && /changes/i.test(save.textContent)) save.textContent = 'Confirm';
      }, 0);
    }).observe(blockDialog, { attributes: true, attributeFilter: ['open'] });
    // X and Cancel buttons (they close the popup in a capture listener of their own).
    blockDialog.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('button[value="cancel"]') && !okToClose()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
    // A tap on the dimmed space around the popup closes it.
    blockDialog.addEventListener('click', (e) => {
      if (!phone.matches || e.target !== blockDialog) return;
      const r = blockDialog.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside && okToClose()) blockDialog.close('cancel');
    });
    blockDialog.addEventListener('cancel', (e) => {
      if (!okToClose()) e.preventDefault();
    });
  }
})();
