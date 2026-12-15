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
  function planCard(plan, featured = false) {
    const time = timeLabel(plan.date);
    const heading = esc(plan.title || 'Untitled service');
    const type = esc(plan.serviceType || 'Service');
    return `<article class="pco-service-card${featured ? ' is-next' : ''}"><div class="pco-card-copy"><div class="pco-card-meta"><span class="pco-type">${type}</span>${featured ? '<span class="pco-next-badge">NEXT UP</span>' : ''}</div><h3>${heading}</h3><p class="pco-date"><span aria-hidden="true">◷</span> ${esc(dateLabel(plan.date))}${time ? ` <i>·</i> ${esc(time)}` : ''}</p><div class="pco-card-stats">${planStats(plan)}</div></div><a class="pco-open-plan" href="${esc(safePlanURL(plan.url))}" target="_blank" rel="noopener noreferrer">Open plan <span aria-hidden="true">↗</span></a></article>`;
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
    if (!visible.length) {
      const description = allPlans.length
        ? 'Try a wider date range to see more plans.'
        : 'No upcoming plans came back from Planning Center.';
      content.innerHTML = `<div class="pco-state"><span class="pco-state-icon">◷</span><b>No services in this view</b><span>${description}</span></div>`;
      return;
    }
    const [next, ...rest] = visible;
    content.innerHTML = `<div class="pco-results-head"><div><b>${visible.length} upcoming ${visible.length === 1 ? 'service' : 'services'}</b><span>${range === '7' ? 'Next 7 days' : range === '30' ? 'Next 30 days' : 'All dates returned'}</span></div></div><div class="pco-next-service">${planCard(next, true)}</div>${rest.length ? `<div class="pco-list-heading"><h3>Coming up</h3><span>${rest.length} more</span></div><div class="pco-upcoming-list">${rest.map((plan) => planCard(plan)).join('')}</div>` : ''}`;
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
})();
