// Locations and travel time from Apple's Maps Server API (free daily allowance on an Apple
// Developer account). The Maps auth token lives only in the MAPS_AUTH_TOKEN setting on Render.
// Addresses (home, campus, event places) are the person's own data and never go in the code.
import { HttpError, readJson, sendJson } from './http.js';

const API = 'https://maps-api.apple.com';
const ETA_CACHE_MS = 6 * 60 * 60 * 1000;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
export const cleanPlace = (p) => {
  if (!p || typeof p !== 'object') return null;
  const lat = num(p.lat),
    lng = num(p.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return {
    name: String(p.name || '').trim().slice(0, 120),
    address: String(p.address || '').trim().slice(0, 240),
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
  };
};

export function createMaps({ config, staff, fetchImpl = fetch }) {
  let access = { token: '', until: 0 };
  const etaCache = new Map();

  async function token() {
    if (!config.mapsAuthToken) throw new HttpError(503, 'Travel time isn’t set up on the Weeklight service yet.');
    if (access.token && Date.now() < access.until) return access.token;
    const res = await fetchImpl(`${API}/v1/token`, { headers: { Authorization: `Bearer ${config.mapsAuthToken}` } });
    if (!res.ok) throw new HttpError(502, 'Apple Maps didn’t accept the Maps key. Check MAPS_AUTH_TOKEN on Render.');
    const body = await res.json();
    access = { token: body.accessToken, until: Date.now() + Math.max(60, (body.expiresInSeconds || 1800) - 120) * 1000 };
    return access.token;
  }
  async function get(path) {
    const res = await fetchImpl(`${API}${path}`, { headers: { Authorization: `Bearer ${await token()}` } });
    if (res.status === 401) access = { token: '', until: 0 };
    if (!res.ok) throw new HttpError(502, 'Apple Maps couldn’t answer right now.');
    return res.json();
  }

  // Place suggestions while typing a location.
  async function search(q, near) {
    const params = new URLSearchParams({ q: String(q).slice(0, 200), lang: 'en-US' });
    if (near) params.set('searchLocation', `${near.lat},${near.lng}`);
    const body = await get(`/v1/search?${params}`);
    return (body.results || [])
      .slice(0, 8)
      .map((r) =>
        cleanPlace({
          name: r.name || r.formattedAddressLines?.[0] || '',
          address: (r.formattedAddressLines || []).join(', '),
          lat: r.coordinate?.latitude,
          lng: r.coordinate?.longitude,
        }),
      )
      .filter(Boolean);
  }

  // Driving minutes for each leg, leaving at the given time (traffic included where Apple has it).
  async function travel(legs) {
    const out = [];
    for (const leg of legs.slice(0, 40)) {
      const from = cleanPlace(leg?.from),
        to = cleanPlace(leg?.to);
      if (!from || !to) {
        out.push(null);
        continue;
      }
      const depart = new Date(leg.departAt || Date.now());
      const hourKey = Number.isNaN(depart.getTime()) ? 'now' : depart.toISOString().slice(0, 13);
      const key = `${from.lat},${from.lng}>${to.lat},${to.lng}@${hourKey}`;
      const hit = etaCache.get(key);
      if (hit && Date.now() - hit.at < ETA_CACHE_MS) {
        out.push(hit.value);
        continue;
      }
      const params = new URLSearchParams({
        origin: `${from.lat},${from.lng}`,
        destinations: `${to.lat},${to.lng}`,
        transportType: 'Automobile',
      });
      if (hourKey !== 'now' && depart.getTime() > Date.now()) params.set('departureDate', depart.toISOString().replace(/\.\d{3}Z$/, 'Z'));
      const body = await get(`/v1/etas?${params}`);
      const eta = body.etas?.[0];
      const value = eta
        ? { minutes: Math.max(1, Math.ceil((eta.expectedTravelTimeSeconds ?? eta.staticTravelTimeSeconds ?? 0) / 60)), meters: eta.distanceMeters ?? null }
        : null;
      etaCache.set(key, { at: Date.now(), value });
      out.push(value);
    }
    return out;
  }

  const routes = {
    'GET /api/me/places': async (req, res, url) => {
      staff.currentUser(req);
      const q = String(url.searchParams.get('q') || '').trim();
      if (q.length < 3) return sendJson(res, 200, { places: [] });
      const near = cleanPlace({ lat: url.searchParams.get('lat'), lng: url.searchParams.get('lng') });
      sendJson(res, 200, { places: await search(q, near) });
    },
    'POST /api/me/travel': async (req, res) => {
      staff.currentUser(req);
      const body = await readJson(req, 64 * 1024);
      sendJson(res, 200, { legs: await travel(Array.isArray(body.legs) ? body.legs : []) });
    },
    'GET /api/me/travel/status': (req, res) => {
      staff.currentUser(req);
      sendJson(res, 200, { available: Boolean(config.mapsAuthToken) });
    },
  };
  return { routes, search, travel };
}
