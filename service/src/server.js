// Weeklight connection service: Planning Center, Gmail and planner sync for one owner.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError, bearer, preflight, readJson, redirect, sendHtml, sendJson } from './http.js';
import { Store } from './store.js';
import { codePage, errorPage, homePage } from './pages.js';
import { pcoAuthorizeUrl, pcoDisconnect, pcoFinishSignIn, upcomingPlans } from './pco.js';
import { emailSuggestions, googleAuthorizeUrl, googleDisconnect, googleFinishSignIn } from './google.js';
import { createStaff } from './staff.js';
import { createWeekPlanner } from './week-plan.js';
import { createMaps } from './maps.js';
import { slackAuthorizeUrl, slackDisconnect, slackFinishSignIn, slackSuggestions } from './slack.js';

const MAX_PLANNER_BYTES = 5 * 1024 * 1024;

export function createApp(config, { claude = null, mapsFetch = null } = {}) {
  const store = new Store(config.dataDir);
  const staff = createStaff(config, config.dataDir);
  const weekPlanner = createWeekPlanner({ config, staff, store, client: claude });
  const maps = createMaps({ config, staff, fetchImpl: mapsFetch || fetch });

  const requireDevice = (req, kind, message) => {
    const device = store.deviceFor(bearer(req), kind);
    if (!device) throw new HttpError(401, message);
    return device;
  };

  const routes = {
    'GET /': (req, res) =>
      sendHtml(res, 200, homePage({ pco: Object.keys(store.state.pcoAccounts).length, google: Boolean(store.state.google), slack: Boolean(store.state.slack), revision: store.state.planner.revision })),
    'GET /healthz': (req, res) => sendJson(res, 200, { ok: true }),

    // Planning Center
    'GET /oauth/start': (req, res) => {
      if (!config.pcoEnabled) throw new HttpError(503, 'Planning Center is not set up on this service yet.');
      redirect(res, pcoAuthorizeUrl(config, store.createOAuthState('pco')));
    },
    'GET /oauth/callback': async (req, res, url) => {
      const error = url.searchParams.get('error');
      if (error) return sendHtml(res, 400, errorPage('Planning Center sign-in was cancelled.'));
      if (!store.consumeOAuthState(url.searchParams.get('state'), 'pco'))
        return sendHtml(res, 400, errorPage('This sign-in link expired.'));
      const account = await pcoFinishSignIn(config, store, url.searchParams.get('code'));
      sendHtml(res, 200, codePage({ service: 'Planning Center', code: store.createPairCode(['pco'], account), kinds: ['pco'] }));
    },
    'POST /api/pair': async (req, res) => {
      const { code } = await readJson(req);
      const token = store.redeemPairCode(code, 'pco');
      if (!token) throw new HttpError(400, 'That code didn’t work. Connect Planning Center again for a new code.');
      sendJson(res, 200, { token });
    },
    'GET /api/services/upcoming': async (req, res, url) => {
      const device = requireDevice(req, 'pco', 'This device isn’t paired with Planning Center.');
      const account = store.state.pcoAccounts[device.account];
      if (!account) throw new HttpError(401, 'Planning Center is no longer connected.');
      const fresh = url.searchParams.get('fresh') === '1';
      const result = await upcomingPlans(config, store, device.account, { fresh });
      sendJson(res, 200, { ...result, account: { name: account.name, organizationName: account.organizationName } });
    },
    'DELETE /api/disconnect': async (req, res) => {
      const device = requireDevice(req, 'pco', 'This device isn’t paired with Planning Center.');
      await pcoDisconnect(config, store, device.account);
      sendJson(res, 200, { ok: true });
    },

    // Google / Gmail
    'GET /google/oauth/start': (req, res) => {
      if (!config.googleEnabled) throw new HttpError(503, 'Google is not set up on this service yet.');
      redirect(res, googleAuthorizeUrl(config, store.createOAuthState('google')));
    },
    'GET /google/oauth/callback': async (req, res, url) => {
      if (url.searchParams.get('error')) return sendHtml(res, 400, errorPage('Google sign-in was cancelled.'));
      if (!store.consumeOAuthState(url.searchParams.get('state'), 'google'))
        return sendHtml(res, 400, errorPage('This sign-in link expired.'));
      await googleFinishSignIn(config, store, url.searchParams.get('code'));
      const kinds = ['email', 'planner'];
      sendHtml(res, 200, codePage({ service: 'Gmail', code: store.createPairCode(kinds), kinds }));
    },
    'POST /api/email/pair': async (req, res) => {
      const { code } = await readJson(req);
      const token = store.redeemPairCode(code, 'email');
      if (!token) throw new HttpError(400, 'That code didn’t work. Connect Gmail again for a new code.');
      sendJson(res, 200, { token });
    },
    'POST /api/planner/pair': async (req, res) => {
      const { code } = await readJson(req);
      const token = store.redeemPairCode(code, 'planner');
      if (!token) throw new HttpError(400, 'That code didn’t work for planner sync.');
      sendJson(res, 200, { token });
    },
    'GET /api/email/suggestions': async (req, res) => {
      requireDevice(req, 'email', 'This device isn’t paired with Gmail.');
      sendJson(res, 200, await emailSuggestions(config, store));
    },
    'DELETE /api/email/disconnect': async (req, res) => {
      requireDevice(req, 'email', 'This device isn’t paired with Gmail.');
      await googleDisconnect(store);
      sendJson(res, 200, { ok: true });
    },

    // Slack
    'GET /slack/oauth/start': (req, res) => {
      if (!config.slackEnabled) throw new HttpError(503, 'Slack is not set up on this service yet.');
      redirect(res, slackAuthorizeUrl(config, store.createOAuthState('slack')));
    },
    'GET /slack/oauth/callback': async (req, res, url) => {
      if (url.searchParams.get('error')) return sendHtml(res, 400, errorPage('Slack sign-in was cancelled.'));
      if (!store.consumeOAuthState(url.searchParams.get('state'), 'slack'))
        return sendHtml(res, 400, errorPage('This sign-in link expired.'));
      await slackFinishSignIn(config, store, url.searchParams.get('code'));
      sendHtml(res, 200, codePage({ service: 'Slack', code: store.createPairCode(['slack']), kinds: ['slack'] }));
    },
    'POST /api/slack/pair': async (req, res) => {
      const { code } = await readJson(req);
      const token = store.redeemPairCode(code, 'slack');
      if (!token) throw new HttpError(400, 'That code didn’t work. Connect Slack again for a new code.');
      sendJson(res, 200, { token });
    },
    'GET /api/slack/suggestions': async (req, res) => {
      requireDevice(req, 'slack', 'This device isn’t paired with Slack.');
      sendJson(res, 200, await slackSuggestions(config, store));
    },
    'DELETE /api/slack/disconnect': async (req, res) => {
      requireDevice(req, 'slack', 'This device isn’t paired with Slack.');
      await slackDisconnect(store);
      sendJson(res, 200, { ok: true });
    },

    // Planner sync. Optimistic concurrency: a PUT must name the revision it was based on.
    'GET /api/planner/state': (req, res) => {
      requireDevice(req, 'planner', 'This device isn’t paired for planner sync.');
      const { revision, data, updatedAt } = store.state.planner;
      sendJson(res, 200, { revision, data, updatedAt });
    },
    'PUT /api/planner/state': async (req, res) => {
      requireDevice(req, 'planner', 'This device isn’t paired for planner sync.');
      const body = await readJson(req, MAX_PLANNER_BYTES);
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data))
        throw new HttpError(400, 'Planner data is missing.');
      const current = store.state.planner;
      if (Number(body.revision || 0) !== current.revision)
        return sendJson(res, 409, { error: 'Planner changed on another device.', revision: current.revision });
      store.state.planner = { revision: current.revision + 1, data: body.data, updatedAt: new Date().toISOString() };
      store.save();
      sendJson(res, 200, { revision: store.state.planner.revision });
    },
  };

  // Signed planner updates for the Mac app (the repository's updates/ folder), so they keep
  // working while the GitHub repository is private. The app checks each zip's signature itself.
  const sendUpdate = (res, name) => {
    const file = join(config.updatesDir, name);
    if (!config.updatesDir || !existsSync(file)) return sendJson(res, 404, { error: 'Not found.' });
    const json = name.endsWith('.json');
    res.writeHead(200, {
      'Content-Type': json ? 'application/json; charset=utf-8' : 'application/zip',
      'Cache-Control': json ? 'no-store' : 'public, max-age=86400',
    });
    res.end(readFileSync(file));
  };

  const handler = async (req, res) => {
    const url = new URL(req.url, config.publicUrl);
    if (req.method === 'OPTIONS') return preflight(res);
    const key = `${req.method} ${url.pathname}`;
    const update = req.method === 'GET' && url.pathname.match(/^\/updates\/(latest\.json|weeklight-web-\d+\.\d+\.\d+\.zip)$/);
    if (update) return sendUpdate(res, update[1]);
    const route = routes[key] || weekPlanner.routes[key] || maps.routes[key] || staff.route(req.method, url.pathname);
    const wantsHtml = !url.pathname.startsWith('/api/');
    try {
      if (!route) throw new HttpError(404, 'Not found.');
      await route(req, res, url);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : 'Something went wrong on the Weeklight service.';
      if (status === 500) console.error(error);
      if (res.headersSent) return res.end();
      if (wantsHtml && url.pathname !== '/healthz') sendHtml(res, status, errorPage(message));
      else sendJson(res, status, { error: message });
    }
  };

  return { handler, store, staff, weekPlanner, server: () => createServer(handler) };
}
