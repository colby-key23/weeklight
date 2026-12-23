const STORE_KEY = 'weeklight-planner-v1';
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Calendar zoom: pixels per hour. The grid always covers midnight to midnight, Monday to Sunday.
const ZOOM_KEY = 'weeklight-calendar-zoom-v1';
const ZOOM_LEVELS = [18, 26, 36, 52, 72];
const WORK_START_HOUR = 8;
let hourPx = (() => {
  const saved = Number(localStorage.getItem(ZOOM_KEY));
  return ZOOM_LEVELS.includes(saved) ? saved : 52;
})();
let scrolledToWork = false;
window.WeeklightGrid = Object.freeze({
  get hourPx() {
    return hourPx;
  },
  dayStart: 0,
});
const COLORS = {
  sage: 'Worship planning',
  blue: 'Meetings & admin',
  plum: 'Focus work',
  amber: 'Personal / buffer',
};
const emptyState = { blocks: [], goals: [], yearlyGoals: [], reminders: [] };
let state = loadState();
let anchorDate = new Date();
let mode = 'week';
// How far the calendar goes: one year back (from this month) and five years forward, to the end of that year.
const RANGE_START = new Date(new Date().getFullYear() - 1, new Date().getMonth(), 1);
const RANGE_END = new Date(new Date().getFullYear() + 5, 11, 31);
function clampAnchor() {
  if (anchorDate < RANGE_START) anchorDate = new Date(RANGE_START);
  if (anchorDate > RANGE_END) anchorDate = new Date(RANGE_END);
}
let editingBlock = null;

function loadState() {
  try {
    let raw = '{}';
    try {
      raw = localStorage.getItem(STORE_KEY) || '{}';
    } catch {}
    const saved = { ...emptyState, ...JSON.parse(raw) };
    if (!saved.yearlyGoals) saved.yearlyGoals = [];
    seedCurrentWeek(saved);
    return saved;
  } catch {
    return { ...emptyState };
  }
}
function seedCurrentWeek(saved) {
  return saved;
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {}
  render();
}
function mondayOf(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayKey() {
  return dateKey(new Date());
}
function dayDate(day) {
  const m = mondayOf(anchorDate);
  m.setDate(m.getDate() + day - 1);
  return m;
}
// ---- The day-and-week calendar is one long row of days that scrolls sideways ----
// It draws FLOW_DAYS days around the first day on screen; js/features/calendar-flow.js sizes the
// columns, scrolls to that day, and asks for a redraw when the edge gets close.
const FLOW_DAYS = 35;
// Weeks start on Sunday on every device (Colby, Dec 2026).
const sundayStart = () => true;
function weekStartOf(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - (sundayStart() ? x.getDay() : (x.getDay() + 6) % 7));
  return x;
}
function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
// How many days fit on screen: 1 in Day view; the iPhone's pinch count or 7 in Week view.
// On the iPhone, the back arrow from the days view opens a whole-week overview (weeklightWeekOverview).
const viewDays = () =>
  mode === 'day' ? 1 : window.weeklightWeekOverview ? 7 : Math.min(7, Math.max(1, Number(window.weeklightPhoneDays?.()) || 7));
