// Staff accounts, each person's own planner, and direct messages between staff.
// Staff sign in with Google: a church account (STAFF_DOMAIN) or a Gmail address an admin approved. Sign-in only asks
// Google for name and email; it never reads anyone's mail.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError, bearer, readJson, sendHtml, sendJson } from './http.js';
import { hash, newPairCode, newToken } from './store.js';
import { errorPage, staffCodePage } from './pages.js';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const MAX_PLANNER_BYTES = 5 * 1024 * 1024;
const MAX_MESSAGE_CHARS = 4000;
const PAGE = 100;
const SESSION_DAYS = 180;

const empty = () => ({
  users: [], // { id, email, name, picture, admin, active, createdAt, lastSeenAt }
  sessions: [], // { tokenHash, userId, createdAt, expiresAt }
  codes: [], // { codeHash, userId, expiresAt }
  states: [], // { state, expiresAt }
  planners: {}, // userId -> { revision, data, updatedAt }
  messages: [], // { id, from, to, text, at }
  reads: {}, // `${userId}:${otherId}` -> last read message id
  invites: [], // emails an admin has approved (for staff using personal Gmail)
  nextMessageId: 1,
});

export class StaffStore {
  constructor(dir) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, 'weeklight-staff.json');
    try {
      this.state = { ...empty(), ...JSON.parse(readFileSync(this.file, 'utf8')) };
    } catch {
      this.state = empty();
    }
  }

  save() {
    const now = Date.now();
    this.state.codes = this.state.codes.filter((c) => c.expiresAt > now);
    this.state.states = this.state.states.filter((s) => s.expiresAt > now);
    this.state.sessions = this.state.sessions.filter((s) => s.expiresAt > now);
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
    renameSync(tmp, this.file);
  }

  user(id) {
    return this.state.users.find((u) => u.id === id) || null;
  }
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, picture: u.picture || '', admin: Boolean(u.admin), active: u.active !== false });
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function staffEnabled(config) {
  return Boolean(config.googleEnabled && (config.staffDomain || config.staffEmails.length || config.ownerEmail));
}

