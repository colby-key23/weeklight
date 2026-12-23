// Calendar interactions:
// - Click an empty spot in a day to add a block starting at that time (same editor as "Add block").
// - Drag a block to move it to another time or day, in 15-minute steps. Locked meetings stay put.
// - Drag a block's top or bottom edge to stretch or shrink it, also in 15-minute steps.
(() => {
  const PLANNER_KEY = 'weeklight-planner-v1';
  // The grid runs from midnight; its height per hour changes with zoom.
  const hourPx = () => window.WeeklightGrid?.hourPx || 52;
  const DAY_START = 0;
  const SNAP = 15;
  const DRAG_THRESHOLD = 5;
  const HOLD_MS = 450; // touch and hold before a block can be dragged
  const grid = document.getElementById('calendar-grid');
  const dialog = document.getElementById('block-dialog');
  const form = document.getElementById('block-form');
  if (!grid || !dialog || !form) return;

  const pad = (n) => String(n).padStart(2, '0');
  const toTime = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const toMinutes = (value) => {
    const [h, m] = String(value || '0:0')
      .split(':')
      .map(Number);
    return h * 60 + m;
  };
  const clock = (m) => `${Math.floor(m / 60) % 12 || 12}:${pad(m % 60)} ${m >= 720 ? 'PM' : 'AM'}`;
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (key) => {
    const [y, m, d] = String(key || '')
      .split('-')
      .map(Number);
    return y && m && d ? new Date(y, m - 1, d, 12) : null;
  };
  const weekDay = (key) => ((parseKey(key).getDay() + 6) % 7) + 1;
  const toast = (message) => window.WeeklightPlanner?.toast(message);
  const read = () => {
    try {
      const state = JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
      state.blocks ||= [];
      return state;
    } catch {
      return { blocks: [] };
    }
  };
  const write = (state) => {
    localStorage.setItem(PLANNER_KEY, JSON.stringify(state));
    window.WeeklightPlanner?.refresh();
  };

  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // The date shown above a day column, e.g. "Dec 14" plus the year from the week title.
  const columnDate = (column) => {
    if (column?.dataset.date) return column.dataset.date;
    const columns = [...grid.querySelectorAll('.day-column')];
    const header = [...grid.querySelectorAll('.grid-day')][columns.indexOf(column)];
    const label = header?.querySelector('.day-date')?.textContent?.trim() || '';
    const match = label.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2})/);
    if (!match) return '';
    const month = MONTHS.indexOf(match[1].toLowerCase());
    const titleYear = Number(
      (document.getElementById('week-title')?.textContent.match(/(20\d{2})\s*$/) || [])[1],
    );
    let year = titleYear || new Date().getFullYear();
    // A week like "Dec 29 – Jan 1, 2027" names the later year; December days belong to the year before.
    if (month === 11 && /jan/i.test(document.getElementById('week-title')?.textContent || '')) year -= 1;
    return month < 0 ? '' : `${year}-${pad(month + 1)}-${pad(Number(match[2]))}`;
  };
  const minuteAt = (column, clientY) => {
    const y = clientY - column.getBoundingClientRect().top;
    const raw = DAY_START + (y / hourPx()) * 60;
    return Math.max(0, Math.min(23 * 60 + 45, Math.floor(raw / SNAP) * SNAP));
  };
  const blockById = (state, id) => state.blocks.find((b) => String(b.id) === String(id));
  const isLocked = (block) => Boolean(block?.isMeeting || block?.locked);

  // ---- Click an empty spot to add a block there ----
  let suppressClickUntil = 0;
  grid.addEventListener('click', (event) => {
    if (Date.now() < suppressClickUntil) return;
    const column = event.target.closest('.day-column');
    if (!column || event.target.closest('.schedule-block, button, a, .multi-day-event, [data-event-id]'))
      return;
    const date = columnDate(column);
    if (!date) return;
    const start = toTime(minuteAt(column, event.clientY));
    // Open the editor exactly as the "Add block" button does, then fill in the spot that was clicked.
    document.getElementById('add-button')?.click();
    setTimeout(() => {
      if (!dialog.open) return;
      form.elements.date.value = date;
      form.elements.start.value = start;
      if (form.elements.day) form.elements.day.value = String(weekDay(date));
      form.elements.date.dispatchEvent(new Event('input', { bubbles: true }));
      form.elements.title.focus();
    }, 30);
  });

  // ---- Drag blocks to move them, or drag their top/bottom edge to stretch them ----
  // The block follows the mouse and snaps to 15-minute steps as it goes.
  let drag = null;
  const scroller = () => grid.closest('.calendar-scroll');
  const snap = (minute) => Math.round(minute / SNAP) * SNAP;
  const minuteFromY = (column, y) => DAY_START + ((y - column.getBoundingClientRect().top) / hourPx()) * 60;
  const place = (element, start, end) => {
    // Same sizing as the calendar uses when it draws blocks.
    element.style.top = `${Math.max(1, ((start - DAY_START) / 60) * hourPx() + 2)}px`;
    element.style.height = `${Math.max(14, ((end - start) / 60) * hourPx() - 4)}px`;
    const label = element.querySelector('.block-time');
    if (label) label.textContent = `${clock(start)} – ${clock(end)}`;
  };

  grid.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const element = event.target.closest('.schedule-block[data-edit-block]');
    if (!element) return;
    const column = element.closest('.day-column');
    if (!column) return;
    drag = {
      element,
      mode: event.target.closest('[data-resize]')?.dataset.resize || 'move',
      id: element.dataset.editBlock,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      grabOffset: event.clientY - element.getBoundingClientRect().top,
      originColumn: column,
      active: false,
      pointerId: event.pointerId,
      touch: event.pointerType === 'touch',
      held: false,
    };
    // On a touch screen: tap opens the block; touch and hold shows all of it (see phone-layout.js),
    // and moving the finger after the hold drags it. Moving before the hold just scrolls.
    if (drag.touch) {
      const current = drag;
      current.holdTimer = setTimeout(() => {
        if (drag !== current) return;
        current.held = true;
        suppressClickUntil = Date.now() + 600;
        element.dispatchEvent(new CustomEvent('weeklight-block-hold', { bubbles: true, detail: { id: current.id } }));
      }, HOLD_MS);
      return;
    }
    // Stretching starts right away; moving waits for a small drag so a click still opens the block.
    if (drag.mode !== 'move') event.preventDefault();
  });
  // After a hold, the finger drags the block instead of scrolling the calendar.
  grid.addEventListener(
    'touchmove',
    (event) => {
      if (drag?.touch && drag.held) event.preventDefault();
    },
    { passive: false },
  );

  function update() {
    if (!drag?.active) return;
    const { lastX: x, lastY: y } = drag;
    if (drag.mode === 'move') {
      const target = document.elementsFromPoint(x, y).find((el) => el.classList?.contains('day-column'));
      const column = target || drag.column || drag.originColumn;
      if (column !== drag.element.parentElement) column.append(drag.element);
      drag.column = column;
      const start = Math.max(0, Math.min(24 * 60 - drag.duration, snap(minuteFromY(column, y - drag.grabOffset - 2))));
      drag.start = start;
      drag.end = start + drag.duration;
    } else {
      const column = drag.originColumn;
      drag.column = column;
      const minute = snap(minuteFromY(column, y));
      if (drag.mode === 'end') drag.end = Math.max(drag.start + SNAP, Math.min(24 * 60, minute));
      else drag.start = Math.min(drag.end - SNAP, Math.max(0, minute));
    }
    place(drag.element, drag.start, drag.end);
    showTag();
  }

  // A small time tag beside the block while it's being dragged. It disappears when the block is let go.
  let tag = null;
  function showTag() {
    if (!drag?.active) return;
    if (!tag) {
      tag = document.createElement('div');
      tag.className = 'drag-time-tag';
      tag.setAttribute('role', 'status');
      document.body.append(tag);
    }
    // Use where the block is heading, not where its short slide animation is right now.
    const column = (drag.column || drag.originColumn).getBoundingClientRect();
    const yOf = (minute) => column.top + ((minute - DAY_START) / 60) * hourPx();
    const rect = { left: column.left + 5, right: column.right - 5 };
    let y;
    if (drag.mode === 'end') {
      tag.textContent = `Ends ${clock(drag.end)}`;
      y = yOf(drag.end);
    } else if (drag.mode === 'start') {
      tag.textContent = `Starts ${clock(drag.start)}`;
      y = yOf(drag.start);
    } else {
      tag.textContent = `${clock(drag.start)} – ${clock(drag.end)}`;
      y = (yOf(drag.start) + yOf(drag.end)) / 2;
    }
    tag.dataset.mode = drag.mode;
    // Sit to the right of the block, or to the left if there's no room.
    const width = tag.offsetWidth;
    const right = rect.right + 8 + width < window.innerWidth - 4;
    tag.style.left = `${right ? rect.right + 8 : Math.max(4, rect.left - 8 - width)}px`;
    tag.style.top = `${Math.max(4, Math.min(window.innerHeight - tag.offsetHeight - 4, y - tag.offsetHeight / 2))}px`;
    tag.classList.toggle('on-left', !right);
  }
  function hideTag() {
    tag?.remove();
    tag = null;
  }

  // Scroll the calendar when the mouse is held near its top or bottom edge.
  function autoScroll() {
    if (!drag?.active) return;
    const box = scroller();
    if (box) {
      const rect = box.getBoundingClientRect();
      const edge = 48;
      let speed = 0;
      if (drag.lastY < rect.top + edge) speed = -Math.ceil((rect.top + edge - drag.lastY) / 4);
      else if (drag.lastY > rect.bottom - edge) speed = Math.ceil((drag.lastY - (rect.bottom - edge)) / 4);
      if (speed) {
        const before = box.scrollTop;
        box.scrollTop += Math.max(-24, Math.min(24, speed));
        if (box.scrollTop !== before) update();
      }
    }
    requestAnimationFrame(autoScroll);
  }

  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (!drag.active) {
      const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (drag.touch && !drag.held) {
        if (moved > 8) {
          clearTimeout(drag.holdTimer);
          drag = null; // a scroll, not a drag
        }
        return;
      }
      if (drag.mode === 'move' && moved < DRAG_THRESHOLD) return;
      if (drag.mode !== 'move' && moved < 2) return;
      const block = blockById(read(), drag.id);
      if (!block) return (drag = null);
      if (isLocked(block)) {
        toast('This meeting is locked. Open it to change its time.');
        drag = null;
        return;
      }
      drag.active = true;
      drag.block = block;
      drag.start = toMinutes(block.start);
      drag.end = Math.max(drag.start + SNAP, toMinutes(block.end));
      drag.duration = drag.end - drag.start;
      document.dispatchEvent(new CustomEvent('weeklight-block-drag'));
      drag.element.classList.add('is-dragging', drag.mode === 'move' ? 'is-moving' : 'is-resizing');
      document.body.classList.add('weeklight-dragging', drag.mode === 'move' ? 'is-moving' : 'is-resizing');
      requestAnimationFrame(autoScroll);
    }
    event.preventDefault();
    update();
  });

  const finish = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const current = drag;
    drag = null;
    clearTimeout(current.holdTimer);
    if (current.held) document.dispatchEvent(new CustomEvent('weeklight-block-release', { detail: { id: current.id, dragged: current.active } }));
    if (!current.active) {
      // A hold without a drag shouldn't also open the editor.
      if (current.held) {
        const swallow = (e) => {
          e.stopPropagation();
          e.preventDefault();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);
      }
      return;
    }
    // A drag ends with a click on the block; don't let it open the editor.
    suppressClickUntil = Date.now() + 400;
    const swallow = (e) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);
    document.body.classList.remove('weeklight-dragging', 'is-moving', 'is-resizing');
    current.element.classList.remove('is-dragging', 'is-moving', 'is-resizing');
    hideTag();
    const date = columnDate(current.column || current.originColumn);
    if (event.type === 'pointercancel' || !date || current.start == null) {
      window.WeeklightPlanner?.refresh();
      return;
    }
    setTime(current.id, date, current.start, current.end, current.mode);
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function occursOn(block, date) {
    if (block.date) return block.date === date;
    if (Number(block.day) !== weekDay(date)) return false;
    return !block.seriesStartDate || block.seriesStartDate <= date;
  }

  async function setTime(id, date, startMinute, endMinute, mode) {
    const state = read();
    const block = blockById(state, id);
    if (!block) return window.WeeklightPlanner?.refresh();
    const unchanged =
      toMinutes(block.start) === startMinute &&
      toMinutes(block.end) === endMinute &&
      (block.date ? block.date === date : Number(block.day) === weekDay(date));
    if (unchanged) return window.WeeklightPlanner?.refresh();
    // Locked meetings can't be overlapped.
    const meeting = state.blocks.find(
      (other) =>
        other !== block &&
        isLocked(other) &&
        occursOn(other, date) &&
        startMinute < toMinutes(other.end) &&
        endMinute > toMinutes(other.start),
    );
    if (meeting) {
      toast(`That overlaps the locked meeting “${meeting.title}”.`);
      return window.WeeklightPlanner?.refresh();
    }
    const oldDay = Number(block.day) || weekDay(block.date || date);
    const newStart = toTime(startMinute),
      newEnd = endMinute >= 24 * 60 ? '23:59' : toTime(endMinute);
    // A repeating block: move only this one, or this and every one after it.
    const Series = window.WeeklightSeries;
    if (block.seriesId && block.date && Series?.isRepeat(block.repeat)) {
      const scope = await Series.askScope({ kind: 'change', title: block.title, isFirst: Series.isFirst(state, block) });
      if (!scope) return window.WeeklightPlanner?.refresh();
      if (scope === 'after') {
        const dayShift = Math.round((parseKey(date) - parseKey(block.date)) / 86400000);
        Series.shiftAfter(state, block, { dayShift, start: newStart, end: newEnd });
        write(state);
        toast(`Moved this and every one after it to ${clock(startMinute)}`);
        return;
      }
      block.edited = true;
    }
    block.start = newStart;
    block.end = newEnd;
    block.day = weekDay(date);
    if (block.date) {
      block.date = date;
    } else if (block.seriesStartDate && block.day !== oldDay) {
      // Weekly block moved to another weekday: shift where the series starts by the same amount.
      const startDate = parseKey(block.seriesStartDate);
      startDate.setDate(startDate.getDate() + (block.day - oldDay));
      block.seriesStartDate = dateKey(startDate);
    }
    write(state);
    const overlap = state.blocks.find(
      (other) =>
        other !== block &&
        occursOn(other, date) &&
        startMinute < toMinutes(other.end) &&
        endMinute > toMinutes(other.start),
    );
    const repeat = '';
    const undoHint = /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘Z' : 'Ctrl+Z';
    const what =
      mode === 'move'
        ? `Moved to ${clock(startMinute)}${repeat}`
        : `Now ${clock(startMinute)} – ${clock(endMinute)}${repeat}`;
    toast(
      overlap
        ? `${what}. It overlaps “${overlap.title}”. (${undoHint} to undo)`
        : `${what} (${undoHint} to undo)`,
    );
  }

  const style = document.createElement('style');
  style.textContent =
    '.day-column{cursor:copy}.day-column .schedule-block{cursor:grab;touch-action:none}' +
    '@media (hover:none){.day-column .schedule-block{touch-action:pan-x pan-y;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}}' +
    '.schedule-block.is-dragging{cursor:grabbing;z-index:30;opacity:.92;box-shadow:0 10px 28px rgba(0,0,0,.45);transition:none!important}' +
    '.schedule-block.is-dragging{transition:top .07s ease-out,height .07s ease-out!important;filter:none!important;transform:none!important}' +
    'body.weeklight-dragging{cursor:grabbing;user-select:none;-webkit-user-select:none}' +
    'body.weeklight-dragging.is-resizing,body.weeklight-dragging.is-resizing .schedule-block{cursor:ns-resize}' +
    '.schedule-block .block-resize{position:absolute;left:0;right:0;height:7px;z-index:2;cursor:ns-resize}' +
    '.schedule-block .block-resize-top{top:0}.schedule-block .block-resize-bottom{bottom:0}' +
    '.schedule-block .block-resize-bottom::after{content:"";position:absolute;left:50%;bottom:2px;width:18px;height:3px;margin-left:-9px;border-radius:2px;background:currentColor;opacity:0;transition:opacity .15s}' +
    '.schedule-block:hover .block-resize-bottom::after,.schedule-block.is-resizing .block-resize-bottom::after{opacity:.55}' +
    '.drag-time-tag{position:fixed;z-index:1000;pointer-events:none;padding:5px 9px;border-radius:7px;background:var(--accent,#7c3aed);color:#fff;font-size:12px;font-weight:600;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.4);font-variant-numeric:tabular-nums}' +
    '.drag-time-tag::before{content:"";position:absolute;top:50%;left:-4px;width:8px;height:8px;margin-top:-4px;background:inherit;transform:rotate(45deg)}' +
    '.drag-time-tag.on-left::before{left:auto;right:-4px}' +
    '.day-column .empty-day{pointer-events:none}';
  document.head.append(style);
})();
