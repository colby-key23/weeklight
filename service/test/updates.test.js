import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

test('the service hands out signed planner updates', async () => {
  const updatesDir = mkdtempSync(join(tmpdir(), 'wl-updates-'));
  writeFileSync(join(updatesDir, 'latest.json'), '{"version":"1.2.3"}');
  writeFileSync(join(updatesDir, 'weeklight-web-1.2.3.zip'), 'zip-bytes');
  writeFileSync(join(updatesDir, 'secret.txt'), 'no');
  const config = { ...readConfig({}), dataDir: mkdtempSync(join(tmpdir(), 'wl-data-')), updatesDir };
  const server = createApp(config).server().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const manifest = await fetch(`${base}/updates/latest.json`);
    assert.equal(manifest.status, 200);
    assert.deepEqual(await manifest.json(), { version: '1.2.3' });
    const zip = await fetch(`${base}/updates/weeklight-web-1.2.3.zip`);
    assert.equal(zip.headers.get('content-type'), 'application/zip');
    assert.equal(await zip.text(), 'zip-bytes');
    assert.equal((await fetch(`${base}/updates/secret.txt`)).status, 404);
    assert.equal((await fetch(`${base}/updates/weeklight-web-9.9.9.zip`)).status, 404);
    assert.equal((await fetch(`${base}/updates/..%2Fsecret.txt`)).status, 404);
  } finally {
    server.close();
  }
});
