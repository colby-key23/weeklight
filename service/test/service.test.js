import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

const realFetch = globalThis.fetch;
let server, base;
const upstream = []; // log of mocked upstream calls

const b64 = (s) => Buffer.from(s).toString('base64url');
const gmailMessages = {
  m1: { id: 'm1', threadId: 't1', internalDate: String(Date.UTC(2026, 11, 10, 17)), labelIds: ['INBOX'], snippet: 'Can you send the slides',
    payload: { headers: [{ name: 'From', value: 'Pastor Sam <sam@church.org>' }, { name: 'To', value: 'owner@church.org' }, { name: 'Subject', value: 'Re: Sunday slides' }],
      mimeType: 'text/plain', body: { data: b64('Hi! Can you send the Sunday slides by Friday?\n\nOn Tue someone wrote:\n> old') } } },
  m2: { id: 'm2', threadId: 't2', internalDate: String(Date.UTC(2026, 11, 11, 17)), labelIds: ['INBOX'], snippet: 'Newsletter',
    payload: { headers: [{ name: 'From', value: 'news@church.org' }, { name: 'To', value: 'owner@church.org' }, { name: 'Subject', value: 'Weekly news' }, { name: 'List-Unsubscribe', value: '<mailto:x>' }],
      mimeType: 'text/plain', body: { data: b64('Please read our news') } } },
  m3: { id: 'm3', threadId: 't3', internalDate: String(Date.UTC(2026, 11, 12, 17)), labelIds: ['INBOX'], snippet: 'Invitation',
    payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: 'Jo <jo@church.org>' }, { name: 'To', value: 'owner@church.org' }, { name: 'Subject', value: 'Invitation: Rehearsal' }],
      parts: [{ mimeType: 'text/plain', body: { data: b64('Join us') } }, { mimeType: 'text/calendar', body: { data: b64(
        'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nDTSTART:20261218T010000Z\r\nDTEND:20261218T020000Z\r\nSUMMARY:Christmas Eve\r\n  rehearsal\r\nLOCATION:Sanctuary\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n') } }] } },
  m4: { id: 'm4', threadId: 't4', internalDate: String(Date.UTC(2026, 11, 12, 17)), labelIds: ['INBOX'], snippet: 'FYI',
    payload: { headers: [{ name: 'From', value: 'a@b.org' }, { name: 'To', value: 'staff@church.org' }, { name: 'Subject', value: 'FYI' }], mimeType: 'text/plain', body: { data: b64('Can you all read this?') } } },
};

function mockFetch(url, options = {}) {
  url = String(url);
  upstream.push(url);
  const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  if (url.startsWith(base)) return realFetch(url, options);
  if (url === 'https://api.planningcenteronline.com/oauth/token') return json({ access_token: 'pco-at', refresh_token: 'pco-rt', expires_in: 7200 });
  if (url === 'https://api.planningcenteronline.com/oauth/userinfo') return json({ sub: '42', name: 'Owner', organization_id: 7, organization_name: 'Church' });
  if (url.includes('/services/v2/service_types?')) return json({ data: [{ id: '1', attributes: { name: 'Sunday Worship' } }] });
  if (url.includes('/items?where')) return json({ data: [], meta: { total_count: 5 } });
  if (url.includes('/plans?filter=future')) return json({ data: [{ id: '99', attributes: { title: 'Advent 4', sort_date: new Date(Date.now() + 3 * 86400000).toISOString(), items_count: 12, plan_people_count: 9, planning_center_url: 'https://services.planningcenteronline.com/plans/99' } }] });
  if (url.endsWith('/services/v2/service_types/1/plans/99/items?include=song,arrangement&per_page=100'))
    return json({
      data: [
        { id: 'i1', attributes: { item_type: 'header', title: 'Worship', sequence: 1 } },
        { id: 'i3', attributes: { item_type: 'item', title: 'Goodbye Slide', description: 'Go in peace', sequence: 3 } },
        { id: 'i2', attributes: { item_type: 'song', title: 'Goodness Of God', sequence: 2, key_name: 'C', custom_arrangement_sequence: null },
          relationships: { song: { data: { type: 'Song', id: 's1' } }, arrangement: { data: { type: 'Arrangement', id: 'a1' } } } },
      ],
      included: [
        { type: 'Song', id: 's1', attributes: { title: 'Goodness Of God', author: 'Ed Cash', ccli_number: 7117726, copyright: ' 2018 Alletrop ' } },
        { type: 'Arrangement', id: 'a1', attributes: { name: 'Default', lyrics: 'VERSE 1\nI love You Lord', sequence: ['Verse 1'] } },
      ],
      links: {},
    });
  if (url.endsWith('/services/v2/service_types/1/plans/99')) return json({ data: { id: '99', attributes: { title: 'Advent 4', dates: 'December 20, 2026', sort_date: '2026-12-20T17:00:00Z', planning_center_url: 'https://services.planningcenteronline.com/plans/99' } } });
  if (url.endsWith('/services/v2/service_types/1')) return json({ data: { id: '1', attributes: { name: 'Sunday Worship' } } });
  if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'g-at', refresh_token: 'g-rt', expires_in: 3600 });
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo') return json({ email: 'Owner@church.org' });
  if (url.includes('/gmail/v1/users/me/messages?')) return json({ messages: Object.keys(gmailMessages).map((id) => ({ id })) });
  const m = url.match(/messages\/(\w+)\?format=full/);
  if (m) return json(gmailMessages[m[1]]);
  if (url.includes('revoke')) return json({});
  throw new Error('Unexpected upstream call ' + url);
}

