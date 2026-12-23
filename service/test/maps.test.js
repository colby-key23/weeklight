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

test('a Maps private key signs its own tokens (ES256), pasted on one line or many', async () => {
  const { generateKeyPairSync, verify } = await import('node:crypto');
  const { signMapsToken, readMapsKey } = await import('../src/maps.js');
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const oneLine = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  for (const text of [pem, pem.replace(/\n/g, '\\n'), oneLine]) {
    const token = signMapsToken({ keyId: 'ABC123DEFG', teamId: 'TEAM123456', privateKey: readMapsKey(text) }, 1_700_000_000_000);
    const [h, p, sig] = token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'ABC123DEFG', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(p, 'base64url'));
    assert.equal(claims.iss, 'TEAM123456');
    assert.equal(claims.scope, 'server_api');
    assert.equal(claims.exp - claims.iat, 3600);
    assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  }
  // The service uses the signed token to get its access token.
  let auth = '';
  const maps = createMaps({
    config: { mapsKeyId: 'ABC123DEFG', mapsTeamId: 'TEAM123456', mapsPrivateKey: pem },
    staff,
    fetchImpl: async (url, opts) => {
      if (String(url).endsWith('/v1/token')) {
        auth = opts.headers.Authorization;
        return { ok: true, json: async () => ({ accessToken: 'acc', expiresInSeconds: 1800 }) };
      }
      return { ok: true, json: async () => ({ etas: [{ expectedTravelTimeSeconds: 600 }] }) };
    },
  });
  assert.deepEqual(await maps.travel([{ from: { lat: 1, lng: 1 }, to: { lat: 2, lng: 2 } }]), [{ minutes: 10, meters: null }]);
  assert.match(auth, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
});
