import test from 'node:test';
import assert from 'node:assert/strict';
import { isPromotional, looksLikeRequest } from '../src/request-filter.js';

test('keeps real asks', () => {
  for (const text of [
    'Can you send me the set list for Sunday by Friday?',
    'Hey Colby, please confirm the rehearsal time',
    'Would you be able to cover keys on the 28th?',
    'I need your approval on the budget before Thursday.',
    'Are you free Tuesday at 2 to talk about Lent?',
    'Let me know if the 10am slot works.',
  ])
    assert.equal(looksLikeRequest(text), true, text);
});

test('drops non-asks', () => {
  for (const text of [
    'Lunch was great',
    'thanks!',
    'FYI the projector was fixed this morning, no action needed.',
    'Just a heads up that the office closes early Friday.',
    'Here are the notes from yesterday.',
    'Please note the parking lot will be repaved.',
  ])
    assert.equal(looksLikeRequest(text), false, text);
});

test('spots promotions', () => {
  assert.equal(isPromotional("You're invited! Register now for our free webinar on church growth."), true);
  assert.equal(isPromotional('Save 20% off worship software. Unsubscribe here.'), true);
  assert.equal(isPromotional('Can you send me the set list?'), false);
});