before(async () => {
  const config = readConfig({ PUBLIC_URL: 'http://127.0.0.1:0', DATA_DIR: mkdtempSync(join(tmpdir(), 'wl-')), OWNER_EMAIL: 'owner@church.org', PCO_CLIENT_ID: 'id', PCO_CLIENT_SECRET: 's', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', TIME_ZONE: 'America/Phoenix' });
  const app = createApp(config);
  server = app.server();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  config.publicUrl = base;
  globalThis.fetch = mockFetch;
});
after(() => { globalThis.fetch = realFetch; server.close(); });

const call = (path, { token, ...options } = {}) => {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  return realFetch(base + path, { redirect: 'manual', ...options, headers });
};
async function signIn(startPath) {
  const start = await call(startPath);
  assert.equal(start.status, 302);
  const auth = new URL(start.headers.get('location'));
  const callbackPath = new URL(auth.searchParams.get('redirect_uri')).pathname;
  const page = await call(`${callbackPath}?code=abc&state=${auth.searchParams.get('state')}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  return html.match(/<div class="code" id="code">([A-Z0-9]{8})<\/div>/)[1];
}

test('CORS preflight is allowed for the app', async () => {
  const res = await call('/api/planner/state', { method: 'OPTIONS' });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
});

test('Planning Center: sign in, pair, list plans, disconnect', async () => {
  const unpaired = await call('/api/services/upcoming', { token: 'nope' });
  assert.equal(unpaired.status, 401);
  assert.match((await unpaired.json()).error, /isn’t paired/);
  const code = await signIn('/oauth/start');
  const { token } = await (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: code.toLowerCase() }) })).json();
  assert.ok(token);
  const reuse = await call('/api/pair', { method: 'POST', body: JSON.stringify({ code }) });
  assert.equal(reuse.status, 400, 'a code can only be used once');
  const { plans, syncedAt } = await (await call('/api/services/upcoming', { token })).json();
  assert.ok(syncedAt);
  assert.equal(plans.length, 1);
  assert.deepEqual([plans[0].title, plans[0].serviceType, plans[0].itemCount, plans[0].songCount, plans[0].planPeopleCount], ['Advent 4', 'Sunday Worship', 12, 5, 9]);
  assert.equal((await call('/api/disconnect', { method: 'DELETE', token })).status, 200);
  assert.equal((await call('/api/services/upcoming', { token })).status, 401);
});

test('Planning Center: plan detail for Weeklight Present', async () => {
  const code = await signIn('/oauth/start');
  const { token } = await (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code }) })).json();
  assert.equal((await call('/api/services/plan?serviceType=1&plan=99')).status, 401);
  assert.equal((await call('/api/services/plan?serviceType=1&plan=../x', { token })).status, 400);
  const detail = await (await call('/api/services/plan?serviceType=1&plan=99', { token })).json();
  assert.equal(detail.plan.serviceType, 'Sunday Worship');
  assert.equal(detail.plan.title, 'Advent 4');
  assert.deepEqual(detail.items.map((i) => [i.type, i.title]), [['header', 'Worship'], ['song', 'Goodness Of God'], ['item', 'Goodbye Slide']]);
  const song = detail.items[1];
  assert.deepEqual(song.song, { id: 's1', title: 'Goodness Of God', author: 'Ed Cash', copyright: '2018 Alletrop', ccli: '7117726' });
  assert.deepEqual(song.arrangement, { id: 'a1', name: 'Default', lyrics: 'VERSE 1\nI love You Lord', sequence: ['Verse 1'] });
  assert.deepEqual(song.customSequence, []);
});

test('Weeklight Present is served at /present/', async () => {
  const redirectRes = await call('/present');
  assert.equal(redirectRes.status, 302);
  const page = await call('/present/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /Weeklight <b>Present<\/b>/);
  const js = await call('/present/js/convert.js');
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.equal((await call('/present/%2e%2e/service/package.json')).status, 404);
  assert.equal((await call('/present/../README.md')).status, 404);
  assert.equal((await call('/present/missing.js')).status, 404);
});

test('Gmail: one code pairs Gmail and planner sync; suggestions are filtered', async () => {
  const code = await signIn('/google/oauth/start');
  const email = await (await call('/api/email/pair', { method: 'POST', body: JSON.stringify({ code }) })).json();
  const planner = await (await call('/api/planner/pair', { method: 'POST', body: JSON.stringify({ code }) })).json();
  assert.ok(email.token && planner.token && email.token !== planner.token);
  const result = await (await call('/api/email/suggestions', { token: email.token })).json();
  assert.equal(result.accountEmail, 'owner@church.org');
  assert.equal(result.scannedCount, 4);
  assert.equal(result.filteredCount, 1);
  const byId = Object.fromEntries(result.suggestions.map((s) => [s.id, s]));
  assert.deepEqual(Object.keys(byId).sort(), ['m1', 'm3']);
  assert.equal(byId.m1.request.kind, 'task');
  assert.equal(byId.m1.request.title, 'Sunday slides');
  assert.equal(byId.m1.request.date, '2026-12-11'); // "by Friday" after Thu Dec 10
  assert.ok(!byId.m1.body.includes('old'), 'quoted reply removed');
  assert.deepEqual(
    [byId.m3.request.kind, byId.m3.request.title, byId.m3.request.date, byId.m3.request.start, byId.m3.request.end, byId.m3.request.location],
    ['event', 'Christmas Eve rehearsal', '2026-12-17', '18:00', '19:00', 'Sanctuary'],
  );
  // Gmail token cannot read planner state and vice versa.
  assert.equal((await call('/api/planner/state', { token: email.token })).status, 401);
  assert.equal((await call('/api/email/suggestions', { token: planner.token })).status, 401);
});

test('Planner sync uses revisions and rejects stale writes', async () => {
  const code = await signIn('/google/oauth/start');
  const { token } = await (await call('/api/planner/pair', { method: 'POST', body: JSON.stringify({ code }) })).json();
  const first = await (await call('/api/planner/state', { token })).json();
  assert.equal(first.data, null);
  const put = await call('/api/planner/state', { method: 'PUT', token, body: JSON.stringify({ revision: first.revision, data: { 'weeklight-planner-v1': { blocks: [] } } }) });
  assert.equal(put.status, 200);
  const { revision } = await put.json();
  assert.equal(revision, first.revision + 1);
  const stale = await call('/api/planner/state', { method: 'PUT', token, body: JSON.stringify({ revision: first.revision, data: {} }) });
  assert.equal(stale.status, 409);
  const now = await (await call('/api/planner/state', { token })).json();
  assert.deepEqual(now.data, { 'weeklight-planner-v1': { blocks: [] } });
});

test('Only the owner Google account can connect', async () => {
  const start = await call('/google/oauth/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const saved = globalThis.fetch;
  globalThis.fetch = (url, o) => String(url).includes('userinfo') ? Promise.resolve(new Response(JSON.stringify({ email: 'stranger@x.com' }))) : saved(url, o);
  const res = await call(`/google/oauth/callback?code=x&state=${state}`);
  globalThis.fetch = saved;
  assert.equal(res.status, 403);
});

test('Sign-in callback rejects an unknown state', async () => {
  assert.equal((await call('/oauth/callback?code=x&state=forged')).status, 400);
});
