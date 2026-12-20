// Planning Center: each staff member's own sign-in, and their upcoming service plans (read only).
// Docs: https://api.planningcenteronline.com/docs/overview/authentication
import { HttpError } from './http.js';
import { groupOf, localDate, nameKey, tasksForPlan } from './pco-checks.js';

const API = 'https://api.planningcenteronline.com';
const LOOKAHEAD_DAYS = 183; // Six months of services.
const MAX_PLANS = 150;
const CHECK_DAYS = 183; // Full to-do lists for every service in those six months.

export function pcoAuthorizeUrl(config, state) {
  const url = new URL(`${API}/oauth/authorize`);
  url.searchParams.set('client_id', config.pcoClientId);
  url.searchParams.set('redirect_uri', `${config.publicUrl}/oauth/callback`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid services');
  url.searchParams.set('state', state);
  return url.href;
}

async function tokenRequest(config, body) {
  const response = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.pcoClientId, client_secret: config.pcoClientSecret, ...body }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new HttpError(502, 'Planning Center sign-in failed.');
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in || 7200) * 1000,
  };
}

export async function pcoFinishSignIn(config, store, code) {
  const tokens = await tokenRequest(config, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: `${config.publicUrl}/oauth/callback`,
  });
  const who = await fetch(`${API}/oauth/userinfo`, { headers: { Authorization: `Bearer ${tokens.accessToken}` } })
    .then((r) => r.json())
    .catch(() => ({}));
  if (!who.sub) throw new HttpError(502, 'Planning Center didn’t say who signed in. Try again.');
  // Everyone must be in the church's Planning Center: the configured one, or else the first one connected.
  const firstOrg = Object.values(store.state.pcoAccounts).find((a) => a.organizationId)?.organizationId;
  const allowedOrg = config.pcoOrganizationId || firstOrg;
  if (allowedOrg && String(who.organization_id) !== String(allowedOrg)) {
    throw new HttpError(403, 'This Planning Center organization is not allowed for this Weeklight service.');
  }
  const id = String(who.sub);
  store.state.pcoAccounts[id] = {
    ...tokens,
    personId: id,
    name: who.name || '',
    organizationId: who.organization_id || null,
    organizationName: who.organization_name || '',
  };
  store.save();
  return id;
}

function dropAccount(store, account) {
  delete store.state.pcoAccounts[account];
  store.removeDevices('pco', account);
}

async function accessToken(config, store, account) {
  const pco = store.state.pcoAccounts[account];
  if (!pco) throw new HttpError(401, 'Planning Center is no longer connected.');
  if (pco.expiresAt - 60_000 > Date.now()) return pco.accessToken;
  try {
    const tokens = await tokenRequest(config, { grant_type: 'refresh_token', refresh_token: pco.refreshToken });
    Object.assign(pco, tokens);
    store.save();
    return pco.accessToken;
  } catch {
    dropAccount(store, account);
    throw new HttpError(401, 'Planning Center is no longer connected.');
  }
}

// Planning Center allows about 100 requests per 20 seconds for each person. Stay under it,
// and if it still says "slow down" (429), wait as long as it asks and try again.
const WINDOW_MS = 20_000;
const WINDOW_MAX = 90;
const recent = new Map(); // account -> request times
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function slot(account) {
  for (;;) {
    const now = Date.now();
    const times = (recent.get(account) || []).filter((t) => now - t < WINDOW_MS);
    recent.set(account, times);
    if (times.length < WINDOW_MAX) {
      times.push(now);
      return;
    }
    await sleep(WINDOW_MS - (now - times[0]) + 50);
  }
}

async function pcoGet(config, store, account, path) {
  const token = await accessToken(config, store, account);
  let response;
  for (let attempt = 0; ; attempt++) {
    await slot(account);
    response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status !== 429 || attempt >= 3) break;
    await sleep(Math.min(20, Number(response.headers.get('retry-after')) || 5) * 1000);
  }
  if (response.status === 401) {
    dropAccount(store, account);
    throw new HttpError(401, 'Planning Center is no longer connected.');
  }
  if (!response.ok) throw new HttpError(502, `Planning Center returned an error (${response.status}).`);
  return response.json();
}

// Run jobs a few at a time so a refresh stays inside Planning Center's rate limit.
async function inBatches(list, size, job) {
  for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(job));
}

// The starting text each template puts in its items, so text that was only copied from the
// template doesn't count as filled in. Reading templates needs Scheduler access; without it,
// any text counts.
async function templateStarters(get, typeId) {
  const starters = new Map();
  const templates = await get(`/services/v2/service_types/${typeId}/plan_templates?per_page=25`).catch(() => ({ data: [] }));
  for (const template of templates.data || []) {
    const items = await get(`/services/v2/service_types/${typeId}/plan_templates/${template.id}/items?per_page=100`).catch(
      () => ({ data: [] }),
    );
    for (const item of items.data || []) {
      const body = [item.attributes?.description, item.attributes?.html_details].filter(Boolean).join(' ');
      if (!body.trim()) continue;
      const key = nameKey(item.attributes?.title);
      if (!starters.has(key)) starters.set(key, []);
      starters.get(key).push(body);
    }
  }
  return starters;
}

const cache = new Map(); // account -> { at, result }
const CACHE_MS = 5 * 60_000; // Refresh skips this.

