import test from 'node:test';
import assert from 'node:assert/strict';
import { checksForPlan, mondayBefore, twoWeeksBefore, localDate, ruleSetFor } from '../src/pco-checks.js';

test('due dates', () => {
  assert.equal(twoWeeksBefore('2027-01-03'), '2026-12-20');
  assert.equal(mondayBefore('2027-01-03'), '2026-12-28');
  assert.equal(mondayBefore('2026-12-23'), '2026-12-21');
  assert.equal(localDate('2026-12-20T15:30:00Z', 'America/Phoenix'), '2026-12-20');
  assert.equal(ruleSetFor('Contemporary Service'), 'contemporary');
  assert.equal(ruleSetFor('Blended Worship'), null);
});

test('traditional rules', () => {
  const checks = checksForPlan({
    ruleSet: 'traditional',
    serviceDate: '2027-01-03',
    items: [
      { title: 'Old Testament', itemType: 'item', description: 'Isaiah 60:1-6' },
      { title: 'Epistle Reading', itemType: 'item', description: '' },
      { title: 'Gospel Reading', itemType: 'item', description: 'Matthew 2:1-12' },
    ],
    people: [{ name: 'Sam', status: 'C', position: 'Media Screens', team: 'AVL Team' }],
    needed: [],
  });
  const by = Object.fromEntries(checks.map((c) => [c.id, c]));
  assert.equal(by.ot.done, true);
  assert.equal(by.epistle.done, false);
  assert.equal(by.gospel.done, true);
  assert.equal(by.media.done, true);
  assert.equal(by.ot.due, '2026-12-20');
});

test('contemporary rules', () => {
  const checks = checksForPlan({
    ruleSet: 'contemporary',
    serviceDate: '2027-01-03',
    items: [
      { title: 'Opening Song', itemType: 'item' },
      { title: 'Reckless Love', itemType: 'song' },
      { title: 'Creed', itemType: 'item', description: 'Worship leader will transition song.' },
      { title: 'Sermon Text', itemType: 'item', description: '' },
    ],
    people: [
      { name: 'A', status: 'C', team: 'Band', position: 'Drums' },
      { name: 'B', status: 'D', team: 'AVL Team', position: 'Sound' },
    ],
    needed: [{ quantity: 1, team: 'Band', position: 'Bass Guitar' }],
  });
  const by = Object.fromEntries(checks.map((c) => [c.id, c]));
  assert.equal(by.songs.done, false);
  assert.match(by.songs.detail, /1 song slot/);
  assert.equal(by.band.done, false);
  assert.equal(by.avl.done, false);
  assert.equal(by.creed.done, false);
  assert.equal(by.sermon.done, false);
  assert.equal(by.sermon.due, '2026-12-28');
  assert.equal(by.announcements.manual, true);
});
