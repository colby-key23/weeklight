(() => {
  const KEY = 'weeklight-planner-v1',
    EVENT_KEY = 'weeklight-multi-day-events-v1';
  const form = document.getElementById('block-form'),
    dialog = document.getElementById('block-dialog'),
    grid = document.getElementById('calendar-grid');
  if (!form || !dialog || !grid) return;
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const localKey = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const parseDate = (value) => {
    const [y, m, d] = String(value || '')
      .split('-')
      .map(Number);
    return y && m && d ? new Date(y, m - 1, d, 12) : null;
  };
  const addDays = (value, n) => {
    const date = parseDate(value);
    date.setDate(date.getDate() + n);
    return localKey(date);
  };
  const weekDay = (value) => {
    const date = parseDate(value);
    return date ? ((date.getDay() + 6) % 7) + 1 : 1;
  };
  const minute = (value) => {
    const [h, m] = String(value || '0:0')
      .split(':')
      .map(Number);
    return h * 60 + m;
  };
  const time = (value) =>
    `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  const clock = (value) => {
    const n = minute(value),
      h = Math.floor(n / 60);
    return `${h % 12 || 12}:${String(n % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `block-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const read = () => {
    try {
      const state = JSON.parse(localStorage.getItem(KEY) || '{}');
      state.blocks ||= [];
      return state;
    } catch {
      return { blocks: [] };
    }
  };
  const readEvents = () => {
    try {
      return JSON.parse(localStorage.getItem(EVENT_KEY) || '[]');
    } catch {
      return [];
    }
  };
  const durationOptions = [
    [15, '15 Minutes'],
    [30, '30 Minutes'],
    [45, '45 Minutes'],
    [60, '1 Hour'],
    [75, '1 Hour 15 Minutes'],
    [90, '1 Hour 30 Minutes'],
    [105, '1 Hour 45 Minutes'],
    [120, '2 Hours'],
    [150, '2 Hours 30 Minutes'],
    [180, '3 Hours'],
    [240, '4 Hours'],
    [300, '5 Hours'],
    [360, '6 Hours'],
  ];
  const dateInput = form.elements.date,
    dayInput = form.elements.day,
    endInput = form.elements.end,
    startInput = form.elements.start;
  const dayLabel = dayInput.closest('label');
  if (dayLabel) dayLabel.classList.add('block-hidden-field');
  const endLabel = endInput.closest('label');
  if (endLabel) endLabel.classList.add('block-hidden-field');
  const dateLabel = dateInput.closest('label');
  if (dateLabel) {
    const optional = dateLabel.querySelector('.optional');
    if (optional) optional.remove();
    dateLabel.firstChild.textContent = 'Calendar date';
  }
  dateInput.required = true;
  const durationLabel = document.createElement('label');
  durationLabel.className = 'block-duration-label';
  durationLabel.innerHTML = `Length<select name="duration" required>${durationOptions.map(([value, label]) => `<option value="${value}"${value === 60 ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
  endLabel.after(durationLabel);
  const colorLabel = form.elements.category.closest('label');
  const repeatLabel = document.createElement('label');
  repeatLabel.className = 'block-repeat-label';
  repeatLabel.innerHTML =
    '<span>Repeat</span><select name="repeat"><option value="none">Does not repeat</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>';
  colorLabel.after(repeatLabel);
  const lockLabel = document.createElement('label');
  lockLabel.className = 'block-meeting-lock';
  lockLabel.innerHTML =
    '<input type="checkbox" name="meetingLocked"><span><b>Meeting (locked)</b><small>Keep its time fixed so other blocks move around it.</small></span>';
  form.querySelector('.form-row')?.after(lockLabel);
  const lockInput = form.elements.meetingLocked;
  const dateAndDuration = [
    dateInput,
    startInput,
    form.elements.duration,
    form.elements.repeat,
    dayInput,
    endInput,
  ];
  let lockedScheduleSnapshot = null;
  const applyLockState = () => {
    const editing = document.getElementById('block-form-title')?.textContent?.startsWith('Edit'),
      locked = Boolean(lockInput.checked);
    form.classList.toggle('meeting-time-locked', locked);
    lockLabel.classList.toggle('meeting-locked-active', locked);
    if (locked && !lockedScheduleSnapshot)
      lockedScheduleSnapshot = dateAndDuration.map((input) => input.value);
  };
  lockInput.addEventListener('change', () => {
    lockedScheduleSnapshot = lockInput.checked ? dateAndDuration.map((input) => input.value) : null;
    applyLockState();
  });
  // Choosing the Meetings label locks the block automatically. Switching away undoes an automatic lock.
  let autoLocked = false;
  form.elements.category.addEventListener('change', () => {
    if ((window.WeeklightLabels ? window.WeeklightLabels.isLock(form.elements.category.value) : form.elements.category.value === 'blue')) {
      if (!lockInput.checked) {
        lockInput.checked = true;
        autoLocked = true;
      }
    } else if (autoLocked) {
      lockInput.checked = false;
      autoLocked = false;
    }
    applyLockState();
  });
  lockInput.addEventListener('change', () => (autoLocked = false));
  form.querySelectorAll('button[value="cancel"]').forEach((button) =>
    button.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        dialog.close('cancel');
      },
      true,
    ),
  );
  const startLabel = startInput.closest('label');
  if (startLabel) {
    startLabel.firstChild.textContent = 'Start time';
    startInput.value = '08:30';
  }
  let clickedBlockId = null,
    clickedDate = '',
    bypassConflict = false;
  const today = () => localKey(new Date());
  const parseHeaderDate = (day) => {
    const header = [...grid.querySelectorAll('.grid-day')][Number(day) - 1];
    if (header?.dataset.date) return header.dataset.date;
    const label = header?.querySelector('.day-date')?.textContent?.trim();
    const year =
      (document.getElementById('week-title')?.textContent.match(/(20\d{2})\s*$/) || [])[1] ||
      String(new Date().getFullYear());
    const date = label ? new Date(`${label} ${year} 12:00:00`) : null;
    return date && !Number.isNaN(date.getTime()) ? localKey(date) : today();
  };
  const setDialogDefaults = () => {
    if (!dialog.open) return;
    const editing = document.getElementById('block-form-title')?.textContent?.startsWith('Edit');
    const state = read(),
      existing = editing ? state.blocks.find((block) => String(block.id) === String(clickedBlockId)) : null;
    autoLocked = false;
    if (existing) {
      lockedScheduleSnapshot = null;
      clickedDate =
        existing.seriesStartDate || existing.date || clickedDate || parseHeaderDate(existing.day) || today();
      if (existing.repeat === 'monthly' && existing.seriesId) {
        const first = state.blocks
          .filter((item) => String(item.seriesId) === String(existing.seriesId) && item.date)
          .map((item) => item.date)
          .sort()[0];
        if (first) clickedDate = first;
      }
      dateInput.value = clickedDate;
      form.elements.repeat.value = existing.repeat || (!existing.date ? 'weekly' : 'none');
      const duration = Math.max(15, minute(existing.end) - minute(existing.start));
      form.elements.duration.value = String(durationOptions.some(([v]) => v === duration) ? duration : 60);
      lockInput.checked = Boolean(
        existing.isMeeting || existing.locked || /\bmeeting\b/i.test(existing.title || ''),
      );
    } else {
      lockedScheduleSnapshot = null;
      dateInput.value = clickedDate || today();
      form.elements.repeat.value = 'none';
      form.elements.duration.value = '60';
      lockInput.checked = (window.WeeklightLabels ? window.WeeklightLabels.isLock(form.elements.category.value) : form.elements.category.value === 'blue');
      autoLocked = lockInput.checked;
    }
    applyLockState();
  };
  new MutationObserver(setDialogDefaults).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  document.getElementById('add-button')?.addEventListener(
    'click',
    () => {
      clickedBlockId = null;
      clickedDate = today();
      bypassConflict = false;
      setTimeout(setDialogDefaults, 0);
    },
    true,
  );
  grid.addEventListener(
    'click',
    (event) => {
      const target = event.target.closest('[data-edit-block]');
      if (!target) return;
      clickedBlockId = target.dataset.editBlock;
      const state = read(),
        block = state.blocks.find((item) => String(item.id) === String(clickedBlockId));
      clickedDate =
        block?.date || parseHeaderDate(target.closest('.day-column')?.dataset.day || block?.day || 1);
      bypassConflict = false;
      setTimeout(setDialogDefaults, 0);
    },
    true,
  );
  grid.addEventListener(
    'dblclick',
    (event) => {
      const column = event.target.closest('.day-column');
      if (!column) return;
      clickedBlockId = null;
      clickedDate = parseHeaderDate(column.dataset.day || 1);
      bypassConflict = false;
      setTimeout(setDialogDefaults, 0);
    },
    true,
  );
  const visibleDate = (header) => {
    if (header?.dataset.date) return header.dataset.date;
    const label = header?.querySelector('.day-date')?.textContent?.trim() || '',
      year =
        (document.getElementById('week-title')?.textContent.match(/(20\d{2})\s*$/) || [])[1] ||
        String(new Date().getFullYear()),
      date = label ? new Date(`${label} ${year} 12:00:00`) : null;
    return date && !Number.isNaN(date.getTime()) ? localKey(date) : '';
  };
  const filterWeeklyBeforeStart = () => {
    const state = read();
    for (const button of grid.querySelectorAll('.schedule-block[data-edit-block]')) {
      const block = state.blocks.find((item) => String(item.id) === String(button.dataset.editBlock));
      if (!block || block.repeat !== 'weekly' || !block.seriesStartDate) continue;
      const day = Number(button.closest('.day-column')?.dataset.day || 1),
        header = [...grid.querySelectorAll('.grid-day')][day - 1],
        date = visibleDate(header);
      button.hidden = Boolean(date && date < block.seriesStartDate);
    }
  };
  new MutationObserver(filterWeeklyBeforeStart).observe(grid, { childList: true, subtree: true });
  filterWeeklyBeforeStart();
  const migrateMeetingLocks = () => {
    const state = read();
    let changed = false;
    for (const block of state.blocks) {
      if (/\bmeeting\b/i.test(block.title || '') && !block.isMeeting) {
        block.isMeeting = true;
        block.locked = true;
        changed = true;
      }
    }
    if (changed) localStorage.setItem(KEY, JSON.stringify(state));
  };
  migrateMeetingLocks();
  const style = document.createElement('style');
  style.textContent =
    '.block-hidden-field{display:none!important}#block-form .form-row:has(.block-duration-label),#block-form .form-row:has(.block-repeat-label){grid-template-columns:repeat(2,minmax(0,1fr))}#block-form .block-duration-label select,#block-form .block-repeat-label select{display:block;width:100%;margin-top:6px;min-height:38px;border:1px solid #343b36;border-radius:8px;background:#141716;color:#eef0eb;padding:8px 10px;font-size:12px}.block-meeting-lock{display:flex!important;align-items:center;gap:10px;margin:10px 0 14px;padding:10px 12px;border:1px solid #39443d;border-radius:9px;background:#1a201c}.block-meeting-lock input{width:16px;height:16px;accent-color:#a5bca9}.block-meeting-lock b,.block-meeting-lock small{display:block}.block-meeting-lock b{font-size:12px;color:#dce4dc}.block-meeting-lock small{font-size:10px;color:#92a096;margin-top:3px}.meeting-time-locked [name=date],.meeting-time-locked [name=start],.meeting-time-locked [name=duration],.meeting-time-locked [name=repeat]{opacity:.58;cursor:not-allowed}.meeting-locked-active{opacity:.78}.meeting-anchor-badge{display:inline-block;margin-left:5px;padding:2px 5px;border:1px solid #655c44;border-radius:5px;color:#d3c18f;font-size:8px}.conflict-dialog{width:min(440px,calc(100% - 28px));padding:0;border:1px solid #37403a;border-radius:14px;background:#171a19;color:#eef0eb;box-shadow:0 18px 60px #0009}.conflict-dialog::backdrop{background:#0009;backdrop-filter:blur(3px)}.conflict-dialog form{padding:18px}.conflict-dialog h2{font-size:18px;margin:2px 0 8px}.conflict-dialog p{font-size:12px;color:#aab3ab;line-height:1.5}.conflict-choice-list{display:grid;gap:8px;margin:14px 0}.conflict-choice{width:100%;text-align:left;border:1px solid #39433c;border-radius:9px;background:#202622;color:#e0e7e0;padding:10px 12px;cursor:pointer}.conflict-choice:hover{border-color:#778a78;background:#272f29}.conflict-choice b,.conflict-choice small{display:block}.conflict-choice b{font-size:12px}.conflict-choice small{margin-top:3px;color:#a1aea3;font-size:10px}.conflict-empty{font-size:11px;color:#c6a689;padding:12px;border:1px solid #514536;border-radius:8px;background:#29231d}';
  document.head.append(style);
  const lockMeetingBadges = () => {
    const state = read();
    for (const button of grid.querySelectorAll('.schedule-block[data-edit-block]')) {
      const block = state.blocks.find((item) => String(item.id) === String(button.dataset.editBlock));
      if (!block) continue;
      const locked = Boolean(block.isMeeting || block.locked);
      button.classList.toggle('meeting-locked', locked);
      if (locked && !button.querySelector('.meeting-anchor-badge'))
        button.insertAdjacentHTML('beforeend', '<span class="meeting-anchor-badge">LOCKED MEETING</span>');
    }
  };
  new MutationObserver(lockMeetingBadges).observe(grid, { childList: true, subtree: true });
  lockMeetingBadges();
  const conflictDialog = document.createElement('dialog');
  conflictDialog.className = 'conflict-dialog';
  conflictDialog.innerHTML =
    '<form method="dialog"><p class="eyebrow">SCHEDULE CONFLICT</p><h2>Choose another time</h2><p class="conflict-explanation"></p><div class="conflict-choice-list"></div><div class="modal-actions"><button type="button" class="secondary-button" data-conflict-cancel>Cancel</button><button type="button" class="secondary-button" data-conflict-keep>Keep this time anyway</button></div></form>';
  document.body.append(conflictDialog);
  conflictDialog
    .querySelector('[data-conflict-cancel]')
    .addEventListener('click', () => conflictDialog.close('cancel'));
  conflictDialog.querySelector('[data-conflict-keep]').addEventListener('click', () => {
    conflictDialog.close('keep');
    bypassConflict = true;
    form.requestSubmit();
  });
  const occurrenceDates = (date, repeat) => {
    if (repeat === 'weekly') {
      const dates = [];
      for (let n = 0; n < 371; n++) {
        const d = addDays(date, n);
        if (weekDay(d) === weekDay(date)) dates.push(d);
      }
      return dates;
    }
    if (repeat === 'monthly') {
      const dates = [],
        first = parseDate(date),
        target = first.getDate();
      for (let offset = 0; offset < 24; offset++) {
        const month = new Date(first.getFullYear(), first.getMonth() + offset, 1, 12),
          last = new Date(month.getFullYear(), month.getMonth() + 1, 0, 12).getDate();
        month.setDate(Math.min(target, last));
        dates.push(localKey(month));
      }
      return dates;
    }
    return [date];
  };
  const blockDates = (block, from, to) => {
    if (block.repeat === 'weekly' && !block.date) {
      const start = block.seriesStartDate || from,
        dates = [];
      let current = start > from ? start : from;
      while (current <= to) {
        if (weekDay(current) === Number(block.day || 1)) dates.push(current);
        current = addDays(current, 1);
      }
      return dates;
    }
    if (block.seriesId && block.repeat === 'monthly' && block.date === null) return [];
    if (block.date) return block.date >= from && block.date <= to ? [block.date] : [];
    return [];
  };
  const dayEvent = (date) => readEvents().find((item) => item.start <= date && item.end >= date) || null;
  const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && aEnd > bStart;
  const conflictAt = (candidateStart, duration, date, state, ignoreId, ignoreSeries, existing) => {
    // When editing, anything that already overlapped this block on this date is not a new conflict.
    const existingHere = existing && blockDates(existing, date, date).includes(date);
    const alreadyOverlapped = (block) =>
      existingHere &&
      overlaps(minute(existing.start), minute(existing.end), minute(block.start), minute(block.end));
    const allDay = existingHere ? null : dayEvent(date);
    if (allDay)
      return {
        title: allDay.title || (allDay.type === 'vacation' ? 'Vacation' : 'Scheduled event'),
        start: '08:30',
        end: '15:00',
        date,
        vacation: allDay.type === 'vacation',
        allDay: true,
      };
    const hits = [];
    for (const block of state.blocks) {
      if (
        String(block.id) === String(ignoreId) ||
        (ignoreSeries && String(block.seriesId || block.id) === String(ignoreSeries))
      )
        continue;
      const dates = blockDates(block, date, date);
      if (!dates.includes(date)) continue;
      if (alreadyOverlapped(block)) continue;
      if (overlaps(candidateStart, candidateStart + duration, minute(block.start), minute(block.end)))
        hits.push({
          title: block.title || 'Scheduled block',
          start: block.start,
          end: block.end,
          date,
          meeting: Boolean(block.isMeeting || block.locked),
          block,
        });
    }
    // Report a locked meeting first, since those can't be overlapped.
    if (hits.length) return hits.find((hit) => hit.meeting) || hits[0];
    return null;
  };
  const allConflicts = (date, repeat, start, duration, state, existing) => {
    for (const day of occurrenceDates(date, repeat)) {
      const hit = conflictAt(
        start,
        duration,
        day,
        state,
        existing?.id,
        existing?.seriesId || (!existing?.date ? existing?.id : null),
        existing,
      );
      if (hit) return hit;
    }
    return null;
  };
  const suggestTimes = (conflict, duration, date, repeat, state, existing) => {
    const results = [],
      used = new Set(),
      beforeStart = minute(conflict.start),
      afterStart = minute(conflict.end);
    const candidates = [];
    for (let gap = 0; gap <= 300; gap += 15) {
      candidates.push({ start: beforeStart - duration - gap, side: 'before' });
      candidates.push({ start: afterStart + gap, side: 'after' });
    }
    for (const item of candidates) {
      if (item.start < 510 || item.start + duration > 900 || used.has(item.start)) continue;
      used.add(item.start);
      if (allConflicts(date, repeat, item.start, duration, state, existing)) continue;
      const side =
        item.side === 'before'
          ? `Before ${conflict.title}’s original time`
          : `After ${conflict.title}’s original time`;
      results.push({
        start: item.start,
        label: `${clock(time(item.start))}–${clock(time(item.start + duration))}`,
        side,
      });
      if (results.length === 5) break;
    }
    return results;
  };
  const suggestDates = (conflict, duration, date, repeat, state, existing) => {
    if (!conflict.allDay) return [];
    const results = [];
    for (const offset of [-2, -1, 1, 2, 3, 4, -3]) {
      const candidateDate = addDays(conflict.date, offset);
      if (
        candidateDate === date ||
        dayEvent(candidateDate) ||
        allConflicts(candidateDate, repeat, minute(startInput.value), duration, state, existing)
      )
        continue;
      const before = candidateDate < conflict.date,
        weekday = parseDate(candidateDate).toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
        thing = conflict.vacation ? 'day off' : 'event';
      results.push({
        date: candidateDate,
        label: `${before ? 'Before' : 'After'} ${thing} · ${weekday} · ${clock(startInput.value)}–${clock(time(minute(startInput.value) + duration))}`,
      });
      if (results.length === 5) break;
    }
    return results;
  };
  const showConflict = (conflict, date, repeat, start, duration, state, existing) => {
    const explanation = conflict.allDay
      ? `That date is covered by ${conflict.vacation ? 'your day off' : '“' + conflict.title + '”'}. Choose a different date or cancel this event.`
      : `This overlaps ${conflict.meeting ? 'locked meeting' : '“' + conflict.title + '”'} at ${clock(conflict.start)}–${clock(conflict.end)}. Here are nearby open times, labeled relative to its original time.`;
    conflictDialog.querySelector('.conflict-explanation').textContent = explanation;
    const options = suggestTimes(conflict, duration, date, repeat, state, existing),
      dateOptions = suggestDates(conflict, duration, date, repeat, state, existing),
      list = conflictDialog.querySelector('.conflict-choice-list');
    list.innerHTML = options.length
      ? options
          .map(
            (item, index) =>
              `<button type="button" class="conflict-choice" data-suggested-start="${item.start}"><b>${index + 1}. ${item.label}</b><small>${esc(item.side)} · ${esc(conflict.title)} (${clock(conflict.start)})</small></button>`,
          )
          .join('')
      : dateOptions.length
        ? dateOptions
            .map(
              (item, index) =>
                `<button type="button" class="conflict-choice" data-suggested-date="${item.date}"><b>${index + 1}. ${esc(item.label)}</b><small>Move this block; the vacation and all other blocks stay where they are.</small></button>`,
            )
            .join('')
        : '<div class="conflict-empty">No nearby open time is available across all repeat dates. Adjust the date, duration, or recurrence.</div>';
    list.querySelectorAll('[data-suggested-start]').forEach((button) =>
      button.addEventListener('click', () => {
        startInput.value = time(Number(button.dataset.suggestedStart));
        conflictDialog.close('selected');
        bypassConflict = true;
        form.requestSubmit();
      }),
    );
    list.querySelectorAll('[data-suggested-date]').forEach((button) =>
      button.addEventListener('click', () => {
        dateInput.value = button.dataset.suggestedDate;
        clickedDate = dateInput.value;
        conflictDialog.close('selected');
        bypassConflict = true;
        form.requestSubmit();
      }),
    );
    conflictDialog.querySelector('[data-conflict-keep]').hidden = Boolean(
      conflict.allDay || conflict.meeting,
    );
    conflictDialog.showModal();
  };
  dialog.addEventListener(
    'click',
    (event) => {
      if (!event.target.closest('#block-delete') || !clickedBlockId) return;
      const state = read(),
        block = state.blocks.find((item) => String(item.id) === String(clickedBlockId));
      if (!block?.seriesId) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      state.blocks = state.blocks.filter((item) => String(item.seriesId) !== String(block.seriesId));
      localStorage.setItem(KEY, JSON.stringify(state));
      dialog.close();
      window.location.reload();
    },
    true,
  );
  form.addEventListener(
    'submit',
    (event) => {
      if (event.submitter?.value === 'cancel') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const title = form.elements.title.value.trim(),
        date = dateInput.value,
        start = startInput.value,
        duration = Number(form.elements.duration.value) || 60,
        repeat = form.elements.repeat.value;
      if (!title || !date || !start) {
        window.WeeklightPlanner?.toast('Add a title, calendar date, and start time.');
        return;
      }
      const startMinute = minute(start),
        endMinute = startMinute + duration;
      if (endMinute > 1439) {
        window.WeeklightPlanner?.toast('That duration extends past midnight. Choose an earlier start time.');
        return;
      }
      const state = read(),
        editing = document.getElementById('block-form-title')?.textContent?.startsWith('Edit'),
        existing = editing ? state.blocks.find((block) => String(block.id) === String(clickedBlockId)) : null;
      const isMeeting = Boolean(lockInput.checked || /\bmeeting\b/i.test(title));
      if (!bypassConflict) {
        const conflict = allConflicts(date, repeat, startMinute, duration, state, existing);
        if (conflict) {
          showConflict(conflict, date, repeat, startMinute, duration, state, existing);
          return;
        }
      }
      bypassConflict = false;
      const seriesId = existing?.seriesId || (existing && !existing.date ? String(existing.id) : uid());
      const base = {
        title,
        day: weekDay(date),
        start,
        end: time(endMinute),
        category: form.elements.category.value,
        notes: form.elements.notes.value.trim(),
        isMeeting,
        locked: isMeeting,
        // Keep the tasks inside the block, and its link to Claude's weekly plan.
        ...(Array.isArray(existing?.tasks) ? { tasks: existing.tasks } : {}),
        ...(existing?.planWeek ? { planWeek: existing.planWeek, planId: existing.planId } : {}),
      };
      if (existing) {
        state.blocks = state.blocks.filter((block) =>
          existing.seriesId
            ? String(block.seriesId) !== String(existing.seriesId)
            : String(block.id) !== String(existing.id),
        );
      }
      if (repeat === 'weekly') {
        const id = existing && !existing.date ? String(existing.id) : seriesId;
        state.blocks.push({
          ...base,
          id,
          seriesId,
          repeat: 'weekly',
          seriesStartDate: date,
          date: null,
          notes: base.notes || 'Repeats weekly',
        });
      } else if (repeat === 'monthly') {
        const first = parseDate(date),
          targetDay = first.getDate();
        for (let offset = 0; offset < 120; offset++) {
          const month = new Date(first.getFullYear(), first.getMonth() + offset, 1, 12);
          const last = new Date(month.getFullYear(), month.getMonth() + 1, 0, 12).getDate();
          month.setDate(Math.min(targetDay, last));
          const occurrence = localKey(month);
          state.blocks.push({
            ...base,
            id: offset === 0 && existing && !existing.seriesId ? String(existing.id) : uid(),
            seriesId,
            repeat: 'monthly',
            date: occurrence,
            day: weekDay(occurrence),
            notes: base.notes || 'Repeats monthly',
          });
        }
      } else {
        state.blocks.push({
          ...base,
          id: existing && !existing.seriesId ? String(existing.id) : uid(),
          date,
          repeat: 'none',
          notes: base.notes,
        });
      }
      localStorage.setItem(KEY, JSON.stringify(state));
      dialog.close();
      window.location.reload();
    },
    true,
  );
})();
