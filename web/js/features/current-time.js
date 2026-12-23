(() => {
  const grid = document.getElementById('calendar-grid');
  const PLANNER_KEY = 'weeklight-planner-v1';
  const UNDO_KEY = 'weeklight-block-delete-undo-v1';
  let selectedBlockId = null;
  if (!grid) return;
  const minutesFromMidnight = (date) => date.getHours() * 60 + date.getMinutes();
  const clockLabel = (date) =>
    new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date);
  const update = () => {
    grid.querySelectorAll('.now-line').forEach((line) => line.remove());
    const headers = [...grid.querySelectorAll('.grid-day')];
    const columns = [...grid.querySelectorAll('.day-column')];
    if (!headers.length || headers.length !== columns.length) return;
    const now = new Date();
    const todayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(now);
    const nowKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const index = headers.findIndex((header) =>
      header.dataset.date ? header.dataset.date === nowKey : header.querySelector('.day-date')?.textContent.trim() === todayLabel,
    );
    if (index < 0) return;
    const column = columns[index];
    const offsetMinutes = minutesFromMidnight(now);
    const hourPx = window.WeeklightGrid?.hourPx || 52;
    const top = Math.max(1, Math.min(column.clientHeight - 1, (offsetMinutes * hourPx) / 60));
    const line = document.createElement('div');
    line.className = 'now-line';
    line.style.top = `${top}px`;
    line.setAttribute('role', 'img');
    line.setAttribute('aria-label', `Current time ${clockLabel(now)}`);
    const dot = document.createElement('span');
    dot.className = 'now-line-dot';
    const label = document.createElement('span');
    label.className = 'now-time-label';
    label.textContent = `NOW · ${clockLabel(now)}`;
    line.append(dot, label);
    column.append(line);
  };
  const observer = new MutationObserver((records) => {
    const gridChanged = records.some((record) =>
      [...record.addedNodes, ...record.removedNodes].some(
        (node) => !(node.nodeType === 1 && node.classList.contains('now-line')),
      ),
    );
    if (gridChanged) update();
  });
  observer.observe(grid, { childList: true });
  document.addEventListener('visibilitychange', update);
  window.addEventListener('resize', update);
  setInterval(update, 15_000);
  update();

  // Some WebViews suppress window.confirm(), which used to leave the Delete
  // button looking clickable but doing nothing. Handle Delete directly and
  // offer a short undo window after the calendar reloads.
  document.addEventListener(
    'click',
    (event) => {
      const block = event.target.closest?.('.schedule-block[data-edit-block]');
      if (block) selectedBlockId = block.dataset.editBlock;
      if (event.target.closest?.('#add-button')) selectedBlockId = null;
    },
    true,
  );
  grid.addEventListener(
    'dblclick',
    () => {
      selectedBlockId = null;
    },
    true,
  );
  document.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('#block-delete');
      if (!button || !selectedBlockId) return;
      const planner = (() => {
        try {
          return JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
        } catch {
          return {};
        }
      })();
      planner.blocks = Array.isArray(planner.blocks) ? planner.blocks : [];
      const index = planner.blocks.findIndex((item) => String(item.id) === String(selectedBlockId));
      if (index < 0) return;
      // Repeating blocks ask "only this one / this and after / all" (repeat-series.js).
      const picked = planner.blocks[index];
      if (picked.seriesId && window.WeeklightSeries?.isRepeat(picked.repeat)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const [removed] = planner.blocks.splice(index, 1);
      localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));
      const taskState = (() => {
        try {
          return JSON.parse(localStorage.getItem('weeklight-weekly-tasks-v1') || 'null');
        } catch {
          return null;
        }
      })();
      const affectedTaskIds = [];
      if (taskState && Array.isArray(taskState.tasks)) {
        let tasksChanged = false;
        for (const task of taskState.tasks) {
          if (String(task.blockId || '') === String(removed.id)) {
            affectedTaskIds.push(String(task.id));
            task.blockId = null;
            task.scheduleStatus = 'removed';
            tasksChanged = true;
          }
        }
        if (tasksChanged) localStorage.setItem('weeklight-weekly-tasks-v1', JSON.stringify(taskState));
      }
      localStorage.setItem(
        UNDO_KEY,
        JSON.stringify({ block: removed, index, taskIds: affectedTaskIds, deletedAt: Date.now() }),
      );
      document.getElementById('block-dialog')?.close();
      window.location.reload();
    },
    true,
  );

  const undo = (() => {
    try {
      return JSON.parse(localStorage.getItem(UNDO_KEY) || 'null');
    } catch {
      return null;
    }
  })();
  if (undo?.block && Date.now() - Number(undo.deletedAt || 0) < 10_000) {
    const toast = document.createElement('div');
    toast.className = 'toast block-delete-toast';
    toast.setAttribute('role', 'status');
    const message = document.createElement('span');
    message.textContent = 'Block deleted';
    const undoButton = document.createElement('button');
    undoButton.type = 'button';
    undoButton.className = 'toast-action';
    undoButton.textContent = 'Undo';
    undoButton.addEventListener('click', () => {
      const planner = (() => {
        try {
          return JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
        } catch {
          return {};
        }
      })();
      planner.blocks = Array.isArray(planner.blocks) ? planner.blocks : [];
      if (!planner.blocks.some((item) => String(item.id) === String(undo.block.id))) {
        planner.blocks.splice(
          Math.max(0, Math.min(Number(undo.index) || 0, planner.blocks.length)),
          0,
          undo.block,
        );
        localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));
      }
      const taskState = (() => {
        try {
          return JSON.parse(localStorage.getItem('weeklight-weekly-tasks-v1') || 'null');
        } catch {
          return null;
        }
      })();
      if (taskState && Array.isArray(taskState.tasks)) {
        for (const task of taskState.tasks)
          if ((undo.taskIds || []).includes(String(task.id))) {
            task.blockId = String(undo.block.id);
            task.scheduleStatus = 'assigned';
          }
        localStorage.setItem('weeklight-weekly-tasks-v1', JSON.stringify(taskState));
      }
      localStorage.removeItem(UNDO_KEY);
      window.location.reload();
    });
    toast.append(message, undoButton);
    document.body.append(toast);
    setTimeout(() => {
      toast.remove();
      localStorage.removeItem(UNDO_KEY);
    }, 10_000);
  } else if (undo) {
    localStorage.removeItem(UNDO_KEY);
  }
})();
