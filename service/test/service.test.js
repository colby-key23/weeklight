import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

const realFetch = globalThis.fetch;
let server, base;
let pcoWho = { sub: '42', name: 'Owner', organization_id: 7, organization_name: 'Church' };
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
  if (url === 'https://api.planningcenteronline.com/oauth/userinfo') return json(pcoWho);
  if (url.includes('/services/v2/service_types?')) return json({ data: [{ id: '1', attributes: { name: 'Sunday Worship' } }] });
  if (url.includes('/items?where')) return json({ data: [], meta: { total_count: 5 } });
  if (url.includes('/teams?')) return json({ data: [{ id: 't1', attributes: { name: 'Band' } }, { id: 't2', attributes: { name: 'Ushers' } }] });
  if (url.includes('/items?per_page')) return json({ data: [
    { id: 'i1', attributes: { title: 'Gathering', item_type: 'header' } },
    { id: 'i2', attributes: { title: 'O Come All Ye Faithful', item_type: 'song' } },
    { id: 'i3', attributes: { title: 'Gospel Reading', item_type: 'item', description: 'Luke 1:39-45' } },
    { id: 'i4', attributes: { title: 'Benediction', item_type: 'item' } },
  ] });
  if (url.includes('/team_members?')) return json({ data: [
    { id: 'p1', attributes: { name: 'Ann', status: 'C', team_position_name: 'Keys' }, relationships: { team: { data: { type: 'Team', id: 't1' } } } },
    { id: 'p2', attributes: { name: 'Bo', status: 'U', team_position_name: 'Drums' }, relationships: { team: { data: { type: 'Team', id: 't1' } } } },
  ], included: [{ type: 'Team', id: 't1', attributes: { name: 'Band' } }] });
  if (url.includes('/plans?filter=future')) return json({ data: [{ id: '99', attributes: { title: 'Advent 4', sort_date: new Date(Date.now() + 3 * 86400000).toISOString(), items_count: 12, plan_people_count: 9, planning_center_url: 'https://services.planningcenteronline.com/plans/99' } }] });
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

test('Planning Center: each person signs in, pairs, lists plans, disconnects only themselves', async () => {
  const unpaired = await call('/api/services/upcoming', { token: 'nope' });
  assert.equal(unpaired.status, 401);
  assert.match((await unpaired.json()).error, /isn’t paired/);
  const code = await signIn('/oauth/start');
  const { token } = await (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: code.toLowerCase() }) })).json();
  assert.ok(token);
  const reuse = await call('/api/pair', { method: 'POST', body: JSON.stringify({ code }) });
  assert.equal(reuse.status, 400, 'a code can only be used once');
  const result = await (await call('/api/services/upcoming', { token })).json();
  const { plans, syncedAt, account } = result;
  assert.ok(syncedAt);
  assert.equal(account.name, 'Owner');
  assert.equal(plans.length, 1);
  assert.deepEqual([plans[0].title, plans[0].serviceType, plans[0].itemCount, plans[0].songCount, plans[0].planPeopleCount], ['Advent 4', 'Sunday Worship', 12, 1, 9]);
  assert.equal(plans[0].detailed, true);
  assert.deepEqual(plans[0].elements.map((e) => [e.group, e.done]), [['Songs', true], ['Gospel reading', true], ['Benediction', false]]);
  assert.deepEqual(plans[0].teams.map((t) => [t.group, t.done]), [['Band', false], ['Ushers', false]]);

  // A second staff member connects their own Planning Center.
  pcoWho = { sub: '43', name: 'Second', organization_id: 7, organization_name: 'Church' };
  const code2 = await signIn('/oauth/start');
  const second = await (await call('/api/pair', { method: 'POST', body: JSON.stringify({ code: code2 }) })).json();
  assert.equal((await (await call('/api/services/upcoming', { token: second.token })).json()).account.name, 'Second');
  assert.equal((await (await call('/api/services/upcoming', { token })).json()).account.name, 'Owner');

  // Someone from another church's Planning Center is turned away.
  pcoWho = { sub: '44', name: 'Stranger', organization_id: 8, organization_name: 'Other' };
  const start = await call('/oauth/start');
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  assert.equal((await call(`/oauth/callback?code=x&state=${state}`)).status, 403);
  pcoWho = { sub: '42', name: 'Owner', organization_id: 7, organization_name: 'Church' };

  assert.equal((await call('/api/disconnect', { method: 'DELETE', token })).status, 200);
  assert.equal((await call('/api/services/upcoming', { token })).status, 401);
  assert.equal((await call('/api/services/upcoming', { token: second.token })).status, 200, 'other people stay connected');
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
