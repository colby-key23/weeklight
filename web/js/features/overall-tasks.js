(() => {
  const PLANNER_KEY = 'weeklight-planner-v1',
    TASK_KEY = 'weeklight-weekly-tasks-v1',
    MIGRATION_KEY = 'weeklight-overall-tasks-migrated-v1';
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const tasksState = read(TASK_KEY, { tasks: [], completedByWeek: {} });
  tasksState.tasks ||= [];
  tasksState.completedByWeek ||= {};
  let planner = read(PLANNER_KEY, { blocks: [], goals: [], yearlyGoals: [], reminders: [] });
  planner.blocks ||= [];
  planner.goals ||= [];
  if (localStorage.getItem(MIGRATION_KEY) !== '1') {
    for (const goal of planner.goals) {
      if (!tasksState.tasks.some((task) => String(task.id) === String(goal.id)))
        tasksState.tasks.push({
          id: goal.id || uid(),
          title: goal.title || 'Untitled task',
          frequency: 'once',
          due: '',
          duration: 60,
          done: Boolean(goal.done),
          scheduleStatus: 'needs-due-date',
          notes: goal.notes || '',
        });
    }
    planner.goals = [];
    localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));
    localStorage.setItem(TASK_KEY, JSON.stringify(tasksState));
    localStorage.setItem(MIGRATION_KEY, '1');
  }
  const persist = () => {
    localStorage.setItem(TASK_KEY, JSON.stringify(tasksState));
    window.dispatchEvent(new Event('weeklight-taskstate-updated'));
  };
  const persistPlanner = () => localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));
  const coreView = document.getElementById('goals-view');
  if (!coreView) return;
  const nav = document.querySelector('[data-view="goals"]');
  if (nav) nav.innerHTML = '<span class="nav-icon">◉</span> Tasks';
  const weeklyCard = document.querySelector('#calendar-view .bottom-grid > section:first-child');
  if (weeklyCard) weeklyCard.style.display = 'none';
  const summaryLabel = document.querySelector('.summary-card #goal-progress')?.previousElementSibling;
  if (summaryLabel) summaryLabel.textContent = 'OPEN TASKS';
  const summarySmall = document.querySelector('.summary-card #goal-progress')?.nextElementSibling;
  if (summarySmall) summarySmall.textContent = 'due-date and weekly tasks';
  const oldAdd = document.getElementById('goal-add-top');
  if (oldAdd) {
    oldAdd.textContent = '＋ Add task';
    oldAdd.addEventListener(
      'click',
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        openAddTask();
      },
      true,
    );
  }
  const heading = coreView.querySelector('.page-heading');
  if (heading) {
    heading.querySelector('.eyebrow').textContent = 'DUE DATES, WITH ROOM TO WORK';
    heading.querySelector('h1').textContent = 'Tasks';
    heading.querySelector('.subheading').textContent =
      'Add what you need to do and when it is due. Claude will suggest a time for it, and you approve it.';
  }
  const legacyHost = document.getElementById('all-goals');
  legacyHost.classList.add('hidden');
  const host = document.createElement('div');
  host.id = 'overall-task-host';
  host.className = 'alternate-panel overall-task-host';
  legacyHost.after(host);
  host.innerHTML = '<div id="overall-task-list"></div>';
  // Adding a task happens in a popup that opens from the ＋ Add task button.
  const DURATIONS =
    '<option value="15">15 min</option><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option>';
  const addDialog = document.createElement('dialog');
  addDialog.className = 'modal';
  addDialog.id = 'overall-task-dialog';
  addDialog.innerHTML = `<form id="overall-task-form"><div class="modal-top"><div><p class="eyebrow">DUE DATES, WITH ROOM TO WORK</p><h2>Add task</h2><p class="goal-task-for" hidden></p></div><button class="close-button" type="button" data-task-add-cancel aria-label="Close">×</button></div><input type="hidden" name="goalId"><label>Task<input id="overall-task-title" name="title" maxlength="120" required placeholder="What do you need to do?"></label><div class="form-row"><label>Due date<input name="due" type="date" required></label><label>Work time<select name="duration">${DURATIONS}</select></label></div><div class="modal-actions"><button class="secondary-button" type="button" data-task-add-cancel>Cancel</button><button class="primary-button" type="submit">＋ Add task</button></div></form>`;
  document.body.append(addDialog);
  addDialog.querySelectorAll('[data-task-add-cancel]').forEach((b) => b.addEventListener('click', () => addDialog.close('cancel')));
  // Opened from a Yearly Goals box: the task is attached to that goal.
  window.addEventListener('weeklight-add-goal-task', (e) => openAddTask(e.detail));
  function openAddTask(goal) {
    const form = addDialog.querySelector('form');
    form.reset();
    form.elements.goalId.value = goal?.goalId || '';
    const forGoal = addDialog.querySelector('.goal-task-for');
    forGoal.hidden = !goal;
    forGoal.textContent = goal ? `For yearly goal: ${goal.title}` : '';
    addDialog.querySelector('h2').textContent = goal ? 'Add task to goal' : 'Add task';
    form.elements.duration.value = '60';
    const t = new Date();
    form.elements.due.value = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    addDialog.showModal();
    form.elements.title.focus();
  }
  const list = document.getElementById('overall-task-list');
  const editDialog = document.createElement('dialog');
  editDialog.className = 'modal';
  editDialog.innerHTML =
    '<form id="overall-task-edit-form"><div class="modal-top"><div><p class="eyebrow">ADJUST YOUR PLAN</p><h2>Edit task</h2></div></div><label>Task<input name="title" maxlength="120" required></label><div class="form-row"><label>Due date<input name="due" type="date" required></label><label>Work time<select name="duration"><option value="15">15 min</option><option value="30">30 min</option><option value="45">45 min</option><option value="60">1 hour</option><option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option></select></label></div><div class="modal-actions"><button class="secondary-button" type="button" data-task-cancel>Cancel</button><button class="primary-button" type="submit">Save and reschedule</button></div></form>';
  document.body.append(editDialog);
  const editForm = editDialog.querySelector('form');
  let editingTaskId = null;
  editDialog.querySelector('[data-task-cancel]').addEventListener('click', () => editDialog.close('cancel'));
  const weekKey = () => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const dateLabel = (value) => {
    if (!value) return 'Add a due date';
    const d = new Date(`${value}T12:00:00`);
    return Number.isNaN(d.getTime())
      ? value
      : d.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
  };
  const clock = (value) => {
    const [h, m] = String(value || '00:00')
      .split(':')
      .map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const dayName = (day) =>
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][Number(day) - 1] || 'Weekly';
  const blockFor = (task) =>
    planner.blocks.find(
      (block) =>
        String(block.id) === String(task.blockId) &&
        (String(block.notes || '').includes(`Weeklight task schedule:${task.id}`) ||
          (Array.isArray(block.tasks) && block.tasks.some((t) => t.sourceId === `task:${task.id}`))),
    );
  // Small tag naming the yearly goal a task belongs to.
  const goalTag = (task) => {
    if (!task.goalId) return '';
    const goal = (read(PLANNER_KEY, {}).yearlyGoals || []).find((g) => String(g.id) === String(task.goalId));
    return goal ? `<span class="task-goal-tag" title="Part of a yearly goal">◎ ${esc(goal.title)}</span>` : '';
  };
  const render = () => {
    const currentWeek = weekKey(),
      completedWeekly = new Set(tasksState.completedByWeek[currentWeek] || []);
    const dueOpen = tasksState.tasks
      .filter((task) => task.frequency === 'once' && !task.done)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const dueDone = tasksState.tasks.filter((task) => task.frequency === 'once' && task.done);
    const weekly = tasksState.tasks.filter((task) => task.frequency !== 'once');
    const weeklyOpen = weekly.filter((task) => !completedWeekly.has(String(task.id)));
    const weeklyDone = weekly.filter((task) => completedWeekly.has(String(task.id)));
    const dueMarkup =
      dueOpen
        .map((task) => {
          const block = blockFor(task),
            status =
              task.scheduleStatus === 'overdue'
                ? 'Past due date'
                : task.scheduleStatus === 'needs-time'
                  ? task.due
                    ? 'No open work block before this date'
                    : 'No open work block in the next four weeks'
                  : task.scheduleStatus === 'claude' && !block
                    ? 'Claude will find time for this'
                  : task.scheduleStatus === 'needs-due-date'
                    ? 'Choose a due date'
                    : task.scheduleStatus === 'list-only'
                      ? 'On your list · not on the calendar'
                    : block
                      ? `${dateLabel(block.date)} · ${clock(block.start)}–${clock(block.end)}`
                      : 'Claude will find time for this';
          return `<article class="overall-task-row ${task.scheduleStatus === 'overdue' ? 'task-overdue' : ''}"><label class="overall-task-check"><input type="checkbox" data-task-done="${esc(task.id)}"><span></span></label><div class="overall-task-main"><b>${esc(task.title)}</b>${goalTag(task)}<small>${esc(status)}${task.due ? ` · Due ${esc(dateLabel(task.due))}` : ''}</small></div><button type="button" class="task-edit-button" data-task-edit="${esc(task.id)}">Adjust</button><button type="button" class="delete-item" data-task-delete="${esc(task.id)}" aria-label="Delete task">×</button></article>`;
        })
        .join('') || '<div class="task-empty">No due-date tasks yet. Press ＋ Add task to schedule one.</div>';
    const weeklyGroups = new Map();
    for (const task of weeklyOpen) {
      const key = task.blockId ? `block:${task.blockId}` : `task:${task.id}`;
      if (!weeklyGroups.has(key)) weeklyGroups.set(key, []);
      weeklyGroups.get(key).push(task);
    }
    const weeklyMarkup =
      [...weeklyGroups.values()]
        .map((items) => {
          const first = items[0],
            block = planner.blocks.find((item) => String(item.id) === String(first.blockId) && !item.date);
          const when = block
            ? `${dayName(block.day)} · ${clock(block.start)}–${clock(block.end)}`
            : 'Needs a work block';
          const title = block?.title || 'Weekly focus block';
          const checks = items
            .map(
              (task) =>
                `<div class="weekly-overall-item"><label><input type="checkbox" data-weekly-done="${esc(task.id)}"><span>${esc(task.title)}</span></label></div>`,
            )
            .join('');
          return `<article class="weekly-overall-group"><div class="weekly-overall-head"><div><b>${esc(title)}</b><small>${esc(when)}</small></div>${first.blockId ? `<button type="button" class="task-edit-button" data-weekly-change="${esc(first.id)}">Adjust block</button>` : ''}</div><div class="weekly-overall-checklist">${checks}</div></article>`;
        })
        .join('') || '<div class="task-empty">All weekly focus items are checked off for this week.</div>';
    list.innerHTML = `<section class="task-section"><div class="task-section-heading"><h2>Due-date tasks</h2><span>${dueOpen.length} open</span></div>${dueMarkup}</section><section class="task-section"><div class="task-section-heading"><h2>This week’s repeating tasks</h2><span>${weeklyOpen.length} open</span></div>${weeklyMarkup}</section>`;
    const completedCount = dueDone.length + weeklyDone.length;
    if (completedCount) {
      const dueCompleted = dueDone
        .map(
          (task) =>
            `<article class="overall-task-row task-complete"><label class="overall-task-check"><input type="checkbox" data-task-done="${esc(task.id)}" checked><span></span></label><div class="overall-task-main"><b>${esc(task.title)}</b>${goalTag(task)}<small>Completed${task.due ? ` · Due ${esc(dateLabel(task.due))}` : ''}</small></div><button type="button" class="delete-item" data-task-delete="${esc(task.id)}" aria-label="Delete task">×</button></article>`,
        )
        .join('');
      const weeklyCompleted = [
        ...new Map(
          weeklyDone.map((task) => [
            task.focusGroup || task.blockId || task.id,
            weeklyDone.filter(
              (item) =>
                (item.focusGroup || item.blockId || item.id) === (task.focusGroup || task.blockId || task.id),
            ),
          ]),
        ).values(),
      ]
        .map((items) => {
          const first = items[0],
            block = planner.blocks.find((item) => String(item.id) === String(first.blockId));
          return `<article class="weekly-overall-group task-complete"><div class="weekly-overall-head"><div><b>${esc(block?.title || 'Weekly focus block')}</b><small>Completed this week</small></div></div>${items.map((task) => `<div class="weekly-overall-item"><label><input type="checkbox" data-weekly-done="${esc(task.id)}" checked><span>${esc(task.title)}</span></label></div>`).join('')}</article>`;
        })
        .join('');
      list.insertAdjacentHTML(
        'beforeend',
        `<details class="completed-task-list"><summary>Completed this week (${completedCount})</summary>${dueCompleted}${weeklyCompleted}</details>`,
      );
    }
    document.getElementById('goal-progress').textContent = String(dueOpen.length + weeklyOpen.length);
  };
  const removeScheduledBlock = (task) => {
    const block = blockFor(task);
    if (block) {
      planner.blocks = planner.blocks.filter((item) => String(item.id) !== String(block.id));
      persistPlanner();
    }
    delete task.blockId;
  };
  const resetAndSchedule = (task) => {
    removeScheduledBlock(task);
    task.scheduleStatus = task.due ? 'pending' : 'needs-due-date';
    persist();
    render();
    window.WeeklightTaskScheduler?.assignPending();
    setTimeout(render, 100);
  };
  editForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const task = tasksState.tasks.find((item) => String(item.id) === String(editingTaskId));
    if (!task) {
      editDialog.close();
      return;
    }
    task.title = editForm.elements.title.value.trim();
    task.due = editForm.elements.due.value;
    task.duration = Number(editForm.elements.duration.value) || 60;
    editDialog.close();
    resetAndSchedule(task);
  });
  document.getElementById('overall-task-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget,
      title = form.elements.title.value.trim(),
      due = form.elements.due.value;
    if (!title || !due) return;
    tasksState.tasks.push({
      id: uid(),
      title,
      due,
      duration: Number(form.elements.duration.value) || 60,
      frequency: 'once',
      done: false,
      scheduleStatus: 'pending',
      ...(form.elements.goalId.value ? { goalId: form.elements.goalId.value } : {}),
    });
    persist();
    form.reset();
    form.elements.duration.value = '60';
    addDialog.close();
    render();
    window.WeeklightTaskScheduler?.assignPending();
    setTimeout(render, 120);
  });
  list.addEventListener('change', (event) => {
    const oneOff = event.target.closest('[data-task-done]');
    if (oneOff) {
      const task = tasksState.tasks.find((item) => String(item.id) === oneOff.dataset.taskDone);
      if (task) {
        task.done = oneOff.checked;
        persist();
        render();
      }
      return;
    }
    const weeklyBox = event.target.closest('[data-weekly-done]');
    if (weeklyBox) {
      const completed = new Set(tasksState.completedByWeek[weekKey()] || []);
      weeklyBox.checked
        ? completed.add(weeklyBox.dataset.weeklyDone)
        : completed.delete(weeklyBox.dataset.weeklyDone);
      tasksState.completedByWeek[weekKey()] = [...completed];
      persist();
      render();
    }
  });
  list.addEventListener('click', (event) => {
    const del = event.target.closest('[data-task-delete]');
    if (del) {
      const task = tasksState.tasks.find((item) => String(item.id) === del.dataset.taskDelete);
      if (task) removeScheduledBlock(task);
      tasksState.tasks = tasksState.tasks.filter((item) => String(item.id) !== del.dataset.taskDelete);
      persist();
      persistPlanner();
      render();
      return;
    }
    const edit = event.target.closest('[data-task-edit]');
    if (edit) {
      const task = tasksState.tasks.find((item) => String(item.id) === edit.dataset.taskEdit);
      if (!task) return;
      editingTaskId = String(task.id);
      editForm.elements.title.value = task.title;
      editForm.elements.due.value = task.due || '';
      editForm.elements.duration.value = String(task.duration || 60);
      editDialog.showModal();
      return;
    }
    const change = event.target.closest('[data-weekly-change]');
    if (change) window.WeeklightTaskScheduler?.openAssignment(change.dataset.weeklyChange);
  });
  document.querySelectorAll('.nav-item').forEach((button) => {
    if (button.dataset.view === 'goals')
      button.addEventListener('click', () => {
        document.getElementById('crumb-view').textContent = 'Tasks';
        setTimeout(render, 0);
      });
  });
  const updateFromStore = () => {
    const latest = read(TASK_KEY, { tasks: [], completedByWeek: {} });
    tasksState.tasks = latest.tasks || [];
    tasksState.completedByWeek = latest.completedByWeek || {};
    planner = read(PLANNER_KEY, { blocks: [] });
    planner.blocks ||= [];
    render();
  };
  window.addEventListener('weeklight-taskstate-updated', updateFromStore);
  window.addEventListener('storage', (event) => {
    if (event.key === TASK_KEY || event.key === PLANNER_KEY) updateFromStore();
  });
  render();
  const summaryValue = document.getElementById('goal-progress');
  if (summaryValue)
    new MutationObserver(() => {
      const remaining = tasksState.tasks.filter((task) =>
        task.frequency === 'once'
          ? !task.done
          : !(tasksState.completedByWeek[weekKey()] || []).includes(String(task.id)),
      ).length;
      if (summaryValue.textContent !== String(remaining)) summaryValue.textContent = String(remaining);
    }).observe(summaryValue, { childList: true, characterData: true, subtree: true });
  try {
    if (sessionStorage.getItem('weeklight-return-to-tasks') === '1') {
      sessionStorage.removeItem('weeklight-return-to-tasks');
      nav?.click();
    }
  } catch {}
})();
