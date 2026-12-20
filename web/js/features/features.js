(() => {
  const PLANNER_KEY = 'weeklight-planner-v1';
  const TASK_KEY = 'weeklight-weekly-tasks-v1';
  const defaults = [
    { id: 'upload-sermons', title: 'Upload sermons', frequency: 'weekly' },
    { id: 'send-servants', title: 'Send out servants', frequency: 'weekly' },
    { id: 'check-music-files', title: 'Check music files (MP3 + sheet music)', frequency: 'weekly' },
  ];
  const milestones = [
    {
      id: 'three-services-start-2027',
      title: 'Three Sunday services begin',
      due: '2027-01-10',
      lead: 14,
      notes:
        'Three services begin January 10. Confirm all three service plans and servant assignments are ready.',
    },
    {
      id: 'ash-wednesday-plan-2027',
      title: 'Complete Ash Wednesday service plan',
      due: '2027-01-10',
      lead: 14,
      notes: 'Target completion is one month before the February 10 service.',
    },
    {
      id: 'holy-week-plans-2027',
      title: 'Complete Holy Week service plans',
      due: '2027-02-07',
      lead: 14,
      notes: 'Target completion is six weeks before Palm Sunday, March 21 through Easter, March 28.',
    },
    {
      id: 'christmas-eve-plan-2027',
      title: 'Complete Christmas Eve 2027 service plan',
      due: '2027-11-12',
      lead: 14,
      notes: 'Target completion is six weeks before Christmas Eve.',
    },
    {
      id: 'christmas-day-plan-2027',
      title: 'Complete Christmas Day 2027 service plan',
      due: '2027-11-13',
      lead: 14,
      notes: 'Target completion is six weeks before Christmas Day.',
    },
  ];
  const esc = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
  const weekKey = () => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const loadTasks = () => {
    try {
      const value = JSON.parse(localStorage.getItem(TASK_KEY) || 'null') || {
        tasks: defaults,
        completedByWeek: {},
      };
      value.tasks ||= [];
      value.completedByWeek ||= {};
      for (const task of defaults)
        if (!value.tasks.some((item) => item.id === task.id)) value.tasks.unshift(task);
      return value;
    } catch {
      return { tasks: defaults, completedByWeek: {} };
    }
  };
  let taskState = loadTasks();
  const persistTasks = () => {
    try {
      localStorage.setItem(TASK_KEY, JSON.stringify(taskState));
      window.dispatchEvent(new Event('weeklight-taskstate-updated'));
    } catch {}
  };

  (() => {
    const migrationKey = 'weeklight-service-prep-focus-block-v1';
    if (localStorage.getItem(migrationKey) === '1') return;
    try {
      const state = JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
      state.blocks ||= [];
      state.goals ||= [];
      state.yearlyGoals ||= [];
      state.reminders ||= [];
      const ids = new Set(defaults.map((task) => task.id));
      for (const task of defaults) {
        let saved = taskState.tasks.find((item) => item.id === task.id);
        if (!saved) {
          saved = { ...task };
          taskState.tasks.unshift(saved);
        }
        saved.title = task.title;
        saved.frequency = 'weekly';
        saved.focusGroup = 'weekly-service-prep';
        saved.scheduleStatus = 'assigned';
      }
      const oldIds = new Set(
        taskState.tasks
          .filter((task) => ids.has(task.id) && task.blockId)
          .map((task) => String(task.blockId)),
      );
      state.blocks = state.blocks.filter(
        (block) =>
          !oldIds.has(String(block.id)) &&
          !(
            block.focusChecklist === 'weekly-service-prep' &&
            String(block.id) !== 'weeklight-weekly-service-prep'
          ),
      );
      const monday = new Date();
      monday.setHours(12, 0, 0, 0);
      monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
      const startDate = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;
      const block = {
        id: 'weeklight-weekly-service-prep',
        title: 'Weekly Service Prep',
        day: 1,
        date: null,
        start: '10:00',
        end: '11:00',
        category: window.WeeklightLabels?.pick('sage') || 'sage',
        notes: 'Weekly focus block: upload sermons, send out servants, and check MP3 + sheet music.',
        repeat: 'weekly',
        seriesStartDate: startDate,
        focusChecklist: 'weekly-service-prep',
      };
      state.blocks.push(block);
      for (const task of taskState.tasks.filter((item) => ids.has(item.id))) task.blockId = block.id;
      localStorage.setItem(PLANNER_KEY, JSON.stringify(state));
      persistTasks();
      localStorage.setItem(migrationKey, '1');
    } catch {}
  })();

  const addMilestones = () => {
    try {
      const state = JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
      state.blocks ||= [];
      state.goals ||= [];
      state.yearlyGoals ||= [];
      state.reminders ||= [];
      let changed = false;
      for (const item of milestones) {
        if (!state.reminders.some((existing) => existing.id === item.id)) {
          state.reminders.push(item);
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(PLANNER_KEY, JSON.stringify(state));
        window.WeeklightPlanner?.refresh();
      }
    } catch {}
  };

  const list = document.querySelector('#calendar-view .bottom-grid');
  if (!list) return;
  let panel = document.getElementById('weekly-tasks-panel');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'weekly-tasks-panel';
    panel.className = 'panel weekly-tasks-panel';
    panel.innerHTML =
      '<div class="panel-head"><div><p class="eyebrow">REPEAT EACH WEEK</p><h2>Weekly tasks</h2></div><span class="weekly-task-week">This week</span></div><div id="weekly-task-list"></div><form id="weekly-task-form" class="weekly-task-form"><input name="title" maxlength="80" required placeholder="Add a weekly task"><button class="small-add" type="submit">＋ Add</button></form>';
    list.append(panel);
  }
  const renderTasks = () => {
    const completed = new Set(taskState.completedByWeek[weekKey()] || []);
    const target = document.getElementById('weekly-task-list');
    if (!target) return;
    const weekly = taskState.tasks.filter((task) => task.frequency !== 'once'),
      groups = new Map();
    for (const task of weekly) {
      const key = task.focusGroup || task.blockId || task.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(task);
    }
    let planner = {};
    try {
      planner = JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
    } catch {}
    target.innerHTML =
      [...groups.values()]
        .map((items) => {
          const first = items[0],
            block = (planner.blocks || []).find(
              (item) => String(item.id) === String(first.blockId) && !item.date,
            ),
            heading = block
              ? `${['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(block.day)] || 'Weekly'} · ${block.start}–${block.end}`
              : 'Add a work block';
          const rows = items
            .map(
              (task) =>
                `<div class="weekly-task-row"><input type="checkbox" data-weekly-check="${esc(task.id)}" id="weekly-${esc(task.id)}" ${completed.has(task.id) ? 'checked' : ''}><label for="weekly-${esc(task.id)}" class="${completed.has(task.id) ? 'weekly-task-done' : ''}">${esc(task.title)}</label><button type="button" class="delete-item" data-weekly-delete="${esc(task.id)}" aria-label="Remove weekly task">×</button></div>`,
            )
            .join('');
          return `<div class="weekly-focus-group"><div class="weekly-focus-heading"><div><b>${esc(block?.title || 'Weekly focus block')}</b><small>${esc(heading)}</small></div></div><div class="weekly-focus-checklist">${rows}</div></div>`;
        })
        .join('') || '<div class="task-empty">No weekly tasks yet.</div>';
    target.querySelectorAll('[data-weekly-check]').forEach((box) =>
      box.addEventListener('change', () => {
        const current = new Set(taskState.completedByWeek[weekKey()] || []);
        box.checked ? current.add(box.dataset.weeklyCheck) : current.delete(box.dataset.weeklyCheck);
        taskState.completedByWeek[weekKey()] = [...current];
        persistTasks();
        renderTasks();
      }),
    );
    target.querySelectorAll('[data-weekly-delete]').forEach((button) =>
      button.addEventListener('click', () => {
        taskState.tasks = taskState.tasks.filter((task) => task.id !== button.dataset.weeklyDelete);
        persistTasks();
        renderTasks();
      }),
    );
  };
  const form = document.getElementById('weekly-task-form');
  if (form && !form.dataset.bound) {
    form.dataset.bound = '1';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) return;
      taskState.tasks.push({ id: `custom-${Date.now()}`, title, frequency: 'weekly' });
      persistTasks();
      form.reset();
      renderTasks();
    });
  }
  document.querySelectorAll('.close-button').forEach((button) => {
    if (button.dataset.closeBound) return;
    button.dataset.closeBound = '1';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      button.closest('dialog')?.close();
    });
  });
  renderTasks();
  addMilestones();
})();
