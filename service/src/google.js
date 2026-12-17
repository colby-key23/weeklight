// Google: sign-in and read-only Gmail scan for direct requests and calendar invitations.
import { HttpError } from './http.js';
import { buildSuggestion, classifyMessage } from './gmail-parse.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly'];
const MAX_MESSAGES = 150;

export function googleAuthorizeUrl(config, state) {
  const url = new URL(AUTH);
  url.searchParams.set('client_id', config.googleClientId);
  url.searchParams.set('redirect_uri', `${config.publicUrl}/google/oauth/callback`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  if (config.ownerEmail) url.searchParams.set('login_hint', config.ownerEmail);
  return url.href;
}

async function tokenRequest(config, params) {
  const response = await fetch(TOKEN, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      ...params,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    const error = new HttpError(data.error === 'invalid_grant' ? 401 : 502, 'Google sign-in failed.');
    error.invalidGrant = data.error === 'invalid_grant';
    throw error;
  }
  return data;
}

export async function googleFinishSignIn(config, store, code) {
  const data = await tokenRequest(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: `${config.publicUrl}/google/oauth/callback`,
  });
  const who = await fetch(USERINFO, { headers: { Authorization: `Bearer ${data.access_token}` } })
    .then((r) => r.json())
    .catch(() => ({}));
  const email = String(who.email || '').toLowerCase();
  if (!email) throw new HttpError(502, 'Google did not share an email address.');
  if (config.ownerEmail && email !== config.ownerEmail) {
    throw new HttpError(403, `Only ${config.ownerEmail} can connect to this Weeklight service.`);
  }
  const existing = store.state.google;
  if (existing?.email && existing.email !== email && !config.ownerEmail) {
    throw new HttpError(
      403,
      'Weeklight is already connected to a different Google account. Disconnect Gmail from a paired device first.',
    );
  }
  store.state.google = {
    email,
    accessToken: data.access_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    refreshToken: data.refresh_token || existing?.refreshToken || null,
  };
  store.save();
}

// A Google account record: { email, accessToken, expiresAt, refreshToken }.
// save() persists it; lost() runs when Google says the sign-in was revoked.
async function accountAccessToken(config, account, save, lost) {
  if (!account?.refreshToken) throw new HttpError(401, 'Gmail is no longer connected.');
  if (account.expiresAt - 60_000 > Date.now()) return account.accessToken;
  try {
    const data = await tokenRequest(config, { grant_type: 'refresh_token', refresh_token: account.refreshToken });
    account.accessToken = data.access_token;
    account.expiresAt = Date.now() + Number(data.expires_in || 3600) * 1000;
    save();
    return account.accessToken;
  } catch (error) {
    if (error.invalidGrant) {
      lost();
      throw new HttpError(401, 'Gmail is no longer connected.');
    }
    throw error;
  }
}

async function gmailGet(token, path) {
  const response = await fetch(`${GMAIL}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new HttpError(502, `Gmail returned an error (${response.status}).`);
  return response.json();
}

export function emailSuggestions(config, store) {
  return emailSuggestionsFor(config, store.state.google, () => store.save(), () => {
    store.state.google = null;
    store.removeDevices('email');
    store.save();
  }, config.ownerAliases);
}

export async function emailSuggestionsFor(config, google, save, lost, aliases = []) {
  const token = await accountAccessToken(config, google, save, lost);
  const account = google.email;
  const query = 'newer_than:28d -in:sent -in:chats -in:spam -in:trash';
  const ids = [];
  let pageToken = '';
  while (ids.length < MAX_MESSAGES) {
    const params = new URLSearchParams({ q: query, maxResults: '100' });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await gmailGet(token, `/messages?${params}`);
    ids.push(...(page.messages || []).map((m) => m.id));
    if (!page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }
  const messages = [];
  const batch = ids.slice(0, MAX_MESSAGES);
  for (let i = 0; i < batch.length; i += 10) {
    const chunk = await Promise.all(
      batch.slice(i, i + 10).map((id) => gmailGet(token, `/messages/${id}?format=full`).catch(() => null)),
    );
    messages.push(...chunk.filter(Boolean));
  }
  const addresses = [account, ...aliases];
  let filteredCount = 0;
  const suggestions = [];
  for (const message of messages) {
    const verdict = classifyMessage(message, addresses);
    if (verdict.bulk) filteredCount++;
    if (!verdict.keep) continue;
    suggestions.push(buildSuggestion(message, verdict, { timeZone: config.timeZone }));
  }
  suggestions.sort((a, b) => b.receivedAt - a.receivedAt);
  return { accountEmail: account, scannedCount: messages.length, filteredCount, suggestions };
}

export async function revokeGoogle(refreshToken) {
  if (!refreshToken) return;
  await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refreshToken }) }).catch(() => {});
}

export async function googleDisconnect(store) {
  const google = store.state.google;
  store.state.google = null;
  store.removeDevices('email');
  if (google?.refreshToken) {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      body: new URLSearchParams({ token: google.refreshToken }),
    }).catch(() => {});
  }
}
