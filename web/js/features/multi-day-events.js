(() => {
  const KEY = 'weeklight-multi-day-events-v1',
    esc = (value) =>
      String(value ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `event-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]');
    } catch {
      return [];
    }
  };
  let events = read();
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(events));
    window.dispatchEvent(new Event('weeklight-vacation-updated'));
  };
  const addButton = document.getElementById('week-template'),
    grid = document.getElementById('calendar-grid');
  if (!addButton || !grid) return;
  addButton.textContent = '＋ Add event';
  addButton.setAttribute('aria-label', 'Add multi-day event');
  const vacationButton = document.createElement('button');
  vacationButton.type = 'button';
  vacationButton.id = 'vacation-add-button';
  vacationButton.className = 'vacation-add-button';
  vacationButton.textContent = '＋ Add vacation';
  vacationButton.setAttribute('aria-label', 'Add vacation time');
  addButton.after(vacationButton);
  const dialog = document.createElement('dialog');
  dialog.className = 'modal multi-event-dialog';
  dialog.innerHTML =
    '<form id="multi-event-form"><div class="modal-top"><div><p class="eyebrow">PLAN ACROSS DAYS</p><h2 id="multi-event-title">Add an event</h2></div></div><label>Title<input name="title" maxlength="100" required placeholder="e.g. Christmas Eve services"></label><label>Type<select name="type"><option value="event">Multi-day event</option><option value="vacation">Vacation</option></select></label><div class="form-row"><label>Starts<input name="start" type="date" required></label><label>Ends<input name="end" type="date" required></label></div><label>Notes <span class="optional">optional</span><textarea name="notes" rows="2" maxlength="250"></textarea></label><div class="modal-actions"><button class="secondary-button" type="button" data-event-cancel>Cancel</button><button class="delete-item multi-event-delete hidden" type="button" data-event-delete>Delete</button><button class="primary-button" type="submit">Save event</button></div></form>';
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  let editing = null;
  const todayKey = () => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const openNew = (type) => {
    editing = null;
    form.reset();
    form.elements.type.value = type;
    form.elements.start.value = todayKey();
    form.elements.end.value = form.elements.start.value;
    form.elements.title.value = type === 'vacation' ? 'Vacation' : '';
    dialog.querySelector('#multi-event-title').textContent =
      type === 'vacation' ? 'Add vacation' : 'Add an event';
    dialog.querySelector('[data-event-delete]').classList.add('hidden');
    dialog.showModal();
    form.elements.title.focus();
  };
  const intercept = (type) => (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    openNew(type);
  };
  addButton.addEventListener('click', intercept('event'), true);
  vacationButton.addEventListener('click', intercept('vacation'), true);
  dialog.querySelector('[data-event-cancel]').addEventListener('click', () => dialog.close('cancel'));
  dialog.querySelector('[data-event-delete]').addEventListener('click', () => {
    if (!editing) return;
    events = events.filter((item) => item.id !== editing);
    save();
    dialog.close();
    recheckVacationBlocks();
    renderEvents(true);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const start = form.elements.start.value,
      end = form.elements.end.value;
    if (end < start) {
      window.WeeklightPlanner?.toast('End date must be on or after the start date.');
      return;
    }
    const item = {
      id: editing || uid(),
      title: form.elements.title.value.trim(),
      type: form.elements.type.value,
      start,
      end,
      notes: form.elements.notes.value.trim(),
    };
    // No duplicates on top of each other (Colby): a vacation can't overlap another vacation, and an
    // event can't overlap another event with the same name. Different events may still overlap.
    const fmt = (key) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const clash = events.find(
      (other) =>
        String(other.id) !== String(item.id) &&
        other.start <= item.end &&
        other.end >= item.start &&
        (item.type === 'vacation'
          ? other.type === 'vacation'
          : other.type !== 'vacation' && other.title.trim().toLowerCase() === item.title.toLowerCase()),
    );
    if (clash) {
      const what = item.type === 'vacation' ? 'vacation' : `"${clash.title}"`;
      const msg = `You already have ${what} on ${fmt(clash.start)}${clash.end !== clash.start ? `–${fmt(clash.end)}` : ''}. Change the dates or edit that one instead.`;
      let note = form.querySelector('.multi-event-clash');
      if (!note) {
        note = document.createElement('p');
        note.className = 'multi-event-clash';
        note.setAttribute('role', 'alert');
        form.querySelector('.modal-actions').before(note);
      }
      note.textContent = msg;
      window.WeeklightPlanner?.toast(msg);
      return;
    }
    form.querySelector('.multi-event-clash')?.remove();
    events = events.filter((existing) => String(existing.id) !== String(item.id));
    events.push(item);
    save();
    dialog.close();
    recheckVacationBlocks();
    renderEvents(true);
  });
  function recheckVacationBlocks() {
    const taskState = (() => {
        try {
          return JSON.parse(localStorage.getItem('weeklight-weekly-tasks-v1') || '{}');
        } catch {
          return {};
        }
      })(),
      planner = (() => {
        try {
          return JSON.parse(localStorage.getItem('weeklight-planner-v1') || '{}');
        } catch {
          return {};
        }
      })();
    taskState.tasks ||= [];
    planner.blocks ||= [];
    const vacations = events.filter((item) => item.type === 'vacation');
    let changed = false;
    for (const task of taskState.tasks) {
      if (task.frequency !== 'once' || task.done || !task.blockId) continue;
      const block = planner.blocks.find(
        (item) =>
          String(item.id) === String(task.blockId) &&
          String(item.notes || '').includes(`Weeklight task schedule:${task.id}`),
      );
      if (block && vacations.some((v) => v.start <= block.date && v.end >= block.date)) {
        planner.blocks = planner.blocks.filter((item) => String(item.id) !== String(block.id));
        delete task.blockId;
        task.scheduleStatus = 'pending';
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem('weeklight-planner-v1', JSON.stringify(planner));
      localStorage.setItem('weeklight-weekly-tasks-v1', JSON.stringify(taskState));
      try {
        sessionStorage.setItem('weeklight-return-to-tasks', '1');
      } catch {}
    }
    window.WeeklightTaskScheduler?.assignPending();
    if (changed) setTimeout(() => window.location.reload(), 250);
  }
  function visibleDate(header) {
    if (header?.dataset.date) return header.dataset.date;
    const label = header?.querySelector('.day-date')?.textContent?.trim() || '',
      year =
        (document.getElementById('week-title')?.textContent.match(/(20\d{2})\s*$/) || [])[1] ||
        String(new Date().getFullYear()),
      date = new Date(`${label} ${year} 12:00:00`);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  function renderEvents(force = false) {
    if (!force && grid.querySelectorAll('.multi-event-cell').length) return;
    const timeIndex = [...grid.children].findIndex((el) => el.classList.contains('time-column'));
    if (timeIndex < 2) return;
    const headers = [...grid.children].slice(0, timeIndex),
      dayHeaders = headers.slice(1);
    grid.querySelectorAll('.multi-event-spacer,.multi-event-cell').forEach((el) => el.remove());
    const fragment = document.createDocumentFragment(),
      spacer = document.createElement('div');
    spacer.className = 'multi-event-spacer';
    fragment.append(spacer);
    dayHeaders.forEach((header) => {
      const date = visibleDate(header),
        cell = document.createElement('div');
      cell.className = 'multi-event-cell';
      const list = events
        .filter((item) => date && item.start <= date && item.end >= date)
        .sort((a, b) => a.start.localeCompare(b.start));
      cell.innerHTML = list
        .map(
          (item) =>
            `<button type="button" class="multi-event-chip ${item.type === 'vacation' ? 'vacation-chip' : ''}" data-event-edit="${esc(item.id)}" title="${esc(item.title)}${item.type === 'vacation' ? ' · Vacation' : ''}">${esc(item.title)}</button>`,
        )
        .join('');
      fragment.append(cell);
    });
    headers.at(-1).after(fragment);
    applyVacationBlockVisibility();
  }
  function applyVacationBlockVisibility() {
    const headers = [...grid.querySelectorAll('.grid-day')];
    for (const column of grid.querySelectorAll('.day-column')) {
      const index = headers.length === 1 ? 0 : Number(column.dataset.day || 0) - 1,
        date = visibleDate(headers[index]),
        onVacation = events.some(
          (item) => item.type === 'vacation' && date && item.start <= date && item.end >= date,
        );
      for (const blockButton of column.querySelectorAll('.schedule-block[data-edit-block]')) {
        const locked =
          blockButton.classList.contains('meeting-locked') ||
          blockButton.querySelector('.meeting-anchor-badge');
        blockButton.classList.toggle('vacation-hidden-block', Boolean(onVacation && !locked));
      }
    }
  }
  const observer = new MutationObserver(() => {
    renderEvents();
    applyVacationBlockVisibility();
  });
  observer.observe(grid, { childList: true, subtree: true });
  grid.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-event-edit]');
    if (!chip) return;
    const item = events.find((row) => String(row.id) === chip.dataset.eventEdit);
    if (!item) return;
    editing = String(item.id);
    form.elements.title.value = item.title;
    form.elements.type.value = item.type;
    form.elements.start.value = item.start;
    form.elements.end.value = item.end;
    form.elements.notes.value = item.notes || '';
    dialog.querySelector('#multi-event-title').textContent =
      item.type === 'vacation' ? 'Edit vacation' : 'Edit event';
    dialog.querySelector('[data-event-delete]').classList.remove('hidden');
    dialog.showModal();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === KEY) {
      events = read();
      renderEvents(true);
      recheckVacationBlocks();
    }
  });
  window.addEventListener('weeklight-vacation-updated', applyVacationBlockVisibility);
  window.WeeklightEvents = Object.freeze({ getAll: () => events.map((item) => ({ ...item })) });
  renderEvents();
})();