let viewFirst = null; // first day on screen
let viewAnchorKey = '';
let flowStart = null; // first day drawn
function syncViewFirst() {
  const key = dateKey(anchorDate) + mode + viewDays();
  if (viewFirst && key === viewAnchorKey) return;
  viewAnchorKey = key;
  // Week view on a big screen starts at the week's first day; otherwise at the day itself.
  viewFirst = mode === 'week' && viewDays() === 7 ? weekStartOf(anchorDate) : new Date(anchorDate);
  viewFirst.setHours(0, 0, 0, 0);
}
window.WeeklightFlow = {
  get first() {
    return viewFirst && new Date(viewFirst);
  },
  get start() {
    return flowStart && new Date(flowStart);
  },
  days: FLOW_DAYS,
  viewDays,
  // Called as the calendar scrolls: remember the first day on screen; redraw when near the edge.
  setFirst(d, redraw) {
    viewFirst = new Date(d);
    viewFirst.setHours(0, 0, 0, 0);
    anchorDate = new Date(viewFirst);
    viewAnchorKey = dateKey(anchorDate) + mode + viewDays();
    if (redraw) render();
    else renderTitles();
    window.dispatchEvent(new Event('weeklight-flow-moved'));
  },
};
// The dates of the visible days (for the title).
function visibleRange() {
  syncViewFirst();
  return [new Date(viewFirst), addDays(viewFirst, viewDays() - 1)];
}
function fmtDate(d, opt = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', opt).format(d);
}
function rangeTitle() {
  const [m, f] = visibleRange();
  if (dateKey(m) === dateKey(f)) return fmtDate(m, { month: 'short', day: 'numeric', year: 'numeric' });
  return m.getMonth() === f.getMonth()
    ? `${fmtDate(m)}–${fmtDate(f, { day: 'numeric' })}, ${f.getFullYear()}`
    : `${fmtDate(m)} – ${fmtDate(f)}, ${f.getFullYear()}`;
}
// Like rangeTitle, but names both years when a week crosses New Year.
function weekCaption() {
  const [m, f] = visibleRange();
  return m.getFullYear() === f.getFullYear()
    ? rangeTitle()
    : `${fmtDate(m)}, ${m.getFullYear()} – ${fmtDate(f)}, ${f.getFullYear()}`;
}
function timeLabel(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}
function dayName(n, short = false) {
  return short ? DAYS[n - 1].slice(0, 3) : DAYS[n - 1];
}
function esc(s = '') {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function mins(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}
function todayString() {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(
    new Date(),
  );
}
function deadlineState(r) {
  const today = new Date(`${todayKey()}T00:00:00`),
    due = new Date(`${r.due}T00:00:00`),
    days = Math.round((due - today) / 86400000),
    lead = Number(r.lead || 0);
  return { days, alert: days <= lead, passed: days < 0 };
}
// Tasks inside a block (Claude's weekly plan puts them there): a small "2/5" tag on the block.
function blockTaskTag(b) {
  const tasks = Array.isArray(b.tasks) ? b.tasks : [];
  if (!tasks.length) return '';
  const done = tasks.filter((t) => t.done).length;
  return `<span class="block-task-count${done === tasks.length ? ' all-done' : ''}" title="${done} of ${tasks.length} tasks done">✓ ${done}/${tasks.length}</span>`;
}
function render() {
  clampAnchor();
  document.getElementById('today-label').textContent = todayString();
  renderTitles();
  renderCalendar();
  renderMonth();
  renderGoals();
  renderYearlyGoals();
  renderReminders();
  renderStats();
  renderAltViews();
}
function renderTitles() {
  document.getElementById('week-title').textContent =
    mode === 'month' ? fmtDate(anchorDate, { month: 'long', year: 'numeric' }) : rangeTitle();
  // The calendar's heading names the range on screen.
  document.getElementById('calendar-caption').textContent =
    mode === 'week'
      ? weekCaption()
      : mode === 'month'
        ? fmtDate(anchorDate, { month: 'long', year: 'numeric' })
        : fmtDate(anchorDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
function renderCalendar() {
  const grid = document.getElementById('calendar-grid');
  grid.classList.remove('one-day');
  grid.classList.add('flow');
  syncViewFirst();
  // Draw two weeks before the first day on screen and the rest after it.
  flowStart = addDays(weekStartOf(viewFirst), -14);
  const dates = Array.from({ length: FLOW_DAYS }, (_, i) => addDays(flowStart, i));
  grid.dataset.flowStart = dateKey(flowStart);
  const dateHead = `<div class="grid-head-empty"><span class="allday-label">all-day</span></div>${dates
    .map((d) => {
      const n = d.getDay() || 7,
        key = dateKey(d),
        isToday = key === todayKey();
      return `<div class="grid-day ${isToday ? 'today' : ''} ${n > 5 ? 'weekend' : ''} ${d.getDate() === 1 ? 'month-start' : ''}" data-date="${key}" data-open-day="${key}" role="button" tabindex="0" title="Open ${esc(fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }))}"><span class="day-name">${dayName(n)}</span><div class="day-date ${isToday ? 'today-date' : ''}" data-n="${d.getDate()}">${fmtDate(d, { month: 'short', day: 'numeric' })}</div><div class="allday-items">${holidayTags(d)}${dueTags(key)}</div></div>`;
    })
    .join('')}`;
  const labels = [];
  for (let h = 0; h <= 23; h++)
    labels.push(`<div class="time-label">${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}</div>`);
  const columns = dates
    .map((d, position) => {
      const n = d.getDay() || 7,
        date = dateKey(d);
      const blocks = state.blocks
        .filter((b) => (b.date ? b.date === date : Number(b.day) === n))
        .sort((a, b) => a.start.localeCompare(b.start));
      const events = blocks
        .map((b) => {
          const start = mins(b.start),
            duration = Math.max(15, mins(b.end) - mins(b.start));
          const top = Math.max(1, (start / 60) * hourPx + 2);
          const height = Math.max(14, (duration / 60) * hourPx - 4);
          return `<button class="schedule-block ${esc(b.category)}" style="top:${top}px;height:${height}px" data-edit-block="${esc(b.id)}" aria-label="Edit ${esc(b.title)}"><span class="block-title">${esc(b.title)}</span><span class="block-time">${timeLabel(b.start)} – ${timeLabel(b.end)}${blockTaskTag(b)}</span><span class="block-resize block-resize-top" data-resize="start" aria-hidden="true"></span><span class="block-resize block-resize-bottom" data-resize="end" aria-hidden="true"></span></button>`;
        })
        .join('');
      return `<div class="day-column ${date === todayKey() ? 'today' : ''} ${n > 5 ? 'weekend' : ''}" data-day="${position + 1}" data-date="${date}">${events}${blocks.length ? '' : `<span class="empty-day">${matchMedia('(hover: none)').matches ? 'Tap' : 'Click'} a time to add a block</span>`}</div>`;
    })
    .join('');
  grid.style.setProperty('--hour-px', `${hourPx}px`);
  grid.style.setProperty('--flow-days', FLOW_DAYS);
  grid.innerHTML = `${dateHead}<div class="time-column">${labels.join('')}</div>${columns}`;
  window.dispatchEvent(new Event('weeklight-flow-rendered'));
  const scroller = grid.closest('.calendar-scroll');
  if (scroller && !scrolledToWork) {
    scrolledToWork = true;
    scroller.scrollTop = WORK_START_HOUR * hourPx - 6;
  }
  const zoomLabel = document.getElementById('zoom-level');
  if (zoomLabel) zoomLabel.textContent = hourPx >= 52 ? 'Work hours' : hourPx <= 18 ? 'Whole day' : 'Zoomed out';
  grid
    .querySelectorAll('[data-edit-block]')
    .forEach((el) => el.addEventListener('click', () => openBlock(el.dataset.editBlock)));
}
// ---- Holidays ----
function holidayTags(d, max = 3) {
  const list = window.WeeklightHolidays?.on(d) || [];
  if (!list.length) return '';
  return `<div class="holiday-tags">${list
    .slice(0, max)
    .map((h) => `<span class="holiday-tag ${h.type}" title="${esc(h.name)}">${h.type === 'church' ? '✝' : '★'} ${esc(h.name)}</span>`)
    .join('')}</div>`;
}
// Tasks due on a day, shown in the all-day row.
function dueTags(key) {
  let tasks = [];
  try {
    tasks = JSON.parse(localStorage.getItem('weeklight-weekly-tasks-v1') || '{}').tasks || [];
  } catch {}
  return tasks
    .filter((t) => t && !t.done && t.frequency === 'once' && t.due === key)
    .slice(0, 3)
    .map((t) => `<span class="holiday-tag due-tag" title="Due: ${esc(t.title)}">⚑ ${esc(t.title)}</span>`)
    .join('');
}
// ---- Month view ----
function readMultiDayEvents() {
  try {
    const list = JSON.parse(localStorage.getItem('weeklight-multi-day-events-v1') || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function openDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  anchorDate = new Date(y, m - 1, d);
  setMode('day');
}
function setMode(next) {
  mode = next;
  document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x.dataset.mode === mode));
  const label = { day: 'day', week: 'week', month: 'month', year: 'year', list: 'week' }[mode];
  document.getElementById('prev-week').setAttribute('aria-label', `Previous ${label}`);
  document.getElementById('next-week').setAttribute('aria-label', `Next ${label}`);
  render();
  if (mode === 'day' || mode === 'week') window.dispatchEvent(new Event('resize'));
}
function fillMonthJump() {
  const select = document.getElementById('month-jump');
  if (!select || select.options.length) return;
  let html = '';
  for (let y = RANGE_START.getFullYear(); y <= RANGE_END.getFullYear(); y++) {
    html += `<optgroup label="${y}">`;
    for (let m = y === RANGE_START.getFullYear() ? RANGE_START.getMonth() : 0; m < 12; m++)
      html += `<option value="${y}-${m}">${fmtDate(new Date(y, m, 1), { month: 'long' })} ${y}</option>`;
    html += '</optgroup>';
  }
  select.innerHTML = html;
}
function renderMonth() {
  const isMonth = mode === 'month';
  const target = document.getElementById('month-grid');
  const card = target?.closest('.calendar-card');
  card?.classList.toggle('month-mode', isMonth);
  const wasHidden = target?.classList.contains('hidden');
  target?.classList.toggle('hidden', !isMonth);
  const isTime = mode === 'day' || mode === 'week';
  document.querySelector('.calendar-scroll')?.classList.toggle('hidden', !isTime);
  document.querySelector('.zoom-controls')?.classList.toggle('hidden', !isTime);
  renderYear();
  renderList();
  const help = document.getElementById('calendar-help');
  if (help)
    help.textContent = isMonth
      ? 'Month · swipe up or down to move between months · click a day to open it'
      : mode === 'week'
        ? 'Week · swipe up or down to change weeks · click a date to open that day'
        : 'Day · swipe left or right to change days · scroll or zoom to see every hour';
  renderNavState();
  if (!isMonth || !target) return;

  // Every month in range, stacked top to bottom. Swiping scrolls smoothly and
  // settles with one month in the middle.
  const events = readMultiDayEvents();
  const months = [];
  for (let m = new Date(RANGE_START.getFullYear(), RANGE_START.getMonth(), 1); m <= RANGE_END; m.setMonth(m.getMonth() + 1))
    months.push(monthBlock(m.getFullYear(), m.getMonth(), events));
  const heads = sundayStart() ? [DAYS[6], ...DAYS.slice(0, 6)] : DAYS;
  const html = `<div class="month-head ${sundayStart() ? 'sunday-first' : ''}">${heads.map((n) => `<span class="${/^S/.test(n) ? 'weekend' : ''}">${n.slice(0, 3)}</span>`).join('')}</div><div class="month-scroll" tabindex="-1">${months.join('')}</div>`;
  if (target.dataset.built !== html) {
    target.innerHTML = html;
    target.dataset.built = html;
    target.querySelector('.month-scroll').addEventListener('scroll', onMonthScroll, { passive: true });
    monthScrollSettled = null;
  }
  scrollToAnchorMonth(wasHidden || monthScrollSettled === null ? 'auto' : 'smooth');
}
// ---- Year view: every month of the year as a small calendar; tap a month to open it ----
function renderYear() {
  let box = document.getElementById('year-grid');
  const card = document.querySelector('.calendar-card');
  if (!box && card) {
    box = document.createElement('div');
    box.id = 'year-grid';
    box.className = 'year-grid hidden';
    card.append(box);
  }
  if (!box) return;
  box.classList.toggle('hidden', mode !== 'year');
  if (mode !== 'year') return;
  const today = todayKey();
  const letters = sundayStart() ? ['S', 'M', 'T', 'W', 'T', 'F', 'S'] : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  let html = '';
  for (let y = RANGE_START.getFullYear(); y <= RANGE_END.getFullYear(); y++) {
    let months = '';
    for (let m = 0; m < 12; m++) {
      const first = new Date(y, m, 1),
        lead = sundayStart() ? first.getDay() : (first.getDay() + 6) % 7,
        count = new Date(y, m + 1, 0).getDate();
      let cells = '<span></span>'.repeat(lead);
      for (let d = 1; d <= count; d++) {
        const key = dateKey(new Date(y, m, d));
        cells += `<span class="${key === today ? 'today' : ''}">${d}</span>`;
      }
      months += `<button type="button" class="year-month ${y === new Date().getFullYear() && m === new Date().getMonth() ? 'this-month' : ''}" data-open-month="${y}-${m}"><span class="year-month-name">${fmtDate(first, { month: 'short' })}</span><span class="year-month-days">${letters.map((l) => `<i>${l}</i>`).join('')}${cells}</span></button>`;
    }
    html += `<section class="year-block" data-year="${y}"><h3 class="year-label">${y}</h3><div class="year-months">${months}</div></section>`;
  }
  if (box.dataset.built !== html) {
    box.innerHTML = html;
    box.dataset.built = html;
  }
  // Wait for the box to get its height (calendar-flow.js sizes it) before scrolling to the year.
  const yearEl = box.querySelector(`[data-year="${anchorDate.getFullYear()}"]`);
  if (yearEl) setTimeout(() => (box.scrollTop = yearEl.offsetTop - box.offsetTop), 60);
}
// ---- List view: each day's blocks as a simple list, starting with the week on screen ----
let listWeeks = 4;
function renderList() {
  let box = document.getElementById('list-view');
  const card = document.querySelector('.calendar-card');
  if (!box && card) {
    box = document.createElement('div');
    box.id = 'list-view';
    box.className = 'list-view hidden';
    card.append(box);
    box.addEventListener('scroll', () => {
      if (box.scrollTop + box.clientHeight > box.scrollHeight - 300 && listWeeks < 26) {
        listWeeks += 2;
        renderList();
      }
    });
  }
  if (!box) return;
  box.classList.toggle('hidden', mode !== 'list');
  if (mode !== 'list') return;
  const start = weekStartOf(anchorDate);
  const events = readMultiDayEvents();
  let html = '';
  for (let i = 0; i < listWeeks * 7; i++) {
    const d = addDays(start, i),
      key = dateKey(d),
      n = d.getDay() || 7;
    const blocks = state.blocks
      .filter((b) => (b.date ? b.date === key : Number(b.day) === n && (!b.seriesStartDate || b.seriesStartDate <= key)))
      .sort((a, b) => a.start.localeCompare(b.start));
    const allDay = [
      ...(window.WeeklightHolidays?.on(d) || []).map((h) => `<span class="holiday-tag ${h.type}">${h.type === 'church' ? '✝' : '★'} ${esc(h.name)}</span>`),
      ...events.filter((ev) => ev && ev.start <= key && ev.end >= key).map((ev) => `<span class="holiday-tag list-event ${ev.type === 'vacation' ? 'vacation' : ''}">${esc(ev.title)}</span>`),
    ].join('') + dueTags(key);
    const rows = blocks
      .map(
        (b) =>
          `<button type="button" class="list-block ${esc(b.category)}" data-list-block="${esc(b.id)}"><span class="list-time">${timeLabel(b.start)}<br><small>${timeLabel(b.end)}</small></span><span class="list-title">${esc(b.title)}${b.notes ? `<small>${esc(b.notes)}</small>` : ''}</span>${blockTaskTag(b)}</button>`,
      )
      .join('');
    html += `<section class="list-day ${key === todayKey() ? 'today' : ''}" data-list-day="${key}"><h3>${fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}${key === todayKey() ? ' <span class="list-today">Today</span>' : ''}</h3>${allDay ? `<div class="list-allday">${allDay}</div>` : ''}${rows || '<p class="list-empty">Nothing planned</p>'}</section>`;
  }
  const keepTop = box.dataset.start === dateKey(start) ? box.scrollTop : null;
  box.innerHTML = html;
  box.dataset.start = dateKey(start);
  if (keepTop != null) box.scrollTop = keepTop;
  else {
    const dayEl = box.querySelector(`[data-list-day="${dateKey(anchorDate)}"]`);
    if (dayEl) setTimeout(() => (box.scrollTop = dayEl.offsetTop - box.offsetTop), 60);
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-list-block]');
  if (b) return openBlock(b.dataset.listBlock);
  const m = e.target.closest?.('[data-open-month]');
  if (m) {
    const [y, mo] = m.dataset.openMonth.split('-').map(Number);
    anchorDate = new Date(y, mo, 1);
    setMode('month');
  }
});
function monthBlock(year, month, events) {
  const first = weekStartOf(new Date(year, month, 1));
  const last = new Date(year, month + 1, 0);
  const cells = [];
  const weekBegins = sundayStart() ? 0 : 1;
  for (let d = new Date(first); d <= last || d.getDay() !== weekBegins; d.setDate(d.getDate() + 1)) {
    const weekday = d.getDay() || 7;
    if (d.getMonth() !== month) {
      cells.push(`<div class="month-day blank ${weekday > 5 ? 'weekend' : ''}" aria-hidden="true"></div>`);
      continue;
    }
    const key = dateKey(d),
      isToday = key === todayKey();
    const holidays = (window.WeeklightHolidays?.on(d) || [])
      .map((h) => `<span class="month-item holiday-tag ${h.type}" title="${esc(h.name)}">${h.type === 'church' ? '✝' : '★'} ${esc(h.name)}</span>`)
      .join('');
    const dayEvents = events
      .filter((ev) => ev && ev.start <= key && ev.end >= key)
      .map((ev) => `<span class="month-item month-event ${ev.type === 'vacation' ? 'vacation' : ''}" title="${esc(ev.title)}">${esc(ev.title)}</span>`)
      .join('');
    const blocks = state.blocks.filter((b) =>
      b.date ? b.date === key : Number(b.day) === weekday && (!b.seriesStartDate || b.seriesStartDate <= key),
    ).length;
    cells.push(
      `<div class="month-day ${isToday ? 'today' : ''} ${weekday > 5 ? 'weekend' : ''}" data-open-day="${key}" role="button" tabindex="0" aria-label="Open ${esc(fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}"><span class="month-date">${d.getDate()}</span><div class="month-items">${holidays}${dayEvents}${blocks ? `<span class="month-blocks">${blocks} ${blocks === 1 ? 'block' : 'blocks'}</span>` : ''}</div></div>`,
    );
  }
  const label = fmtDate(new Date(year, month, 1), { month: 'long', year: 'numeric' });
  return `<section class="month-block" data-month="${year}-${month}" aria-label="${esc(label)}"><h3 class="month-label">${esc(label)}</h3><div class="month-body" style="--weeks:${cells.length / 7}">${cells.join('')}</div></section>`;
}
// The month the calendar has settled on, as "year-month" (null before the first scroll).
let monthScrollSettled = null;
let monthScrollTimer = 0;
// While the app itself is gliding to a month (arrows, dropdown, Today), the months it passes don't count.
let monthScrollByAppAt = 0;
function anchorMonthKey() {
  return `${anchorDate.getFullYear()}-${anchorDate.getMonth()}`;
}
function scrollToAnchorMonth(behavior) {
  const scroller = document.querySelector('#month-grid .month-scroll');
  const block = scroller?.querySelector(`.month-block[data-month="${anchorMonthKey()}"]`);
  if (!block) return;
  if (monthScrollSettled === anchorMonthKey() && behavior !== 'auto') return;
  monthScrollSettled = anchorMonthKey();
  monthScrollByAppAt = behavior === 'smooth' ? Date.now() : 0;
  const top = block.offsetTop - (scroller.clientHeight - block.offsetHeight) / 2;
  scroller.scrollTo({ top, behavior });
}
function onMonthScroll(e) {
  const scroller = e.target;
  clearTimeout(monthScrollTimer);
  monthScrollTimer = setTimeout(function settle() {
    const middle = scroller.scrollTop + scroller.clientHeight / 2;
    let best = null,
      bestGap = Infinity;
    for (const block of scroller.querySelectorAll('.month-block')) {
      const gap = Math.abs(block.offsetTop + block.offsetHeight / 2 - middle);
      if (gap < bestGap) [best, bestGap] = [block, gap];
    }
    if (!best || best.dataset.month === anchorMonthKey()) return;
    if (Date.now() - monthScrollByAppAt < 1500) {
      monthScrollTimer = setTimeout(settle, 200);
      return;
    }
    const [y, m] = best.dataset.month.split('-').map(Number);
    anchorDate = new Date(y, m, 1);
    monthScrollSettled = anchorMonthKey();
    renderTitles();
    renderNavState();
    window.dispatchEvent(new Event('weeklight-flow-moved')); // the calendar header follows
  }, 90);
}
// Caption, month dropdown and arrow buttons for the date on screen.
function renderNavState() {
  const isMonth = mode === 'month';
  const jump = document.getElementById('month-jump');
  if (jump) {
    jump.classList.toggle('hidden', !isMonth);
    fillMonthJump();
    jump.value = anchorMonthKey();
  }
  const prev = document.getElementById('prev-week'),
    next = document.getElementById('next-week');
  const step = (dir) => {
    const d = new Date(anchorDate);
    if (mode === 'month') d.setMonth(d.getMonth() + dir, 1);
    else d.setDate(d.getDate() + dir * (mode === 'day' ? 1 : 7));
    return d;
  };
  const atStart = mode === 'month' ? anchorDate.getFullYear() === RANGE_START.getFullYear() && anchorDate.getMonth() === RANGE_START.getMonth() : mondayOf(step(-1)) < mondayOf(RANGE_START) || (mode === 'day' && step(-1) < RANGE_START);
  const atEnd = mode === 'month' ? anchorDate.getFullYear() === RANGE_END.getFullYear() && anchorDate.getMonth() === 11 : step(1) > RANGE_END && mondayOf(step(1)) > RANGE_END;
  if (prev) prev.disabled = atStart;
  if (next) next.disabled = atEnd;
}
function listEmpty(title, detail) {
  return `<div class="empty-state"><div><b>${title}</b>${detail}</div></div>`;
}
function renderGoals() {
  const target = document.getElementById('goal-list');
  if (!state.goals.length) {
    target.innerHTML = listEmpty(
      'Choose a few outcomes for this week.',
      'Add goals here, then make room for them on your calendar.',
    );
    return;
  }
  target.innerHTML =
    state.goals
      .slice(0, 4)
      .map(
        (g) =>
          `<div class="goal-item"><input class="goal-check" type="checkbox" data-goal-check="${esc(g.id)}" ${g.done ? 'checked' : ''} aria-label="Mark ${esc(g.title)} complete"><div class="goal-text ${g.done ? 'done' : ''}">${esc(g.title)}<span class="item-meta">${g.day ? `Target: ${dayName(Number(g.day))}` : 'Weekly goal'}${g.notes ? ` · ${esc(g.notes)}` : ''}</span></div><button class="delete-item" data-delete-goal="${esc(g.id)}" aria-label="Delete goal">×</button></div>`,
      )
      .join('') +
    (state.goals.length > 4
      ? `<button class="text-button" data-open-view="goals">View all ${state.goals.length} goals</button>`
      : '');
  target.querySelectorAll('[data-goal-check]').forEach((el) =>
    el.addEventListener('change', () => {
      const g = state.goals.find((x) => x.id === el.dataset.goalCheck);
      if (g) g.done = el.checked;
      saveState();
    }),
  );
  target
    .querySelectorAll('[data-delete-goal]')
    .forEach((el) => el.addEventListener('click', () => remove('goals', el.dataset.deleteGoal)));
}
function renderYearlyGoals() {
  const target = document.getElementById('yearly-goal-list');
  if (!target) return;
  const row = (g) =>
    `<div class="goal-item"><input class="goal-check" type="checkbox" data-yearly-check="${esc(g.id)}" ${g.done ? 'checked' : ''} aria-label="Mark ${esc(g.title)} complete"><div class="goal-text ${g.done ? 'done' : ''}">${esc(g.title)}<span class="item-meta">${g.quarter ? `${esc(g.quarter)} target` : 'Yearly goal'}${g.notes ? ` · ${esc(g.notes)}` : ''}</span></div><button class="delete-item" data-delete-yearly="${esc(g.id)}" aria-label="Delete yearly goal">×</button></div>`;
  target.innerHTML = state.yearlyGoals.length
    ? state.yearlyGoals.slice(0, 4).map(row).join('')
    : listEmpty('Set a direction for the year.', 'Add the bigger outcomes you want to work toward.');
  const all = document.getElementById('all-yearly-goals');
  if (all)
    all.innerHTML = state.yearlyGoals.length
      ? state.yearlyGoals.map(row).join('')
      : listEmpty('No yearly goals yet.', 'Add the outcomes you want to work toward this year.');
  // Yearly Goals: a row of small boxes at the top of Tasks and above the calendar.
  // Click a box to add a dated task to that goal; the box shows how much of its work is done.
  const box = (g) => {
    const p = goalProgress(g.id);
    const meta = [g.quarter ? esc(g.quarter) : '', p ? `${p.pct}% of tasks done` : 'Click to add tasks'].filter(Boolean).join(' · ');
    return `<div class="yearly-box ${g.done ? 'done' : ''}" data-yearly-open="${esc(g.id)}" role="button" tabindex="0" title="Add a task to this goal"><input class="goal-check" type="checkbox" data-yearly-check="${esc(g.id)}" ${g.done ? 'checked' : ''} aria-label="Mark ${esc(g.title)} complete"><div class="yearly-box-text"><span class="yearly-box-title">${esc(g.title)}</span><span class="yearly-box-meta">${meta}</span>${p ? `<span class="yearly-box-bar" aria-hidden="true"><i style="width:${p.pct}%"></i></span>` : ''}</div><button class="delete-item" data-delete-yearly="${esc(g.id)}" aria-label="Delete yearly goal">×</button></div>`;
  };
  document.querySelectorAll('[data-yearly-strip]').forEach((strip) => {
    strip.innerHTML = `<div class="yearly-strip-head"><h2>Yearly Goals</h2></div><div class="yearly-strip-row">${state.yearlyGoals.map(box).join('')}<button class="yearly-box yearly-add" type="button" data-yearly-add>＋ Add goal</button></div>`;
  });
  document.querySelectorAll('[data-yearly-check]').forEach((el) =>
    el.addEventListener('change', () => {
      const g = state.yearlyGoals.find((x) => x.id === el.dataset.yearlyCheck);
      if (g) {
        g.done = el.checked;
        g.autoDone = false;
        if (g.done) window.WeeklightConfetti?.(el);
      }
      saveState();
    }),
  );
  document
    .querySelectorAll('[data-delete-yearly]')
    .forEach((el) => el.addEventListener('click', () => remove('yearlyGoals', el.dataset.deleteYearly)));
}
// ---- Tasks attached to yearly goals ----
function goalTasks(goalId) {
  try {
    const list = JSON.parse(localStorage.getItem('weeklight-weekly-tasks-v1') || '{}').tasks || [];
    return list.filter((t) => t && t.frequency === 'once' && String(t.goalId || '') === String(goalId));
  } catch {
    return [];
  }
}
function goalProgress(goalId) {
  const tasks = goalTasks(goalId);
  if (!tasks.length) return null;
  const done = tasks.filter((t) => t.done).length;
  return { done, total: tasks.length, pct: Math.round((done / tasks.length) * 100) };
}
// A goal checks itself off when every task in it is done (with confetti), and
// un-checks if a task is reopened or added later.
function syncGoalsWithTasks(celebrate) {
  state = loadState();
  let changed = false;
  for (const g of state.yearlyGoals) {
    const p = goalProgress(g.id);
    if (!p) continue;
    if (p.done === p.total && !g.done) {
      g.done = true;
      g.autoDone = true;
      changed = true;
      if (celebrate) {
        toast(`Yearly goal complete: ${g.title}`);
        setTimeout(() => window.WeeklightConfetti?.(document.querySelector(`.yearly-box[data-yearly-open="${CSS.escape(String(g.id))}"]:not(.hidden)`)), 60);
      }
    } else if (p.done < p.total && g.done && g.autoDone) {
      g.done = false;
      g.autoDone = false;
      changed = true;
    }
  }
  changed ? saveState() : renderYearlyGoals();
}
window.addEventListener('weeklight-taskstate-updated', () => syncGoalsWithTasks(true));
window.addEventListener('storage', (e) => e.key === 'weeklight-weekly-tasks-v1' && syncGoalsWithTasks(false));
// Click a goal box (not its check or ×) to add a task to it.
function openGoalTask(el) {
  const g = state.yearlyGoals.find((x) => String(x.id) === el.dataset.yearlyOpen);
  if (g) window.dispatchEvent(new CustomEvent('weeklight-add-goal-task', { detail: { goalId: g.id, title: g.title } }));
}
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('[data-yearly-open]');
  if (!el || e.target.closest('input, button')) return;
  openGoalTask(el);
});
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('[data-yearly-open]');
  if (el && e.target === el && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openGoalTask(el);
  }
});
function renderReminders() {
  const target = document.getElementById('reminder-list');
  document.getElementById('reminder-count').textContent = state.reminders.length;
  if (!state.reminders.length) {
    target.innerHTML = listEmpty('Nothing to send soon.', 'Add a send-by date to get an advance nudge.');
    return;
  }
  const sorted = [...state.reminders].sort((a, b) => a.due.localeCompare(b.due));
  target.innerHTML =
    sorted
      .slice(0, 4)
      .map((r) => {
        const d = deadlineState(r),
          due = new Date(`${r.due}T00:00:00`);
        let label = d.passed
          ? `${Math.abs(d.days)}d overdue`
          : d.days === 0
            ? 'Due today'
            : d.days === 1
              ? 'Due tomorrow'
              : `Due ${fmtDate(due)}`;
        return `<div class="reminder-item"><div class="reminder-text">${esc(r.title)}<span class="item-meta">${r.notes ? esc(r.notes) : `Nudge ${r.lead} days ahead`}</span></div><span class="deadline-pill ${d.alert ? 'soon' : ''}">${label}</span><button class="delete-item" data-delete-reminder="${esc(r.id)}" aria-label="Delete reminder">×</button></div>`;
      })
      .join('') +
    (state.reminders.length > 4
      ? `<button class="text-button" data-open-view="reminders">View all ${state.reminders.length} reminders</button>`
      : '');
  target
    .querySelectorAll('[data-delete-reminder]')
    .forEach((el) => el.addEventListener('click', () => remove('reminders', el.dataset.deleteReminder)));
}
function renderStats() {
  let duration = 0;
  const start = dateKey(mondayOf(anchorDate)),
    endD = new Date(mondayOf(anchorDate));
  endD.setDate(endD.getDate() + 6);
  const end = dateKey(endD);
  for (const b of state.blocks) {
    const k = b.date || dateKey(dayDate(Number(b.day)));
    if (k >= start && k <= end) duration += Math.max(0, mins(b.end) - mins(b.start));
  }
  const hours = Math.round((duration / 60) * 10) / 10;
  document.getElementById('planned-hours').textContent = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const done = state.goals.filter((g) => g.done).length;
  document.getElementById('goal-progress').textContent = `${done} / ${state.goals.length}`;
  const alerts = state.reminders.filter((r) => deadlineState(r).alert).length;
  document.getElementById('upcoming-count').textContent =
    `${alerts} ${alerts === 1 ? 'reminder' : 'reminders'}`;
}
function renderAltViews() {
  const goals = document.getElementById('all-goals');
  const reminders = document.getElementById('all-reminders');
  goals.innerHTML = state.goals.length
    ? state.goals
        .map(
          (g) =>
            `<div class="goal-item"><input class="goal-check" type="checkbox" data-goal-check="${esc(g.id)}" ${g.done ? 'checked' : ''}><div class="goal-text ${g.done ? 'done' : ''}">${esc(g.title)}<span class="item-meta">${g.day ? `Target: ${dayName(Number(g.day))}` : 'Weekly goal'}${g.notes ? ` · ${esc(g.notes)}` : ''}</span></div><button class="delete-item" data-delete-goal="${esc(g.id)}" aria-label="Delete goal">×</button></div>`,
        )
        .join('')
    : listEmpty('No weekly goals yet.', 'Add the outcomes you want to make space for this week.');
  reminders.innerHTML = state.reminders.length
    ? [...state.reminders]
        .sort((a, b) => a.due.localeCompare(b.due))
        .map((r) => {
          const d = deadlineState(r),
            due = new Date(`${r.due}T00:00:00`);
          const label = d.passed
            ? `${Math.abs(d.days)} days overdue`
            : d.days === 0
              ? 'Due today'
              : d.days === 1
                ? 'Due tomorrow'
                : `Due ${fmtDate(due, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}`;
          return `<div class="reminder-item"><div class="reminder-text">${esc(r.title)}<span class="item-meta">${r.notes ? esc(r.notes) : `Nudge ${r.lead} days ahead`}</span></div><span class="deadline-pill ${d.alert ? 'soon' : ''}">${label}</span><button class="delete-item" data-delete-reminder="${esc(r.id)}" aria-label="Delete reminder">×</button></div>`;
        })
        .join('')
    : listEmpty('No reminders yet.', 'Add a send-by date and choose how early you want a heads-up.');
  document.querySelectorAll('#all-goals [data-goal-check]').forEach((el) =>
    el.addEventListener('change', () => {
      const g = state.goals.find((x) => x.id === el.dataset.goalCheck);
      if (g) g.done = el.checked;
      saveState();
    }),
  );
  document
    .querySelectorAll('[data-delete-goal]')
    .forEach((el) => el.addEventListener('click', () => remove('goals', el.dataset.deleteGoal)));
  document
    .querySelectorAll('[data-delete-reminder]')
    .forEach((el) => el.addEventListener('click', () => remove('reminders', el.dataset.deleteReminder)));
}
function remove(collection, id) {
  state[collection] = state[collection].filter((x) => x.id !== id);
  saveState();
  toast('Removed from your planner');
}
function id() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}
function showModal(name) {
  document.getElementById(`${name}-dialog`).showModal();
}
function openBlock(blockId = null) {
  editingBlock = blockId;
  const f = document.getElementById('block-form');
  const title = document.getElementById('block-form-title');
  const save = document.getElementById('block-save');
  let del = document.getElementById('block-delete');
  if (!del) {
    del = document.createElement('button');
    del.type = 'button';
    del.id = 'block-delete';
    del.className = 'delete-item';
    del.textContent = 'Delete';
    f.querySelector('.modal-actions').prepend(del);
  }
  const b = blockId ? state.blocks.find((x) => x.id === blockId) : null;
  f.reset();
  f.elements.day.value = String(mode === 'day' ? anchorDate.getDay() || 7 : 1);
  f.elements.date.value = '';
  f.elements.start.value = '08:30';
  f.elements.end.value = '09:30';
  title.textContent = b ? 'Edit schedule block' : 'Add a schedule block';
  save.textContent = b ? 'Save changes' : 'Save block';
  del.style.display = b ? 'inline-block' : 'none';
  if (b) {
    f.elements.title.value = b.title;
    f.elements.day.value = b.day;
    f.elements.date.value = b.date || '';
    f.elements.category.value = b.category;
    f.elements.start.value = b.start;
    f.elements.end.value = b.end;
    f.elements.notes.value = b.notes || '';
  }
  del.onclick = () => {
    if (confirm('Delete this schedule block?')) {
      state.blocks = state.blocks.filter((x) => x.id !== blockId);
      document.getElementById('block-dialog').close();
      saveState();
      toast('Schedule block deleted');
    }
  };
  showModal('block');
}
function openGoal() {
  document.getElementById('goal-form').reset();
  showModal('goal');
}
function openReminder() {
  document.getElementById('reminder-form').reset();
  document.querySelector('#reminder-form [name=due]').value = todayKey();
  showModal('reminder');
}
document.getElementById('block-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const f = e.currentTarget;
  if (mins(f.elements.end.value) <= mins(f.elements.start.value)) {
    toast('End time needs to be later than start time');
    return;
  }
  const values = {
    id: editingBlock || id(),
    title: f.elements.title.value.trim(),
    day: Number(f.elements.day.value),
    date: f.elements.date.value || null,
    category: f.elements.category.value,
    start: f.elements.start.value,
    end: f.elements.end.value,
    notes: f.elements.notes.value.trim(),
  };
  if (editingBlock) state.blocks = state.blocks.map((b) => (b.id === editingBlock ? values : b));
  else state.blocks.push(values);
  document.getElementById('block-dialog').close();
  saveState();
  toast(editingBlock ? 'Schedule block updated' : 'Schedule block added');
});
document.getElementById('yearly-goal-add').addEventListener('click', () => {
  document.getElementById('yearly-goal-form').reset();
  showModal('yearly-goal');
});
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-yearly-add]')) return;
  document.getElementById('yearly-goal-form').reset();
  showModal('yearly-goal');
});
document.getElementById('yearly-goal-add-top').addEventListener('click', () => {
  document.getElementById('yearly-goal-form').reset();
  showModal('yearly-goal');
});
document.getElementById('yearly-goal-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const f = e.currentTarget;
  state.yearlyGoals.push({
    id: id(),
    title: f.elements.title.value.trim(),
    quarter: f.elements.quarter.value,
    notes: f.elements.notes.value.trim(),
    done: false,
  });
  document.getElementById('yearly-goal-dialog').close();
  saveState();
  toast('Yearly goal added');
});
document.getElementById('goal-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const f = e.currentTarget;
  state.goals.push({
    id: id(),
    title: f.elements.title.value.trim(),
    day: f.elements.day.value,
    notes: f.elements.notes.value.trim(),
    done: false,
  });
  document.getElementById('goal-dialog').close();
  saveState();
  toast('Weekly goal added');
});
document.getElementById('reminder-form').addEventListener('submit', (e) => {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const f = e.currentTarget;
  state.reminders.push({
    id: id(),
    title: f.elements.title.value.trim(),
    due: f.elements.due.value,
    lead: Number(f.elements.lead.value),
    notes: f.elements.notes.value.trim(),
  });
  document.getElementById('reminder-dialog').close();
  saveState();
  toast('Send-by reminder added');
});
document.getElementById('add-button').addEventListener('click', () => openBlock());
document.getElementById('goal-add').addEventListener('click', openGoal);
document.getElementById('goal-add-top').addEventListener('click', openGoal);
document.getElementById('week-template').addEventListener('click', openGoal);
document.getElementById('reminder-add').addEventListener('click', openReminder);
document.getElementById('reminder-add-top').addEventListener('click', openReminder);
document.getElementById('today-button').addEventListener('click', () => {
  anchorDate = new Date();
  render();
});
function stepCalendar(dir) {
  if (mode === 'day' || mode === 'week') {
    syncViewFirst();
    return window.WeeklightFlow.setFirst(addDays(viewFirst, dir * viewDays()), true);
  }
  anchorDate = new Date(anchorDate);
  if (mode === 'month') anchorDate.setMonth(anchorDate.getMonth() + dir, 1);
  else if (mode === 'year') anchorDate.setFullYear(anchorDate.getFullYear() + dir, 0, 1);
  else anchorDate.setDate(anchorDate.getDate() + dir * 7);
  render();
}
document.getElementById('prev-week').addEventListener('click', () => stepCalendar(-1));
document.getElementById('next-week').addEventListener('click', () => stepCalendar(1));
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
document.getElementById('month-jump')?.addEventListener('change', (e) => {
  const [y, m] = e.target.value.split('-').map(Number);
  anchorDate = new Date(y, m, 1);
  render();
});
// Click a date (in Week or Month view) to open that day.
document.addEventListener('click', (e) => {
  const target = e.target.closest?.('[data-open-day]');
  if (!target || e.target.closest('button:not([data-open-day]), a')) return;
  openDay(target.dataset.openDay);
});
document.addEventListener('keydown', (e) => {
  const target = e.target.closest?.('[data-open-day]');
  if (target && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    openDay(target.dataset.openDay);
  }
});
window.addEventListener('weeklight-vacation-updated', () => mode === 'month' && renderMonth());
document
  .querySelectorAll('.nav-item')
  .forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
