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
  panel.innerHTML = `<div class="pco-topline"><div><p class="eyebrow">WORSHIP PLANNING</p><h2>Planning Center Services</h2><p class="pco-intro">Each upcoming service with what still needs to be done. Make changes in Planning Center.</p></div><span class="pco-status" id="pco-status"><i></i> Not connected</span></div>
    <div class="pco-toolbar"><div class="pco-actions"><a class="secondary-button pco-connect" href="${SERVICE_ORIGIN}/oauth/start">Connect Planning Center</a><button class="secondary-button pco-refresh hidden" id="pco-refresh" type="button">↻ <span>Refresh</span></button><button class="text-button pco-disconnect hidden" id="pco-disconnect" type="button">Disconnect</button></div><div class="pco-view-controls hidden" id="pco-view-controls"><button class="secondary-button pco-choose" id="pco-choose" type="button">☰ <span>Choose what you see</span></button><label class="pco-hide-done"><input type="checkbox" id="pco-hide-done"> Hide finished</label><div class="pco-filters" id="pco-filters" role="group" aria-label="Filter services by date"><button type="button" data-pco-range="7">7 days</button><button type="button" data-pco-range="30" class="active">30 days</button><button type="button" data-pco-range="all">All upcoming</button></div></div></div>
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
  const viewControls = panel.querySelector('#pco-view-controls');
  const chooseButton = panel.querySelector('#pco-choose');
  const hideDoneBox = panel.querySelector('#pco-hide-done');
  let allPlans = [];
  let range = '30';
  let accountName = '';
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
  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') || fallback;
    } catch {
      return fallback;
    }
  };
  const writeJson = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  };
  // Things checked off by hand, by plan and line.
  const CHECKS_KEY = 'weeklight-pco-checks-done-v1';
  const readTicks = () => readJson(CHECKS_KEY, {});
  // Each person's own choice of what to see. Everything starts off.
  const FILTER_KEY = 'weeklight-pco-filter-v1';
  let filter = readJson(FILTER_KEY, {});
  filter.types ||= {};
  filter.picks ||= {};
  const saveFilter = () => writeJson(FILTER_KEY, filter);
  let pickerOpen = false;

  const localKey = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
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

  const TYPE_ORDER = [/contemporary/i, /traditional/i, /mid-?\s*week/i, /blended/i];
  const typeRank = (name) => {
    const i = TYPE_ORDER.findIndex((re) => re.test(name));
    return i < 0 ? TYPE_ORDER.length : i;
  };
  function serviceTypes() {
    const types = new Map();
    for (const plan of allPlans) {
      if (!types.has(plan.serviceTypeId)) types.set(plan.serviceTypeId, { id: plan.serviceTypeId, name: plan.serviceType, count: 0 });
      types.get(plan.serviceTypeId).count += 1;
    }
    return [...types.values()].sort((a, b) => typeRank(a.name) - typeRank(b.name) || a.name.localeCompare(b.name));
  }
  // Everything a person can choose for one service type, in service order.
  function catalog(typeId) {
    const elements = new Map();
    const teams = new Map();
    for (const plan of allPlans) {
      if (plan.serviceTypeId !== typeId) continue;
      for (const el of plan.elements || []) if (!elements.has(el.key)) elements.set(el.key, el.group);
      for (const team of plan.teams || []) if (!teams.has(team.key)) teams.set(team.key, team.group);
    }
    return { elements: [...elements], teams: [...teams] };
  }
  const pickKey = (typeId, key) => `${typeId}|${key}`;
  const picked = (plan, line) => Boolean(filter.types[plan.serviceTypeId] && filter.picks[pickKey(plan.serviceTypeId, line.key)]);

  function lines(plan) {
    const ticks = readTicks();
    const wrap = (line, kind) => {
      const tickKey = `${plan.id}:${line.id}`;
      return { plan, line, kind, tickKey, auto: Boolean(line.done), done: Boolean(line.done || ticks[tickKey]) };
    };
    return [
      ...(plan.elements || []).filter((l) => picked(plan, l)).map((l) => wrap(l, 'element')),
      ...(plan.teams || []).filter((l) => picked(plan, l)).map((l) => wrap(l, 'team')),
    ];
  }
  const anyPicked = () => serviceTypes().some((t) => filter.types[t.id]);
  function allOpenLines() {
    return allPlans.filter((p) => filter.types[p.serviceTypeId]).flatMap(lines).filter((r) => !r.done);
  }

  function pickerMarkup() {
    const types = serviceTypes();
    if (!types.length) return '';
    const group = (type, label, kind, entries) => {
      if (!entries.length) return '';
      return `<div class="pco-picker-group"><div class="pco-picker-group-head"><span>${label}</span><button type="button" class="text-button" data-pco-all="${esc(type.id)}" data-pco-kind="${kind}">All</button><button type="button" class="text-button" data-pco-none="${esc(type.id)}" data-pco-kind="${kind}">None</button></div><div class="pco-pick-grid">${entries
        .map(
          ([key, name]) =>
            `<label class="pco-pick"><input type="checkbox" data-pco-pick="${esc(pickKey(type.id, key))}"${filter.picks[pickKey(type.id, key)] ? ' checked' : ''}><span>${esc(name)}</span></label>`,
        )
        .join('')}</div></div>`;
    };
    const typeBlock = (type) => {
      const on = Boolean(filter.types[type.id]);
      let inner = '';
      if (on) {
        const { elements, teams } = catalog(type.id);
        const songs = elements.filter(([key]) => key === 'songs');
        const rest = elements.filter(([key]) => key !== 'songs');
        inner =
          elements.length || teams.length
            ? `<div class="pco-picker-groups">${group(type, 'Order of service', 'el', [...songs, ...rest])}${group(type, 'Servants', 'team', teams)}</div>`
            : '<p class="pco-picker-empty">Nothing to choose yet. The order of service and teams show up once a service is within six weeks.</p>';
      }
      return `<div class="pco-picker-type${on ? ' is-on' : ''}"><label class="pco-pick pco-pick-type"><input type="checkbox" data-pco-type="${esc(type.id)}"${on ? ' checked' : ''}><span>${esc(type.name)}</span><small>${type.count} upcoming</small></label>${inner}</div>`;
    };
    return `<div class="pco-picker"><div class="pco-picker-head"><div><b>Choose what you see</b><span>Pick a service, then the parts of it you want to keep track of. Only you see your choices.</span></div><button type="button" class="secondary-button" data-pco-picker-close>Done</button></div>${types.map(typeBlock).join('')}</div>`;
  }

  function lineMarkup(row) {
    const { line, kind, tickKey, auto, done } = row;
    const days = daysUntil(line.due);
    const tone = done ? 'is-done' : days < 0 ? 'is-overdue' : days <= 3 ? 'is-soon' : '';
    const sub = [];
    if (kind === 'element' && line.group && line.group.toLowerCase() !== String(line.title).trim().toLowerCase()) sub.push(line.group);
    if (line.detail) sub.push(line.detail);
    let names = '';
    if (kind === 'team') {
      const list = (label, people) => (people && people.length ? `<span><em>${label}:</em> ${esc(people.join(', '))}</span>` : '');
      names = `<div class="pco-task-names">${list('Accepted', line.confirmed)}${list('Waiting to accept', line.pending)}${list('Still needed', line.openPositions)}${list('Declined', line.declined)}</div>`;
    }
    const box = auto
      ? '<input type="checkbox" checked disabled title="Done in Planning Center">'
      : `<input type="checkbox" data-pco-tick="${esc(tickKey)}"${done ? ' checked' : ''} title="Check off by hand">`;
    return `<li class="pco-task ${tone}"><label class="pco-task-box">${box}<span></span></label><div class="pco-task-text"><b>${esc(line.title)}</b>${sub.length ? `<small>${esc(sub.join(' · '))}</small>` : ''}${names}</div><span class="pco-task-due">${done ? 'Done' : esc(dueLabel(line.due))}</span></li>`;
  }

  function serviceCard(plan) {
    const time = timeLabel(plan.date);
    const rows = lines(plan);
    const shown = filter.hideDone ? rows.filter((r) => !r.done) : rows;
    const doneCount = rows.filter((r) => r.done).length;
    const overdue = rows.filter((r) => !r.done && daysUntil(r.line.due) < 0).length;
    const title = plan.title || plan.dates || 'Untitled service';
    const section = (label, kind) => {
      const list = shown.filter((r) => r.kind === kind);
      return list.length ? `<div class="pco-board-section"><h4>${label}</h4><ul>${list.map(lineMarkup).join('')}</ul></div>` : '';
    };
    let body;
    if (!plan.detailed) body = '<p class="pco-board-note">The to-do list shows up six weeks before the service.</p>';
    else if (!rows.length)
      body = '<p class="pco-board-note">Nothing picked for this service yet. Use “Choose what you see” to pick what to track.</p>';
    else if (!shown.length) body = '<p class="pco-board-note pco-all-done">Everything you track here is done.</p>';
    else body = `${section('Order of service', 'element')}${section('Servants', 'team')}`;
    const progress = rows.length
      ? `<div class="pco-board-progress${doneCount === rows.length ? ' is-complete' : ''}"><b>${doneCount}/${rows.length}</b><span>done</span>${overdue ? `<i>${overdue} overdue</i>` : ''}</div>`
      : '';
    return `<article class="pco-board-card${overdue ? ' has-overdue' : ''}"><header class="pco-board-head"><div class="pco-board-title"><span class="pco-type">${esc(plan.serviceType || 'Service')}</span><h3>${esc(title)}</h3><p class="pco-date"><span aria-hidden="true">◷</span> ${esc(dateLabel(plan.serviceDate || plan.date))}${time ? ` · ${esc(time)}` : ''}</p></div>${progress}<a class="pco-open-plan" href="${esc(safePlanURL(plan.url))}" target="_blank" rel="noopener noreferrer">Open <span aria-hidden="true">↗</span></a></header>${body}</article>`;
  }

  function renderPlans() {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const max = range === 'all' ? Infinity : new Date(now.getTime() + Number(range) * 86400000).getTime();
    filters.querySelectorAll('[data-pco-range]').forEach((button) => {
      const active = button.dataset.pcoRange === range;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    hideDoneBox.checked = Boolean(filter.hideDone);
    const chosen = anyPicked();
    const picker = pickerOpen || !chosen ? pickerMarkup() : '';
    if (!allPlans.length) {
      content.innerHTML =
        '<div class="pco-state"><span class="pco-state-icon">◷</span><b>No upcoming services</b><span>No upcoming plans came back from Planning Center.</span></div>';
      return;
    }
    if (!chosen) {
      content.innerHTML = `<div class="pco-state pco-start"><span class="pco-state-icon">☰</span><b>Choose what you want to see</b><span>Nothing is turned on yet. Pick the services you care about below.</span></div>${picker}`;
      return;
    }
    const visible = allPlans
      .filter((plan) => filter.types[plan.serviceTypeId])
      .filter((plan) => {
        const time = planTime(plan);
        return time >= now.getTime() && time <= max;
      })
      .sort((a, b) => planTime(a) - planTime(b));
    const open = allOpenLines();
    const overdue = open.filter((r) => daysUntil(r.line.due) < 0).length;
    const thisWeek = open.filter((r) => daysUntil(r.line.due) >= 0 && daysUntil(r.line.due) <= 7).length;
    const summary = `<div class="pco-summary${overdue ? ' has-overdue' : ''}">${
      overdue ? `<b>${overdue} overdue</b>` : '<b>Nothing overdue</b>'
    }<span>${thisWeek} due in the next 7 days · ${open.length} open in all</span></div>`;
    const rangeText = range === '7' ? 'Next 7 days' : range === '30' ? 'Next 30 days' : 'All upcoming';
    const list = visible.length
      ? `<div class="pco-board">${visible.map(serviceCard).join('')}</div>`
      : `<div class="pco-state"><span class="pco-state-icon">◷</span><b>No services in this view</b><span>Try a wider date range or turn on more services.</span></div>`;
    content.innerHTML = `${picker}${summary}<div class="pco-results-head"><div><b>${visible.length} ${visible.length === 1 ? 'service' : 'services'}</b><span>${rangeText}</span></div></div>${list}`;
  }

  content.addEventListener('change', (event) => {
    const box = event.target;
    if (box.dataset.pcoTick) {
      const ticks = readTicks();
      if (box.checked) ticks[box.dataset.pcoTick] = Date.now();
      else delete ticks[box.dataset.pcoTick];
      writeJson(CHECKS_KEY, ticks);
      if (box.checked) window.WeeklightPlanner?.toast('Nice, checked off');
      renderPlans();
    } else if (box.dataset.pcoType) {
      const id = box.dataset.pcoType;
      if (box.checked) filter.types[id] = true;
      else {
        // Turning a service off turns off everything under it.
        delete filter.types[id];
        for (const key of Object.keys(filter.picks)) if (key.startsWith(`${id}|`)) delete filter.picks[key];
      }
      pickerOpen = true;
      saveFilter();
      renderPlans();
    } else if (box.dataset.pcoPick) {
      if (box.checked) filter.picks[box.dataset.pcoPick] = true;
      else delete filter.picks[box.dataset.pcoPick];
      saveFilter();
      renderPlans();
    }
  });
  content.addEventListener('click', (event) => {
    const all = event.target.closest('[data-pco-all],[data-pco-none]');
    if (all) {
      const id = all.dataset.pcoAll || all.dataset.pcoNone;
      const on = Boolean(all.dataset.pcoAll);
      const { elements, teams } = catalog(id);
      for (const [key] of all.dataset.pcoKind === 'team' ? teams : elements) {
        if (on) filter.picks[pickKey(id, key)] = true;
        else delete filter.picks[pickKey(id, key)];
      }
      saveFilter();
      renderPlans();
      return;
    }
    if (event.target.closest('[data-pco-picker-close]')) {
      pickerOpen = false;
      renderPlans();
    }
  });
  function nagIfOverdue() {
    const open = allOpenLines();
    const overdue = open.filter((r) => daysUntil(r.line.due) < 0).length;
    const dueToday = open.filter((r) => daysUntil(r.line.due) === 0).length;
    const today = new Date().toDateString();
    if (localStorage.getItem('weeklight-pco-nag-day') === today) return;
    if (overdue || dueToday) localStorage.setItem('weeklight-pco-nag-day', today);
    if (overdue || dueToday)
      setTimeout(
        () =>
          window.WeeklightPlanner?.toast(
            overdue
              ? `${overdue} service prep ${overdue === 1 ? 'item is' : 'items are'} overdue. See Planning Center.`
              : `${dueToday} service prep ${dueToday === 1 ? 'item is' : 'items are'} due today.`,
          ),
        3500,
      );
  }
  function showConnected(connected) {
    status.innerHTML = `<i></i>${connected ? (accountName ? `Connected as ${esc(accountName)}` : 'Connected') : 'Not connected'}`;
    status.classList.toggle('is-connected', connected);
    connectLink.classList.toggle('hidden', connected);
    pairForm.classList.toggle('hidden', connected);
    refreshButton.classList.toggle('hidden', !connected);
    disconnectButton.classList.toggle('hidden', !connected);
    viewControls.classList.toggle('hidden', !connected || !allPlans.length);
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
  async function syncPlans(fresh = false) {
    setMessage('');
    refreshButton.disabled = true;
    content.innerHTML =
      '<div class="pco-state pco-loading"><span class="pco-spinner"></span><b>Loading services</b><span>Checking Planning Center for upcoming plans…</span></div>';
    try {
      const result = await api(`/api/services/upcoming${fresh === true ? '?fresh=1' : ''}`);
      allPlans = Array.isArray(result.plans) ? result.plans : [];
      accountName = result.account?.name || '';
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
  refreshButton.addEventListener('click', () => syncPlans(true));
  chooseButton.addEventListener('click', () => {
    pickerOpen = !pickerOpen;
    renderPlans();
    if (pickerOpen) content.querySelector('.pco-picker')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  hideDoneBox.addEventListener('change', () => {
    filter.hideDone = hideDoneBox.checked;
    saveFilter();
    renderPlans();
  });
  disconnectButton.addEventListener('click', async () => {
    if (!confirm('Disconnect your Planning Center from Weeklight? Other staff stay connected.')) return;
    try {
      await api('/api/disconnect', { method: 'DELETE' });
    } catch {}
    removeToken();
    allPlans = [];
    accountName = '';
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