export async function upcomingPlans(config, store, account, { fresh = false } = {}) {
  const hit = cache.get(account);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const get = (path) => pcoGet(config, store, account, path);
  const types = await get('/services/v2/service_types?per_page=100');
  const horizon = Date.now() + LOOKAHEAD_DAYS * 86400000;
  const plans = [];
  const teamNames = {};
  const starters = {};
  await inBatches(types.data || [], 4, async (type) => {
    const [result, teams] = await Promise.all([
      get(`/services/v2/service_types/${type.id}/plans?filter=future&order=sort_date&per_page=60`),
      get(`/services/v2/service_types/${type.id}/teams?per_page=100`).catch(() => ({ data: [] })),
    ]);
    starters[type.id] = await templateStarters(get, type.id);
    teamNames[type.id] = (teams.data || [])
      .filter((t) => !t.attributes?.archived_at && !t.attributes?.deleted_at)
      .map((t) => t.attributes?.name)
      .filter(Boolean);
    for (const plan of result.data || []) {
      const a = plan.attributes || {};
      if (a.sort_date && Date.parse(a.sort_date) > horizon) continue;
      plans.push({
        id: plan.id,
        serviceTypeId: type.id,
        serviceType: type.attributes?.name || 'Service',
        title: a.title || a.series_title || '',
        seriesTitle: a.series_title || '',
        date: a.sort_date || null,
        dates: a.dates || '',
        itemCount: a.items_count || 0,
        planPeopleCount: a.plan_people_count || 0,
        neededPositionsCount: a.needed_positions_count || 0,
        songCount: 0,
        url: a.planning_center_url || 'https://services.planningcenteronline.com/',
      });
    }
  });
  plans.sort((a, b) => Date.parse(a.date || 0) - Date.parse(b.date || 0));
  const limited = plans.slice(0, MAX_PLANS);
  const checkHorizon = Date.now() + CHECK_DAYS * 86400000;
  await inBatches(limited, 5, async (plan) => {
    const base = `/services/v2/service_types/${plan.serviceTypeId}/plans/${plan.id}`;
    plan.serviceDate = plan.date ? localDate(plan.date, config.timeZone) : '';
    try {
      if (!plan.date || Date.parse(plan.date) > checkHorizon) {
        const songs = await get(`${base}/items?where[item_type]=song&per_page=1`);
        plan.songCount = Number(songs.meta?.total_count || 0);
        return;
      }
      const [itemsRes, peopleRes, neededRes] = await Promise.all([
        get(`${base}/items?per_page=100`),
        get(`${base}/team_members?per_page=100&include=team`),
        plan.neededPositionsCount
          ? get(`${base}/needed_positions?per_page=100&include=team`).catch(() => ({ data: [] }))
          : { data: [] },
      ]);
      const items = (itemsRes.data || []).map((i) => ({
        id: i.id,
        title: String(i.attributes?.title || '').trim(),
        itemType: i.attributes?.item_type || 'item',
        description: i.attributes?.description || '',
        htmlDetails: i.attributes?.html_details || '',
        hasSlides: false,
      }));
      // The sermon is ready once its .pptx slides are attached to the Sermon item.
      for (const item of items.filter((i) => groupOf(i) === 'sermon')) {
        const files = await get(`${base}/items/${item.id}/attachments?per_page=50`).catch(() => ({ data: [] }));
        item.hasSlides = (files.data || []).some((f) => /\.pptx$/i.test(String(f.attributes?.filename || '')));
      }
      const teamName = (res, row) => {
        const id = row.relationships?.team?.data?.id;
        return (res.included || []).find((t) => t.type === 'Team' && t.id === id)?.attributes?.name || '';
      };
      const people = (peopleRes.data || []).map((p) => ({
        name: p.attributes?.name || '',
        status: p.attributes?.status || 'U',
        position: p.attributes?.team_position_name || '',
        team: teamName(peopleRes, p),
      }));
      const needed = (neededRes.data || []).map((n) => ({
        quantity: n.attributes?.quantity || 0,
        position: n.attributes?.team_position_name || '',
        team: teamName(neededRes, n),
      }));
      plan.songCount = items.filter((i) => i.itemType === 'song').length;
      const { elements, teams } = tasksForPlan({
        serviceType: plan.serviceType,
        serviceDate: plan.serviceDate,
        items,
        people,
        needed,
        teamNames: teamNames[plan.serviceTypeId] || [],
        starters: starters[plan.serviceTypeId],
      });
      plan.elements = elements;
      plan.teams = teams;
      plan.detailed = true;
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) throw error;
    }
  });
  const result = { plans: limited, syncedAt: new Date().toISOString() };
  cache.set(account, { at: Date.now(), result });
  return result;
}

export async function pcoDisconnect(config, store, account) {
  const pco = store.state.pcoAccounts[account];
  cache.delete(account);
  dropAccount(store, account);
  if (pco?.refreshToken) {
    const form = new URLSearchParams({
      token: pco.refreshToken,
      token_type_hint: 'refresh_token',
      client_id: config.pcoClientId,
      client_secret: config.pcoClientSecret,
    });
    await fetch(`${API}/oauth/revoke`, { method: 'POST', body: form }).catch(() => {});
  }
}
