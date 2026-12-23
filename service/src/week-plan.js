// Claude plans the coming work week: blocks on the calendar, with the tasks to do inside each one.
// A plan is only a draft. Nothing reaches the calendar until the person approves it in Weeklight.
// Plans are made on request, and on their own every Sunday at 3 PM (TIME_ZONE) for the week ahead.
import { cleanPlace } from './maps.js';
import Anthropic from '@anthropic-ai/sdk';
import { HttpError, readJson, sendJson } from './http.js';
import { upcomingPlans } from './pco.js';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DEFAULT_HOURS = {
  1: { start: '08:30', end: '15:00' },
  2: { start: '08:30', end: '15:00' },
  3: { start: '08:30', end: '15:00' },
  4: { start: '08:30', end: '15:00' },
  5: null,
  6: null,
  7: { start: '07:30', end: '11:30' },
};
const DEFAULT_LABELS = [
  { id: 'blue', name: 'Meetings', lock: true },
  { id: 'plum', name: 'Focus work' },
  { id: 'coral', name: 'Planning & preparation' },
];
const AUTO_WEEKDAY = 7; // Sunday
const AUTO_MINUTE = 15 * 60; // 3:00 PM
const TICK_MS = 5 * 60_000;
const MAX_BLOCKS = 40;
const MAX_TASKS_PER_BLOCK = 8;

