import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import {
  DEFAULT_HOURS,
  buildFitInput,
  buildPlanInput,
  cleanFit,
  busyInWeek,
  cleanPlan,
  cleanSettings,
  createWeekPlanner,
  localNow,
  mondayOf,
} from '../src/week-plan.js';

const WEEK = '2026-12-28'; // a Monday
const settings = cleanSettings({});

const data = {
  'weeklight-planner-v1': {
    blocks: [
      { id: 'staff', title: 'Staff meeting', day: 2, date: null, start: '09:00', end: '10:00', repeat: 'weekly', seriesStartDate: '2026-01-06' },
      { id: 'one', title: 'Dentist', date: '2026-12-30', day: 3, start: '13:00', end: '14:00' },
      { id: 'old', title: 'Other week', date: '2027-01-05', day: 2, start: '09:00', end: '10:00' },
      { id: 'prev-plan', title: 'Earlier Claude block', date: '2026-12-29', day: 2, start: '11:00', end: '12:00', planWeek: WEEK },
    ],
    reminders: [{ id: 'r1', title: 'Send bulletin', due: '2026-12-31', lead: 2 }],
    yearlyGoals: [{ id: 'g1', title: 'Learn 10 new songs' }],
  },
  'weeklight-weekly-tasks-v1': {
    tasks: [
      { id: 't1', title: 'Order candles', due: '2026-12-30', duration: 30, frequency: 'once', done: false, goalId: 'g1' },
      { id: 't2', title: 'Done thing', due: '2026-12-29', frequency: 'once', done: true },
      { id: 'w1', title: 'Email the band', duration: 30, frequency: 'weekly' },
    ],
    completedByWeek: {},
  },
  'weeklight-pco-checks-done-v1': { 'p2:group:creed': 1 },
};
const pco = {
  plans: [
    {
      id: 'p1', serviceTypeId: '262895', serviceType: 'Traditional', serviceDate: '2027-01-03', date: '2027-01-03T15:30:00Z', title: '',
      elements: [
        { id: 'group:hymns', key: 'hymns', title: 'Hymns', due: '2026-12-24', done: false, detail: '1 of 4 hymns picked' },
        { id: 'group:readings', key: 'readings', title: 'Readings', due: '2026-12-24', done: true },
      ],
      teams: [],
    },
    {
      id: 'p2', serviceTypeId: '262895', serviceType: 'Traditional', serviceDate: '2027-01-10', title: '',
      elements: [{ id: 'group:creed', key: 'creed', title: 'Creed', due: '2027-01-04', done: false, manual: true }],
      teams: [],
    },
  ],
};

test('local time and Mondays', () => {
  const at = localNow(new Date('2026-12-27T22:05:00Z'), 'America/Phoenix'); // Sunday 3:05 PM in Arizona
  assert.deepEqual(at, { date: '2026-12-27', weekday: 7, minute: 15 * 60 + 5 });
  assert.equal(mondayOf('2027-01-03'), WEEK);
  assert.equal(mondayOf(WEEK), WEEK);
});

test('settings default to Colby’s hours and reject bad times', () => {
  assert.deepEqual(settings.hours, DEFAULT_HOURS);
  const s = cleanSettings({ hours: { 1: { start: '09:00', end: '08:00' }, 5: { start: '08:00', end: '12:00' } }, preferences: 'Sermon work in the morning' });
  assert.equal(s.hours[1], null);
  assert.deepEqual(s.hours[5], { start: '08:00', end: '12:00' });
  assert.equal(s.auto, true);
});

test('busy times include repeating and dated blocks for the week only', () => {
  const busy = busyInWeek(data['weeklight-planner-v1'], WEEK, { skipPlanWeek: WEEK });
  assert.deepEqual(busy.map((b) => `${b.date} ${b.title}`), ['2026-12-29 Staff meeting', '2026-12-30 Dentist']);
});

test('the input Claude gets', () => {
  const input = buildPlanInput({ data, weekStart: WEEK, today: '2026-12-28', settings, pco, name: 'Colby' });
  assert.equal(input.week[4].workHours, 'day off');
  assert.equal(input.week[0].workHours, '08:30-15:00');
  assert.deepEqual(input.dueDateTasks.map((t) => t.sourceId), ['task:t1']);
  assert.equal(input.dueDateTasks[0].yearlyGoal, 'Learn 10 new songs');
  assert.deepEqual(input.repeatingTasks.map((t) => t.title), ['Email the band']);
  assert.deepEqual(input.planningCenterToDo.map((t) => t.sourceId), ['pco:p1:group:hymns']); // creed ticked by hand, readings done
  assert.deepEqual(input.services, [{ date: '2027-01-03', time: '8:30 AM', service: 'Traditional', title: '' }]);
  assert.equal(input.sendByReminders[0].sourceId, 'reminder:r1');
  // Only the services and items picked in the Planning Center filter count, when there is one.
  const filtered = buildPlanInput({ data, weekStart: WEEK, today: '2026-12-28', settings: { ...settings, pcoFilter: { types: { 262895: true }, picks: {} } }, pco });
  assert.equal(filtered.planningCenterToDo.length, 0);
});

