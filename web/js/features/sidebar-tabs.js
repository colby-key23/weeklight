// A shorter sidebar: Messages, Calendar, Tasks, Planning Center.
// - Weekly tasks, Send-by reminders and 2027 goals become sections of the Tasks page.
// - The Request inbox becomes a Requests box at the top of Messages.
// - Schedule colors show in the sidebar only while the Calendar is open.
// Nothing is deleted: the same lists and saved data are just shown in new places.
(() => {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const nav = (view) => sidebar.querySelector(`.nav-item[data-view="${view}"]`);

  // ---- Tasks page: fold in weekly tasks, send-by reminders and 2027 goals ----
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
    const yearly = document.getElementById('all-yearly-goals');
    if (yearly) {
      const add = document.getElementById('yearly-goal-add-top');
      if (add) add.textContent = '＋ Add goal';
      const box = section('tasks-yearly-section', '2027 goals', add);
      box.append(yearly);
      tasksView.append(box);
    }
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

  // ---- Messages: show requests at the top ----
  const messagesNav = nav('messages');
  const messagesView = document.getElementById('messages-view');
  const requestsNav = nav('requests');
  const requestsView = document.getElementById('requests-view');
  if (messagesNav && messagesView && requestsNav && requestsView) {
    requestsNav.classList.add('hidden', 'merged-away');
    requestsView.classList.add('requests-in-messages');
    const h1 = requestsView.querySelector('.page-heading h1');
    if (h1) h1.textContent = 'Requests';
    const eyebrow = requestsView.querySelector('.page-heading .eyebrow');
    if (eyebrow) eyebrow.textContent = 'FROM STAFF MESSAGES';
    messagesView.before(requestsView);
    // The request count sits on the Messages tab next to unread messages.
    const reqCount = document.getElementById('request-count');
    if (reqCount) {
      reqCount.classList.add('request-count-pill');
      reqCount.title = 'Requests waiting for a Yes or No';
      messagesNav.append(reqCount);
    }
    messagesNav.addEventListener('click', () => {
      window.WeeklightRequests?.showInline?.();
      window.dispatchEvent(new Event('weeklight-requests-check'));
    });
  }

  // ---- Order: Messages, Calendar, Tasks, Planning Center ----
  const label = sidebar.querySelector('.side-label');
  const order = ['messages', 'calendar', 'goals', 'pco'].map(nav).filter(Boolean);
  let anchor = label;
  for (const item of order) {
    anchor.after(item);
    anchor = item;
  }
  // ---- Glass icon tiles for the four tabs ----
  const ICONS = {
    messages:
      '<path d="M4 6.5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z"/><path d="m3.6 7.4 8.4 6.1 8.4-6.1"/>',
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
  if (messagesNav) messagesNav.classList.add('nav-messages');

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