export function createStaff(config, dataDir) {
  const store = new StaffStore(dataDir);
  const s = store.state;

  const isAdminEmail = (email) => config.adminEmails.includes(email) || (config.ownerEmail && email === config.ownerEmail);

  // Who may create an account: the church domain, emails in STAFF_EMAILS,
  // emails an admin added in Weeklight, and admins themselves.
  const isAllowed = (email) =>
    (config.staffDomain && email.endsWith(`@${config.staffDomain}`)) ||
    config.staffEmails.includes(email) ||
    s.invites.includes(email) ||
    isAdminEmail(email);

  const requireAdmin = (req) => {
    const me = currentUser(req);
    if (!me.admin) throw new HttpError(403, 'Only a Weeklight admin can do that.');
    return me;
  };

  const currentUser = (req) => {
    const token = bearer(req);
    if (!token) throw new HttpError(401, 'Please sign in to Weeklight.');
    const tokenHash = hash(token);
    const session = s.sessions.find((x) => x.tokenHash === tokenHash && x.expiresAt > Date.now());
    const user = session && store.user(session.userId);
    if (!user || user.active === false) throw new HttpError(401, 'Please sign in to Weeklight.');
    const now = Date.now();
    if (!user.lastSeenAt || now - Date.parse(user.lastSeenAt) > 60_000) {
      user.lastSeenAt = new Date(now).toISOString();
      store.save();
    }
    return user;
  };

  const requireEnabled = () => {
    if (!staffEnabled(config)) throw new HttpError(503, 'Staff sign-in is not set up on this service yet.');
  };

  const otherUser = (me, id) => {
    const other = store.user(id);
    if (!other || other.id === me.id) throw new HttpError(404, 'That staff member wasn’t found.');
    return other;
  };

  async function finishSignIn(code) {
    const tokenResponse = await fetch(TOKEN, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        grant_type: 'authorization_code',
        code: String(code || ''),
        redirect_uri: `${config.publicUrl}/staff/oauth/callback`,
      }),
    });
    const tokens = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokens.access_token) throw new HttpError(502, 'Google sign-in failed.');
    const who = await fetch(USERINFO, { headers: { Authorization: `Bearer ${tokens.access_token}` } })
      .then((r) => r.json())
      .catch(() => ({}));
    const email = String(who.email || '').toLowerCase();
    if (!email || who.email_verified === false) throw new HttpError(502, 'Google did not share a verified email address.');
    let user = s.users.find((u) => u.email === email);
    if (!user && !isAllowed(email))
      throw new HttpError(403, `${email} isn’t on the Weeklight staff list yet. Ask your Weeklight admin to add you.`);
    if (user && user.active === false) throw new HttpError(403, 'This account has been turned off. Ask your Weeklight admin.');
    if (!user) {
      user = { id: randomBytes(8).toString('hex'), email, admin: isAdminEmail(email), active: true, createdAt: new Date().toISOString() };
      s.users.push(user);
    }
    user.name = String(who.name || email.split('@')[0]).slice(0, 80);
    user.picture = String(who.picture || '').slice(0, 500);
    if (isAdminEmail(email)) user.admin = true;
    const pairCode = newPairCode();
    s.codes.push({ codeHash: hash(pairCode), userId: user.id, expiresAt: Date.now() + 15 * 60 * 1000 });
    store.save();
    return pairCode;
  }

  const exact = {
    'GET /staff/signin': (req, res) => {
      requireEnabled();
      const state = randomBytes(16).toString('hex');
      s.states.push({ state, expiresAt: Date.now() + 15 * 60 * 1000 });
      store.save();
      const url = new URL(AUTH);
      url.searchParams.set('client_id', config.googleClientId);
      url.searchParams.set('redirect_uri', `${config.publicUrl}/staff/oauth/callback`);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('prompt', 'select_account');
      url.searchParams.set('state', state);
      res.writeHead(302, { Location: url.href, 'Cache-Control': 'no-store' });
      res.end();
    },
    'GET /staff/oauth/callback': async (req, res, url) => {
      if (url.searchParams.get('error')) return sendHtml(res, 400, errorPage('Google sign-in was cancelled.'));
      const index = s.states.findIndex((x) => x.state === url.searchParams.get('state') && x.expiresAt > Date.now());
      if (index < 0) return sendHtml(res, 400, errorPage('This sign-in link expired.'));
      s.states.splice(index, 1);
      const code = await finishSignIn(url.searchParams.get('code'));
      sendHtml(res, 200, staffCodePage({ code }));
    },
    'POST /api/staff/session': async (req, res) => {
      const { code } = await readJson(req);
      const codeHash = hash(String(code || '').trim().toUpperCase());
      const index = s.codes.findIndex((c) => c.codeHash === codeHash && c.expiresAt > Date.now());
      if (index < 0) throw new HttpError(400, 'That code didn’t work. Sign in again for a new code.');
      const [entry] = s.codes.splice(index, 1);
      const token = newToken();
      s.sessions.push({ tokenHash: hash(token), userId: entry.userId, createdAt: new Date().toISOString(), expiresAt: Date.now() + SESSION_DAYS * 86400000 });
      store.save();
      sendJson(res, 200, { token, user: publicUser(store.user(entry.userId)) });
    },
    'DELETE /api/staff/session': (req, res) => {
      currentUser(req);
      const tokenHash = hash(bearer(req));
      s.sessions = s.sessions.filter((x) => x.tokenHash !== tokenHash);
      store.save();
      sendJson(res, 200, { ok: true });
    },
    'GET /api/me': (req, res) => sendJson(res, 200, { user: publicUser(currentUser(req)) }),
    'GET /api/staff': (req, res) => {
      const me = currentUser(req);
      const list = s.users.filter((u) => u.active !== false || me.admin).map(publicUser).sort((a, b) => a.name.localeCompare(b.name));
      sendJson(res, 200, { staff: list });
    },

    // Each person's own planner, same revision rules as the single-owner sync.
    'GET /api/me/planner': (req, res) => {
      const me = currentUser(req);
      const p = s.planners[me.id] || { revision: 0, data: null, updatedAt: null };
      sendJson(res, 200, p);
    },
    'PUT /api/me/planner': async (req, res) => {
      const me = currentUser(req);
      const body = await readJson(req, MAX_PLANNER_BYTES);
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw new HttpError(400, 'Planner data is missing.');
      const current = s.planners[me.id] || { revision: 0 };
      if (Number(body.revision || 0) !== current.revision)
        return sendJson(res, 409, { error: 'Planner changed on another device.', revision: current.revision });
      s.planners[me.id] = { revision: current.revision + 1, data: body.data, updatedAt: new Date().toISOString() };
      store.save();
      sendJson(res, 200, { revision: s.planners[me.id].revision });
    },

    // Admin: the list of approved emails, for staff who use a personal Gmail address.
    'GET /api/admin/invites': (req, res) => {
      requireAdmin(req);
      sendJson(res, 200, { invites: s.invites, domain: config.staffDomain || null });
    },
    'POST /api/admin/invites': async (req, res) => {
      requireAdmin(req);
      const email = String((await readJson(req)).email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'That doesn’t look like an email address.');
      if (!s.invites.includes(email)) s.invites.push(email);
      store.save();
      sendJson(res, 200, { invites: s.invites });
    },
    'DELETE /api/admin/invites': async (req, res) => {
      requireAdmin(req);
      const email = String((await readJson(req)).email || '').trim().toLowerCase();
      s.invites = s.invites.filter((e) => e !== email);
      store.save();
      sendJson(res, 200, { invites: s.invites });
    },

    // Conversation list with the latest message and unread count for each person.
    'GET /api/messages': (req, res) => {
      const me = currentUser(req);
      const byOther = new Map();
      for (const m of s.messages) {
        if (m.from !== me.id && m.to !== me.id) continue;
        const other = m.from === me.id ? m.to : m.from;
        const entry = byOther.get(other) || { userId: other, last: null, unread: 0 };
        entry.last = m;
        if (m.to === me.id && m.id > (s.reads[`${me.id}:${other}`] || 0)) entry.unread += 1;
        byOther.set(other, entry);
      }
      const conversations = [...byOther.values()].sort((a, b) => b.last.id - a.last.id);
      sendJson(res, 200, { conversations, unread: conversations.reduce((n, c) => n + c.unread, 0) });
    },
  };

  // Routes with a staff id in the path.
  const patterns = [
    ['GET', /^\/api\/messages\/([a-f0-9]{16})$/, (req, res, url, id) => {
      const me = currentUser(req);
      const other = otherUser(me, id);
      const after = Number(url.searchParams.get('after') || 0);
      const before = Number(url.searchParams.get('before') || Infinity);
      const key = pairKey(me.id, other.id);
      const all = s.messages.filter((m) => pairKey(m.from, m.to) === key && m.id > after && m.id < before);
      const messages = after ? all.slice(0, PAGE) : all.slice(-PAGE);
      sendJson(res, 200, { with: publicUser(other), messages, theirLastRead: s.reads[`${other.id}:${me.id}`] || 0 });
    }],
    ['POST', /^\/api\/messages\/([a-f0-9]{16})$/, async (req, res, url, id) => {
      const me = currentUser(req);
      const other = otherUser(me, id);
      if (other.active === false) throw new HttpError(400, `${other.name} no longer has a Weeklight account.`);
      const { text } = await readJson(req, 64 * 1024);
      const clean = String(text || '').replace(/\r\n/g, '\n').trim();
      if (!clean) throw new HttpError(400, 'Type a message first.');
      if (clean.length > MAX_MESSAGE_CHARS) throw new HttpError(400, 'That message is too long.');
      const message = { id: s.nextMessageId++, from: me.id, to: other.id, text: clean, at: new Date().toISOString() };
      s.messages.push(message);
      s.reads[`${me.id}:${other.id}`] = message.id;
      store.save();
      sendJson(res, 200, { message });
    }],
    ['POST', /^\/api\/messages\/([a-f0-9]{16})\/read$/, async (req, res, url, id) => {
      const me = currentUser(req);
      const other = otherUser(me, id);
      const { upTo } = await readJson(req);
      const key = `${me.id}:${other.id}`;
      s.reads[key] = Math.max(s.reads[key] || 0, Math.min(Number(upTo) || 0, s.nextMessageId - 1));
      store.save();
      sendJson(res, 200, { ok: true });
    }],
    // Admin: turn an account off or back on (for someone leaving staff).
    ['POST', /^\/api\/admin\/staff\/([a-f0-9]{16})$/, async (req, res, url, id) => {
      const me = requireAdmin(req);
      const other = store.user(id);
      if (!other) throw new HttpError(404, 'That staff member wasn’t found.');
      const { active, admin } = await readJson(req);
      if (other.id === me.id && (active === false || admin === false)) throw new HttpError(400, 'You can’t remove your own admin access.');
      if (typeof active === 'boolean') other.active = active;
      if (typeof admin === 'boolean') other.admin = admin;
      if (other.active === false) s.sessions = s.sessions.filter((x) => x.userId !== other.id);
      store.save();
      sendJson(res, 200, { user: publicUser(other) });
    }],
  ];

  return {
    store,
    route(method, pathname) {
      const fixed = exact[`${method} ${pathname}`];
      if (fixed) return fixed;
      for (const [m, re, fn] of patterns) {
        const match = method === m && pathname.match(re);
        if (match) return (req, res, url) => fn(req, res, url, match[1]);
      }
      return null;
    },
  };
}
