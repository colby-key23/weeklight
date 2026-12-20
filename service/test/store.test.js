import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, hash } from '../src/store.js';

test('the old shared Planning Center connection becomes its owner’s own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wl-store-'));
  writeFileSync(
    join(dir, 'weeklight-store.json'),
    JSON.stringify({
      pco: { accessToken: 'a', refreshToken: 'r', expiresAt: 1, personId: '42', name: 'Colby' },
      devices: [
        { tokenHash: hash('t1'), kind: 'pco' },
        { tokenHash: hash('t2'), kind: 'email' },
      ],
    }),
  );
  const store = new Store(dir);
  assert.equal(store.state.pco, null);
  assert.equal(store.state.pcoAccounts['42'].name, 'Colby');
  assert.equal(store.deviceFor('t1', 'pco').account, '42');
  assert.equal(store.deviceFor('t2', 'email').account, undefined);
});
