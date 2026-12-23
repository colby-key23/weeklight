// Repeating blocks and meetings (Colby, 1.29.0).
// Every repeat is saved as one dated copy per occurrence, all sharing a seriesId, so each copy can be
// canceled, changed or moved by itself, and everything that reads the calendar (Month, List, conflicts,
// Claude's week plan) sees each meeting as fixed busy time on its own date. A canceled one simply
// isn't there any more, so its time is free.
//   repeat: 'weekly' | 'biweekly' | 'monthly'   seriesStartDate: first date   seriesEnd: last date or ''
// Series with no end are kept filled through AHEAD_YEARS years (through December) ahead and topped up when the app opens.
(() => {
  const KEY = 'weeklight-planner-v1';
  const AHEAD_YEARS = 5;
  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (k) => {
    const [y, m, d] = String(k || '').split('-').map(Number);
    return y && m && d ? new Date(y, m - 1, d, 12) : null;
  };
  const weekDay = (k) => ((parse(k).getDay() + 6) % 7) + 1;
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `block-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const horizon = () => key(new Date(new Date().getFullYear() + AHEAD_YEARS, 11, 31, 12));
  const KINDS = {
    weekly: 'Weekly',
    biweekly: 'Every 2 weeks',
    monthly: 'Monthly',
  };
  const isRepeat = (r) => Object.hasOwn(KINDS, r);

  // The nth occurrence of a series that starts on `start`.
  const nth = (start, repeat, n) => {
    const first = parse(start);
    if (repeat === 'monthly') {
      const day = first.getDate();
      const d = new Date(first.getFullYear(), first.getMonth() + n, 1, 12);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).getDate();
      d.setDate(Math.min(day, last));
      return key(d);
    }
    const d = new Date(first);
    d.setDate(d.getDate() + n * (repeat === 'biweekly' ? 14 : 7));
    return key(d);
  };
  // Occurrence dates from start through end (or the horizon), optionally only those after `after`.
  const dates = (start, repeat, end, { after = '', limit = 2000 } = {}) => {
    if (!start) return [];
    if (!isRepeat(repeat)) return [start];
    const stop = end && end < horizon() ? end : horizon();
    const out = [];
    for (let n = 0; n < limit; n++) {
      const d = nth(start, repeat, n);
      if (d > stop) break;
      if (d > after) out.push(d);
    }
    return out;
  };
  // What every copy in a series shares (not its tasks or its tie to one week's plan).
  const template = (block) => {
    const { id, date, day, tasks, planWeek, planId, edited, ...rest } = block;
    return rest;
  };
  // Ids come from the series and the date, so two devices filling in the same series make the same
  // copies (cloud sync joins blocks by id) instead of doubles.
  const copies = (tpl, list) =>
    list.map((date) => ({ ...tpl, id: `${tpl.seriesId}@${date}`, date, day: weekDay(date) }));

  const read = () => {
    try {
      const state = JSON.parse(localStorage.getItem(KEY) || '{}');
      state.blocks ||= [];
      return state;
    } catch {
      return { blocks: [] };
    }
  };

  // Old saves: weekly blocks were one rule with no date; monthly ones were 120 copies.
  // Turn the weekly rules into dated copies and give every series a start and a kind.
  const migrate = () => {
    const state = read();
    let changed = false;
    const out = [];
    for (const b of state.blocks) {
      if (b && b.repeat === 'weekly' && !b.date) {
        // A rule with no start date has been showing every week; start it a year back.
        const fallback = (() => {
          const d = new Date();
          d.setFullYear(d.getFullYear() - 1);
          d.setDate(d.getDate() + ((Number(b.day || 1) - (((d.getDay() + 6) % 7) + 1) + 7) % 7));
          return key(d);
        })();
        let start = b.seriesStartDate || fallback;
        // Line the start up with the rule's weekday.
        while (weekDay(start) !== Number(b.day || weekDay(start))) start = key(new Date(parse(start).getTime() + 86400000));
        const seriesId = String(b.seriesId || b.id);
        const tpl = { ...template(b), seriesId, repeat: 'weekly', seriesStartDate: start, seriesEnd: b.seriesEnd || '' };
        if (tpl.notes === 'Repeats weekly') tpl.notes = '';
        const made = copies(tpl, dates(start, 'weekly', tpl.seriesEnd));
        if (made.length) made[0].id = String(b.id); // keep the old id on the first copy
        out.push(...made);
        changed = true;
        continue;
      }
      out.push(b);
    }
    state.blocks = out;
    // Monthly copies from before: add the start date and the empty end.
    const groups = new Map();
    for (const b of state.blocks) {
      if (!b?.seriesId || !isRepeat(b.repeat) || !b.date) continue;
      const list = groups.get(String(b.seriesId)) || [];
      list.push(b);
      groups.set(String(b.seriesId), list);
    }
    for (const list of groups.values()) {
      list.sort((a, b) => a.date.localeCompare(b.date));
      const start = list[0].seriesStartDate || list[0].date;
      for (const b of list) {
        if (b.seriesStartDate !== start) {
          b.seriesStartDate = start;
          changed = true;
        }
        if (b.seriesEnd === undefined) {
          b.seriesEnd = '';
          changed = true;
        }
        if (b.notes === 'Repeats monthly') {
          b.notes = '';
          changed = true;
        }
      }
      // Keep open-ended series filled ahead.
      const head = list[0];
      if (!head.seriesEnd) {
        const last = list[list.length - 1].date;
        const plain = [...list].reverse().find((b) => !b.edited) || list[list.length - 1];
        const more = dates(head.seriesStartDate, head.repeat, '', { after: last });
        if (more.length) {
          state.blocks.push(...copies(template(plain), more));
          changed = true;
        }
      }
    }
    if (changed) localStorage.setItem(KEY, JSON.stringify(state));
    return changed;
  };

  // ---- "Only this one / This and all after it / All of them" ----
  const dialog = document.createElement('dialog');
  dialog.className = 'series-dialog';
  document.body.append(dialog);
  let resolver = null;
  dialog.addEventListener('close', () => {
    resolver?.(dialog.returnValue && dialog.returnValue !== 'cancel' ? dialog.returnValue : null);
    resolver = null;
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) return dialog.close('cancel');
    const pick = event.target.closest('[data-scope]');
    if (pick) dialog.close(pick.dataset.scope);
  });
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // kind: 'cancel' (three choices) or 'change' (only this / this and after)
  const askScope = ({ kind, title, isFirst = false }) =>
    new Promise((resolve) => {
      const cancel = kind === 'cancel';
      const options = cancel
        ? [
            ['one', 'Cancel only this one', 'The rest of the series stays on your calendar.'],
            ...(isFirst ? [] : [['after', 'Cancel this and all after it', 'Earlier ones stay. This and every later one is removed.']]),
            ['all', 'Cancel every one in the series', 'Past and future ones are all removed.'],
          ]
        : [
            ['one', 'Change only this one', 'The rest of the series keeps its time.'],
            ['after', isFirst ? 'Change every one in the series' : 'Change this and every one after it', isFirst ? 'Every one in the series gets the change.' : 'Earlier ones stay the way they were.'],
          ];
      dialog.innerHTML = `<form method="dialog"><p class="eyebrow">REPEATING</p><h2>${cancel ? 'Cancel' : 'Change'} “${esc(title || 'this block')}”?</h2><p class="series-help">This repeats. Which ones should ${cancel ? 'be canceled' : 'change'}?</p><div class="series-choices">${options
        .map(([v, b, s]) => `<button type="button" class="series-choice${v === 'all' ? ' danger' : ''}" data-scope="${v}"><b>${b}</b><small>${s}</small></button>`)
        .join('')}</div><div class="modal-actions"><button class="secondary-button" type="button" data-scope="cancel">${cancel ? 'Keep it' : 'Never mind'}</button></div></form>`;
      resolver = resolve;
      dialog.showModal();
    });

  // The copies in a series, oldest first.
  const members = (state, seriesId) =>
    state.blocks
      .filter((b) => b.seriesId && String(b.seriesId) === String(seriesId) && b.date)
      .sort((a, b) => a.date.localeCompare(b.date));
  const isFirst = (state, block) => members(state, block.seriesId)[0]?.date === block.date;

  // Remove one copy, this and after, or all.
  const remove = (state, block, scope) => {
    const sid = String(block.seriesId);
    if (scope === 'one') {
      state.blocks = state.blocks.filter((b) => b !== block && String(b.id) !== String(block.id));
    } else if (scope === 'after') {
      state.blocks = state.blocks.filter((b) => !(String(b.seriesId) === sid && b.date >= block.date));
      const before = members(state, sid);
      const end = before[before.length - 1]?.date || '';
      for (const b of before) b.seriesEnd = end;
    } else if (scope === 'all') {
      state.blocks = state.blocks.filter((b) => String(b.seriesId) !== sid);
    }
    return state;
  };

  // Shift this copy and every later one by the same move (days and times), e.g. after a drag.
  const shiftAfter = (state, block, { dayShift, start, end }) => {
    const sid = String(block.seriesId);
    const later = members(state, sid).filter((b) => b.date >= block.date);
    const earlier = members(state, sid).filter((b) => b.date < block.date);
    const newId = earlier.length ? uid() : sid;
    let firstDate = '';
    for (const b of later) {
      if (dayShift) {
        const d = parse(b.date);
        d.setDate(d.getDate() + dayShift);
        b.date = key(d);
        b.day = weekDay(b.date);
      }
      b.start = start;
      b.end = end;
      b.seriesId = newId;
      firstDate ||= b.date;
    }
    for (const b of later) b.seriesStartDate = firstDate;
    if (earlier.length) {
      const endDate = earlier[earlier.length - 1].date;
      for (const b of earlier) b.seriesEnd = endDate;
    }
    return state;
  };

  const style = document.createElement('style');
  style.textContent =
    '.series-dialog{width:min(420px,calc(100% - 28px));padding:0;border:1px solid var(--line,#37403a);border-radius:16px;background:var(--panel,#171a19);color:inherit;box-shadow:0 18px 60px #0009}' +
    '.series-dialog::backdrop{background:#0009;backdrop-filter:blur(3px)}.series-dialog form{padding:18px}.series-dialog h2{font-size:18px;margin:2px 0 6px}' +
    '.series-help{font-size:13px;opacity:.75;margin:0 0 12px}.series-choices{display:grid;gap:8px;margin-bottom:12px}' +
    '.series-choice{width:100%;text-align:left;border:1px solid rgba(255,255,255,.14);border-radius:11px;background:rgba(255,255,255,.06);color:inherit;padding:11px 13px;cursor:pointer;font:inherit}' +
    '.series-choice:hover{border-color:var(--accent,#7c3aed)}.series-choice b,.series-choice small{display:block}.series-choice b{font-size:14px}.series-choice small{font-size:12px;opacity:.7;margin-top:3px}' +
    '.series-choice.danger b{color:#ff6b61}';
  document.head.append(style);

  window.WeeklightSeries = { KINDS, isRepeat, dates, nth, template, copies, migrate, askScope, members, isFirst, remove, shiftAfter, weekDay };
  if (migrate()) window.WeeklightPlanner?.refresh?.();
})();
