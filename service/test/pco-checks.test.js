import test from 'node:test';
import assert from 'node:assert/strict';
import { thursdayBefore, thursdayTwoWeeksBefore, wednesdayBefore, elementName, mondayBefore, twoWeeksBefore, localDate, nameKey, ruleSetFor, tasksForPlan } from '../src/pco-checks.js';

const it = (title, itemType = 'item', description = '', extra = {}) => ({ id: title, title, itemType, description, ...extra });
const byKey = (elements) => Object.fromEntries(elements.map((e) => [e.key, e]));

test('due dates and service kinds', () => {
  assert.equal(twoWeeksBefore('2027-01-03'), '2026-12-20');
  assert.equal(mondayBefore('2027-01-03'), '2026-12-28');
  assert.equal(mondayBefore('2026-12-23'), '2026-12-21');
  assert.equal(wednesdayBefore('2027-01-03'), '2026-12-30');
  assert.equal(thursdayBefore('2027-01-10'), '2027-01-07');
  assert.equal(thursdayTwoWeeksBefore('2027-01-10'), '2026-12-31');
  assert.equal(thursdayBefore('2027-01-13'), '2027-01-07');
  assert.equal(thursdayTwoWeeksBefore('2027-01-13'), '2026-12-31');
  assert.equal(wednesdayBefore('2026-12-23'), '2026-12-16');
  assert.equal(localDate('2026-12-20T15:30:00Z', 'America/Phoenix'), '2026-12-20');
  assert.equal(ruleSetFor('Contemporary Service'), 'contemporary');
  assert.equal(ruleSetFor('Blended Worship'), 'blended');
  assert.equal(ruleSetFor('Mid-Week Services'), 'midweek');
  assert.equal(elementName('Confession and Absolution - 2'), 'Confession and Absolution');
  assert.equal(elementName('Greeting-8'), 'Greeting');
  assert.equal(nameKey("Prayer's of the Church"), 'prayers of the church');
});

test('traditional groups and rules', () => {
  const { elements } = tasksForPlan({
    serviceType: 'Traditional Worship',
    serviceDate: '2027-01-03',
    items: [
      it('Gathering', 'header'),
      it('Announcement Slides'),
      it('O Come All Ye Faithful', 'item', 'vs. 1,3'),
      it('Hymn of the Day'),
      it('Invocation'),
      it('Confession and Absolution - 2'),
      it('Kyrie'),
      it('Greeting'),
      it('Exodus 33:18-23'),
      it('Epistle Reading', 'item', ''),
      it('Apostles Creed'),
      it('Sermon', 'item', '', { hasSlides: true }),
      it('Song of Thanksgiving'),
    ],
    people: [],
    needed: [],
  });
  assert.deepEqual(elements.map((e) => e.title), ['Hymns', 'Readings', 'Sermon', 'Creed', 'Confession', 'Greeting']);
  const by = byKey(elements);
  assert.equal(by.songs.done, false);
  assert.equal(by.songs.detail, '1 of 2 hymns picked');
  assert.equal(by.readings.done, false);
  assert.equal(by.readings.detail, '1 of 2 readings in');
  assert.equal(by.sermon.done, true);
  assert.equal(by.creed.manual, true);
  assert.equal(by.confession.done, true, 'dash and number in the title');
  assert.equal(by.greeting.done, false, 'Greeting still needs its number');
  assert.equal(by.readings.due, '2026-12-17');
  assert.equal(by.confession.due, '2026-12-28');
  assert.equal(by.creed.due, '2026-12-28');
  assert.equal(by.sermon.due, '2026-12-30');
});

test('contemporary: creed, confession text, welcome against the template, Monday dues', () => {
  const starters = new Map([['welcome', ['~ Greet\n~ Announcements']]]);
  const plan = (welcome, confession) =>
    byKey(
      tasksForPlan({
        serviceType: 'Contemporary Service',
        serviceDate: '2027-01-03',
        items: [
          it('Welcome', 'item', welcome),
          it('Stationary Slide'),
          it('Opening Song'),
          it('Reckless Love', 'song'),
          it('Creed'),
          it('Sermon Text', 'item', '', { htmlDetails: '<p>Luke 2:1-20</p>' }),
          it('Sermon'),
          it('Confession and Absolution', 'item', confession),
          it('Words of Institution'),
        ],
        people: [],
        needed: [],
        starters,
      }).elements,
    );
  const before = plan('~ Greet\n~ Announcements', '');
  assert.equal(before.welcome.done, false, 'template text alone is not filled in');
  assert.equal(before.confession.done, false);
  assert.equal(before.creed.done, false);
  assert.equal(before.songs.detail, '1 of 2 songs picked');
  assert.equal(before.readings.done, true, 'text in the details box counts');
  assert.equal(before.readings.due, '2026-12-28');
  assert.equal(before.sermon.done, false);
  assert.equal(before.sermon.due, '2026-12-30');
  assert.equal(before.greeting, undefined);
  const after = plan('Greet: Pastor Dan. Announce: Christmas brunch', 'Written responsive confession');
  assert.equal(after.welcome.done, true);
  assert.equal(after.confession.done, true);
});

test('blended has no welcome; mid-week has hymns and welcome', () => {
  const blended = byKey(tasksForPlan({ serviceType: 'Blended Worship', serviceDate: '2027-01-10', items: [it('Welcome', 'item', 'x'), it('Apostles Creed')], people: [], needed: [] }).elements);
  assert.equal(blended.welcome, undefined);
  assert.equal(blended.creed.done, true);
  const mid = tasksForPlan({ serviceType: 'Mid-Week Services', serviceDate: '2026-12-24', items: [it('Welcome', 'item', 'Merry Christmas'), it('Silent Night', 'song'), it('Greeting', 'item', 'The Lord be with you')], people: [], needed: [] }).elements;
  assert.deepEqual(mid.map((e) => [e.title, e.done]), [['Hymns', true], ['Greeting', true], ['Welcome', true]]);
});

test('teams show counts only', () => {
  const { teams } = tasksForPlan({
    serviceType: 'Blended Worship',
    serviceDate: '2027-01-10',
    items: [],
    people: [
      { name: 'A', status: 'C', team: 'Band', position: 'Drums' },
      { name: 'B', status: 'U', team: 'Band', position: 'Keys' },
      { name: 'C', status: 'C', team: 'Audio/Visual', position: 'Sound' },
      { name: 'D', status: 'D', team: 'Audio/Visual', position: 'Slides' },
    ],
    needed: [{ quantity: 1, team: 'Band', position: 'Bass Guitar' }],
    teamNames: ['Band', 'Audio/Visual', 'Ushers'],
  });
  const by = Object.fromEntries(teams.map((t) => [t.group, t]));
  assert.equal(by.Band.done, false);
  assert.equal(by.Band.detail, '1 accepted · 1 waiting to accept · 1 still needed');
  assert.equal(by.Band.confirmed, undefined, 'no names');
  assert.equal(by['Audio/Visual'].done, true);
  assert.equal(by.Ushers.detail, 'Nobody scheduled yet');
  assert.equal(by.Ushers.due, '2027-01-07');
});