// ---- Dates, as 'YYYY-MM-DD' strings and 'HH:MM' clock times ----
export const addDays = (key, n) => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const weekdayOf = (key) => ((new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const isDateKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const isClock = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const minutes = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
export const clock = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const friendly = (t) => {
  const n = minutes(t);
  const h = Math.floor(n / 60);
  return `${h % 12 || 12}:${String(n % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// The date, weekday (1 = Monday) and minutes past midnight in the service's time zone.
export function localNow(now, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return { date, weekday: weekdayOf(date), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}
export const mondayOf = (key) => addDays(key, 1 - weekdayOf(key));

// ---- Settings ----
export function cleanSettings(input = {}, previous = {}) {
  const hours = {};
  const source = input.hours && typeof input.hours === 'object' ? input.hours : previous.hours || DEFAULT_HOURS;
  for (let day = 1; day <= 7; day++) {
    const h = source[day] ?? source[String(day)];
    hours[day] = h && isClock(h.start) && isClock(h.end) && minutes(h.end) > minutes(h.start) ? { start: h.start, end: h.end } : null;
  }
  const out = {
    hours,
    preferences: String(input.preferences ?? previous.preferences ?? '').slice(0, 2000),
    auto: input.auto === undefined ? previous.auto !== false : Boolean(input.auto),
    pcoAccount: previous.pcoAccount || null,
    pcoFilter: previous.pcoFilter || null,
    // Travel time: where the day starts (home) and where events with no location happen (campus).
    home: input.home === undefined ? previous.home || null : cleanPlace(input.home),
    campus: input.campus === undefined ? previous.campus || null : cleanPlace(input.campus),
  };
  if (input.pcoFilter && typeof input.pcoFilter === 'object') out.pcoFilter = { types: { ...(input.pcoFilter.types || {}) }, picks: { ...(input.pcoFilter.picks || {}) } };
  return out;
}

// ---- What Claude is told about the week ----
export function busyInWeek(planner, weekStart, { skipPlanWeek = null } = {}) {
  const weekEnd = addDays(weekStart, 6);
  const out = [];
  for (const b of Array.isArray(planner?.blocks) ? planner.blocks : []) {
    if (!b || !isClock(b.start) || !isClock(b.end)) continue;
    if (skipPlanWeek && b.planWeek === skipPlanWeek) continue; // an earlier Claude plan for this week gets replaced
    let date = null;
    if (b.date) {
      if (b.date >= weekStart && b.date <= weekEnd) date = b.date;
    } else if (Number(b.day) >= 1 && Number(b.day) <= 7) {
      const d = addDays(weekStart, Number(b.day) - 1);
      if (!b.seriesStartDate || b.seriesStartDate <= d) date = d;
    }
    // Driving there counts as busy too (travel time saved on the block by the planner).
    const travel = Math.min(240, Math.max(0, Number(b.travel?.minutes) || 0));
    if (date)
      out.push({
        date,
        start: travel ? clock(Math.max(0, minutes(b.start) - travel)) : b.start,
        ...(travel ? { travelMinutes: travel } : {}),
        end: b.end,
        title: String(b.title || 'Busy').slice(0, 80),
        id: String(b.id ?? ''),
        planned: Boolean(b.planWeek),
        locked: Boolean(b.locked || b.isMeeting),
        tasks: Array.isArray(b.tasks) ? b.tasks : [],
      });
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

function pcoLines(pco, filter, { weekStart, timeZone }) {
  const services = [];
  const todo = [];
  if (!pco?.plans) return { services, todo };
  const weekEnd = addDays(weekStart, 6);
  const horizon = addDays(weekEnd, 7);
  const wanted = (plan, line) =>
    !filter || (filter.types?.[plan.serviceTypeId] && filter.picks?.[`${plan.serviceTypeId}|${line.key}`]);
  for (const plan of pco.plans) {
    const date = plan.serviceDate;
    if (!date) continue;
    if (date >= weekStart && date <= weekEnd) {
      let time = '';
      if (plan.date) time = friendly(clock(localNow(new Date(plan.date), timeZone).minute));
      services.push({ date, time, service: plan.serviceType, title: plan.title || plan.seriesTitle || '' });
    }
    for (const line of [...(plan.elements || []), ...(plan.teams || [])]) {
      if (line.done || !line.due || line.due > horizon || !wanted(plan, line)) continue;
      todo.push({
        sourceId: `pco:${plan.id}:${line.id}`,
        tickKey: `${plan.id}:${line.id}`,
        service: `${plan.serviceType} ${date}`,
        item: line.title,
        due: line.due,
        status: line.detail || '',
        byHand: Boolean(line.manual),
      });
    }
  }
  return { services, todo };
}

export function buildPlanInput({ data = {}, weekStart, today, settings, pco = null, name = '', timeZone = 'America/Phoenix', feedback = '' }) {
  const planner = data['weeklight-planner-v1'] || {};
  const taskState = data['weeklight-weekly-tasks-v1'] || {};
  const ticks = data['weeklight-pco-checks-done-v1'] || {};
  const weekEnd = addDays(weekStart, 6);
  const labelsRaw = data['weeklight-schedule-labels-v1'];
  const labels = (Array.isArray(labelsRaw) && labelsRaw.length ? labelsRaw : DEFAULT_LABELS)
    .filter((l) => l && l.id)
    .map((l) => ({ id: String(l.id), name: String(l.name || l.id), ...(l.lock ? { meetingsOnly: true } : {}) }));
  const goals = Array.isArray(planner.yearlyGoals) ? planner.yearlyGoals : [];
  const goalName = (id) => goals.find((g) => String(g.id) === String(id))?.title || '';
  const tasks = Array.isArray(taskState.tasks) ? taskState.tasks : [];
  const doneThisWeek = new Set(taskState.completedByWeek?.[weekStart] || []);
  const blockIds = new Set((planner.blocks || []).map((b) => String(b?.id)));
  const pcoParts = pcoLines(pco, settings.pcoFilter, { weekStart, timeZone });
  // Colby: anything left undone last week carries into this week. Only tasks inside blocks that are
  // still on the calendar count, so a deleted block (or a deleted task) is never brought back.
  const lastWeekStart = addDays(weekStart, -7);
  const taskById = new Map(tasks.filter(Boolean).map((t) => [`task:${t.id}`, t]));
  const leftFromLastWeek = [];
  const seenLeft = new Set();
  for (const b of Array.isArray(planner.blocks) ? planner.blocks : []) {
    if (!b?.date || b.date < lastWeekStart || b.date >= weekStart || !Array.isArray(b.tasks)) continue;
    for (const t of b.tasks) {
      if (!t || t.done || !String(t.text || '').trim()) continue;
      const src = String(t.sourceId || '');
      if (src.startsWith('task:')) {
        const task = taskById.get(src);
        if (!task || task.done) continue; // deleted or finished elsewhere
      } else if (src.startsWith('pco:')) {
        const [, planId, lineId] = src.split(':');
        if (ticks[`${planId}:${lineId}`]) continue;
      } else if (src.startsWith('reminder:')) {
        const r = (planner.reminders || []).find((x) => `reminder:${x?.id}` === src);
        if (!r || r.done) continue;
      }
      const k = src || String(t.text).trim().toLowerCase();
      if (seenLeft.has(k)) continue;
      seenLeft.add(k);
      leftFromLastWeek.push({ sourceId: src, task: String(t.text).slice(0, 200), wasIn: String(b.title || '').slice(0, 80), wasOn: b.date });
      if (leftFromLastWeek.length >= 40) break;
    }
  }
  const thisWeekOrLater = new Set(
    (planner.blocks || []).filter((b) => b && (!b.date || b.date >= weekStart)).map((b) => String(b.id)),
  );
  const events = Array.isArray(data['weeklight-multi-day-events-v1']) ? data['weeklight-multi-day-events-v1'] : [];
  return {
    person: name,
    today,
    week: DAY_NAMES.map((day, i) => {
      const date = addDays(weekStart, i);
      const h = settings.hours[i + 1];
      return {
        date,
        day,
        workHours: h ? `${h.start}-${h.end}` : 'day off',
        ...(date < today ? { alreadyPast: true } : {}),
      };
    }),
    preferences: settings.preferences || '',
    ...(feedback ? { changesAskedForThisDraft: String(feedback).slice(0, 1500) } : {}),
    labels,
    alreadyOnCalendar: busyInWeek(planner, weekStart, { skipPlanWeek: weekStart }).map(({ date, start, end, title }) => ({ date, start, end, title })),
    allDayEvents: events
      .filter((e) => e && e.start <= weekEnd && (e.end || e.start) >= weekStart)
      .map((e) => ({ title: e.title, from: e.start, to: e.end || e.start, type: e.type || '' })),
    services: pcoParts.services,
    dueDateTasks: tasks
      .filter((t) => t && t.frequency === 'once' && !t.done && t.due && t.due <= addDays(weekEnd, 21))
      .sort((a, b) => String(a.due).localeCompare(String(b.due)))
      .slice(0, 60)
      .map((t) => ({
        sourceId: `task:${t.id}`,
        title: t.title,
        due: t.due,
        minutes: Number(t.duration) || 60,
        ...(t.goalId ? { yearlyGoal: goalName(t.goalId) } : {}),
        ...(t.blockId && blockIds.has(String(t.blockId)) && thisWeekOrLater.has(String(t.blockId)) ? { alreadyHasTimeOnCalendar: true } : {}),
      })),
    repeatingTasks: tasks
      .filter((t) => t && t.frequency !== 'once' && !doneThisWeek.has(t.id))
      .slice(0, 40)
      .map((t) => ({ sourceId: `task:${t.id}`, title: t.title, minutes: Number(t.duration) || 30 })),
    sendByReminders: (Array.isArray(planner.reminders) ? planner.reminders : [])
      .filter((r) => r && r.due && !r.done && r.due >= addDays(today, -7) && r.due <= addDays(weekEnd, 14))
      .map((r) => ({ sourceId: `reminder:${r.id}`, title: r.title, due: r.due })),
    leftFromLastWeek,
    yearlyGoals: goals.filter((g) => g && !g.done).map((g) => g.title),
    planningCenterToDo: pcoParts.todo
      .filter((t) => !ticks[t.tickKey])
      .map(({ tickKey, ...rest }) => rest)
      .sort((a, b) => a.due.localeCompare(b.due))
      .slice(0, 60),
  };
}

const SYSTEM = `You plan one work week for a church worship ministry staff member, using the Weeklight planner.
You get their week as JSON. Return a draft plan: time blocks on their calendar, each with the specific tasks to do inside it.

How to plan:
- Put blocks only inside each day's workHours. Never plan on a day marked "day off" or "alreadyPast", and never before "today".
- Never overlap anything in alreadyOnCalendar or a service time. Plan around allDayEvents sensibly.
- Most blocks are 30 to 120 minutes and start on the quarter hour. Leave some open time each day (about a fifth of the work hours) for interruptions; do not fill every minute.
- Group related work into one block, for example several Planning Center items for the same service, or a batch of emails.
- Order by urgency: anything overdue or due this week first, then due next week. Each item should be finished by its due date. Planning Center items "byHand" still need doing.
- Each block gets 1 to ${MAX_TASKS_PER_BLOCK} tasks. Write each task as a short, concrete instruction (for example "Pick the 4 hymns for Jan 4 Traditional"). Give each task the sourceId of the item it comes from, or "" for a task you suggest yourself.
- leftFromLastWeek holds tasks that were planned last week but not checked off. Plan every one of them this week, early in the week, keeping its sourceId (do not list the same item twice if it also appears elsewhere).
- Include repeatingTasks in this week. Skip due-date tasks with alreadyHasTimeOnCalendar unless they are overdue.
- Move steadily toward yearlyGoals when there is room.
- Choose each block's label from labels by id. Do not use a meetingsOnly label unless the block is a meeting.
- Follow the person's preferences and any changesAskedForThisDraft closely.
- summary: two or three plain sentences to the person about what matters most this week. No jargon.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'blocks'],
  properties: {
    summary: { type: 'string' },
    blocks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'start', 'end', 'title', 'label', 'tasks'],
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD' },
          start: { type: 'string', description: '24-hour HH:MM' },
          end: { type: 'string', description: '24-hour HH:MM' },
          title: { type: 'string' },
          label: { type: 'string' },
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'sourceId'],
              properties: { text: { type: 'string' }, sourceId: { type: 'string' } },
            },
          },
        },
      },
    },
  },
};

