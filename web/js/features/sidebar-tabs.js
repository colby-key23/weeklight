// A shorter sidebar: Calendar, Tasks, Planning Center.
// - Weekly tasks, Send-by reminders and Yearly Goals become sections of the Tasks page.
// - Messages and the Request inbox were removed (Weeklight is a personal planner for now).
// - Schedule colors show in the sidebar only while the Calendar is open.
// Nothing is deleted: the same lists and saved data are just shown in new places.
(() => {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const nav = (view) => sidebar.querySelector(`.nav-item[data-view="${view}"]`);

  // ---- Tasks page: fold in weekly tasks, send-by reminders; Yearly Goals row sits at the top ----
  const tasksView = document.getElementById('goals-view');
  const section = (id, title, button) => {
    const box = document.createElement('section');
    box.className = 'tasks-merged-section';
    box.id = id;
    box.innerHTML = `<div class="tasks-merged-head"><h2>${title}</h2></div>`;
    if (button) box.querySelector('.tasks-merged-head').append(button);
    return box;
  };
  if (tasksView) {
    tasksView.classList.add('tasks-merged');
    const weeklyPanel = document.getElementById('weekly-tasks-panel');
    if (weeklyPanel) {
      const box = section('tasks-weekly-section', 'Weekly tasks');
      box.append(weeklyPanel);
      tasksView.append(box);
    }
    const reminders = document.getElementById('all-reminders');
    if (reminders) {
      const add = document.getElementById('reminder-add-top');
      if (add) add.textContent = '＋ Add reminder';
      const box = section('tasks-reminders-section', 'Send-by reminders', add);
      box.append(reminders);
      tasksView.append(box);
    }
    // Yearly Goals now sit as a row of small boxes under the Tasks heading (see renderYearlyGoals in app.js).
    // The reminder count (the red number) moves to the Tasks tab.
    const count = document.getElementById('reminder-count');
    const tasksNav = nav('goals');
    if (count && tasksNav) {
      tasksNav.append(count);
      const sync = () => (count.hidden = !Number(count.textContent));
      sync();
      new MutationObserver(sync).observe(count, { childList: true, characterData: true, subtree: true });
    }
  }
  ['weekly', 'reminders', 'yearly'].forEach((v) => nav(v)?.classList.add('hidden', 'merged-away'));

  // ---- Messages and its Request inbox are gone: Weeklight is a personal planner now ----
  nav('requests')?.classList.add('hidden', 'merged-away');
  document.getElementById('requests-view')?.classList.add('hidden');

  // ---- Order: Calendar, Tasks, Planning Center ----
  const label = sidebar.querySelector('.side-label');
  const order = ['calendar', 'goals', 'pco'].map(nav).filter(Boolean);
  let anchor = label;
  for (const item of order) {
    anchor.after(item);
    anchor = item;
  }
  // ---- Glass icon tiles for the four tabs ----
  const ICONS = {
    calendar:
      '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17h2" stroke-width="2.2"/>',
    goals: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12.3 2.7 2.7L16.2 9.4"/>',
    pco: '<path d="M7 20V4.5h9.2a1 1 0 0 1 .8 1.6L14.8 9l2.2 2.9a1 1 0 0 1-.8 1.6H7"/>',
  };
  for (const [view, paths] of Object.entries(ICONS)) {
    const item = nav(view);
    const icon = item?.querySelector('.nav-icon');
    if (!icon) continue;
    item.classList.add('nav-tile', `nav-tile-${view}`);
    icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  }

  // ---- Schedule colors only on the Calendar ----
  const divider = sidebar.querySelector('.side-divider');
  divider?.classList.add('schedule-colors-part');
  divider?.nextElementSibling?.classList.add('schedule-colors-part');
  const calendarView = document.getElementById('calendar-view');
  if (calendarView) {
    const sync = () => sidebar.classList.toggle('on-calendar', !calendarView.classList.contains('hidden'));
    sync();
    new MutationObserver(sync).observe(calendarView, { attributes: true, attributeFilter: ['class'] });
  }

  // ---- Stay on the same page when Weeklight reloads itself (for example after adding a weekly task) ----
  const PAGE_KEY = 'weeklight-open-page';
  addEventListener('beforeunload', () => {
    try {
      const open = sidebar.querySelector('.nav-item.selected:not(.hidden)')?.dataset.view;
      if (open) sessionStorage.setItem(PAGE_KEY, open);
    } catch {}
  });
  try {
    const last = sessionStorage.getItem(PAGE_KEY);
    sessionStorage.removeItem(PAGE_KEY);
    if (last && last !== 'calendar') nav(last)?.click();
  } catch {}
})();