test('Claude’s answer is checked before anyone sees it', () => {
  const input = buildPlanInput({ data, weekStart: WEEK, today: '2026-12-29', settings, pco });
  const plan = cleanPlan(
    {
      summary: 'Hymns first.',
      blocks: [
        { date: '2026-12-29', start: '08:00', end: '08:55', title: 'Hymns', label: 'coral', tasks: [{ text: 'Pick hymns', sourceId: 'pco:p1:group:hymns' }] },
        { date: '2026-12-29', start: '09:30', end: '10:30', title: 'Clashes with staff meeting', label: 'plum', tasks: [] },
        { date: '2026-12-28', start: '10:00', end: '11:00', title: 'Yesterday', label: 'plum', tasks: [] },
        { date: '2027-01-01', start: '10:00', end: '11:00', title: 'Day off', label: 'plum', tasks: [] },
        { date: '2026-12-29', start: '13:00', end: '14:00', title: 'Emails', label: 'nope', tasks: [{ text: '  ', sourceId: '' }, { text: 'Email the band', sourceId: 'task:w1' }] },
        { date: '2026-12-29', start: '13:30', end: '14:30', title: 'Overlaps the one above', label: 'plum', tasks: [] },
      ],
    },
    input,
    settings,
  );
  assert.equal(plan.summary, 'Hymns first.');
  assert.deepEqual(
    plan.blocks.map((b) => `${b.date} ${b.start}-${b.end} ${b.title} ${b.label}`),
    ['2026-12-29 08:30-09:00 Hymns coral', '2026-12-29 13:00-14:00 Emails plum'],
  );
  assert.deepEqual(plan.blocks[1].tasks, [{ text: 'Email the band', sourceId: 'task:w1' }]);
});

// ---- The routes, with a stand-in for Claude ----
function fakeReq(body) {
  const req = new PassThrough();
  req.headers = {};
  req.end(body ? JSON.stringify(body) : undefined);
  return req;
}
function fakeRes() {
  return {
    status: 0,
    body: null,
    writeHead(status) {
      this.status = status;
    },
    end(text) {
      this.body = JSON.parse(text);
    },
  };
}

test('make, read and approve a plan', async () => {
  const user = { id: 'u1', name: 'Colby', email: 'colby@church.org', active: true };
  const staffState = { planners: { u1: { data } } };
  const staff = { store: { state: staffState, save() {}, user: (id) => (id === 'u1' ? user : null) }, currentUser: () => user };
  const calls = [];
  const claude = {
    beta: {
      messages: {
        create: async (params) => {
          calls.push(params);
          const input = JSON.parse(params.messages[0].content.split('\n').slice(1).join('\n'));
          const date = input.week.find((d) => !d.alreadyPast && d.workHours !== 'day off').date;
          return {
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: JSON.stringify({ summary: 'A calm week.', blocks: [{ date, start: '10:00', end: '11:00', title: 'Hymns', label: 'coral', tasks: [{ text: 'Pick hymns', sourceId: '' }] }] }) }],
          };
        },
      },
    },
  };
  const config = { timeZone: 'America/Phoenix', planModel: 'claude-opus-5-5', ownerEmail: 'colby@church.org' };
  const planner = createWeekPlanner({ config, staff, store: { state: { pcoAccounts: {} }, deviceFor: () => null }, client: claude });

  let res = fakeRes();
  await planner.routes['PUT /api/me/week-plan/settings'](fakeReq({ preferences: 'Mornings for sermon work' }), res);
  assert.equal(res.body.settings.preferences, 'Mornings for sermon work');

  res = fakeRes();
  const nextMonday = mondayOf(localNow(new Date(), 'America/Phoenix').date);
  await planner.routes['POST /api/me/week-plan'](fakeReq({ weekStart: nextMonday, feedback: 'No meetings Friday' }), res);
  assert.equal(res.status, 200);
  assert.equal(res.body.plan.status, 'ready');
  assert.equal(res.body.plan.blocks[0].title, 'Hymns');
  assert.equal(calls[0].model, 'claude-opus-5-5');
  assert.equal(calls[0].output_config.format.type, 'json_schema');
  assert.match(calls[0].messages[0].content, /Mornings for sermon work/);
  assert.match(calls[0].messages[0].content, /No meetings Friday/);

  res = fakeRes();
  planner.routes['GET /api/me/week-plan'](fakeReq(), res);
  assert.equal(res.body.available, true);
  assert.equal(res.body.plan.summary, 'A calm week.');
  assert.equal(res.body.settings.pcoAccount, undefined);

  const id = res.body.plan.id;
  res = fakeRes();
  await planner.routes['POST /api/me/week-plan/decision'](fakeReq({ id, decision: 'approved' }), res);
  assert.equal(res.body.plan.status, 'approved');

  // Sunday 3 PM makes next week's draft once; earlier on Sunday it waits.
  staffState.weekPlans.u1 = null;
  await planner.tick(new Date('2026-12-27T21:00:00Z')); // 2 PM
  assert.equal(staffState.weekPlans.u1, null);
  await planner.tick(new Date('2026-12-27T22:10:00Z')); // 3:10 PM
  assert.equal(staffState.weekPlans.u1.weekStart, WEEK);
  assert.equal(staffState.weekPlans.u1.trigger, 'sunday');
  const count = calls.length;
  await planner.tick(new Date('2026-12-27T23:10:00Z'));
  assert.equal(calls.length, count);
});