// Checks Claude's answer: real dates in the week, inside work hours, no overlaps.
export function cleanPlan(raw, input, settings) {
  const dates = new Map(input.week.map((d, i) => [d.date, i + 1]));
  const labelIds = input.labels.map((l) => l.id);
  const fallbackLabel = input.labels.find((l) => !l.meetingsOnly)?.id || labelIds[0] || 'plum';
  const taken = input.alreadyOnCalendar.map((b) => ({ date: b.date, s: minutes(b.start), e: minutes(b.end) }));
  const quarter = (n) => Math.round(n / 15) * 15;
  const blocks = [];
  for (const b of Array.isArray(raw?.blocks) ? raw.blocks : []) {
    if (blocks.length >= MAX_BLOCKS) break;
    const day = dates.get(b?.date);
    const hours = day && settings.hours[day];
    if (!hours || b.date < input.today || !isClock(b.start) || !isClock(b.end)) continue;
    const s = Math.max(quarter(minutes(b.start)), minutes(hours.start));
    const e = Math.min(quarter(minutes(b.end)), minutes(hours.end));
    if (e - s < 15) continue;
    if (taken.some((t) => t.date === b.date && s < t.e && e > t.s)) continue;
    const tasks = (Array.isArray(b.tasks) ? b.tasks : [])
      .map((t) => ({ text: String(t?.text || '').trim().slice(0, 200), sourceId: String(t?.sourceId || '').slice(0, 160) }))
      .filter((t) => t.text)
      .slice(0, MAX_TASKS_PER_BLOCK);
    taken.push({ date: b.date, s, e });
    blocks.push({
      date: b.date,
      start: clock(s),
      end: clock(e),
      title: String(b.title || 'Focus work').trim().slice(0, 80),
      label: labelIds.includes(b.label) ? b.label : fallbackLabel,
      tasks,
    });
  }
  blocks.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return { summary: String(raw?.summary || '').trim().slice(0, 800), blocks };
}

