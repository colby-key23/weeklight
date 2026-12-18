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
function fmtDate(d, opt = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', opt).format(d);
}
function rangeTitle() {
  const m = mondayOf(anchorDate),
    f = new Date(m);
  f.setDate(f.getDate() + 6);
  return m.getMonth() === f.getMonth()
    ? `${fmtDate(m)}–${fmtDate(f, { day: 'numeric' })}, ${f.getFullYear()}`
    : `${fmtDate(m)} – ${fmtDate(f)}, ${f.getFullYear()}`;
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
function render() {
  document.getElementById('today-label').textContent = todayString();
  document.getElementById('week-title').textContent = rangeTitle();
  document.getElementById('calendar-caption').textContent =
    mode === 'week'
      ? 'Week'
      : `${fmtDate(dayDate(anchorDate.getDay() || 7), { weekday: 'long', month: 'long', day: 'numeric' })}`;
  renderCalendar();
  renderGoals();
  renderYearlyGoals();
  renderReminders();
  renderStats();
  renderAltViews();
}
function renderCalendar() {
  const grid = document.getElementById('calendar-grid');
  grid.classList.toggle('one-day', mode === 'day');
  const shown = mode === 'day' ? [anchorDate.getDay() || 7] : [1, 2, 3, 4, 5, 6, 7];
  const dateHead = `<div class="grid-head-empty"></div>${shown
    .map((n) => {
      const d = dayDate(n),
        isToday = dateKey(d) === todayKey();
      return `<div class="grid-day ${isToday ? 'today' : ''} ${n > 5 ? 'weekend' : ''}"><span class="day-name">${dayName(n)}</span><div class="day-date ${isToday ? 'today-date' : ''}">${fmtDate(d, { month: 'short', day: 'numeric' })}</div></div>`;
    })
    .join('')}`;
  const labels = [];
  for (let h = 0; h <= 23; h++)
    labels.push(`<div class="time-label">${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}</div>`);
  const columns = shown
    .map((n) => {
      const date = dateKey(dayDate(n));
      const blocks = state.blocks
        .filter((b) => (b.date ? b.date === date : Number(b.day) === n))
        .sort((a, b) => a.start.localeCompare(b.start));
      const events = blocks
        .map((b) => {
          const start = mins(b.start),
            duration = Math.max(15, mins(b.end) - mins(b.start));
          const top = Math.max(1, (start / 60) * hourPx + 2);
          const height = Math.max(14, (duration / 60) * hourPx - 4);
          return `<button class="schedule-block ${esc(b.category)}" style="top:${top}px;height:${height}px" data-edit-block="${esc(b.id)}" aria-label="Edit ${esc(b.title)}"><span class="block-title">${esc(b.title)}</span><span class="block-time">${timeLabel(b.start)} – ${timeLabel(b.end)}</span><span class="block-resize block-resize-top" data-resize="start" aria-hidden="true"></span><span class="block-resize block-resize-bottom" data-resize="end" aria-hidden="true"></span></button>`;
        })
        .join('');
      return `<div class="day-column ${date === todayKey() ? 'today' : ''} ${n > 5 ? 'weekend' : ''}" data-day="${n}">${events}${blocks.length ? '' : '<span class="empty-day">Click a time to add a block</span>'}</div>`;
    })
    .join('');
  grid.style.setProperty('--hour-px', `${hourPx}px`);
  grid.innerHTML = `${dateHead}<div class="time-column">${labels.join('')}</div>${columns}`;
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
    `<div class="goal-item"><input class="goal-check" type="checkbox" data-yearly-check="${esc(g.id)}" ${g.done ? 'checked' : ''} aria-label="Mark ${esc(g.title)} complete"><div class="goal-text ${g.done ? 'done' : ''}">${esc(g.title)}<span class="item-meta">${g.quarter ? `${esc(g.quarter)} target` : '2027 goal'}${g.notes ? ` · ${esc(g.notes)}` : ''}</span></div><button class="delete-item" data-delete-yearly="${esc(g.id)}" aria-label="Delete yearly goal">×</button></div>`;
  target.innerHTML = state.yearlyGoals.length
    ? state.yearlyGoals.slice(0, 4).map(row).join('')
    : listEmpty('Set a direction for 2027.', 'Add the bigger outcomes you want to work toward.');
  const all = document.getElementById('all-yearly-goals');
  if (all)
    all.innerHTML = state.yearlyGoals.length
      ? state.yearlyGoals.map(row).join('')
      : listEmpty('No 2027 goals yet.', 'Add the outcomes you want to work toward this year.');
  document.querySelectorAll('[data-yearly-check]').forEach((el) =>
    el.addEventListener('change', () => {
      const g = state.yearlyGoals.find((x) => x.id === el.dataset.yearlyCheck);
      if (g) g.done = el.checked;
      saveState();
    }),
  );
  document
    .querySelectorAll('[data-delete-yearly]')
    .forEach((el) => el.addEventListener('click', () => remove('yearlyGoals', el.dataset.deleteYearly)));
}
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
  toast('2027 goal added');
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
document.getElementById('prev-week').addEventListener('click', () => {
  anchorDate.setDate(anchorDate.getDate() - 7);
  render();
});
document.getElementById('next-week').addEventListener('click', () => {
  anchorDate.setDate(anchorDate.getDate() + 7);
  render();
});
document.querySelectorAll('[data-mode]').forEach((b) =>
  b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
    render();
  }),
);
document
  .querySelectorAll('.nav-item')
  .forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
function setView(view) {
  document.querySelectorAll('.content').forEach((c) => c.classList.add('hidden'));
  document.getElementById(view === 'calendar' ? 'calendar-view' : `${view}-view`).classList.remove('hidden');
  document
    .querySelectorAll('.nav-item')
    .forEach((b) => b.classList.toggle('selected', b.dataset.view === view));
  document.getElementById('crumb-view').textContent =
    { calendar: 'Calendar', goals: 'To-do list', yearly: '2027 goals', reminders: 'Send-by reminders' }[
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
