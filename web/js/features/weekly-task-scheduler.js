(() => {
  const PLANNER_KEY = 'weeklight-planner-v1';
  const TASK_KEY = 'weeklight-weekly-tasks-v1';
  const esc = (value) =>
    String(value || '').replace(
      /[&<>"']/g,
      (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
    );
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `weekly-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const readTasks = () => {
    const value = read(TASK_KEY, { tasks: [], completedByWeek: {} });
    value.tasks ||= [];
    value.completedByWeek ||= {};
    return value;
  };
  const readPlanner = () => {
    const value = read(PLANNER_KEY, {});
    value.blocks ||= [];
    value.goals ||= [];
    value.yearlyGoals ||= [];
    value.reminders ||= [];
    return value;
  };
  const write = (taskState, planner) => {
    localStorage.setItem(TASK_KEY, JSON.stringify(taskState));
    localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));
  };
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const minutes = (value) => {
    const [hour, minute] = String(value || '0:0')
      .split(':')
      .map(Number);
    return hour * 60 + minute;
  };
  const clock = (value) => {
    const [hour, minute] = String(value || '00:00')
      .split(':')
      .map(Number);
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  };
  const dateKey = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const monday = (date) => {
    const value = new Date(date);
    value.setHours(12, 0, 0, 0);
    value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
    return value;
  };
  const dateForDay = (day) => {
    const value = monday(new Date());
    value.setDate(value.getDate() + Number(day) - 1);
    return dateKey(value);
  };
  const dayForDate = (value) => {
    const date = new Date(`${value}T12:00:00`);
    return ((date.getDay() + 6) % 7) + 1;
  };
  const recurringBlocks = (planner) =>
    planner.blocks.filter((block) => !block.date && Number(block.day) >= 1 && Number(block.day) <= 5);
  const conflicts = (planner, day, start, end) =>
    planner.blocks.some((block) => {
      let blockDay = Number(block.day);
      if (block.date) {
        if (block.date !== dateForDay(day)) return false;
        blockDay = dayForDate(block.date);
      }
      if (block.repeat === 'weekly' && block.seriesStartDate && dateForDay(day) < block.seriesStartDate)
        return false;
      return blockDay === Number(day) && minutes(block.start) < end && minutes(block.end) > start;
    });
  const nextSlot = (planner) => {
    for (let day = 1; day <= 5; day++) {
      for (let start = 510; start + 60 <= 900; start += 30) {
        if (!conflicts(planner, day, start, start + 60))
          return {
            day,
            start: `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`,
            end: `${String(Math.floor((start + 60) / 60)).padStart(2, '0')}:${String((start + 60) % 60).padStart(2, '0')}`,
          };
      }
    }
    return null;
  };
  const categoryFor = (title) => (window.WeeklightLabels?.pick || ((v) => v))(guessFor(title));
  const guessFor = (title) =>
    /worship|sermon|service|liturgy|song|music/i.test(title)
      ? 'sage'
      : /send|email|servant|schedule|call|follow.?up/i.test(title)
        ? 'blue'
        : 'plum';
  const blockText = (block) =>
    `${days[Number(block.day) - 1] || 'Weekly'} · ${clock(block.start)}–${clock(block.end)}`;
  const existingById = (planner, blockId) =>
    recurringBlocks(planner).find((block) => String(block.id) === String(blockId));
  const oneOffBlock = (planner, task) =>
    planner.blocks.find(
      (block) =>
        String(block.id) === String(task.blockId) &&
        block.date &&
        String(block.notes || '').includes(`Weeklight task schedule:${task.id}`),
    );
  const taskList = document.getElementById('weekly-task-list');
  if (!taskList) return;

  const dialog = document.createElement('dialog');
  dialog.id = 'weekly-task-schedule-dialog';
  dialog.className = 'modal weekly-schedule-dialog';
  dialog.innerHTML =
    '<form id="weekly-task-schedule-form"><div class="modal-top"><div><p class="eyebrow">REPEATS EVERY WEEK</p><h2>Choose a work block</h2></div></div><p class="weekly-schedule-help">Weekly blocks continue with no end date. They reserve this time for the task each week.</p><label>Use an existing repeating block or create one<select name="block" required></select></label><div class="weekly-new-block-fields hidden"><div class="form-row"><label>Day<select name="day"><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option></select></label><label>Start<input name="start" type="time" value="08:30"></label></div><label>End<input name="end" type="time" value="09:30"></label></div><div class="modal-actions"><button class="secondary-button" type="button" data-schedule-cancel>Cancel</button><button class="primary-button" type="submit">Save time</button></div></form>';
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const select = form.elements.block;
  const newFields = dialog.querySelector('.weekly-new-block-fields');
  let activeTaskId = null;
  const syncForm = () => newFields.classList.toggle('hidden', select.value !== '__new__');
  select.addEventListener('change', syncForm);
  dialog.querySelector('[data-schedule-cancel]').addEventListener('click', () => dialog.close('cancel'));

  function openAssignment(taskId) {
    const task = readTasks().tasks.find((item) => String(item.id) === String(taskId));
    if (!task) return;
    const planner = readPlanner();
    const blocks = recurringBlocks(planner);
    activeTaskId = String(taskId);
    select.innerHTML =
      '<option value="">Choose a repeating block</option>' +
      blocks
        .map(
          (block) =>
            `<option value="${esc(block.id)}">${esc(block.title)} · ${esc(blockText(block))}</option>`,
        )
        .join('') +
      '<option value="__new__">＋ Create a new repeating block</option>';
    const existing = existingById(planner, task.blockId);
    if (existing) select.value = String(existing.id);
    else select.value = '__new__';
    const suggestion = nextSlot(planner);
    form.elements.day.value = String(suggestion?.day || 1);
    form.elements.start.value = suggestion?.start || '08:30';
    form.elements.end.value = suggestion?.end || '09:30';
    syncForm();
    dialog.showModal();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const taskState = readTasks();
    const task = taskState.tasks.find((item) => String(item.id) === activeTaskId);
    if (!task) {
      dialog.close();
      return;
    }
    const planner = readPlanner();
    let block = select.value === '__new__' ? null : existingById(planner, select.value);
    if (select.value !== '__new__' && !block) {
      window.WeeklightPlanner?.toast('Choose a repeating block or create a new one.');
      return;
    }
    if (select.value === '__new__') {
      const day = Number(form.elements.day.value);
      const start = form.elements.start.value;
      const end = form.elements.end.value;
      if (minutes(end) <= minutes(start)) {
        window.WeeklightPlanner?.toast('End time needs to be later than start time.');
        return;
      }
      if (conflicts(planner, day, minutes(start), minutes(end))) {
        window.WeeklightPlanner?.toast('That time overlaps another block. Choose an open time.');
        return;
      }
      block = {
        id: uid(),
        title: task.title,
        day,
        date: null,
        start,
        end,
        category: categoryFor(task.title),
        notes: 'Repeating work block for a weekly task.',
      };
      planner.blocks.push(block);
    }
    task.blockId = String(block.id);
    task.scheduleStatus = 'assigned';
    write(taskState, planner);
    dialog.close();
    window.location.reload();
  });

  function assignUnscheduledTasks() {
    const taskState = readTasks();
    const planner = readPlanner();
    let changedTasks = false;
    let changedBlocks = false;
    for (const task of taskState.tasks.filter((item) => item.frequency !== 'once')) {
      if (task.scheduleStatus === 'removed' || task.scheduleStatus === 'needs-time') continue;
      if (task.blockId && existingById(planner, task.blockId)) continue;
      const same = recurringBlocks(planner).find(
        (block) => block.title.trim().toLowerCase() === String(task.title).trim().toLowerCase(),
      );
      if (same) {
        task.blockId = String(same.id);
        task.scheduleStatus = 'assigned';
        changedTasks = true;
        continue;
      }
      const slot = nextSlot(planner);
      if (!slot) {
        task.scheduleStatus = 'needs-time';
        changedTasks = true;
        continue;
      }
      const block = {
        id: uid(),
        title: task.title,
        day: slot.day,
        date: null,
        start: slot.start,
        end: slot.end,
        category: categoryFor(task.title),
        notes: 'Repeating work block for a weekly task.',
      };
      planner.blocks.push(block);
      task.blockId = String(block.id);
      task.scheduleStatus = 'assigned';
      changedTasks = true;
      changedBlocks = true;
    }
    if (changedTasks || changedBlocks) {
      write(taskState, planner);
      if (changedBlocks) {
        window.location.reload();
        return true;
      }
    }
    return false;
  }

  function scheduleDueTasks() {
    const taskState = readTasks();
    const planner = readPlanner();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let changedTasks = false,
      changedBlocks = false;
    const dateKeyLocal = (date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const toClock = (value) =>
      `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
    const durationFor = (task) => Math.max(15, Math.min(240, Number(task.duration) || 60));
    for (const task of taskState.tasks.filter((item) => item.frequency === 'once' && item.blockId)) {
      if (
        !planner.blocks.some(
          (block) =>
            String(block.id) === String(task.blockId) &&
            String(block.notes || '').includes(`Weeklight task schedule:${task.id}`),
        )
      ) {
        delete task.blockId;
        task.scheduleStatus = 'pending';
        changedTasks = true;
      }
    }
    const blockedDays = read('weeklight-multi-day-events-v1', []);
    const dueTasks = taskState.tasks
      .filter(
        (task) =>
          task.frequency === 'once' &&
          !task.done &&
          task.due &&
          !task.blockId &&
          task.scheduleStatus !== 'removed' &&
          task.scheduleStatus !== 'list-only',
      )
      .sort((a, b) => String(a.due).localeCompare(String(b.due)));
    for (const task of dueTasks) {
      const due = new Date(`${task.due}T12:00:00`);
      if (!Number.isFinite(due.getTime()) || due < today) {
        task.scheduleStatus = 'overdue';
        changedTasks = true;
        continue;
      }
      let found = null;
      for (let date = new Date(today); date <= due && !found; date.setDate(date.getDate() + 1)) {
        const weekday = ((date.getDay() + 6) % 7) + 1;
        if (weekday < 1 || weekday > 5) continue;
        const candidateDate = dateKeyLocal(date);
        if (blockedDays.some((event) => event.start <= candidateDate && event.end >= candidateDate)) continue;
        const earliest =
          dateKeyLocal(date) === dateKeyLocal(today)
            ? Math.max(510, Math.ceil((new Date().getHours() * 60 + new Date().getMinutes() + 15) / 15) * 15)
            : 510;
        for (let start = earliest; start + durationFor(task) <= 900; start += 15) {
          const end = start + durationFor(task);
          const conflict = planner.blocks.some((block) => {
            const blockDay = block.date ? dayForDate(block.date) : Number(block.day);
            if (blockDay !== weekday || (block.date && block.date !== dateKeyLocal(date))) return false;
            if (block.repeat === 'weekly' && block.seriesStartDate && candidateDate < block.seriesStartDate)
              return false;
            return minutes(block.start) < end && minutes(block.end) > start;
          });
          if (!conflict) {
            found = { date: dateKeyLocal(date), day: weekday, start: toClock(start), end: toClock(end) };
            break;
          }
        }
      }
      if (!found) {
        task.scheduleStatus = 'needs-time';
        changedTasks = true;
        continue;
      }
      const block = {
        id: uid(),
        title: task.title,
        date: found.date,
        day: found.day,
        start: found.start,
        end: found.end,
        category: categoryFor(task.title),
        notes: `Weeklight task schedule:${task.id}`,
      };
      planner.blocks.push(block);
      task.blockId = String(block.id);
      task.scheduleStatus = 'scheduled';
      changedTasks = true;
      changedBlocks = true;
    }
    if (changedTasks || changedBlocks) {
      write(taskState, planner);
      window.dispatchEvent(new Event('weeklight-taskstate-updated'));
    }
    if (changedBlocks) {
      try {
        sessionStorage.setItem('weeklight-return-to-tasks', '1');
      } catch {}
      window.location.reload();
      return true;
    }
    return false;
  }

  function renderAssignments() {
    const taskState = readTasks();
    const planner = readPlanner();
    for (const row of taskList.querySelectorAll('.weekly-task-row')) {
      const checkbox = row.querySelector('[data-weekly-check]');
      if (!checkbox) continue;
      const task = taskState.tasks.find((item) => String(item.id) === String(checkbox.dataset.weeklyCheck));
      if (!task) continue;
      let assignment = row.querySelector('.weekly-task-schedule');
      if (!assignment) {
        assignment = document.createElement('div');
        assignment.className = 'weekly-task-schedule';
        const remove = row.querySelector('[data-weekly-delete]');
        row.insertBefore(assignment, remove || null);
      }
      if (task.focusGroup === 'weekly-service-prep') {
        assignment.hidden = true;
        continue;
      }
      assignment.hidden = false;
      const block = existingById(planner, task.blockId);
      if (block) {
        const markup = `<span>${esc(blockText(block))}</span><button type="button" data-schedule-task="${esc(task.id)}">Change</button>`;
        if (assignment.innerHTML !== markup) assignment.innerHTML = markup;
      } else {
        const markup = `<span>${task.scheduleStatus === 'removed' ? 'Block removed' : task.scheduleStatus === 'needs-time' ? 'Needs an open time' : 'Assign a work block'}</span><button type="button" data-schedule-task="${esc(task.id)}">Assign</button>`;
        if (assignment.innerHTML !== markup) assignment.innerHTML = markup;
      }
    }
  }

  taskList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-schedule-task]');
    if (button) openAssignment(button.dataset.scheduleTask);
  });
  window.WeeklightTaskScheduler = Object.freeze({ assignPending: scheduleDueTasks, openAssignment });
  if (scheduleDueTasks()) return;
  new MutationObserver(() => {
    if (assignUnscheduledTasks()) return;
    renderAssignments();
  }).observe(taskList, { childList: true, subtree: true });
  if (!assignUnscheduledTasks()) renderAssignments();
})();
