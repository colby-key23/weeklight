// Planning Center: sign-in and upcoming service plans (read only).
// Docs: https://api.planningcenteronline.com/docs/overview/authentication
import { HttpError } from './http.js';

const API = 'https://api.planningcenteronline.com';
const LOOKAHEAD_DAYS = 120;
const MAX_PLANS = 40;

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
  const existing = store.state.pco;
  if (existing && existing.personId && String(existing.personId) !== String(who.sub)) {
    throw new HttpError(
      403,
      'Weeklight is already connected to a different Planning Center account. Disconnect it from a paired device first.',
    );
  }
  if (config.pcoOrganizationId && String(who.organization_id) !== String(config.pcoOrganizationId)) {
    throw new HttpError(403, 'This Planning Center organization is not allowed for this Weeklight service.');
  }
  store.state.pco = {
    ...tokens,
    personId: who.sub || null,
    name: who.name || '',
    organizationId: who.organization_id || null,
    organizationName: who.organization_name || '',
  };
  store.save();
}

async function accessToken(config, store) {
  const pco = store.state.pco;
  if (!pco) throw new HttpError(401, 'Planning Center is no longer connected.');
  if (pco.expiresAt - 60_000 > Date.now()) return pco.accessToken;
  try {
    const tokens = await tokenRequest(config, { grant_type: 'refresh_token', refresh_token: pco.refreshToken });
    Object.assign(pco, tokens);
    store.save();
    return pco.accessToken;
  } catch {
    store.state.pco = null;
    store.save();
    throw new HttpError(401, 'Planning Center is no longer connected.');
  }
}

async function pcoGet(config, store, path) {
  const token = await accessToken(config, store);
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) {
    store.state.pco = null;
    store.save();
    throw new HttpError(401, 'Planning Center is no longer connected.');
  }
  if (!response.ok) throw new HttpError(502, `Planning Center returned an error (${response.status}).`);
  return response.json();
}

export async function upcomingPlans(config, store) {
  const types = await pcoGet(config, store, '/services/v2/service_types?per_page=100');
  const horizon = Date.now() + LOOKAHEAD_DAYS * 86400000;
  const plans = [];
  for (const type of types.data || []) {
    const result = await pcoGet(
      config,
      store,
      `/services/v2/service_types/${type.id}/plans?filter=future&order=sort_date&per_page=25`,
    );
    for (const plan of result.data || []) {
      const a = plan.attributes || {};
      if (a.sort_date && Date.parse(a.sort_date) > horizon) continue;
      plans.push({
        id: plan.id,
        serviceTypeId: type.id,
        serviceType: type.attributes?.name || 'Service',
        title: a.title || a.series_title || a.dates || 'Untitled service',
        date: a.sort_date || null,
        dates: a.dates || '',
        itemCount: a.items_count || 0,
        planPeopleCount: a.plan_people_count || 0,
        neededPositionsCount: a.needed_positions_count || 0,
        songCount: 0,
        url: a.planning_center_url || 'https://services.planningcenteronline.com/',
      });
    }
  }
  plans.sort((a, b) => Date.parse(a.date || 0) - Date.parse(b.date || 0));
  const limited = plans.slice(0, MAX_PLANS);
  await Promise.all(
    limited.map(async (plan) => {
      try {
        const songs = await pcoGet(
          config,
          store,
          `/services/v2/service_types/${plan.serviceTypeId}/plans/${plan.id}/items?where[item_type]=song&per_page=1`,
        );
        plan.songCount = Number(songs.meta?.total_count || 0);
      } catch {}
    }),
  );
  return { plans: limited, syncedAt: new Date().toISOString() };
}

// One plan's order of service, with song details and arrangement lyrics, for Weeklight Present.
export async function planDetail(config, store, serviceTypeId, planId) {
  if (!/^\d{1,15}$/.test(String(serviceTypeId)) || !/^\d{1,15}$/.test(String(planId)))
    throw new HttpError(400, 'Choose a service plan.');
  const base = `/services/v2/service_types/${serviceTypeId}/plans/${planId}`;
  const [plan, type] = await Promise.all([
    pcoGet(config, store, base),
    pcoGet(config, store, `/services/v2/service_types/${serviceTypeId}`).catch(() => null),
  ]);
  const items = [];
  const included = new Map();
  let path = `${base}/items?include=song,arrangement&per_page=100`;
  for (let page = 0; path && page < 5; page++) {
    const result = await pcoGet(config, store, path);
    items.push(...(result.data || []));
    for (const entry of result.included || []) included.set(`${entry.type}:${entry.id}`, entry.attributes || {});
    path = result.links?.next ? result.links.next.replace(API, '') : null;
  }
  const related = (item, name, type) => {
    const ref = item.relationships?.[name]?.data;
    return ref ? { id: ref.id, ...(included.get(`${type}:${ref.id}`) || {}) } : null;
  };
  const p = plan.data?.attributes || {};
  return {
    plan: {
      id: String(planId),
      serviceTypeId: String(serviceTypeId),
      serviceType: type?.data?.attributes?.name || 'Service',
      title: p.title || p.series_title || p.dates || 'Untitled service',
      seriesTitle: p.series_title || '',
      dates: p.dates || '',
      date: p.sort_date || null,
      url: p.planning_center_url || 'https://services.planningcenteronline.com/',
    },
    items: items
      .map((item) => {
        const a = item.attributes || {};
        const song = item.relationships?.song?.data ? related(item, 'song', 'Song') : null;
        const arrangement = item.relationships?.arrangement?.data ? related(item, 'arrangement', 'Arrangement') : null;
        return {
          id: item.id,
          sequence: a.sequence ?? 0,
          type: a.item_type || 'item',
          title: a.title || '',
          description: a.description || '',
          servicePosition: a.service_position || 'during',
          length: a.length || 0,
          keyName: a.key_name || '',
          customSequence: Array.isArray(a.custom_arrangement_sequence) ? a.custom_arrangement_sequence : [],
          song: song && {
            id: song.id,
            title: song.title || a.title || '',
            author: song.author || '',
            copyright: String(song.copyright || '').trim(),
            ccli: song.ccli_number ? String(song.ccli_number) : '',
          },
          arrangement: arrangement && {
            id: arrangement.id,
            name: arrangement.name || '',
            lyrics: arrangement.lyrics_enabled === false ? '' : arrangement.lyrics || '',
            sequence: Array.isArray(arrangement.sequence) ? arrangement.sequence : [],
          },
        };
      })
      .sort((x, y) => x.sequence - y.sequence),
    syncedAt: new Date().toISOString(),
  };
}

export async function pcoDisconnect(config, store) {
  const pco = store.state.pco;
  store.state.pco = null;
  store.removeDevices('pco');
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
