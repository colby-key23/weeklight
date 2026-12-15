import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

const realFetch = globalThis.fetch;
let server, base;
const now = Math.floor(Date.now() / 1000);
const ts = (secondsAgo) => `${now - secondsAgo}.000100`;

function mockFetch(url, options = {}) {
  url = String(url);
  if (url.startsWith(base)) return realFetch(url, options);
  const ok = (body) => Promise.resolve(new Response(JSON.stringify({ ok: true, ...body })));
  const u = new URL(url);
  switch (u.pathname) {
    case '/api/oauth.v2.access':
      return ok({ authed_user: { id: 'UOWNER', access_token: 'xoxp-test' }, team: { id: 'T1', name: 'Saving Team' } });
    case '/api/auth.test':
      return ok({ url: 'https://team.slack.com/' });
    case '/api/users.conversations':
      return ok({
        channels: [
          { id: 'D1', is_im: true, updated: now },
          { id: 'G1', is_mpim: true, updated: now - 10 },
        ],
      });
    case '/api/conversations.history':
      if (u.searchParams.get('channel') === 'D1')
        return ok({
          messages: [
            { user: 'UTIM', text: 'Can you send me the set list for Sunday by Friday?', ts: ts(3600) },
            { user: 'UTIM', text: 'thanks!', ts: ts(3000) },
            { user: 'UOWNER', text: 'Could you check this?', ts: ts(2000) },
            { bot_id: 'B1', subtype: 'bot_message', text: 'Please review the build', ts: ts(1000) },
          ],
        });
      return ok({ messages: [{ user: 'UJO', text: 'Lunch was great', ts: ts(500) }] });
    case '/api/search.messages':
      return ok({
        messages: {
          matches: [
            {
              user: 'UJO',
              text: '<@UOWNER> please confirm the rehearsal time',
              ts: ts(7200),
              channel: { id: 'C9', name: 'worship' },
              permalink: 'https://team.slack.com/archives/C9/p1',
            },
          ],
        },
      });
    case '/api/users.info':
      return ok({
        user: { profile: { display_name: { UTIM: 'Tim', UJO: 'Jo', UOWNER: 'Colby' }[u.searchParams.get('user')] } },
      });
    case '/api/chat.getPermalink':
      return ok({ permalink: `https://team.slack.com/archives/${u.searchParams.get('channel')}/p2` });
    case '/api/auth.revoke':
      return ok({});
  }
  throw new Error('Unexpected upstream call ' + url);
}

before(async () => {
  const config = readConfig({
    PUBLIC_URL: 'http://127.0.0.1:0',
    DATA_DIR: mkdtempSync(join(tmpdir(), 'wls-')),
    SLACK_CLIENT_ID: 'id',
    SLACK_CLIENT_SECRET: 's',
  });
  server = createApp(config).server();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  config.publicUrl = base;
  globalThis.fetch = mockFetch;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

const call = (path, { token, ...options } = {}) =>
  realFetch(base + path, {
    redirect: 'manual',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

test('Slack: sign in, pair, find requests in DMs and mentions, disconnect', async () => {
  const start = await call('/slack/oauth/start');
  assert.equal(start.status, 302);
  const auth = new URL(start.headers.get('location'));
  assert.equal(auth.searchParams.get('user_scope'), 'im:history,im:read,mpim:history,mpim:read,search:read,users:read');
  const page = await (await call(`/slack/oauth/callback?code=c&state=${auth.searchParams.get('state')}`)).text();
  const code = page.match(/id="code">(\w{8})</)[1];
  const { token } = await (await call('/api/slack/pair', { method: 'POST', body: JSON.stringify({ code }) })).json();
  assert.ok(token);
  const result = await (await call('/api/slack/suggestions', { token })).json();
  assert.equal(result.accountName, 'Saving Team');
  const titles = result.suggestions.map((s) => s.request.title);
  assert.deepEqual(
    titles.sort(),
    ['Can you send me the set list for Sunday by Friday?', 'please confirm the rehearsal time'].sort(),
  );
  const dm = result.suggestions.find((s) => s.from === 'Tim');
  assert.ok(dm.url.includes('/archives/D1/'));
  assert.ok(dm.request.date, 'a date was found for "by Friday"');
  const mention = result.suggestions.find((s) => s.from === 'Jo in #worship');
  assert.equal(mention.url, 'https://team.slack.com/archives/C9/p1');
  assert.equal(result.filteredCount, 1);
  assert.equal((await call('/api/slack/disconnect', { method: 'DELETE', token })).status, 200);
  assert.equal((await call('/api/slack/suggestions', { token })).status, 401);
});