test('only the owner can use Claude planning', async () => {
  const owner = { id: 'u1', email: 'colby@church.org', active: true };
  const other = { id: 'u2', email: 'tim@church.org', active: true, admin: true };
  let me = other;
  const staff = { store: { state: { planners: {} }, save() {}, user: () => null }, currentUser: () => me };
  const planner = createWeekPlanner({ config: { timeZone: 'America/Phoenix', ownerEmail: 'colby@church.org' }, staff, store: { state: { pcoAccounts: {} } }, client: {} });
  let res = fakeRes();
  planner.routes['GET /api/me/week-plan'](fakeReq(), res);
  assert.deepEqual(res.body, { available: false, allowed: false });
  await assert.rejects(planner.routes['POST /api/me/week-plan'](fakeReq({}), fakeRes()), /only turned on for the Weeklight owner/);
  await assert.rejects(planner.routes['POST /api/me/week-plan/fit'](fakeReq({}), fakeRes()), /only turned on/);
  me = owner;
  res = fakeRes();
  planner.routes['GET /api/me/week-plan'](fakeReq(), res);
  assert.equal(res.body.allowed, true);
});

// Tue Dec 29, 10:00 AM. Locked meeting 9-10 Tue, Colby's own block 11-12 Tue, Claude blocks Tue 1-2 and Wed 9-10.
const fitBlocks = [
  { id: 'meet', title: 'Staff meeting', day: 2, date: null, start: '09:00', end: '10:00', locked: true, isMeeting: true },
  { id: 'mine', title: 'Lunch with Pastor', date: '2026-12-29', start: '11:00', end: '12:00' },
  { id: 'c1', title: 'Hymns', date: '2026-12-29', start: '13:00', end: '14:00', planWeek: WEEK, tasks: [{ id: 'a', text: 'Pick hymns', done: false }] },
  { id: 'c2', title: 'Slides', date: '2026-12-30', start: '09:00', end: '10:00', planWeek: WEEK, tasks: [{ id: 'b', text: 'Slides', done: true }] },
  { id: 'c3', title: 'Emails', date: '2026-12-29', start: '08:30', end: '09:00', planWeek: WEEK, tasks: [] },
];
const fitInput = () =>
  buildFitInput({ blocks: fitBlocks, task: { id: 'n1', title: 'Call the florist', due: '2026-12-30', duration: 30 }, today: '2026-12-29', nowMinute: 600, settings });

test('what Claude sees for a new task: only unstarted Claude blocks can move', () => {
  const input = fitInput();
  assert.deepEqual(input.days.map((d) => d.date), ['2026-12-29', '2026-12-30']);
  const movable = input.calendar.filter((c) => c.canMove).map((c) => c.blockId);
  assert.deepEqual(movable, ['c1']); // meeting locked, own block, c2 has a done task, c3 already started
  assert.equal(input.newTask.sourceId, 'task:n1');
});

