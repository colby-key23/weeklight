import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

const realFetch = globalThis.fetch;
let server, base, nextEmail;

before(async () => {
  const config = readConfig({ PORT: '0', DATA_DIR: mkdtempSync(join(tmpdir(), 'wl-staff-')), OWNER_EMAIL: 'boss@church.org', STAFF_DOMAIN: 'church.org', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' });
  server = createApp(config).server();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  config.publicUrl = base;
  globalThis.fetch = (url, o) => {
    url = String(url);
    const json = (b) => Promise.resolve(new Response(JSON.stringify(b), { headers: { 'Content-Type': 'application/json' } }));
    if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'at-' + nextEmail, refresh_token: 'rt-' + nextEmail, expires_in: 3600, scope: 'openid email profile https://www.googleapis.com/auth/gmail.readonly' });
    if (url.includes('userinfo')) return json({ email: nextEmail, email_verified: true, name: nextEmail.split('@')[0] });

    return realFetch(url, o);
  };
});
after(() => { globalThis.fetch = realFetch; server.close(); });

const call = (path, { token, ...o } = {}) =>
  realFetch(base + path, { redirect: 'manual', ...o, headers: { ...(o.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

async function signIn(email) {
  nextEmail = email;
  const { poll, url } = await (await call('/api/staff/start', { method: 'POST' })).json();
  assert.deepEqual(await (await call(`/api/staff/poll?poll=${poll}`)).json(), { done: false });
  const start = await call(new URL(url).pathname + new URL(url).search);
  const auth = new URL(start.headers.get('location'));
  assert.equal(auth.searchParams.get('scope'), 'openid email profile', 'sign-in never asks for Gmail');
  const page = await call(`/staff/oauth/callback?code=x&state=${auth.searchParams.get('state')}`);
  const html = await page.text();
  if (page.status !== 200) return { status: page.status, html };
  assert.match(html, /You’re signed in/);
  const result = await (await call(`/api/staff/poll?poll=${poll}`)).json();
  assert.equal(result.done, true);
  assert.equal((await call(`/api/staff/poll?poll=${poll}`)).status, 410, 'a finished sign-in is picked up only once');
  return result;
}

test('only church accounts can sign in; owner is admin', async () => {
  const outsider = await signIn('someone@gmail.com');
  assert.equal(outsider.status, 403);
  assert.match(outsider.html, /isn’t on the Weeklight staff list/);
  const boss = await signIn('boss@church.org');
  assert.equal(boss.user.admin, true);
  const amy = await signIn('amy@church.org');
  assert.equal(amy.user.admin, false);
  const { staff } = await (await call('/api/staff', { token: amy.token })).json();
  assert.deepEqual(staff.map((s) => s.email), ['amy@church.org', 'boss@church.org']);
  assert.equal((await call('/api/staff')).status, 401);
});

test('each person has a private planner', async () => {
  const a = await signIn('amy@church.org');
  const b = await signIn('ben@church.org');
  assert.equal((await call('/api/me/planner', { method: 'PUT', token: a.token, body: JSON.stringify({ revision: 0, data: { x: '1' } }) })).status, 200);
  assert.equal((await (await call('/api/me/planner', { token: b.token })).json()).data, null);
  assert.deepEqual((await (await call('/api/me/planner', { token: a.token })).json()).data, { x: '1' });
  assert.equal((await call('/api/me/planner', { method: 'PUT', token: a.token, body: JSON.stringify({ revision: 0, data: {} }) })).status, 409);
});

test('direct messages, unread counts and read receipts', async () => {
  const a = await signIn('amy@church.org');
  const c = await signIn('cal@church.org');
  const d = await signIn('dee@church.org');
  const send = (from, to, text) => call(`/api/messages/${to.user.id}`, { method: 'POST', token: from.token, body: JSON.stringify({ text }) });
  assert.equal((await send(a, c, '   ')).status, 400);
  const sent = await (await send(a, c, 'Hi Cal, slides ready?')).json();
  await send(a, c, 'No rush');
  let inbox = await (await call('/api/messages', { token: c.token })).json();
  assert.equal(inbox.unread, 2);
  assert.equal(inbox.conversations[0].userId, a.user.id);
  const thread = await (await call(`/api/messages/${a.user.id}`, { token: c.token })).json();
  assert.deepEqual(thread.messages.map((m) => m.text), ['Hi Cal, slides ready?', 'No rush']);
  await call(`/api/messages/${a.user.id}/read`, { method: 'POST', token: c.token, body: JSON.stringify({ upTo: thread.messages[1].id }) });
  inbox = await (await call('/api/messages', { token: c.token })).json();
  assert.equal(inbox.unread, 0);
  const seen = await (await call(`/api/messages/${c.user.id}`, { token: a.token })).json();
  assert.equal(seen.theirLastRead, thread.messages[1].id);
  const newer = await (await call(`/api/messages/${a.user.id}?after=${sent.message.id}`, { token: c.token })).json();
  assert.equal(newer.messages.length, 1);
  // A third person can't see the conversation.
  const dInbox = await (await call('/api/messages', { token: d.token })).json();
  assert.equal(dInbox.conversations.length, 0);
});

test('admin can turn an account off, which signs them out', async () => {
  const boss = await signIn('boss@church.org');
  const e = await signIn('eve@church.org');
  assert.equal((await call(`/api/admin/staff/${boss.user.id}`, { method: 'POST', token: e.token, body: JSON.stringify({ active: false }) })).status, 403);
  assert.equal((await call(`/api/admin/staff/${e.user.id}`, { method: 'POST', token: boss.token, body: JSON.stringify({ active: false }) })).status, 200);
  assert.equal((await call('/api/me', { token: e.token })).status, 401);
  assert.equal((await signIn('eve@church.org')).status, 403);
});

test('admin can approve a personal Gmail address', async () => {
  const boss = await signIn('boss@church.org');
  const amy = await signIn('amy@church.org');
  const add = (token) => call('/api/admin/invites', { method: 'POST', token, body: JSON.stringify({ email: 'Frank.Staff@gmail.com' }) });
  assert.equal((await add(amy.token)).status, 403);
  assert.deepEqual((await (await add(boss.token)).json()).invites, ['frank.staff@gmail.com']);
  const frank = await signIn('frank.staff@gmail.com');
  assert.equal(frank.user.email, 'frank.staff@gmail.com');
  await call('/api/admin/invites', { method: 'DELETE', token: boss.token, body: JSON.stringify({ email: 'frank.staff@gmail.com' }) });
  assert.equal((await signIn('gina@gmail.com')).status, 403);
});

test('direct messages that ask for something show up as requests', async () => {
  const h = await signIn('hal@church.org');
  const i = await signIn('ivy@church.org');
  const send = (text) => call(`/api/messages/${i.user.id}`, { method: 'POST', token: h.token, body: JSON.stringify({ text }) });
  await send('Thanks!');
  await send('Can you send me the Christmas Eve run sheet by Friday?');
  const { suggestions } = await (await call('/api/me/requests', { token: i.token })).json();
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].source, 'messages');
  assert.equal(suggestions[0].from, 'hal');
  assert.equal(suggestions[0].fromId, h.user.id);
  assert.ok(suggestions[0].request.date, 'by Friday becomes a date');
  assert.equal((await (await call('/api/me/requests', { token: h.token })).json()).suggestions.length, 0, 'the sender gets nothing');
});
