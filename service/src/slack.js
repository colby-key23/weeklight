// Slack: sign in as the owner and read direct messages and @mentions for requests (read only).
// Uses a Slack *user* token, so Weeklight sees what the owner can see and never posts anything.
import { HttpError } from './http.js';
import { findDate } from './gmail-parse.js';
import { isPromotional, looksLikeRequest } from './request-filter.js';

const API = 'https://slack.com/api';
export const SLACK_USER_SCOPES = ['im:history', 'im:read', 'mpim:history', 'mpim:read', 'search:read', 'users:read'];
const LOOKBACK_DAYS = 28;
const MAX_CONVERSATIONS = 60;

export function slackAuthorizeUrl(config, state) {
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.searchParams.set('client_id', config.slackClientId);
  url.searchParams.set('user_scope', SLACK_USER_SCOPES.join(','));
  url.searchParams.set('redirect_uri', `${config.publicUrl}/slack/oauth/callback`);
  url.searchParams.set('state', state);
  return url.href;
}

async function slackCall(token, method, params = {}) {
  const url = new URL(`${API}/${method}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (response.status === 429) {
      const wait = Math.min(10, Number(response.headers.get('retry-after') || 2));
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const data = await response.json().catch(() => ({}));
    if (!data.ok) {
      if (['invalid_auth', 'token_revoked', 'account_inactive', 'not_authed'].includes(data.error))
        throw Object.assign(new HttpError(401, 'Slack is no longer connected.'), { revoked: true });
      throw new HttpError(502, `Slack returned an error (${data.error || response.status}).`);
    }
    return data;
  }
  throw new HttpError(503, 'Slack is busy. Try again in a minute.');
}

export async function slackFinishSignIn(config, store, code) {
  const response = await fetch(`${API}/oauth.v2.access`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.slackClientId,
      client_secret: config.slackClientSecret,
      code,
      redirect_uri: `${config.publicUrl}/slack/oauth/callback`,
    }),
  });
  const data = await response.json().catch(() => ({}));
  const user = data.authed_user || {};
  if (!data.ok || !user.access_token) throw new HttpError(502, 'Slack sign-in failed.');
  const existing = store.state.slack;
  if (existing?.userId && (existing.userId !== user.id || existing.teamId !== data.team?.id)) {
    throw new HttpError(
      403,
      'Weeklight is already connected to a different Slack account. Disconnect Slack from a paired device first.',
    );
  }
  store.state.slack = {
    token: user.access_token,
    userId: user.id,
    teamId: data.team?.id || '',
    teamName: data.team?.name || 'Slack',
    teamUrl: '',
  };
  try {
    const auth = await slackCall(user.access_token, 'auth.test');
    store.state.slack.teamUrl = auth.url || '';
  } catch {}
  store.save();
}

const cleanText = (text, names) =>
  String(text || '')
    .replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_, id, label) => `@${label || names.get(id) || 'someone'}`)
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<!(here|channel|everyone)>/g, '@$1')
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<(https?:[^>]+)>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();

export const titleFrom = (text) => {
  const first = text
    .split(/\n|(?<=[.?!])\s/)[0]
    .replace(/^@\S+\s*/, '')
    .trim();
  return (first.length > 90 ? `${first.slice(0, 87)}…` : first) || 'Slack request';
};

export { looksLikeRequest };

/** Turns Slack messages into Weeklight suggestions. Exported for tests. */
export function buildSlackSuggestions(items, { ownerId, names, timeZone }) {
  const seen = new Set();
  const suggestions = [];
  let filtered = 0;
  for (const item of items) {
    const m = item.message;
    const key = `${item.channel}-${m.ts}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (m.user === ownerId) continue;
    if (m.bot_id || m.subtype) {
      filtered++;
      continue;
    }
    const text = cleanText(m.text, names);
    if (!text) continue;
    if (isPromotional(text)) {
      filtered++;
      continue;
    }
    if (!looksLikeRequest(text)) continue;
    const received = new Date(Number(m.ts) * 1000);
    const from = names.get(m.user) || 'Someone';
    suggestions.push({
      id: `slack-${key}`,
      source: 'slack',
      subject: titleFrom(text),
      from: item.where ? `${from} in ${item.where}` : from,
      snippet: text.slice(0, 200),
      body: text.slice(0, 1200),
      receivedAt: received.getTime(),
      url: item.permalink || '',
      request: {
        kind: 'task',
        title: titleFrom(text),
        date: findDate(text, received, timeZone),
        start: '',
        end: '',
        allDay: false,
        location: '',
        notes: text.slice(0, 600),
      },
    });
  }
  suggestions.sort((a, b) => b.receivedAt - a.receivedAt);
  return { suggestions, filtered };
}

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