function setView(view) {
  // Weekly tasks, send-by reminders and yearly goals now live on the Tasks page.
  view = { weekly: 'goals', reminders: 'goals', yearly: 'goals' }[view] || view;
  document.querySelectorAll('.content').forEach((c) => c.classList.add('hidden'));
  document.getElementById(view === 'calendar' ? 'calendar-view' : `${view}-view`).classList.remove('hidden');
  document
    .querySelectorAll('.nav-item')
    .forEach((b) => b.classList.toggle('selected', b.dataset.view === view));
  document.getElementById('crumb-view').textContent =
    {
      calendar: 'Calendar',
      goals: 'Tasks',
      yearly: 'Yearly Goals',
      reminders: 'Send-by reminders',
      weekly: 'Weekly tasks',
      pco: 'Planning Center',
    }[
      view
    ] || 'Calendar';
  document.getElementById('sidebar').classList.remove('open');
}
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-open-view]');
  if (target) setView(target.dataset.openView);
});
document
  .getElementById('menu-button')
  .addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
document.addEventListener('click', (e) => {
  const side = document.getElementById('sidebar');
  if (
    innerWidth <= 700 &&
    side.classList.contains('open') &&
    !side.contains(e.target) &&
    !e.target.closest('#menu-button')
  )
    side.classList.remove('open');
});
window.WeeklightPlanner = Object.freeze({
  getState: () => JSON.parse(JSON.stringify(state)),
  refresh: () => {
    state = loadState();
    render();
  },
  toast,
});

