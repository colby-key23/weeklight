(() => {
  const SERVICE_ORIGIN = window.WEEKLIGHT_CONFIG.serviceOrigin;
  if (!SERVICE_ORIGIN) return;
  const STORAGE_KEY = 'weeklight-pco-device-token-v1';
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
  const dateValue = (value) => {
    if (!value) return null;
    const plain = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = plain ? new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])) : new Date(value);
    return !Number.isNaN(date.getTime()) ? date : null;
  };
  const dateLabel = (value) => {
    const date = dateValue(value);
    return date
      ? date.toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        })
      : 'Date not set';
  };
  const timeLabel = (value) => {
    const date = dateValue(value);
    return date ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  };
  const readToken = () => {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch {
      return '';
    }
  };
  const saveToken = (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {}
  };
  const removeToken = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  };
  const panelHost = document.querySelector('#calendar-view .bottom-grid');
  if (!panelHost || document.getElementById('pco-services-panel')) return;

  const panel = document.createElement('section');
  panel.id = 'pco-services-panel';
  panel.className = 'panel pco-services-panel';
  panel.innerHTML = `<div class="pco-topline"><div><p class="eyebrow">WORSHIP PLANNING</p><h2>Planning Center Services</h2><p class="pco-intro">A quick view of your upcoming service plans. Make changes in Planning Center.</p></div><span class="pco-status" id="pco-status"><i></i> Not connected</span></div>
    <div class="pco-toolbar"><div class="pco-actions"><a class="secondary-button pco-connect" href="${SERVICE_ORIGIN}/oauth/start">Connect Planning Center</a><button class="secondary-button pco-refresh hidden" id="pco-refresh" type="button">↻ <span>Refresh</span></button><button class="text-button pco-disconnect hidden" id="pco-disconnect" type="button">Disconnect</button></div><div class="pco-filters hidden" id="pco-filters" role="group" aria-label="Filter services by date"><button type="button" data-pco-range="7">7 days</button><button type="button" data-pco-range="30" class="active">30 days</button><button type="button" data-pco-range="all">All upcoming</button></div></div>
    <form id="pco-pair-form" class="pco-pair-form hidden"><label for="pco-pair-code">One-time code from Planning Center</label><div class="pco-pair-row"><input id="pco-pair-code" maxlength="8" autocomplete="one-time-code" placeholder="Enter code"><button class="small-add" type="submit">Pair device</button></div></form>
    <p class="pco-message" id="pco-message" role="status" aria-live="polite"></p><div class="pco-service-content" id="pco-service-content"><div class="pco-state"><span class="pco-state-icon">▦</span><b>Connect to see your services</b><span>Your upcoming plans will appear here.</span></div></div>`;
  panelHost.append(panel);

  const connectLink = panel.querySelector('.pco-connect');
  const pairForm = panel.querySelector('#pco-pair-form');
  const status = panel.querySelector('#pco-status');
  const message = panel.querySelector('#pco-message');
  const content = panel.querySelector('#pco-service-content');
  const refreshButton = panel.querySelector('#pco-refresh');
  const disconnectButton = panel.querySelector('#pco-disconnect');
  const filters = panel.querySelector('#pco-filters');
  let allPlans = [];
  let range = '30';
  const setMessage = (value) => {
    message.textContent = value || '';
  };

  function safePlanURL(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' &&
        (url.hostname === 'planningcenteronline.com' || url.hostname.endsWith('.planningcenteronline.com'))
        ? url.href
        : 'https://services.planningcenteronline.com/';
    } catch {
      return 'https://services.planningcenteronline.com/';
    }
  }
  function planTime(plan) {
    return dateValue(plan.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  }
  function count(plan, key) {
    return Math.max(0, Number(plan[key] || 0));
  }
  function planStats(plan) {
    return `<span><b>${count(plan, 'itemCount')}</b> items</span><span><b>${count(plan, 'songCount')}</b> songs</span><span><b>${count(plan, 'planPeopleCount')}</b> assigned</span>`;
  }
  const CHECKS_KEY = 'weeklight-pco-checks-done-v1';
  const readTicks = () => {
    try {
      return JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}') || {};
    } catch {
      return {};
    }
  };
  const writeTicks = (value) => {
    try {
      localStorage.setItem(CHECKS_KEY, JSON.stringify(value));
    } catch {}
  };
  const localKey = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const serviceDay = (plan) => plan.serviceDate || (dateValue(plan.date) ? localKey(dateValue(plan.date)) : '');
  const daysUntil = (key) => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const due = new Date(`${key}T12:00:00`);
    return Math.round((due - today) / 86400000);
  };
  const dueLabel = (key) => {
    const days = daysUntil(key);
    if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} overdue`;
    if (days === 0) return 'Due today';
    if (days === 1) return 'Due tomorrow';
    return `Due ${new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`;
  };
  function openChecks() {
    const ticks = readTicks();
    const rows = [];
    for (const plan of allPlans) {
      for (const check of plan.checks || []) {
        const key = `${plan.id}:${check.id}`;
        const done = check.done || Boolean(ticks[key]);
        rows.push({ plan, check, key, done, auto: check.done });
      }
    }
    return rows;
  }
  function accountabilityMarkup() {
    const rows = openChecks();
    if (!rows.length) return '';
    const open = rows.filter((r) => !r.done).sort((a, b) => a.check.due.localeCompare(b.check.due));
    const soon = open.filter((r) => daysUntil(r.check.due) <= 14);
    const later = open.length - soon.length;
    const overdue = open.filter((r) => daysUntil(r.check.due) < 0).length;
    const doneCount = rows.length - open.length;
    const row = (r) => {
      const days = daysUntil(r.check.due);
      const tone = days < 0 ? 'is-overdue' : days <= 3 ? 'is-soon' : '';
      const when = `${esc(r.plan.serviceType)} · ${esc(dateLabel(r.plan.date).replace(/, \d{4}$/, ''))}`;
      return `<li class="pco-check ${tone}"><label><input type="checkbox" data-pco-tick="${esc(r.key)}"><span></span></label><div><b>${esc(r.check.label)}</b><small>${when} · ${esc(r.check.detail || '')}</small></div><span class="pco-check-due">${esc(dueLabel(r.check.due))}</span><a href="${esc(safePlanURL(r.plan.url))}" target="_blank" rel="noopener noreferrer" aria-label="Open plan">↗</a></li>`;
    };
    return `<div class="pco-accountability"><div class="pco-list-heading"><h3>Your service prep</h3><span>${overdue ? `<b class="pco-overdue-count">${overdue} overdue</b> · ` : ''}${open.length} open · ${doneCount} done</span></div>${
      soon.length
        ? `<ul class="pco-check-list">${soon.map(row).join('')}</ul>`
        : '<p class="pco-all-done">You’re on track. Nothing is due in the next two weeks.</p>'
    }${later ? `<p class="pco-later">${later} more ${later === 1 ? 'job is' : 'jobs are'} due later.</p>` : ''}<p class="pco-check-note">Weeklight checks your plans each time it refreshes. Items it can’t see in Planning Center, like announcements, you check off yourself.</p></div>`;
  }
  function dayCard(day, plans, featured) {
    const heading = dateLabel(day);
    const services = plans
      .map((plan) => {
        const time = timeLabel(plan.date);
        const checks = plan.checks || [];
        const ticks = readTicks();
        const left = checks.filter((c) => !c.done && !ticks[`${plan.id}:${c.id}`]).length;
        const prep = checks.length
          ? `<span class="pco-prep ${left ? 'has-open' : 'all-set'}">${left ? `${left} to do` : 'Prep done'}</span>`
          : '';
        return `<div class="pco-day-service"><div><span class="pco-type">${esc(plan.serviceType || 'Service')}</span>${prep}<p class="pco-date"><span aria-hidden="true">◷</span> ${esc(time || 'Time not set')}${plan.title && plan.title !== plan.dates ? ` · ${esc(plan.title)}` : ''}</p><div class="pco-card-stats">${planStats(plan)}</div></div><a class="pco-open-plan" href="${esc(safePlanURL(plan.url))}" target="_blank" rel="noopener noreferrer">Open <span aria-hidden="true">↗</span></a></div>`;
      })
      .join('');
    return `<article class="pco-service-card pco-day-card${featured ? ' is-next' : ''}"><div class="pco-card-copy"><div class="pco-card-meta">${featured ? '<span class="pco-next-badge">NEXT UP</span>' : ''}<span class="pco-type">${plans.length} ${plans.length === 1 ? 'service' : 'services'}</span></div><h3>${esc(heading)}</h3><div class="pco-day-services">${services}</div></div></article>`;
  }
  function renderPlans() {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const max = range === 'all' ? Infinity : new Date(now.getTime() + Number(range) * 86400000).getTime();
    const visible = allPlans
      .filter((plan) => {
        const time = planTime(plan);
        return time >= now.getTime() && time <= max;
      })
      .sort((a, b) => planTime(a) - planTime(b));
    filters.querySelectorAll('[data-pco-range]').forEach((button) => {
      const active = button.dataset.pcoRange === range;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    const prep = accountabilityMarkup();
    if (!visible.length) {
      const description = allPlans.length
        ? 'Try a wider date range to see more plans.'
        : 'No upcoming plans came back from Planning Center.';
      content.innerHTML = `${prep}<div class="pco-state"><span class="pco-state-icon">◷</span><b>No services in this view</b><span>${description}</span></div>`;
      bindTicks();
      return;
    }
    const days = new Map();
    for (const plan of visible) {
      const key = serviceDay(plan) || 'unscheduled';
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(plan);
    }
    const [first, ...rest] = [...days.entries()];
    content.innerHTML = `${prep}<div class="pco-results-head"><div><b>${days.size} upcoming ${days.size === 1 ? 'day' : 'days'} · ${visible.length} ${visible.length === 1 ? 'service' : 'services'}</b><span>${range === '7' ? 'Next 7 days' : range === '30' ? 'Next 30 days' : 'All dates returned'}</span></div></div><div class="pco-next-service">${dayCard(first[0], first[1], true)}</div>${rest.length ? `<div class="pco-list-heading"><h3>Coming up</h3><span>${rest.length} more ${rest.length === 1 ? 'day' : 'days'}</span></div><div class="pco-upcoming-list">${rest.map(([day, plans]) => dayCard(day, plans)).join('')}</div>` : ''}`;
    bindTicks();
  }
  function bindTicks() {
    content.querySelectorAll('[data-pco-tick]').forEach((box) =>
      box.addEventListener('change', () => {
        const ticks = readTicks();
        if (box.checked) ticks[box.dataset.pcoTick] = Date.now();
        else delete ticks[box.dataset.pcoTick];
        writeTicks(ticks);
        window.WeeklightPlanner?.toast('Nice, checked off');
        setTimeout(renderPlans, 250);
      }),
    );
  }
  function nagIfOverdue() {
    const overdue = openChecks().filter((r) => !r.done && daysUntil(r.check.due) < 0).length;
    const dueToday = openChecks().filter((r) => !r.done && daysUntil(r.check.due) === 0).length;
    const today = new Date().toDateString();
    if (localStorage.getItem('weeklight-pco-nag-day') === today) return;
    if (overdue || dueToday) localStorage.setItem('weeklight-pco-nag-day', today);
    if (overdue || dueToday)
      setTimeout(
        () =>
          window.WeeklightPlanner?.toast(
            overdue
              ? `${overdue} service prep ${overdue === 1 ? 'job is' : 'jobs are'} overdue. See Planning Center Services.`
              : `${dueToday} service prep ${dueToday === 1 ? 'job is' : 'jobs are'} due today.`,
          ),
        3500,
      );
  }
  function showConnected(connected) {
    status.innerHTML = `<i></i>${connected ? 'Connected' : 'Not connected'}`;
    status.classList.toggle('is-connected', connected);
    connectLink.classList.toggle('hidden', connected);
    pairForm.classList.toggle('hidden', connected);
    refreshButton.classList.toggle('hidden', !connected);
    disconnectButton.classList.toggle('hidden', !connected);
    filters.classList.toggle('hidden', !connected || !allPlans.length);
  }
  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const token = readToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (options.body) headers.set('Content-Type', 'application/json');
    const result = await fetch(`${SERVICE_ORIGIN}${path}`, { ...options, headers, cache: 'no-store' });
    const data = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(data.error || `Request failed (${result.status})`);
    return data;
  }
  async function syncPlans() {
    setMessage('');
    refreshButton.disabled = true;
    content.innerHTML =
      '<div class="pco-state pco-loading"><span class="pco-spinner"></span><b>Loading services</b><span>Checking Planning Center for upcoming plans…</span></div>';
    try {
      const result = await api('/api/services/upcoming');
      allPlans = Array.isArray(result.plans) ? result.plans : [];
      showConnected(true);
      renderPlans();
      nagIfOverdue();
      setMessage(
        `Updated ${new Date(result.syncedAt || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`,
      );
    } catch (error) {
      const detail = error.message || 'Couldn’t load services. Try again.';
      if (/isn’t paired|isn't paired|no longer connected/i.test(detail)) {
        removeToken();
        allPlans = [];
        showConnected(false);
        content.innerHTML =
          '<div class="pco-state"><span class="pco-state-icon">↗</span><b>Reconnect Planning Center</b><span>Pair this device again to load your service plans.</span></div>';
      } else {
        content.innerHTML = `<div class="pco-state pco-error"><span class="pco-state-icon">!</span><b>Services couldn’t load</b><span>${esc(detail)}</span><button class="secondary-button" id="pco-retry" type="button">Try again</button></div>`;
        content.querySelector('#pco-retry')?.addEventListener('click', syncPlans);
      }
      setMessage('');
    } finally {
      refreshButton.disabled = false;
    }
  }
  pairForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = panel.querySelector('#pco-pair-code').value.trim();
    if (!code) return;
    setMessage('Pairing this device…');
    try {
      const result = await api('/api/pair', { method: 'POST', body: JSON.stringify({ code }) });
      saveToken(result.token);
      showConnected(true);
      pairForm.reset();
      await syncPlans();
    } catch (error) {
      setMessage(error.message || 'Couldn’t pair this device. Check the code and try again.');
    }
  });
  filters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-pco-range]');
    if (!button) return;
    range = button.dataset.pcoRange;
    renderPlans();
  });
  refreshButton.addEventListener('click', syncPlans);
  disconnectButton.addEventListener('click', async () => {
    if (!confirm('Disconnect Planning Center from all Weeklight devices?')) return;
    try {
      await api('/api/disconnect', { method: 'DELETE' });
    } catch {}
    removeToken();
    allPlans = [];
    showConnected(false);
    content.innerHTML =
      '<div class="pco-state"><span class="pco-state-icon">▦</span><b>Connect to see your services</b><span>Your upcoming plans will appear here.</span></div>';
    setMessage('Planning Center disconnected.');
  });
  const token = readToken();
  showConnected(Boolean(token));
  if (token) syncPlans();
  // Re-check service prep every hour while Weeklight is open.
  setInterval(
    () => {
      if (readToken() && !document.hidden) syncPlans();
    },
    60 * 60 * 1000,
  );
})();
