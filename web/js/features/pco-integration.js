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
  panel.innerHTML = `<div class="pco-toolbar"><div class="pco-actions"><a class="secondary-button pco-connect" href="${SERVICE_ORIGIN}/oauth/start">Connect Planning Center</a></div><div class="pco-view-controls hidden" id="pco-view-controls"><button class="pco-icon-button" id="pco-refresh" type="button" title="Refresh" aria-label="Refresh">↻</button><button class="secondary-button pco-choose" id="pco-choose" type="button">Filter</button></div></div>
    <form id="pco-pair-form" class="pco-pair-form hidden"><label for="pco-pair-code">One-time code from Planning Center</label><div class="pco-pair-row"><input id="pco-pair-code" maxlength="8" autocomplete="one-time-code" placeholder="Enter code"><button class="small-add" type="submit">Pair device</button></div></form>
    <p class="pco-foot"><span class="pco-message" id="pco-message" role="status" aria-live="polite"></span></p><div class="pco-service-content" id="pco-service-content"><div class="pco-state"><b>Connect to see your services</b><span>Your upcoming plans will appear here.</span></div></div>`;
  panel.classList.add('pco-minimal');
  panelHost.append(panel);

  const connectLink = panel.querySelector('.pco-connect');
  const pairForm = panel.querySelector('#pco-pair-form');
  const message = panel.querySelector('#pco-message');
  const content = panel.querySelector('#pco-service-content');
  const refreshButton = panel.querySelector('#pco-refresh');
  const viewControls = panel.querySelector('#pco-view-controls');
  const chooseButton = panel.querySelector('#pco-choose');
  let allPlans = [];
  // The page shows services up to six months out.
  const LOOKAHEAD_DAYS = 183;
  let accountName = '';
  let updatedAt = '';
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
  // While Filter is open, changes go to a draft; the page updates when you press Done.
  let draft = null;
  const copyFilter = (f) => ({ types: { ...f.types }, picks: { ...f.picks }, hideDone: Boolean(f.hideDone) });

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
            `<label class="pco-pick"><input type="checkbox" data-pco-pick="${esc(pickKey(type.id, key))}"${draft.picks[pickKey(type.id, key)] ? ' checked' : ''}><span>${esc(name)}</span></label>`,
        )
        .join('')}</div></div>`;
    };
    const typeBlock = (type) => {
      const on = Boolean(draft.types[type.id]);
      const { elements, teams } = catalog(type.id);
      const songs = elements.filter(([key]) => key === 'songs');
      const rest = elements.filter(([key]) => key !== 'songs');
      const inner =
        elements.length || teams.length
          ? `<div class="pco-picker-groups">${group(type, 'Order of service', 'el', [...songs, ...rest])}${group(type, 'Servants', 'team', teams)}</div>`
          : '<p class="pco-picker-empty">Planning Center hasn’t sent this service’s order of service or teams yet.</p>';
      return `<div class="pco-picker-type${on ? ' is-on' : ''}"><label class="pco-pick pco-pick-type"><input type="checkbox" data-pco-type="${esc(type.id)}"${on ? ' checked' : ''}><span>${esc(type.name)}</span><small>${type.count} upcoming</small></label>${inner}</div>`;
    };
    return `<div class="pco-picker"><div class="pco-picker-head"><div><b>Choose what you see</b><span>Only you see your choices.</span></div><label class="pco-hide-done"><input type="checkbox" data-pco-hide-done${draft.hideDone ? ' checked' : ''}> Hide finished</label><button type="button" class="secondary-button" data-pco-picker-close>Done</button></div>${types.map(typeBlock).join('')}<div class="pco-picker-foot"><span>${esc(accountName ? `Planning Center: ${accountName}` : 'Planning Center connected')}${updatedAt ? ` · Updated ${esc(updatedAt)}` : ''}</span><button type="button" class="text-button pco-disconnect" data-pco-disconnect>Disconnect</button></div></div>`;
  }

  function lineMarkup(row) {
    const { line, kind, tickKey, auto, done } = row;
    const days = daysUntil(line.due);
    const tone = done ? 'is-done' : days < 0 ? 'is-overdue' : days <= 3 ? 'is-soon' : '';
    const sub = [];
    if (kind === 'element' && line.group && line.group.toLowerCase() !== String(line.title).trim().toLowerCase()) sub.push(line.group);
    if (line.detail && !/^Check it off when/.test(line.detail)) sub.push(line.detail);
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

  // Services in the next two weeks start open; later ones start folded. A click on the arrow
  // opens or folds one, and Weeklight keeps that until it closes.
  const folded = new Map();
  const isOpen = (plan) =>
    folded.has(plan.id) ? !folded.get(plan.id) : daysUntil(plan.serviceDate || localKey(dateValue(plan.date) || new Date())) <= 14;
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
    if (!plan.detailed) body = '<p class="pco-board-note">Planning Center didn’t send this service’s details. Try Refresh.</p>';
    else if (!rows.length)
      body = '<p class="pco-board-note">Nothing picked for this service yet. Use “Choose what you see” to pick what to track.</p>';
    else if (!shown.length) body = '<p class="pco-board-note pco-all-done">Everything you track here is done.</p>';
    else body = `${section('Order of service', 'element')}${section('Servants', 'team')}`;
    const progress = rows.length
      ? `<div class="pco-board-progress${doneCount === rows.length ? ' is-complete' : ''}"><b>${doneCount}/${rows.length}</b><span>done</span>${overdue ? `<i>${overdue} overdue</i>` : ''}</div>`
      : '';
    const open = isOpen(plan);
    return `<article class="pco-board-card${overdue ? ' has-overdue' : ''}${open ? ' is-open' : ''}"><header class="pco-board-head"><button type="button" class="pco-fold" data-pco-fold="${esc(plan.id)}" aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Open'} this service"><span aria-hidden="true">›</span></button><div class="pco-board-title" data-pco-fold="${esc(plan.id)}"><span class="pco-type">${esc(plan.serviceType || 'Service')}</span><h3>${esc(title)}</h3><p class="pco-date"><span aria-hidden="true">◷</span> ${esc(dateLabel(plan.serviceDate || plan.date))}${time ? ` · ${esc(time)}` : ''}</p></div>${progress}<a class="pco-open-plan" href="${esc(safePlanURL(plan.url))}" target="_blank" rel="noopener noreferrer">Open <span aria-hidden="true">↗</span></a></header>${open ? body : ''}</article>`;
  }

  function renderPlans() {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const max = now.getTime() + LOOKAHEAD_DAYS * 86400000;
    const chosen = anyPicked();
    const picker = pickerOpen && draft ? pickerMarkup() : '';
    if (!allPlans.length) {
      content.innerHTML =
        '<div class="pco-state"><span class="pco-state-icon">◷</span><b>No upcoming services</b><span>No upcoming plans came back from Planning Center.</span></div>';
      return;
    }
    if (!chosen) {
      // Nothing shows until the person chooses what to see with Filter.
      content.innerHTML = picker;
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
    const parts = [];
    if (overdue) parts.push(`<b>${overdue} overdue</b>`);
    if (thisWeek) parts.push(`${thisWeek} due this week`);
    const summary = parts.length ? `<p class="pco-summary${overdue ? ' has-overdue' : ''}">${parts.join(' · ')}</p>` : '';
    const list = visible.length
      ? `<div class="pco-board">${visible.map(serviceCard).join('')}</div>`
      : `<div class="pco-state"><b>No services to show</b><span>Nothing you picked has a service in the next six months.</span></div>`;
    content.innerHTML = `${picker}${summary}${list}`;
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
      return;
    }
    if (!draft) return;
    if ('pcoHideDone' in box.dataset) draft.hideDone = box.checked;
    else if (box.dataset.pcoType) {
      // A service and everything under it are checked or cleared together.
      const id = box.dataset.pcoType;
      const { elements, teams } = catalog(id);
      if (box.checked) draft.types[id] = true;
      else delete draft.types[id];
      for (const [key] of [...elements, ...teams]) {
        if (box.checked) draft.picks[pickKey(id, key)] = true;
        else delete draft.picks[pickKey(id, key)];
      }
    } else if (box.dataset.pcoPick) {
      const key = box.dataset.pcoPick;
      if (box.checked) {
        draft.picks[key] = true;
        draft.types[key.split('|')[0]] = true;
      } else delete draft.picks[key];
    } else return;
    renderPicker();
  });
  // Redraw only the Filter panel, so the page underneath stays put until Done.
  function renderPicker() {
    const old = content.querySelector('.pco-picker');
    if (!old) return renderPlans();
    const scroll = old.scrollTop;
    old.outerHTML = pickerMarkup();
    content.querySelector('.pco-picker').scrollTop = scroll;
  }
  function closePicker() {
    if (draft) {
      filter = draft;
      saveFilter();
    }
    draft = null;
    pickerOpen = false;
    renderPlans();
  }
  content.addEventListener('click', (event) => {
    const all = event.target.closest('[data-pco-all],[data-pco-none]');
    if (all && draft) {
      const id = all.dataset.pcoAll || all.dataset.pcoNone;
      const on = Boolean(all.dataset.pcoAll);
      const { elements, teams } = catalog(id);
      for (const [key] of all.dataset.pcoKind === 'team' ? teams : elements) {
        if (on) draft.picks[pickKey(id, key)] = true;
        else delete draft.picks[pickKey(id, key)];
      }
      if (on) draft.types[id] = true;
      renderPicker();
      return;
    }
    const fold = event.target.closest('[data-pco-fold]');
    if (fold) {
      const plan = allPlans.find((p) => p.id === fold.dataset.pcoFold);
      if (plan) folded.set(plan.id, isOpen(plan));
      renderPlans();
      return;
    }
    if (event.target.closest('[data-pco-picker-close]')) closePicker();
    if (event.target.closest('[data-pco-disconnect]')) disconnect();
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
    connectLink.classList.toggle('hidden', connected);
    pairForm.classList.toggle('hidden', connected);
    refreshButton.classList.toggle('hidden', !connected);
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
    // Before anything is chosen the page stays empty, even while loading.
    if (Object.keys(filter.types).length)
      content.innerHTML =
        '<div class="pco-state pco-loading"><span class="pco-spinner"></span><b>Loading services</b><span>Checking Planning Center for upcoming plans…</span></div>';
    try {
      const result = await api(`/api/services/upcoming${fresh === true ? '?fresh=1' : ''}`);
      allPlans = Array.isArray(result.plans) ? result.plans : [];
      accountName = result.account?.name || '';
      showConnected(true);
      renderPlans();
      nagIfOverdue();
      updatedAt = new Date(result.syncedAt || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      refreshButton.title = `Refresh (updated ${updatedAt})`;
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
  refreshButton.addEventListener('click', () => syncPlans(true));
  chooseButton.addEventListener('click', () => {
    if (pickerOpen) return closePicker();
    draft = copyFilter(filter);
    pickerOpen = true;
    renderPlans();
  });

  async function disconnect() {
    if (!confirm('Disconnect your Planning Center from Weeklight? Other staff stay connected.')) return;
    try {
      await api('/api/disconnect', { method: 'DELETE' });
    } catch {}
    removeToken();
    allPlans = [];
    accountName = '';
    draft = null;
    pickerOpen = false;
    showConnected(false);
    content.innerHTML =
      '<div class="pco-state"><span class="pco-state-icon">▦</span><b>Connect to see your services</b><span>Your upcoming plans will appear here.</span></div>';
    setMessage('Planning Center disconnected.');
  }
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
