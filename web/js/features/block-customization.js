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
    '<span>Repeat</span><select name="repeat"><option value="none">Does not repeat</option><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="monthly">Monthly</option></select>';
  colorLabel.after(repeatLabel);
  const Series = window.WeeklightSeries;
  // Location (optional): Apple Maps suggestions; off-campus places get travel time.
  const Travel = window.WeeklightTravel;
  const locationLabel = document.createElement('label');
  locationLabel.className = 'block-location-label';
  locationLabel.innerHTML = 'Location <span class="optional">optional · blank means campus</span><input name="location" type="text" maxlength="240" placeholder="Search a place or address">';
  form.elements.title.closest('label')?.after(locationLabel);
  const locationInput = form.elements.location;
  Travel?.picker(locationInput);
  const endsLabel = document.createElement('label');
  endsLabel.className = 'block-ends-label';
  endsLabel.innerHTML = 'Ends on <span class="optional">optional</span><input name="seriesEnd" type="date">';
  repeatLabel.after(endsLabel);
  const seriesEndInput = form.elements.seriesEnd;
  const showEnds = () => {
    endsLabel.hidden = form.elements.repeat.value === 'none';
  };
  form.elements.repeat.addEventListener('change', showEnds);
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
    bypassConflict = false,
    editScope = null; // for a repeating block: 'one' or 'after'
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
    // The iPhone's touch-and-hold popup opens a block without a click on the grid.
    if (editing && typeof editingBlock !== 'undefined' && editingBlock != null) clickedBlockId = String(editingBlock);
    const state = read(),
      existing = editing ? state.blocks.find((block) => String(block.id) === String(clickedBlockId)) : null;
    autoLocked = false;
    if (existing) {
      lockedScheduleSnapshot = null;
      clickedDate = existing.date || clickedDate || parseHeaderDate(existing.day) || today();
      dateInput.value = clickedDate;
      form.elements.repeat.value = existing.seriesId && Series.isRepeat(existing.repeat) ? existing.repeat : 'none';
      seriesEndInput.value = existing.seriesEnd || '';
      Travel?.setPlace(locationInput, existing.location || null);
      const duration = Math.max(15, minute(existing.end) - minute(existing.start));
      form.elements.duration.value = String(durationOptions.some(([v]) => v === duration) ? duration : 60);
      lockInput.checked = Boolean(
        existing.isMeeting || existing.locked || /\bmeeting\b/i.test(existing.title || ''),
      );
    } else {
      lockedScheduleSnapshot = null;
      dateInput.value = clickedDate || today();
      form.elements.repeat.value = 'none';
      seriesEndInput.value = '';
      Travel?.setPlace(locationInput, null);
      form.elements.duration.value = '60';
      lockInput.checked = (window.WeeklightLabels ? window.WeeklightLabels.isLock(form.elements.category.value) : form.elements.category.value === 'blue');
      autoLocked = lockInput.checked;
    }
    editScope = null;
    showEnds();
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
    '<form method="dialog"><p class="eyebrow">SCHEDULE CONFLICT</p><h2>These overlap</h2><p class="conflict-explanation"></p><div class="conflict-choice-list"></div><div class="modal-actions"><button type="button" class="secondary-button" data-conflict-cancel>Cancel</button><button type="button" class="secondary-button" data-conflict-keep>Keep this time anyway</button></div></form>';
  document.body.append(conflictDialog);
  conflictDialog
    .querySelector('[data-conflict-cancel]')
    .addEventListener('click', () => conflictDialog.close('cancel'));
  conflictDialog.querySelector('[data-conflict-keep]').addEventListener('click', () => {
    conflictDialog.close('keep');
    bypassConflict = true;
    form.requestSubmit();
  });
  // The dates a new or changed block will land on, for the conflict check (up to a year ahead).
  const occurrenceDates = (date, repeat) => {
    if (!Series.isRepeat(repeat)) return [date];
    const yearOut = addDays(date, 366),
      end = seriesEndInput.value && seriesEndInput.value < yearOut ? seriesEndInput.value : yearOut;
    return Series.dates(date, repeat, end);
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
      const drive = Math.max(0, Number(block.travel?.minutes) || 0); // driving there is busy too
      if (overlaps(candidateStart, candidateStart + duration, minute(block.start) - drive, minute(block.end)))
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
  // ---- Work time vs personal time (Colby): something set in work hours only moves to other work
  // hours, and something set in personal time only moves to other personal time. Work hours come
  // from "Work hours & preferences" (saved on this device by week-plan.js). ----
  const DEFAULT_HOURS = {
    1: { start: '08:30', end: '15:00' },
    2: { start: '08:30', end: '15:00' },
    3: { start: '08:30', end: '15:00' },
    4: { start: '08:30', end: '15:00' },
    7: { start: '07:30', end: '11:30' },
  };
  const PERSONAL = [7 * 60, 22 * 60]; // personal time is offered from 7 AM to 10 PM
  const workHours = (date) => {
    let hours = null;
    try {
      hours = JSON.parse(localStorage.getItem('weeklight-work-hours-v1') || 'null');
    } catch {}
    const h = (hours || DEFAULT_HOURS)[weekDay(date)];
    return h?.start && h?.end ? [minute(h.start), minute(h.end)] : null;
  };
  const timeKind = (date, start) => {
    const w = workHours(date);
    return w && start >= w[0] && start < w[1] ? 'work' : 'personal';
  };
  const fitsKind = (date, s, d, kind) => {
    const w = workHours(date);
    if (kind === 'work') return Boolean(w) && s >= w[0] && s + d <= w[1];
    return s >= PERSONAL[0] && s + d <= PERSONAL[1] && !(w && s < w[1] && s + d > w[0]);
  };
  // Up to five open start times nearest the one asked for, in the same kind of time.
  const nearbyTimes = (date, preferred, d, kind, free) => {
    const base = Math.round(preferred / 15) * 15,
      out = [];
    for (let gap = 15; gap <= 24 * 60 && out.length < 5; gap += 15)
      for (const s of [base - gap, base + gap]) {
        if (out.length >= 5 || s < 0 || s + d > 1439) continue;
        if (fitsKind(date, s, d, kind) && free(s)) out.push(s);
      }
    return out.sort((a, b) => a - b);
  };
  const dayName = (date) =>
    parseDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const span = (s, d) => `${clock(time(s))}–${clock(time(s + d))}`;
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
        thing = conflict.vacation ? 'day off' : 'event';
      results.push({
        date: candidateDate,
        label: `${before ? 'Before' : 'After'} ${thing} · ${dayName(candidateDate)} · ${clock(startInput.value)}–${clock(time(minute(startInput.value) + duration))}`,
      });
      if (results.length === 5) break;
    }
    return results;
  };
  const resubmit = (bypass) => {
    conflictDialog.close('selected');
    bypassConflict = bypass;
    form.requestSubmit();
  };
  // A conflict: first ask which one takes the spot, then offer open times for the other one.
  const showConflict = (conflict, date, repeat, start, duration, state, existing) => {
    const title = form.elements.title.value.trim() || 'This block',
      list = conflictDialog.querySelector('.conflict-choice-list'),
      explain = conflictDialog.querySelector('.conflict-explanation'),
      heading = conflictDialog.querySelector('h2'),
      keep = conflictDialog.querySelector('[data-conflict-keep]');
    if (conflict.allDay) {
      heading.textContent = 'Choose another day';
      explain.textContent = `${dayName(conflict.date)} is covered by ${conflict.vacation ? 'your vacation' : '“' + conflict.title + '”'}. Pick another day for “${title}”.`;
      const dateOptions = suggestDates(conflict, duration, date, repeat, state, existing);
      list.innerHTML = dateOptions.length
        ? dateOptions
            .map(
              (item, index) =>
                `<button type="button" class="conflict-choice" data-suggested-date="${item.date}"><b>${index + 1}. ${esc(item.label)}</b><small>Only “${esc(title)}” moves.</small></button>`,
            )
            .join('')
        : '<div class="conflict-empty">No nearby open day. Change the date or the repeat.</div>';
      list.querySelectorAll('[data-suggested-date]').forEach((button) =>
        button.addEventListener('click', () => {
          dateInput.value = button.dataset.suggestedDate;
          clickedDate = dateInput.value;
          resubmit(false);
        }),
      );
      keep.hidden = true;
      conflictDialog.showModal();
      return;
    }
    const other = conflict.block,
      otherDuration = Math.max(15, minute(conflict.end) - minute(conflict.start));
    heading.textContent = 'These overlap';
    explain.textContent = `“${title}” overlaps “${conflict.title}” on ${dayName(conflict.date)} at ${clock(conflict.start)}–${clock(conflict.end)}. Which one should take this spot?`;
    list.innerHTML =
      `<button type="button" class="conflict-choice" data-winner="new"><b>“${esc(title)}” takes this spot</b><small>Then pick a new time for “${esc(conflict.title)}”${other?.seriesId ? ' (only this one)' : ''}.</small></button>` +
      `<button type="button" class="conflict-choice" data-winner="old"><b>“${esc(conflict.title)}” keeps this spot</b><small>Then pick a new time for “${esc(title)}”.</small></button>`;
    keep.hidden = Boolean(conflict.meeting);
    keep.textContent = 'Keep both at the same time';
    const times = (winner) => {
      const moving = winner === 'old' ? title : conflict.title,
        movingStart = winner === 'old' ? start : minute(conflict.start),
        movingDuration = winner === 'old' ? duration : otherDuration,
        onDate = winner === 'old' ? date : conflict.date,
        kind = timeKind(onDate, movingStart);
      const free =
        winner === 'old'
          ? (s) => !allConflicts(date, repeat, s, duration, state, existing)
          : (s) =>
              !overlaps(s, s + otherDuration, start, start + duration) &&
              !conflictAt(s, otherDuration, conflict.date, state, other?.id, null, null);
      const options = nearbyTimes(onDate, movingStart, movingDuration, kind, free);
      heading.textContent = `New time for “${moving}”`;
      explain.textContent = `Open times in your ${kind === 'work' ? 'work hours' : 'personal time'} on ${dayName(onDate)}${winner === 'old' && Series.isRepeat(repeat) ? ', free on every repeat' : ''}:`;
      list.innerHTML = options.length
        ? options
            .map(
              (s, index) =>
                `<button type="button" class="conflict-choice" data-suggested-start="${s}"><b>${index + 1}. ${span(s, movingDuration)}</b><small>${s < movingStart ? 'Earlier' : 'Later'} than ${clock(time(movingStart))}</small></button>`,
            )
            .join('')
        : `<div class="conflict-empty">No open time left in your ${kind === 'work' ? 'work hours' : 'personal time'} that day. Change the date or length instead.</div>`;
      keep.hidden = true;
      list.querySelectorAll('[data-suggested-start]').forEach((button) =>
        button.addEventListener('click', () => {
          const s = Number(button.dataset.suggestedStart);
          if (winner === 'old') {
            startInput.value = time(s);
            return resubmit(true);
          }
          // Move the one that was already there (only that date), then check the new block again.
          const fresh = read(),
            target = fresh.blocks.find((item) => String(item.id) === String(other?.id));
          if (target) {
            target.start = time(s);
            target.end = time(s + otherDuration);
            if (target.seriesId) target.edited = true;
            localStorage.setItem(KEY, JSON.stringify(fresh));
            window.WeeklightPlanner?.toast(`Moved “${conflict.title}” to ${span(s, otherDuration)}`);
          }
          resubmit(false);
        }),
      );
    };
    list.querySelectorAll('[data-winner]').forEach((button) =>
      button.addEventListener('click', () => times(button.dataset.winner)),
    );
    conflictDialog.showModal();
  };
  // Delete: a repeating block asks only this one, this and after, or all.
  dialog.addEventListener(
    'click',
    async (event) => {
      if (!event.target.closest('#block-delete') || !clickedBlockId) return;
      const state = read(),
        block = state.blocks.find((item) => String(item.id) === String(clickedBlockId));
      if (!block?.seriesId || !Series.isRepeat(block.repeat)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const scope = await Series.askScope({
        kind: 'cancel',
        title: block.title,
        isFirst: Series.isFirst(state, block),
      });
      if (!scope) return;
      Series.remove(state, block, scope);
      localStorage.setItem(KEY, JSON.stringify(state));
      dialog.close();
      window.location.reload();
    },
    true,
  );
  form.addEventListener(
    'submit',
    async (event) => {
      if (event.submitter?.value === 'cancel') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const title = form.elements.title.value.trim(),
        date = dateInput.value,
        start = startInput.value,
        duration = Number(form.elements.duration.value) || 60,
        seriesEnd = seriesEndInput.value;
      let repeat = form.elements.repeat.value;
      if (!title || !date || !start) {
        window.WeeklightPlanner?.toast('Add a title, calendar date, and start time.');
        return;
      }
      if (Series.isRepeat(repeat) && seriesEnd && seriesEnd < date) {
        window.WeeklightPlanner?.toast('The end date has to be on or after the first date.');
        return;
      }
      const startMinute = minute(start),
        endMinute = startMinute + duration;
      if (endMinute > 1439) {
        window.WeeklightPlanner?.toast('That duration extends past midnight. Choose an earlier start time.');
        return;
      }
      let state = read();
      const editing = document.getElementById('block-form-title')?.textContent?.startsWith('Edit');
      let existing = editing ? state.blocks.find((block) => String(block.id) === String(clickedBlockId)) : null;
      const inSeries = Boolean(existing?.seriesId && Series.isRepeat(existing.repeat));
      // A change to a repeating block: only this one, or this and every one after it.
      if (inSeries && !editScope) {
        const scope = await Series.askScope({
          kind: 'change',
          title: existing.title,
          isFirst: Series.isFirst(state, existing),
        });
        if (!scope) return;
        editScope = scope;
        state = read();
        existing = state.blocks.find((block) => String(block.id) === String(clickedBlockId)) || null;
        if (!existing) return;
      }
      const checkRepeat = inSeries && editScope === 'one' ? 'none' : repeat;
      const isMeeting = Boolean(lockInput.checked || /\bmeeting\b/i.test(title));
      if (!bypassConflict) {
        const conflict = allConflicts(date, checkRepeat, startMinute, duration, state, existing);
        if (conflict) {
          showConflict(conflict, date, checkRepeat, startMinute, duration, state, existing);
          return;
        }
      }
      bypassConflict = false;
      const base = {
        title,
        day: weekDay(date),
        start,
        end: time(endMinute),
        category: form.elements.category.value,
        notes: form.elements.notes.value.trim(),
        isMeeting,
        locked: isMeeting,
        location: Travel ? Travel.getPlace(locationInput) : null,
      };
      // Tasks inside a block and its tie to Claude's weekly plan stay with that one block.
      const keepOwn = {
        ...(Array.isArray(existing?.tasks) ? { tasks: existing.tasks } : {}),
        ...(existing?.planWeek ? { planWeek: existing.planWeek, planId: existing.planId } : {}),
      };
      if (inSeries && editScope === 'one') {
        Object.assign(existing, base, { date, day: weekDay(date), edited: true });
      } else {
        let seriesId = uid();
        if (inSeries) {
          // This and every one after it: end the old series the day before, start the new one here.
          const first = Series.isFirst(state, existing);
          if (first) seriesId = String(existing.seriesId);
          Series.remove(state, existing, first ? 'all' : 'after');
        } else if (existing) {
          state.blocks = state.blocks.filter((block) => String(block.id) !== String(existing.id));
        }
        if (Series.isRepeat(repeat)) {
          const tpl = { ...base, seriesId, repeat, seriesStartDate: date, seriesEnd: seriesEnd || '' };
          const made = Series.copies(tpl, Series.dates(date, repeat, seriesEnd));
          if (made[0]) Object.assign(made[0], keepOwn);
          state.blocks.push(...made);
        } else {
          state.blocks.push({
            ...base,
            ...keepOwn,
            id: existing && !inSeries ? String(existing.id) : uid(),
            date,
            repeat: 'none',
          });
        }
      }
      editScope = null;
      localStorage.setItem(KEY, JSON.stringify(state));
      dialog.close();
      window.location.reload();
    },
    true,
  );
})();