test('a suggestion can never move a meeting or Colby’s own blocks', () => {
  const input = fitInput();
  const bad = cleanFit(
    { summary: 'x', moves: [{ blockId: 'meet', date: '2026-12-30', start: '13:00', end: '14:00' }, { blockId: 'c1', date: '2026-12-30', start: '13:00', end: '14:00' }], newBlocks: [{ date: '2026-12-29', start: '13:00', end: '13:30', title: 'Florist', label: 'blue', tasks: [] }], addToBlocks: [] },
    input,
    settings,
  );
  assert.deepEqual(bad.moves, []); // one forbidden move cancels all moves
  assert.deepEqual(bad.newBlocks, []); // so 1 PM is still Hymns
  const good = cleanFit(
    {
      summary: 'Moved Hymns to Wednesday to make room.',
      moves: [{ blockId: 'c1', date: '2026-12-30', start: '13:00', end: '14:00' }],
      newBlocks: [
        { date: '2026-12-29', start: '13:00', end: '13:30', title: 'Florist', label: 'blue', tasks: [{ text: 'Call the florist', sourceId: 'task:n1' }] },
        { date: '2026-12-29', start: '09:30', end: '10:00', title: 'Before now', label: 'plum', tasks: [] },
        { date: '2026-12-29', start: '11:30', end: '12:00', title: 'Over lunch', label: 'plum', tasks: [] },
      ],
      addToBlocks: [{ blockId: 'c1', text: 'Also order lilies' }, { blockId: 'mine', text: 'nope' }],
    },
    input,
    settings,
  );
  assert.deepEqual(good.moves.map((m) => `${m.blockId} ${m.from.date} ${m.from.start} -> ${m.date} ${m.start}`), ['c1 2026-12-29 13:00 -> 2026-12-30 13:00']);
  assert.deepEqual(good.newBlocks.map((b) => `${b.date} ${b.start} ${b.title} ${b.label}`), ['2026-12-29 13:00 Florist plum']); // meetings label not allowed
  assert.deepEqual(good.addToBlocks.map((a) => `${a.blockId} ${a.date} ${a.text}`), ['c1 2026-12-30 Also order lilies']);
});

test('suggest a spot for a new task through the route', async () => {
  const user = { id: 'u1', email: 'colby@church.org', active: true };
  const state = { planners: { u1: { data: {} } } };
  const staff = { store: { state, save() {}, user: () => user }, currentUser: () => user };
  let prompt = '';
  const claude = { beta: { messages: { create: async (p) => {
    prompt = p.messages[0].content;
    const input = JSON.parse(prompt.split('\n').slice(1).join('\n'));
    const day = input.days.find((d) => d.workHours !== 'day off' && d.date > input.today) || input.days[0];
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ summary: 'Wednesday morning works.', moves: [], addToBlocks: [], newBlocks: [{ date: day.date, start: '09:00', end: '09:30', title: 'Florist', label: 'plum', tasks: [{ text: 'Call the florist', sourceId: 'task:n1' }] }] }) }] };
  } } } };
  const planner = createWeekPlanner({ config: { timeZone: 'America/Phoenix', ownerEmail: 'colby@church.org', planModel: 'm' }, staff, store: { state: { pcoAccounts: {} } }, client: claude });
  const res = fakeRes();
  await planner.routes['POST /api/me/week-plan/fit'](fakeReq({ task: { id: 'n1', title: 'Call the florist', duration: 30 }, blocks: [] }), res);
  assert.match(prompt, /Call the florist/);
  assert.equal(res.body.suggestion.status, 'ready');
  assert.equal(res.body.suggestion.taskTitle, 'Call the florist');
  const decided = fakeRes();
  await planner.routes['POST /api/me/week-plan/suggestion'](fakeReq({ id: res.body.suggestion.id, decision: 'approved' }), decided);
  assert.equal(decided.body.suggestion.status, 'approved');
});

test('unfinished tasks from last week carry over, but not from deleted blocks or deleted tasks', () => {
  const base = JSON.parse(JSON.stringify(data));
  base['weeklight-planner-v1'].blocks.push(
    { id: 'old1', date: '2026-12-22', start: '09:00', end: '10:00', title: 'Admin', tasks: [
      { id: 'a', text: 'Call the florist', sourceId: '', done: false },
      { id: 'b', text: 'Already done', sourceId: '', done: true },
      { id: 'c', text: 'Deleted task', sourceId: 'task:gone', done: false },
    ] },
    { id: 'old2', date: '2026-12-15', start: '09:00', end: '10:00', title: 'Too old', tasks: [{ id: 'd', text: 'Two weeks ago', sourceId: '', done: false }] },
  );
  const input = buildPlanInput({ data: base, weekStart: WEEK, today: '2026-12-28', settings, pco });
  assert.deepEqual(input.leftFromLastWeek.map((t) => t.task), ['Call the florist']);
  assert.equal(input.leftFromLastWeek[0].wasIn, 'Admin');
});