export async function slackSuggestions(config, store) {
  const slack = store.state.slack;
  if (!slack?.token) throw new HttpError(401, 'Slack is no longer connected.');
  const token = slack.token;
  try {
    const oldest = Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86400;
    const after = new Date((oldest - 86400) * 1000).toISOString().slice(0, 10);
    const names = new Map();
    const items = [];

    // 1. Direct and group messages.
    const conversations = [];
    let cursor = '';
    do {
      const page = await slackCall(token, 'users.conversations', {
        types: 'im,mpim',
        exclude_archived: true,
        limit: 200,
        cursor,
      });
      conversations.push(...(page.channels || []));
      cursor = page.response_metadata?.next_cursor || '';
    } while (cursor && conversations.length < 400);
    const recent = conversations
      .filter((c) => !c.is_user_deleted)
      .sort((a, b) => Number(b.updated || 0) - Number(a.updated || 0))
      .slice(0, MAX_CONVERSATIONS);
    await inBatches(recent, 5, async (c) => {
      try {
        const history = await slackCall(token, 'conversations.history', { channel: c.id, oldest, limit: 50 });
        for (const message of history.messages || [])
          items.push({ channel: c.id, message, where: c.is_mpim ? 'a group message' : '' });
      } catch (error) {
        if (error.revoked) throw error;
      }
    });

    // 2. @mentions anywhere the owner can see.
    try {
      const search = await slackCall(token, 'search.messages', {
        query: `<@${slack.userId}> after:${after}`,
        sort: 'timestamp',
        count: 100,
      });
      for (const match of search.messages?.matches || []) {
        items.push({
          channel: match.channel?.id || 'search',
          message: { ...match, user: match.user },
          where: match.channel?.is_im ? '' : match.channel?.name ? `#${match.channel.name}` : '',
          permalink: match.permalink,
        });
      }
    } catch (error) {
      if (error.revoked) throw error;
    }

    // Names for everyone involved.
    const userIds = new Set();
    for (const item of items) {
      if (item.message.user) userIds.add(item.message.user);
      for (const [, id] of String(item.message.text || '').matchAll(/<@([A-Z0-9]+)>/g)) userIds.add(id);
    }
    await inBatches([...userIds].slice(0, 150), 8, async (id) => {
      try {
        const info = await slackCall(token, 'users.info', { user: id });
        names.set(id, info.user?.profile?.display_name || info.user?.real_name || info.user?.name || 'Someone');
      } catch {}
    });

    const { suggestions, filtered } = buildSlackSuggestions(items, {
      ownerId: slack.userId,
      names,
      timeZone: config.timeZone,
    });
    // Links back to the message in Slack.
    await inBatches(
      suggestions.filter((s) => !s.url),
      8,
      async (s) => {
        const [, channel, ts] = s.id.match(/^slack-([^-]+)-(.+)$/) || [];
        try {
          const link = await slackCall(token, 'chat.getPermalink', { channel, message_ts: ts });
          s.url = link.permalink || '';
        } catch {}
      },
    );
    return {
      accountName: `${slack.teamName}`,
      scannedCount: items.length,
      filteredCount: filtered,
      suggestions,
    };
  } catch (error) {
    if (error.revoked) {
      store.state.slack = null;
      store.removeDevices('slack');
    }
    throw error;
  }
}

export async function slackDisconnect(store) {
  const slack = store.state.slack;
  store.state.slack = null;
  store.removeDevices('slack');
  if (slack?.token) await slackCall(slack.token, 'auth.revoke').catch(() => {});
}