render();
syncGoalsWithTasks(false);
try {
  const pendingUpdate = localStorage.getItem('weeklight-pending-update-message');
  if (pendingUpdate) {
    localStorage.removeItem('weeklight-pending-update-message');
    setTimeout(() => toast(`Weeklight features updated (${pendingUpdate})`), 350);
  }
} catch {}

// ---- Calendar zoom ----
function setZoom(next, keepHour) {
  const scroller = document.querySelector('.calendar-scroll');
  const anchorHour = keepHour ?? (scroller ? scroller.scrollTop / hourPx : WORK_START_HOUR);
  hourPx = next;
  try {
    localStorage.setItem(ZOOM_KEY, String(hourPx));
  } catch {}
  renderCalendar();
  if (scroller) scroller.scrollTop = anchorHour * hourPx - (keepHour != null ? 6 : 0);
}
document.getElementById('zoom-out')?.addEventListener('click', () => {
  const i = ZOOM_LEVELS.indexOf(hourPx);
  if (i > 0) setZoom(ZOOM_LEVELS[i - 1]);
});
document.getElementById('zoom-in')?.addEventListener('click', () => {
  const i = ZOOM_LEVELS.indexOf(hourPx);
  if (i < ZOOM_LEVELS.length - 1) setZoom(ZOOM_LEVELS[i + 1]);
});
document.getElementById('zoom-work')?.addEventListener('click', () => setZoom(52, WORK_START_HOUR));
let pinchAt = 0;
document.querySelector('.calendar-scroll')?.addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return; // Trackpad pinch arrives as ctrl + wheel.
    event.preventDefault();
    if (Date.now() - pinchAt < 180) return;
    pinchAt = Date.now();
    const i = ZOOM_LEVELS.indexOf(hourPx);
    const next = event.deltaY < 0 ? Math.min(ZOOM_LEVELS.length - 1, i + 1) : Math.max(0, i - 1);
    if (next !== i) setZoom(ZOOM_LEVELS[next]);
  },
  { passive: false },
);
