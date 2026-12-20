import test from 'node:test';
import assert from 'node:assert/strict';
import { elementName, mondayBefore, twoWeeksBefore, localDate, ruleSetFor, tasksForPlan } from '../src/pco-checks.js';

test('due dates and service kinds', () => {
  assert.equal(twoWeeksBefore('2027-01-03'), '2026-12-20');
  assert.equal(mondayBefore('2027-01-03'), '2026-12-28');
  assert.equal(mondayBefore('2026-12-23'), '2026-12-21');
  assert.equal(localDate('2026-12-20T15:30:00Z', 'America/Phoenix'), '2026-12-20');
  assert.equal(ruleSetFor('Contemporary Service'), 'contemporary');
  assert.equal(ruleSetFor('Blended Worship'), 'blended');
  assert.equal(ruleSetFor('Mid-Week Services'), 'midweek');
  assert.equal(elementName('Prayer of the Church - Advent 4'), 'Prayer of the Church');
  assert.equal(elementName('Kyrie:  Lord have mercy'), 'Kyrie');
});

test('every element except headers becomes a line', () => {
  const { elements } = tasksForPlan({
    serviceType: 'Traditional Worship',
    serviceDate: '2027-01-03',
    items: [
      { id: '1', title: 'Gathering', itemType: 'header' },
      { id: '2', title: 'Opening Hymn', itemType: 'item' },
      { id: '3', title: 'Joy to the World', itemType: 'song' },
      { id: '4', title: 'Old Testament', itemType: 'item', description: 'Isaiah 60:1-6' },
      { id: '5', title: 'Epistle Reading', itemType: 'item', description: '' },
      { id: '6', title: 'Gospel: Matthew 2:1-12', itemType: 'item' },
      { id: '7', title: 'Prayer of the Church', itemType: 'item' },
    ],
    people: [],
    needed: [],
  });
  const by = Object.fromEntries(elements.map((e) => [e.id, e]));
  assert.equal(elements.length, 6, 'header skipped');
  assert.equal(by['item:2'].key, 'songs');
  assert.equal(by['item:2'].done, false);
  assert.equal(by['item:3'].done, true);
  assert.equal(by['item:4'].done, true);
  assert.equal(by['item:5'].done, false);
  assert.equal(by['item:6'].done, true, 'reference in the title counts');
  assert.equal(by['item:7'].manual, true);
  assert.equal(by['item:7'].key, 'el:prayer of the church');
  assert.equal(by['item:7'].due, '2026-12-20');
});

test('contemporary creed, sermon and announcements', () => {
  const { elements } = tasksForPlan({
    serviceType: 'Contemporary Service',
    serviceDate: '2027-01-03',
    items: [
      { id: '1', title: 'Creed', itemType: 'item' },
      { id: '2', title: 'Sermon Text', itemType: 'item' },
      { id: '3', title: 'Announcements', itemType: 'item' },
    ],
    people: [],
    needed: [],
  });
  const by = Object.fromEntries(elements.map((e) => [e.id, e]));
  assert.equal(by['item:1'].key, 'creed');
  assert.equal(by['item:1'].done, false);
  assert.equal(by['item:2'].due, '2026-12-28');
  assert.equal(by['item:3'].due, '2026-12-28');
});

test('teams: accepted, waiting, open, declined, and empty teams', () => {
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
  assert.match(by.Band.detail, /1 accepted · 1 waiting to accept · 1 still needed/);
  assert.deepEqual(by.Band.pending, ['B (Keys)']);
  assert.deepEqual(by.Band.openPositions, ['Bass Guitar']);
  assert.equal(by['Audio/Visual'].done, true);
  assert.match(by['Audio/Visual'].detail, /1 declined/);
  assert.equal(by.Ushers.done, false);
  assert.equal(by.Ushers.detail, 'Nobody scheduled yet');
  assert.equal(by.Ushers.due, '2026-12-27');
});

test('real Saving Grace plan titles', () => {
  const { elements } = tasksForPlan({
    serviceType: 'Traditional Worship',
    serviceDate: '2026-12-27',
    items: [
      { id: '1', title: 'Exodus 33:18-23 and 34:5-9', itemType: 'item' },
      { id: '2', title: 'John 1:14-18', itemType: 'item' },
      { id: '3', title: 'O Come All Ye Faithful', itemType: 'item', description: 'vs. 1,3' },
      { id: '4', title: 'Greeting-8', itemType: 'item' },
      { id: '5', title: "Prayer's of the Church", itemType: 'item' },
      { id: '6', title: ' Communion Song #2', itemType: 'item' },
      { id: '7', title: '1 Corinthians 13:1-3', itemType: 'item' },
      { id: '8', title: 'Confession and Absolution - 2', itemType: 'item' },
    ],
    people: [],
    needed: [],
  });
  assert.deepEqual(
    elements.map((e) => [e.key, e.done]),
    [
      ['reading:ot', true],
      ['reading:gospel', true],
      ['songs', true],
      ['el:greeting', false],
      ['el:prayers of the church', false],
      ['songs', false],
      ['reading:epistle', true],
      ['el:confession and absolution', false],
    ],
  );
});
