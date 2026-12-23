import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaps, cleanPlace } from '../src/maps.js';

const staff = { currentUser: () => ({ id: 'u1' }) };

test('places are cleaned', () => {
  assert.equal(cleanPlace({ lat: 'x', lng: 1 }), null);
  assert.deepEqual(cleanPlace({ name: 'Church', lat: 33.1234567, lng: -111.9 }), { name: 'Church', address: '', lat: 33.123457, lng: -111.9 });
});

test('travel asks Apple once per leg and hour, with a fresh access token', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push([String(url), opts.headers.Authorization]);
    if (String(url).endsWith('/v1/token')) return { ok: true, json: async () => ({ accessToken: 'acc', expiresInSeconds: 1800 }) };
    return { ok: true, json: async () => ({ etas: [{ expectedTravelTimeSeconds: 1090, distanceMeters: 15000 }] }) };
  };
  const maps = createMaps({ config: { mapsAuthToken: 'auth' }, staff, fetchImpl });
  const leg = { from: { lat: 33.4, lng: -111.9 }, to: { lat: 33.5, lng: -112 }, departAt: '2030-01-07T16:00:00Z' };
  assert.deepEqual(await maps.travel([leg, { from: null, to: null }]), [{ minutes: 19, meters: 15000 }, null]);
  await maps.travel([leg]);
  assert.equal(calls.length, 2); // one token + one ETA, the second call came from the cache
  assert.equal(calls[0][1], 'Bearer auth');
  assert.equal(calls[1][1], 'Bearer acc');
  assert.match(calls[1][0], /departureDate=2030-01-07T16%3A00%3A00Z/);
});

test('no Maps key means a clear message', async () => {
  const maps = createMaps({ config: { mapsAuthToken: '' }, staff, fetchImpl: async () => ({}) });
  await assert.rejects(() => maps.travel([{ from: { lat: 1, lng: 1 }, to: { lat: 2, lng: 2 } }]), /isn’t set up/);
});
