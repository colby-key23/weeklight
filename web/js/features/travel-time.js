// Locations and travel time (Colby, planner 1.30.0).
// - Any block can have a location (picked from Apple Maps suggestions).
// - Driving time is worked out from the previous event's location that day; an event with no
//   location is on campus, and the first event of the day starts from home. Home and campus are
//   set in "Work hours & preferences" and kept on the service, never in the code.
// - The drive is saved on the block (block.travel), shown as a faded "Leave by" strip above it,
//   counts as busy time for overlaps and Claude's plan, and becomes a "time to leave" alert in the
//   iPhone app (needs Weeklight for iPhone 1.0.2).
(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG?.serviceOrigin;
  const STAFF = window.WeeklightStaff;
  const PLANNER_KEY = 'weeklight-planner-v1';
  const PLACES_KEY = 'weeklight-places-v1'; // { home, campus } copied from the service settings
  const AHEAD_DAYS = 14;
  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (key, n) => {
    const d = new Date(`${key}T12:00:00`);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  };
  const minute = (t) => {
    const [h, m] = String(t || '0:0').split(':').map(Number);
    return h * 60 + m;
  };
  const hhmm = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
  const clock = (n) => `${Math.floor(n / 60) % 12 || 12}:${pad(n % 60)} ${n >= 720 ? 'PM' : 'AM'}`;
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const hasCoords = (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
  // Metres between two places (close enough counts as the same place: no drive).
  const distance = (a, b) => {
    const r = Math.PI / 180,
      x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r),
      y = (b.lat - a.lat) * r;
    return Math.sqrt(x * x + y * y) * 6371000;
  };
  const samePlace = (a, b) => hasCoords(a) && hasCoords(b) && distance(a, b) < 250;
  const placeName = (p, fallback) => p?.name || p?.address?.split(',')[0] || fallback;

  async function api(path, options = {}) {
    if (!SERVICE || !STAFF?.token?.()) throw new Error('Sign in to use locations.');
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', 'Bearer ' + STAFF.token());
    if (options.body) headers.set('Content-Type', 'application/json');
    const response = await fetch(SERVICE + path, { ...options, headers, cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Weeklight couldn’t reach the server (${response.status}).`);
    return body;
  }

  // ---- A location box with Apple Maps suggestions ----
  // The picked place is kept on input.dataset.place as JSON; typing clears it.
  function picker(input) {
    if (input.dataset.picker) return input;
    input.dataset.picker = '1';
    input.autocomplete = 'off';
    const list = document.createElement('div');
    list.className = 'place-list';
    list.hidden = true;
    input.after(list);
    let timer = null,
      seq = 0;
    const near = () => readJson(PLACES_KEY, {})?.campus || null;
    input.addEventListener('input', () => {
      delete input.dataset.place;
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 3) {
        list.hidden = true;
        return;
      }
      timer = setTimeout(async () => {
        const mine = ++seq;
        try {
          const c = near();
          const body = await api(
            `/api/me/places?q=${encodeURIComponent(q)}${hasCoords(c) ? `&lat=${c.lat}&lng=${c.lng}` : ''}`,
          );
          if (mine !== seq) return;
          const places = body.places || [];
          list.innerHTML = places.length
            ? places
                .map(
                  (p, i) =>
                    `<button type="button" class="place-option" data-i="${i}"><b>${esc(p.name)}</b><small>${esc(p.address)}</small></button>`,
                )
                .join('')
            : '<div class="place-empty">No matches. Try a street address.</div>';
          list.hidden = false;
          list.querySelectorAll('[data-i]').forEach((b) =>
            b.addEventListener('click', () => {
              const p = places[Number(b.dataset.i)];
              input.value = p.address && p.name && !p.address.startsWith(p.name) ? `${p.name}, ${p.address}` : p.address || p.name;
              input.dataset.place = JSON.stringify(p);
              list.hidden = true;
            }),
          );
        } catch (error) {
          if (mine !== seq) return;
          list.innerHTML = `<div class="place-empty">${esc(error.message)}</div>`;
          list.hidden = false;
        }
      }, 350);
    });
    input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 200));
    return input;
  }
  const setPlace = (input, place) => {
    if (place) {
      input.value = place.address && place.name && !place.address.startsWith(place.name) ? `${place.name}, ${place.address}` : place.address || place.name || '';
      if (hasCoords(place)) input.dataset.place = JSON.stringify(place);
      else delete input.dataset.place;
    } else {
      input.value = '';
      delete input.dataset.place;
    }
  };
  // What a location box holds: a picked place, plain typed text, or nothing.
  const getPlace = (input) => {
    const text = input.value.trim();
    if (!text) return null;
    try {
      const p = JSON.parse(input.dataset.place || 'null');
      if (hasCoords(p)) return p;
    } catch {}
    return { name: text.slice(0, 120), address: '' };
  };

  // ---- Working out the drives ----
  const readPlanner = () => {
    const s = readJson(PLANNER_KEY, {});
    s.blocks ||= [];
    return s;
  };
  // Which drives are needed from today through two weeks ahead.
  function legsNeeded(blocks, places, today) {
    const end = addDays(today, AHEAD_DAYS);
    const byDay = new Map();
    const weekday = (key) => ((new Date(`${key}T12:00:00`).getDay() + 6) % 7) + 1;
    const days = [];
    for (let d = today; d <= end; d = addDays(d, 1)) days.push(d);
    for (const b of blocks) {
      if (!b?.start || !b?.end) continue;
      if (b.date) {
        if (b.date < today || b.date > end) continue;
        (byDay.get(b.date) || byDay.set(b.date, []).get(b.date)).push(b);
      } else if (Number(b.day)) {
        // Older blocks that show every week on a weekday: on campus, never driven to on their own.
        for (const d of days)
          if (weekday(d) === Number(b.day) && (!b.seriesStartDate || b.seriesStartDate <= d))
            (byDay.get(d) || byDay.set(d, []).get(d)).push({ ...b, onCampusOnly: true });
      }
    }
    const legs = [];
    for (const [date, list] of byDay) {
      list.sort((a, b) => minute(a.start) - minute(b.start));
      let prev = null;
      for (const b of list) {
        const to = hasCoords(b.location) ? b.location : places.campus;
        const fromPlace = prev ? (hasCoords(prev.location) ? prev.location : places.campus) : places.home;
        const fromLabel = prev ? placeName(prev.location, 'campus') : 'home';
        if (!b.onCampusOnly && hasCoords(to) && hasCoords(fromPlace) && !samePlace(to, fromPlace)) {
          // Leave roughly half an hour before; Apple's traffic estimate uses that time.
          const depart = new Date(`${date}T${hhmm(Math.max(0, minute(b.start) - 30))}:00`);
          legs.push({ block: b, from: fromPlace, to, fromLabel, departAt: depart.toISOString(), date });
        }
        if (!prev || minute(b.end) >= minute(prev.end)) prev = b;
      }
    }
    return legs;
  }

  let running = false;
  async function update() {
    if (running || !SERVICE || !STAFF?.token?.()) return;
    const places = readJson(PLACES_KEY, {}) || {};
    const state = readPlanner();
    const today = dateKey(new Date());
    const legs = legsNeeded(state.blocks, places, today);
    const wanted = new Map(legs.map((l) => [String(l.block.id), l]));
    running = true;
    try {
      const fresh = legs.filter((l) => {
        const t = l.block.travel;
        return !(t && t.key === `${l.from.lat},${l.from.lng}>${l.to.lat},${l.to.lng}@${l.block.start}`);
      });
      let answers = [];
      if (fresh.length) {
        const body = await api('/api/me/travel', {
          method: 'POST',
          body: JSON.stringify({ legs: fresh.map(({ from, to, departAt }) => ({ from, to, departAt })) }),
        });
        answers = body.legs || [];
      }
      // Re-read: the person may have changed something while Apple Maps was answering.
      const latest = readPlanner();
      let changed = false;
      fresh.forEach((leg, i) => {
        const block = latest.blocks.find((b) => String(b.id) === String(leg.block.id));
        const a = answers[i];
        if (!block || !a?.minutes) return;
        block.travel = {
          minutes: Math.min(240, a.minutes),
          from: leg.fromLabel,
          fromPlace: { lat: leg.from.lat, lng: leg.from.lng },
          key: `${leg.from.lat},${leg.from.lng}>${leg.to.lat},${leg.to.lng}@${block.start}`,
        };
        changed = true;
      });
      // Drives that are no longer needed (moved, deleted, back on campus) go away.
      for (const block of latest.blocks) {
        if (block?.travel && block.date >= today && !wanted.has(String(block.id))) {
          delete block.travel;
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(PLANNER_KEY, JSON.stringify(latest));
        window.WeeklightPlanner?.refresh?.();
      }
      sendAlerts(latest.blocks, today);
    } catch (error) {
      console.warn('Travel time:', error.message);
    } finally {
      running = false;
    }
  }

  // ---- "Time to leave" alerts in the iPhone app ----
  function sendAlerts(blocks, today) {
    const handler = window.webkit?.messageHandlers?.weeklightAlerts;
    if (!handler) return;
    const now = Date.now();
    const alerts = blocks
      .filter((b) => b?.travel?.minutes && b.date >= today)
      .map((b) => {
        const leave = minute(b.start) - b.travel.minutes;
        const at = new Date(`${b.date}T${hhmm(Math.max(0, leave))}:00`);
        const where = placeName(b.location, 'campus');
        return {
          id: `${b.id}-${b.date}-${b.start}`,
          title: `Time to leave for ${b.title || 'your next event'}`,
          body: `${b.travel.minutes} min drive to ${where}. Starts at ${clock(minute(b.start))}.`,
          at: at.toISOString(),
        };
      })
      .filter((a) => new Date(a.at).getTime() > now)
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(0, 60);
    try {
      handler.postMessage({ alerts });
    } catch {}
  }

  // ---- The "Leave by" strip above each event that needs a drive ----
  const grid = document.getElementById('calendar-grid');
  function paint() {
    if (!grid) return;
    const state = readPlanner();
    const byId = new Map(state.blocks.map((b) => [String(b.id), b]));
    grid.querySelectorAll('.travel-strip').forEach((n) => n.remove());
    for (const el of grid.querySelectorAll('.schedule-block[data-edit-block]')) {
      const b = byId.get(String(el.dataset.editBlock));
      if (!b?.travel?.minutes || el.hidden) continue;
      const column = el.closest('.day-column');
      if (column?.dataset.date && b.date && column.dataset.date !== b.date) continue;
      const duration = Math.max(15, minute(b.end) - minute(b.start));
      const pxPerMin = el.offsetHeight / duration;
      if (!pxPerMin) continue;
      const h = Math.max(22, b.travel.minutes * pxPerMin);
      const strip = document.createElement('a');
      strip.className = 'travel-strip';
      const to = hasCoords(b.location) ? b.location : readJson(PLACES_KEY, {})?.campus;
      const from = b.travel.fromPlace;
      strip.href = hasCoords(to)
        ? `https://maps.apple.com/?${hasCoords(from) ? `saddr=${from.lat},${from.lng}&` : ''}daddr=${to.lat},${to.lng}&dirflg=d`
        : '#';
      strip.target = '_blank';
      strip.rel = 'noopener';
      strip.style.top = `${el.offsetTop - h}px`;
      strip.style.height = `${h}px`;
      const leave = minute(b.start) - b.travel.minutes;
      strip.classList.toggle('short', h < 36);
      strip.innerHTML =
        h < 36
          ? `<span>🚗 Leave ${clock(Math.max(0, leave))} · ${b.travel.minutes} min</span>`
          : `<span>🚗 Leave by ${clock(Math.max(0, leave))}</span><small>${b.travel.minutes} min from ${esc(b.travel.from)}</small>`;
      strip.title = `Leave by ${clock(Math.max(0, leave))} · ${b.travel.minutes} min drive from ${b.travel.from}. Opens Apple Maps.`;
      el.before(strip);
    }
  }
  let paintTimer = null;
  if (grid)
    new MutationObserver((records) => {
      if (records.every((r) => [...r.addedNodes, ...r.removedNodes].every((n) => n.classList?.contains('travel-strip')))) return;
      clearTimeout(paintTimer);
      paintTimer = setTimeout(paint, 30);
    }).observe(grid, { childList: true, subtree: true });

  // Recheck after changes (the planner reloads after most edits), on open, and every 15 minutes.
  setTimeout(update, 2500);
  setInterval(update, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && setTimeout(update, 1500));
  window.addEventListener('storage', (e) => e.key === PLACES_KEY && update());

  const style = document.createElement('style');
  style.textContent = `
    .travel-strip{position:absolute;left:5px;right:5px;z-index:1;display:flex;flex-direction:column;justify-content:flex-end;gap:1px;padding:3px 8px;border-radius:10px 10px 4px 4px;border:1px dashed rgba(255,255,255,.28);background:repeating-linear-gradient(135deg,rgba(255,255,255,.06) 0 6px,rgba(255,255,255,.02) 6px 12px);color:rgba(255,255,255,.82);text-decoration:none;overflow:hidden;font-size:11px;line-height:1.2}
    .travel-strip.short{justify-content:center;padding:0 8px}.travel-strip span{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .travel-strip small{opacity:.75;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .place-list{display:grid;gap:4px;margin-top:6px;max-height:220px;overflow-y:auto}
    .place-option{display:block;width:100%;text-align:left;border:1px solid rgba(255,255,255,.12);border-radius:10px;background:rgba(255,255,255,.06);color:inherit;padding:9px 11px;font:inherit;cursor:pointer}
    .place-option:hover{border-color:var(--accent,#7c3aed)}
    .place-option b,.place-option small{display:block}.place-option b{font-size:14px}.place-option small{font-size:12px;opacity:.7;margin-top:2px}
    .place-empty{font-size:12px;opacity:.7;padding:6px 2px}
    .block-location-label .place-list{position:relative}
  `;
  document.head.append(style);

  window.WeeklightTravel = { picker, setPlace, getPlace, update, legsNeeded, hasCoords };
})();