export async function askClaude(client, model, input) {
  return askClaudeFor(client, model, SYSTEM, SCHEMA, `Plan this week:\n${JSON.stringify(input)}`);
}


// ---- A task added midweek: Claude finds it a spot, and may move Claude-planned blocks that
// haven't been started. Locked blocks, meetings and anything Colby placed never move. ----
const FIT_DAYS = 14;

export function buildFitInput({ data = {}, blocks = null, task, today, nowMinute, settings, name = '' }) {
  const planner = { ...(data['weeklight-planner-v1'] || {}) };
  if (Array.isArray(blocks)) planner.blocks = blocks;
  const due = isDateKey(task.due) ? task.due : addDays(today, FIT_DAYS - 1);
  const last = due < today ? addDays(today, 4) : due > addDays(today, FIT_DAYS - 1) ? addDays(today, FIT_DAYS - 1) : due;
  const days = [];
  for (let d = today; d <= last; d = addDays(d, 1)) {
    const h = settings.hours[weekdayOf(d)];
    days.push({ date: d, day: DAY_NAMES[weekdayOf(d) - 1], workHours: h ? `${h.start}-${h.end}` : 'day off' });
  }
  const seen = new Set();
  const items = [];
  for (let w = mondayOf(today); w <= last; w = addDays(w, 7))
    for (const b of busyInWeek(planner, w)) {
      if (b.date < today || b.date > last) continue;
      const key = `${b.id}|${b.date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const started = b.date === today && minutes(b.start) <= nowMinute;
      const movable = b.planned && !b.locked && !started && b.id && !b.tasks.some((t) => t.done);
      items.push({
        date: b.date,
        start: b.start,
        end: b.end,
        title: b.title,
        ...(movable ? { blockId: b.id, canMove: true, tasks: b.tasks.map((t) => t.text) } : {}),
      });
    }
  const labelsRaw = data['weeklight-schedule-labels-v1'];
  const labels = (Array.isArray(labelsRaw) && labelsRaw.length ? labelsRaw : DEFAULT_LABELS)
    .filter((l) => l && l.id)
    .map((l) => ({ id: String(l.id), name: String(l.name || l.id), ...(l.lock ? { meetingsOnly: true } : {}) }));
  return {
    person: name,
    today,
    nowTime: clock(nowMinute),
    days,
    preferences: settings.preferences || '',
    labels,
    calendar: items.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
    newTask: {
      sourceId: `task:${task.id}`,
      title: String(task.title || '').slice(0, 200),
      due: task.due || '',
      minutes: Math.max(15, Math.min(480, Number(task.duration) || 60)),
    },
  };
}

const FIT_SYSTEM = `A new task was just added to a church worship staff member's Weeklight planner. Find it time on the calendar before its due date.
You get the days you may use (with work hours), everything on the calendar, and the new task, as JSON.

Rules:
- Use only the listed days, inside workHours, never on a "day off", and on today only after nowTime.
- Never overlap anything on the calendar, except blocks with canMove: true, which you may move to a different open time (keep their length). Move as few as possible, and only when the task cannot otherwise be done by its due date. Never move anything without canMove.
- Choose one: add the task to an existing canMove block whose work it fits with (addToBlocks), or make a new block for it (newBlocks; usually one block of about the task's minutes, starting on the quarter hour). A new block's tasks list the new task with its sourceId, written as a short concrete instruction.
- Pick the block label from labels by id; do not use a meetingsOnly label.
- Follow the person's preferences.
- summary: one or two plain sentences to the person saying what you suggest, or why it does not fit.`;

const FIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'newBlocks', 'addToBlocks', 'moves'],
  properties: {
    summary: { type: 'string' },
    newBlocks: SCHEMA.properties.blocks,
    addToBlocks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['blockId', 'text'],
        properties: { blockId: { type: 'string' }, text: { type: 'string' } },
      },
    },
    moves: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['blockId', 'date', 'start', 'end'],
        properties: { blockId: { type: 'string' }, date: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' } },
      },
    },
  },
};

// Checks Claude's suggestion: only canMove blocks move, nothing overlaps, everything sits in work hours.
export function cleanFit(raw, input, settings) {
  const days = new Set(input.days.map((d) => d.date));
  const labelIds = input.labels.map((l) => l.id);
  const fallbackLabel = input.labels.find((l) => !l.meetingsOnly)?.id || labelIds[0] || 'plum';
  const movable = new Map(input.calendar.filter((c) => c.canMove).map((c) => [c.blockId, c]));
  const now = minutes(input.nowTime);
  const quarter = (n) => Math.round(n / 15) * 15;
  const slot = (date, start, end) => {
    if (!days.has(date) || !isClock(start) || !isClock(end)) return null;
    const hours = settings.hours[weekdayOf(date)];
    if (!hours) return null;
    const s = quarter(minutes(start));
    const e = quarter(minutes(end));
    if (e - s < 15 || s < minutes(hours.start) || e > minutes(hours.end)) return null;
    if (date === input.today && s < now) return null;
    return { date, s, e };
  };
  const clash = (list, x) => list.some((t) => t.date === x.date && x.s < t.e && x.e > t.s);
  const fixed = input.calendar.filter((c) => !c.canMove).map((c) => ({ date: c.date, s: minutes(c.start), e: minutes(c.end) }));

  // Moves are all or nothing: if any one is not allowed, none happen.
  const wanted = (Array.isArray(raw?.moves) ? raw.moves : []).filter((m) => movable.has(String(m?.blockId)));
  const movedIds = new Set(wanted.map((m) => String(m.blockId)));
  let taken = [...fixed, ...[...movable.values()].filter((c) => !movedIds.has(c.blockId)).map((c) => ({ date: c.date, s: minutes(c.start), e: minutes(c.end) }))];
  let moves = [];
  let ok = wanted.length === movedIds.size && (raw?.moves || []).length === wanted.length;
  for (const m of ok ? wanted : []) {
    const from = movable.get(String(m.blockId));
    const to = slot(m.date, m.start, m.end);
    if (!to || to.e - to.s !== minutes(from.end) - minutes(from.start) || clash([...taken], to)) {
      ok = false;
      break;
    }
    taken.push(to);
    moves.push({ blockId: from.blockId, title: from.title, from: { date: from.date, start: from.start, end: from.end }, date: to.date, start: clock(to.s), end: clock(to.e) });
  }
  if (!ok) {
    moves = [];
    taken = [...fixed, ...[...movable.values()].map((c) => ({ date: c.date, s: minutes(c.start), e: minutes(c.end) }))];
  }
  const newBlocks = [];
  for (const b of Array.isArray(raw?.newBlocks) ? raw.newBlocks.slice(0, 4) : []) {
    const at = slot(b?.date, b?.start, b?.end);
    if (!at || clash(taken, at)) continue;
    taken.push(at);
    const tasks = (Array.isArray(b.tasks) ? b.tasks : [])
      .map((t) => ({ text: String(t?.text || '').trim().slice(0, 200), sourceId: String(t?.sourceId || '').slice(0, 160) }))
      .filter((t) => t.text)
      .slice(0, MAX_TASKS_PER_BLOCK);
    newBlocks.push({
      date: at.date,
      start: clock(at.s),
      end: clock(at.e),
      title: String(b.title || input.newTask.title).trim().slice(0, 80),
      label: labelIds.includes(b.label) && !input.labels.find((l) => l.id === b.label)?.meetingsOnly ? b.label : fallbackLabel,
      tasks: tasks.length ? tasks : [{ text: input.newTask.title, sourceId: input.newTask.sourceId }],
    });
  }
  const addToBlocks = (Array.isArray(raw?.addToBlocks) ? raw.addToBlocks : [])
    .filter((a) => movable.has(String(a?.blockId)) && String(a?.text || '').trim())
    .slice(0, 2)
    .map((a) => {
      const block = movable.get(String(a.blockId));
      const moved = moves.find((m) => m.blockId === block.blockId);
      return {
        blockId: block.blockId,
        title: block.title,
        date: moved?.date || block.date,
        start: moved?.start || block.start,
        end: moved?.end || block.end,
        text: String(a.text).trim().slice(0, 200),
        sourceId: input.newTask.sourceId,
      };
    });
  return { summary: String(raw?.summary || '').trim().slice(0, 600), newBlocks, addToBlocks, moves };
}

async function askClaudeFor(client, model, system, schema, prompt) {
  const response = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'high', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: prompt }],
  });
  if (response.stop_reason === 'refusal') throw new Error('Claude declined.');
  if (response.stop_reason === 'max_tokens') throw new Error('The answer was too long to finish.');
  return JSON.parse(response.content.filter((c) => c.type === 'text').map((c) => c.text).join(''));
}

export function createWeekPlanner({ config, staff, store, client = null }) {
  const s = staff.store.state;
  s.weekPlans ||= {}; // userId -> latest plan
  s.planSettings ||= {}; // userId -> settings
  s.taskSuggestions ||= {}; // userId -> latest suggestion for a task added midweek
  const ai = client || (config.anthropicApiKey ? new Anthropic({ apiKey: config.anthropicApiKey }) : null);
  const running = new Set();

  const settingsFor = (userId) => cleanSettings({}, s.planSettings[userId] || {});

  // Claude planning is billed to one person's API key, so only they can use it: PLAN_EMAILS,
  // or else OWNER_EMAIL (and OWNER_ALIASES), or else Weeklight admins.
  const allowed = (user) => {
    const email = String(user?.email || '').toLowerCase();
    if (config.planEmails?.length) return config.planEmails.includes(email);
    if (config.ownerEmail) return email === config.ownerEmail || (config.ownerAliases || []).includes(email);
    return Boolean(user?.admin);
  };
  const planner = (req) => {
    const me = staff.currentUser(req);
    if (!allowed(me)) throw new HttpError(403, 'Claude planning is only turned on for the Weeklight owner.');
    return me;
  };

  async function suggestForTask(user, { task, blocks, now = new Date() }) {
    if (!ai) throw new HttpError(503, 'Claude planning isn’t set up on the Weeklight service yet.');
    if (!task || !task.id || !String(task.title || '').trim()) throw new HttpError(400, 'Which task?');
    const settings = settingsFor(user.id);
    const local = localNow(now, config.timeZone);
    const input = buildFitInput({
      data: s.planners[user.id]?.data || {},
      blocks,
      task,
      today: local.date,
      nowMinute: local.minute,
      settings,
      name: user.name,
    });
    const base = { id: `fit-${Date.now().toString(36)}`, taskId: String(task.id), taskTitle: input.newTask.title, createdAt: new Date().toISOString() };
    try {
      const raw = await askClaudeFor(ai, config.planModel, FIT_SYSTEM, FIT_SCHEMA, `Find time for the new task:\n${JSON.stringify(input)}`);
      s.taskSuggestions[user.id] = { ...base, status: 'ready', ...cleanFit(raw, input, settings) };
    } catch (error) {
      console.error('Task suggestion failed:', error?.message || error);
      s.taskSuggestions[user.id] = { ...base, status: 'failed', error: 'Claude couldn’t find a spot this time.' };
    }
    staff.store.save();
    return s.taskSuggestions[user.id];
  }

  async function makePlan(user, { weekStart, trigger, feedback = '', now = new Date() }) {
    if (!ai) throw new HttpError(503, 'Claude planning isn’t set up on the Weeklight service yet.');
    if (running.has(user.id)) throw new HttpError(409, 'Claude is already working on a plan. Give it a minute.');
    running.add(user.id);
    try {
      const settings = settingsFor(user.id);
      const today = localNow(now, config.timeZone).date;
      let pco = null;
      if (settings.pcoAccount && store.state.pcoAccounts[settings.pcoAccount])
        pco = await upcomingPlans(config, store, settings.pcoAccount).catch(() => null);
      const input = buildPlanInput({
        data: s.planners[user.id]?.data || {},
        weekStart,
        today,
        settings,
        pco,
        name: user.name,
        timeZone: config.timeZone,
        feedback,
      });
      const base = { id: `${weekStart}-${Date.now().toString(36)}`, weekStart, trigger, createdAt: new Date().toISOString() };
      try {
        const plan = cleanPlan(await askClaude(ai, config.planModel, input), input, settings);
        s.weekPlans[user.id] = { ...base, status: 'ready', ...plan, usedPlanningCenter: Boolean(pco) };
      } catch (error) {
        console.error('Week plan failed:', error?.message || error);
        s.weekPlans[user.id] = { ...base, status: 'failed', error: 'Claude couldn’t make a plan this time. Try again in a few minutes.' };
      }
      staff.store.save();
      return s.weekPlans[user.id];
    } finally {
      running.delete(user.id);
    }
  }

  // Sunday 3 PM: a draft for the week ahead, once, for everyone who turned planning on.
  async function tick(now = new Date()) {
    if (!ai) return;
    const local = localNow(now, config.timeZone);
    if (local.weekday !== AUTO_WEEKDAY || local.minute < AUTO_MINUTE) return;
    const weekStart = addDays(local.date, 1);
    for (const userId of Object.keys(s.planSettings)) {
      const user = staff.store.user(userId);
      if (!user || user.active === false || !allowed(user) || s.planSettings[userId].auto === false) continue;
      if (s.weekPlans[userId]?.weekStart === weekStart) continue;
      if (!s.planners[userId]?.data) continue;
      await makePlan(user, { weekStart, trigger: 'sunday', now }).catch(() => {});
    }
  }

  let timer = null;
  const start = () => {
    if (timer || !ai) return;
    timer = setInterval(() => tick().catch(() => {}), TICK_MS);
    timer.unref?.();
    setTimeout(() => tick().catch(() => {}), 30_000).unref?.();
  };

  const routes = {
    'GET /api/me/week-plan': (req, res) => {
      const me = staff.currentUser(req);
      if (!allowed(me)) return sendJson(res, 200, { available: false, allowed: false });
      sendJson(res, 200, {
        available: Boolean(ai),
        allowed: true,
        suggestion: s.taskSuggestions[me.id] || null,
        settings: { ...settingsFor(me.id), pcoAccount: undefined, connected: Boolean(s.planSettings[me.id]) },
        plan: s.weekPlans[me.id] || null,
        working: running.has(me.id),
      });
    },
    'PUT /api/me/week-plan/settings': async (req, res) => {
      const me = planner(req);
      const body = await readJson(req, 64 * 1024);
      const next = cleanSettings(body, s.planSettings[me.id] || {});
      // Link this person's Planning Center so the Sunday plan can see their services.
      if (body.pcoToken) {
        const device = store.deviceFor(String(body.pcoToken), 'pco');
        if (device?.account) next.pcoAccount = device.account;
      }
      s.planSettings[me.id] = next;
      staff.store.save();
      sendJson(res, 200, { settings: { ...next, pcoAccount: undefined, connected: true } });
    },
    'POST /api/me/week-plan': async (req, res) => {
      const me = planner(req);
      const body = await readJson(req, 64 * 1024);
      if (!s.planSettings[me.id]) s.planSettings[me.id] = cleanSettings({}, {});
      const today = localNow(new Date(), config.timeZone).date;
      let weekStart = isDateKey(body.weekStart) ? mondayOf(body.weekStart) : mondayOf(today);
      if (addDays(weekStart, 6) < today) throw new HttpError(400, 'That week is already over.');
      if (weekStart > addDays(today, 60)) throw new HttpError(400, 'Claude plans up to two months ahead.');
      const plan = await makePlan(me, { weekStart, trigger: 'manual', feedback: String(body.feedback || '') });
      sendJson(res, 200, { plan });
    },
    'POST /api/me/week-plan/decision': async (req, res) => {
      const me = planner(req);
      const body = await readJson(req);
      const plan = s.weekPlans[me.id];
      if (!plan || plan.id !== body.id) throw new HttpError(404, 'That plan is no longer here.');
      if (!['approved', 'dismissed'].includes(body.decision)) throw new HttpError(400, 'Choose approve or dismiss.');
      plan.status = body.decision;
      plan.decidedAt = new Date().toISOString();
      staff.store.save();
      sendJson(res, 200, { plan });
    },
  };

  routes['POST /api/me/week-plan/fit'] = async (req, res) => {
    const me = planner(req);
    const body = await readJson(req, 2 * 1024 * 1024);
    const blocks = Array.isArray(body.blocks) ? body.blocks.slice(0, 3000) : null;
    sendJson(res, 200, { suggestion: await suggestForTask(me, { task: body.task, blocks }) });
  };
  routes['POST /api/me/week-plan/suggestion'] = async (req, res) => {
    const me = planner(req);
    const body = await readJson(req);
    const suggestion = s.taskSuggestions[me.id];
    if (!suggestion || suggestion.id !== body.id) throw new HttpError(404, 'That suggestion is no longer here.');
    if (!['approved', 'dismissed'].includes(body.decision)) throw new HttpError(400, 'Choose approve or dismiss.');
    suggestion.status = body.decision;
    suggestion.decidedAt = new Date().toISOString();
    staff.store.save();
    sendJson(res, 200, { suggestion });
  };

  return { routes, tick, start, makePlan, suggestForTask };
}
