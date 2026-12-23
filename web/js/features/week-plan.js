// Claude plans the work week. The Weeklight service makes a draft every Sunday at 3 PM (or when asked):
// blocks on the calendar with the tasks to do inside each one. Nothing changes on the calendar until
// the draft is approved here. Tasks inside a block can be checked off from the block's edit window.
// When a due-date task is added, Claude suggests where it goes (it may move Claude-planned blocks
// that haven't started, never meetings, locked blocks or blocks placed by hand), again to approve.
(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  const STAFF = window.WeeklightStaff;
  if (!SERVICE || !STAFF) return;
  const PLANNER_KEY = 'weeklight-planner-v1';
  const TASK_KEY = 'weeklight-weekly-tasks-v1';
  const TICKS_KEY = 'weeklight-pco-checks-done-v1';
  const PCO_TOKEN_KEY = 'weeklight-pco-device-token-v1';
  const PCO_FILTER_KEY = 'weeklight-pco-filter-v2';
  const SEEN_KEY = 'weeklight-week-plan-seen-v1';
  const POLL_MS = 5 * 60_000;
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `plan-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const writeJson = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  };
  const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const parse = (key) => new Date(`${key}T12:00:00`);
  const mondayOf = (d) => {
    const x = new Date(d);
    x.setHours(12, 0, 0, 0);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return dateKey(x);
  };
  const addDays = (key, n) => {
    const d = parse(key);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  };
  const weekday = (key) => ((parse(key).getDay() + 6) % 7) + 1;
  const fmt = (key, opt = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat('en-US', opt).format(parse(key));
  const weekName = (start) => `${fmt(start)} – ${fmt(addDays(start, 6))}`;
  const clock = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const labelName = (id) => window.WeeklightLabels?.find?.(id)?.name || '';
  const toast = (text) => window.WeeklightPlanner?.toast?.(text);

  let info = { available: false, settings: null, plan: null, suggestion: null, working: false };
  let busy = false;

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', 'Bearer ' + STAFF.token());
    if (options.body) headers.set('Content-Type', 'application/json');
    const response = await fetch(SERVICE + path, { ...options, headers, cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) STAFF.expired();
    if (!response.ok) throw new Error(body.error || `Weeklight couldn’t reach the server (${response.status}).`);
    return body;
  }

  // ---- Top bar button and the "plan is ready" banner ----
  const button = document.createElement('button');
  button.className = 'icon-button plan-week-button';
  button.type = 'button';
  button.innerHTML = '<span aria-hidden="true">✦</span> <span>Plan my week</span>';
  document.getElementById('add-button')?.before(button);

  const banner = document.createElement('div');
  banner.className = 'plan-banner hidden';
  banner.setAttribute('role', 'status');
  document.querySelector('#calendar-view .calendar-card')?.before(banner);

  function renderBanner() {
    // Claude planning is only for the Weeklight owner; everyone else doesn't see it.
    button.classList.toggle('hidden', info.allowed === false);
    const plan = info.plan;
    const ready = info.allowed !== false && plan?.status === 'ready' && addDays(plan.weekStart, 6) >= dateKey(new Date());
    const tip = info.allowed !== false && info.suggestion?.status === 'ready' && hasChanges(info.suggestion) ? info.suggestion : null;
    banner.classList.toggle('hidden', !ready && !tip);
    button.classList.toggle('has-plan', Boolean(ready || tip));
    if (!ready && tip) {
      banner.innerHTML = `<span class="plan-banner-mark" aria-hidden="true">✦</span><div><b>Claude found time for “${esc(tip.taskTitle)}”</b><small>Nothing changes until you approve it</small></div><button class="primary-button" type="button" data-fit-review>Review</button>`;
      return;
    }
    if (!ready) return;
    banner.innerHTML = `<span class="plan-banner-mark" aria-hidden="true">✦</span><div><b>Your plan for ${esc(weekName(plan.weekStart))} is ready</b><small>${esc(plan.blocks.length)} blocks · nothing is on your calendar until you approve it</small></div><button class="primary-button" type="button" data-plan-review>Review plan</button>`;
  }
  banner.addEventListener('click', (e) => {
    if (e.target.closest('[data-plan-review]')) open('review');
    if (e.target.closest('[data-fit-review]')) open('fit');
  });
  const hasChanges = (tip) => Boolean(tip && (tip.newBlocks?.length || tip.addToBlocks?.length || tip.moves?.length));

  // ---- The plan window ----
  const dialog = document.createElement('dialog');
  dialog.className = 'modal plan-dialog';
  dialog.innerHTML = '<div class="plan-dialog-inner"></div>';
  document.body.append(dialog);
  const inner = dialog.querySelector('.plan-dialog-inner');
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  let screen = 'start';

  function open(which) {
    screen = which || (info.plan?.status === 'ready' ? 'review' : 'start');
    draw();
    if (!dialog.open) dialog.showModal();
    if (screen === 'review') localStorage.setItem(SEEN_KEY, info.plan?.id || '');
  }

  const head = (eyebrow, title) =>
    `<div class="modal-top"><div><p class="eyebrow">${esc(eyebrow)}</p><h2>${esc(title)}</h2></div><button class="plan-close" type="button" data-plan-close aria-label="Close">×</button></div>`;

  function draw() {
    if (!STAFF.token()) {
      inner.innerHTML = `${head('PLAN WITH CLAUDE', 'Sign in first')}<p class="subheading">Claude plans from the calendar and tasks saved with your Google sign-in.</p><div class="plan-signin"></div>`;
      inner.querySelector('.plan-signin').append(STAFF.signInBlock());
      return;
    }
    if (!info.available) {
      inner.innerHTML = `${head('PLAN WITH CLAUDE', 'Almost ready')}<p class="subheading">Claude planning needs to be switched on in the Weeklight service first (a Claude API key). Once it is, this button makes your plan.</p>`;
      return;
    }
    if (screen !== 'finding' && (busy || info.working)) {
      inner.innerHTML = `${head('PLAN WITH CLAUDE', 'Planning your week…')}<div class="plan-working"><span class="plan-spinner" aria-hidden="true"></span><p>Claude is looking at your calendar, tasks, goals and Planning Center. This usually takes about a minute.</p></div>`;
      return;
    }
    if (screen === 'finding') {
      inner.innerHTML = `${head('NEW TASK', 'Finding time…')}<div class="plan-working"><span class="plan-spinner" aria-hidden="true"></span><p>Claude is finding a spot for this task before its due date.</p></div>`;
      return;
    }
    if (screen === 'fit' && info.suggestion?.status === 'ready') return drawFit();
    if (screen === 'settings') return drawSettings();
    if (screen === 'review' && info.plan?.status === 'ready') return drawReview();
    drawStart();
  }

  function drawStart() {
    const thisWeek = mondayOf(new Date());
    const nextWeek = addDays(thisWeek, 7);
    const today = new Date().getDay();
    const preferNext = today === 0 || today === 5 || today === 6;
    const failed = info.plan?.status === 'failed' ? `<p class="pco-message plan-error">${esc(info.plan.error)}</p>` : '';
    inner.innerHTML = `${head('PLAN WITH CLAUDE', 'Plan my week')}
      <p class="subheading">Claude makes a draft: blocks on your calendar with the tasks to do inside each one. You approve it before anything changes. A new draft also arrives every Sunday at 3 PM.</p>
      ${failed}
      <label>Which week?<select name="week">
        <option value="${thisWeek}" ${preferNext ? '' : 'selected'}>This week (${esc(weekName(thisWeek))})</option>
        <option value="${nextWeek}" ${preferNext ? 'selected' : ''}>Next week (${esc(weekName(nextWeek))})</option>
      </select></label>
      <label>Anything Claude should know this time? <span class="optional">optional</span><textarea name="feedback" rows="3" maxlength="1500" placeholder="e.g. Keep Tuesday afternoon open. Christmas Eve prep comes first."></textarea></label>
      <div class="modal-actions"><button class="text-button" type="button" data-plan-settings>Work hours &amp; preferences</button><button class="primary-button" type="button" data-plan-make>Make my plan</button></div>`;
  }

  function drawReview() {
    const plan = info.plan;
    const byDay = new Map();
    plan.blocks.forEach((b, i) => {
      if (!byDay.has(b.date)) byDay.set(b.date, []);
      byDay.get(b.date).push({ ...b, index: i });
    });
    const days = [...byDay.keys()].sort();
    const dayHtml = days
      .map((date) => {
        const rows = byDay
          .get(date)
          .map(
            (b) => `<label class="plan-block ${esc(b.label)}">
              <input type="checkbox" data-plan-keep="${b.index}" checked>
              <span class="plan-block-body"><span class="plan-block-top"><b><span class="dot ${esc(b.label)}"></span>${esc(b.title)}</b><small>${esc(clock(b.start))} – ${esc(clock(b.end))}${labelName(b.label) ? ` · ${esc(labelName(b.label))}` : ''}</small></span>
              ${b.tasks.length ? `<ul>${b.tasks.map((t) => `<li>${esc(t.text)}</li>`).join('')}</ul>` : ''}</span>
            </label>`,
          )
          .join('');
        return `<section class="plan-day"><h3>${esc(fmt(date, { weekday: 'long', month: 'short', day: 'numeric' }))}</h3>${rows}</section>`;
      })
      .join('');
    inner.innerHTML = `${head(`CLAUDE’S DRAFT · ${weekName(plan.weekStart).toUpperCase()}`, 'Your week, planned')}
      ${plan.summary ? `<p class="plan-summary">${esc(plan.summary)}</p>` : ''}
      <div class="plan-days">${dayHtml || '<p class="subheading">Claude didn’t find anything to plan in your open time this week.</p>'}</div>
      <details class="plan-change"><summary>Change something</summary>
        <textarea name="feedback" rows="3" maxlength="1500" placeholder="e.g. Move the sermon slides to Wednesday morning, and keep Thursday after 1 PM open."></textarea>
        <button class="secondary-button" type="button" data-plan-redo>Make a new draft</button>
      </details>
      <div class="modal-actions"><button class="text-button" type="button" data-plan-dismiss>Dismiss draft</button><button class="secondary-button" type="button" data-plan-close>Later</button><button class="primary-button" type="button" data-plan-approve>Add to my calendar</button></div>`;
  }

  const when = (x) => `${fmt(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}, ${clock(x.start)} – ${clock(x.end)}`;
  function drawFit() {
    const tip = info.suggestion;
    const rows = [
      ...tip.newBlocks.map(
        (b) => `<div class="plan-block ${esc(b.label)}"><span class="fit-kind">New</span><span class="plan-block-body"><span class="plan-block-top"><b><span class="dot ${esc(b.label)}"></span>${esc(b.title)}</b><small>${esc(when(b))}</small></span>${b.tasks.length ? `<ul>${b.tasks.map((t) => `<li>${esc(t.text)}</li>`).join('')}</ul>` : ''}</span></div>`,
      ),
      ...tip.addToBlocks.map(
        (a) => `<div class="plan-block"><span class="fit-kind">Add to</span><span class="plan-block-body"><span class="plan-block-top"><b>${esc(a.title)}</b><small>${esc(when(a))}</small></span><ul><li>${esc(a.text)}</li></ul></span></div>`,
      ),
      ...tip.moves.map(
        (m) => `<div class="plan-block"><span class="fit-kind">Move</span><span class="plan-block-body"><span class="plan-block-top"><b>${esc(m.title)}</b></span><small class="fit-move">${esc(when(m.from))} → <b>${esc(when(m))}</b></small></span></div>`,
      ),
    ].join('');
    inner.innerHTML = `${head('NEW TASK', `Time for “${tip.taskTitle}”`)}
      ${tip.summary ? `<p class="plan-summary">${esc(tip.summary)}</p>` : ''}
      <div class="plan-days">${rows}</div>
      <p class="fit-note">Meetings, locked blocks and blocks you placed yourself never move.</p>
      <div class="modal-actions"><button class="secondary-button" type="button" data-fit-dismiss>No thanks</button><button class="primary-button" type="button" data-fit-approve>Make these changes</button></div>`;
  }

  function drawSettings() {
    const s = info.settings || {};
    const hours = s.hours || {};
    const rows = DAYS.map((day, i) => {
      const h = hours[i + 1];
      return `<div class="plan-hours-row" data-day="${i + 1}"><label class="plan-hours-day"><input type="checkbox" data-works ${h ? 'checked' : ''}> ${day}</label><input type="time" data-start value="${esc(h?.start || '08:30')}" ${h ? '' : 'disabled'}><span>to</span><input type="time" data-end value="${esc(h?.end || '15:00')}" ${h ? '' : 'disabled'}></div>`;
    }).join('');
    inner.innerHTML = `${head('PLAN WITH CLAUDE', 'Work hours & preferences')}
      <p class="subheading">Claude only plans inside your work hours.</p>
      <div class="plan-hours">${rows}</div>
      <label>How do you like to work? <span class="optional">optional</span><textarea name="preferences" rows="4" maxlength="2000" placeholder="e.g. Sermon and creative work in the mornings. Emails after lunch. Wednesday evenings are Mid-Week services.">${esc(s.preferences || '')}</textarea></label>
      <label class="plan-auto"><input type="checkbox" name="auto" ${s.auto !== false ? 'checked' : ''}> Make a draft for the week ahead every Sunday at 3 PM</label>
      <h3 class="plan-places-head">Travel time</h3>
      <p class="subheading">Drives are worked out from your previous event. The first event of the day starts from home, and events with no location are on campus.</p>
      <label class="plan-place">Home<input type="text" name="home" placeholder="Search your home address"></label>
      <label class="plan-place">Campus<input type="text" name="campus" placeholder="Search the church address"></label>
      <div class="modal-actions"><button class="secondary-button" type="button" data-plan-back>Back</button><button class="primary-button" type="button" data-plan-save>Save</button></div>`;
    const T = window.WeeklightTravel;
    for (const name of ['home', 'campus']) {
      const input = inner.querySelector(`[name=${name}]`);
      if (!T || !input) continue;
      T.picker(input);
      T.setPlace(input, s[name] || null);
    }
  }

  dialog.addEventListener('change', (e) => {
    const works = e.target.closest('[data-works]');
    if (works) works.closest('.plan-hours-row').querySelectorAll('input[type=time]').forEach((i) => (i.disabled = !works.checked));
  });

  dialog.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('[data-plan-close]')) return dialog.close();
    if (t.closest('[data-plan-settings]')) {
      screen = 'settings';
      return draw();
    }
    if (t.closest('[data-plan-back]')) {
      screen = 'start';
      return draw();
    }
    if (t.closest('[data-plan-save]')) return saveSettings();
    if (t.closest('[data-plan-make]'))
      return make(inner.querySelector('[name=week]').value, inner.querySelector('[name=feedback]').value.trim());
    if (t.closest('[data-plan-redo]')) {
      const feedback = inner.querySelector('.plan-change [name=feedback]').value.trim();
      return make(info.plan.weekStart, feedback);
    }
    if (t.closest('[data-plan-approve]')) return approve();
    if (t.closest('[data-fit-approve]')) return approveFit();
    if (t.closest('[data-fit-dismiss]')) return decideFit('dismissed').then(() => dialog.close());
    if (t.closest('[data-plan-dismiss]')) return decide('dismissed').then(() => dialog.close());
  });

  // Home and campus only count once picked from the suggestions (they need map coordinates).
  function placeFields() {
    const T = window.WeeklightTravel,
      out = {};
    if (!T) return out;
    for (const name of ['home', 'campus']) {
      const input = inner.querySelector(`[name=${name}]`);
      if (!input) continue;
      const p = T.getPlace(input);
      out[name] = p && T.hasCoords(p) ? p : null;
    }
    return out;
  }

  async function saveSettings() {
    const hours = {};
    inner.querySelectorAll('.plan-hours-row').forEach((row) => {
      const works = row.querySelector('[data-works]').checked;
      const start = row.querySelector('[data-start]').value;
      const end = row.querySelector('[data-end]').value;
      hours[row.dataset.day] = works && start && end && end > start ? { start, end } : null;
    });
    try {
      const body = await api('/api/me/week-plan/settings', {
        method: 'PUT',
        body: JSON.stringify({
          hours,
          preferences: inner.querySelector('[name=preferences]').value.trim(),
          auto: inner.querySelector('[name=auto]').checked,
          ...placeFields(),
        }),
      });
      info.settings = body.settings;
      cacheHours();
      toast('Planning settings saved');
      screen = 'start';
      draw();
    } catch (error) {
      toast(error.message);
    }
  }

  async function make(weekStart, feedback) {
    busy = true;
    draw();
    try {
      await linkPlanningCenter();
      const body = await api('/api/me/week-plan', { method: 'POST', body: JSON.stringify({ weekStart, feedback }) });
      info.plan = body.plan;
      screen = body.plan.status === 'ready' ? 'review' : 'start';
      if (screen === 'review') localStorage.setItem(SEEN_KEY, body.plan.id);
    } catch (error) {
      toast(error.message);
      screen = 'start';
    } finally {
      busy = false;
      renderBanner();
      if (dialog.open) draw();
    }
  }

  async function decide(decision) {
    try {
      const body = await api('/api/me/week-plan/decision', { method: 'POST', body: JSON.stringify({ id: info.plan.id, decision }) });
      info.plan = body.plan;
    } catch (error) {
      toast(error.message);
    }
    renderBanner();
  }

  // Approving puts the kept blocks on the calendar. An earlier approved plan for the same week is replaced.
  async function approve() {
    const plan = info.plan;
    const keep = new Set([...inner.querySelectorAll('[data-plan-keep]:checked')].map((box) => Number(box.dataset.planKeep)));
    const planner = readJson(PLANNER_KEY, {});
    planner.blocks = (Array.isArray(planner.blocks) ? planner.blocks : []).filter((b) => b?.planWeek !== plan.weekStart);
    plan.blocks.forEach((b, i) => {
      if (!keep.has(i)) return;
      planner.blocks.push({
        id: uid(),
        title: b.title,
        day: weekday(b.date),
        date: b.date,
        start: b.start,
        end: b.end,
        category: b.label,
        notes: '',
        repeat: 'none',
        planWeek: plan.weekStart,
        planId: plan.id,
        tasks: b.tasks.map((t) => ({ id: uid(), text: t.text, sourceId: t.sourceId || '', done: false })),
      });
    });
    writeJson(PLANNER_KEY, planner);
    linkTasks(planner.blocks.filter((b) => b.planId === plan.id));
    await decide('approved');
    dialog.close();
    sessionStorage.setItem('weeklight-plan-approved', String(keep.size));
    window.location.reload();
  }

  // A due-date task shows the time Claude gave it (on the Tasks page).
  function linkTasks(blocks) {
    const state = readJson(TASK_KEY, { tasks: [], completedByWeek: {} });
    let changed = false;
    for (const block of blocks)
      for (const t of block.tasks || []) {
        const id = String(t.sourceId || '').startsWith('task:') ? t.sourceId.slice(5) : null;
        const task = id && (state.tasks || []).find((x) => String(x.id) === id && x.frequency === 'once');
        if (!task || task.done) continue;
        task.blockId = String(block.id);
        task.scheduleStatus = 'scheduled';
        changed = true;
      }
    if (changed) writeJson(TASK_KEY, state);
  }

  // ---- A task added midweek: Claude suggests where it goes ----
  async function findTimeFor(task) {
    if (!STAFF.token() || info.allowed === false || !info.available) return;
    screen = 'finding';
    draw();
    if (!dialog.open) dialog.showModal();
    try {
      const planner = readJson(PLANNER_KEY, {});
      const body = await api('/api/me/week-plan/fit', {
        method: 'POST',
        body: JSON.stringify({ task: { id: task.id, title: task.title, due: task.due, duration: task.duration }, blocks: planner.blocks || [] }),
      });
      info.suggestion = body.suggestion;
      if (body.suggestion.status === 'ready' && hasChanges(body.suggestion)) screen = 'fit';
      else {
        if (dialog.open && screen === 'finding') dialog.close();
        toast(body.suggestion.summary || body.suggestion.error || 'Claude couldn’t find a spot for that task.');
        return renderBanner();
      }
    } catch (error) {
      if (dialog.open && screen === 'finding') dialog.close();
      toast(error.message);
      return;
    }
    renderBanner();
    if (dialog.open && screen === 'fit') draw();
  }

  async function decideFit(decision) {
    try {
      const body = await api('/api/me/week-plan/suggestion', { method: 'POST', body: JSON.stringify({ id: info.suggestion.id, decision }) });
      info.suggestion = body.suggestion;
    } catch (error) {
      toast(error.message);
    }
    renderBanner();
  }

  async function approveFit() {
    const tip = info.suggestion;
    const planner = readJson(PLANNER_KEY, {});
    planner.blocks = Array.isArray(planner.blocks) ? planner.blocks : [];
    const byId = (id) => planner.blocks.find((b) => String(b.id) === String(id));
    // Only Claude-planned blocks that aren't locked can move, checked again here.
    for (const m of tip.moves) {
      const block = byId(m.blockId);
      if (!block || !block.planWeek || block.locked || block.isMeeting) continue;
      Object.assign(block, { date: m.date, day: weekday(m.date), start: m.start, end: m.end });
    }
    const added = [];
    for (const a of tip.addToBlocks) {
      const block = byId(a.blockId);
      if (!block) continue;
      block.tasks = Array.isArray(block.tasks) ? block.tasks : [];
      block.tasks.push({ id: uid(), text: a.text, sourceId: a.sourceId || '', done: false });
      added.push(block);
    }
    for (const b of tip.newBlocks) {
      const block = {
        id: uid(),
        title: b.title,
        day: weekday(b.date),
        date: b.date,
        start: b.start,
        end: b.end,
        category: b.label,
        notes: '',
        repeat: 'none',
        planWeek: mondayOf(parse(b.date)),
        planId: tip.id,
        tasks: b.tasks.map((t) => ({ id: uid(), text: t.text, sourceId: t.sourceId || '', done: false })),
      };
      planner.blocks.push(block);
      added.push(block);
    }
    writeJson(PLANNER_KEY, planner);
    linkTasks(added);
    await decideFit('approved');
    dialog.close();
    sessionStorage.setItem('weeklight-fit-approved', tip.taskTitle);
    window.location.reload();
  }

  // Right after a due-date task is added on the Tasks page.
  const taskForm = document.getElementById('overall-task-form');
  let beforeIds = null;
  taskForm?.addEventListener(
    'submit',
    () => {
      beforeIds = new Set((readJson(TASK_KEY, { tasks: [] }).tasks || []).map((t) => String(t.id)));
    },
    true,
  );
  taskForm?.addEventListener('submit', () =>
    setTimeout(() => {
      if (!beforeIds) return;
      const fresh = (readJson(TASK_KEY, { tasks: [] }).tasks || []).find(
        (t) => !beforeIds.has(String(t.id)) && t.frequency === 'once' && !t.done && t.due,
      );
      beforeIds = null;
      if (fresh) findTimeFor(fresh);
    }, 0),
  );

  // So the Sunday plan can see this person's Planning Center services and the items they follow.
  async function linkPlanningCenter() {
    const pcoToken = localStorage.getItem(PCO_TOKEN_KEY) || '';
    const pcoFilter = readJson(PCO_FILTER_KEY, null);
    if (!pcoToken && !pcoFilter) return;
    try {
      const body = await api('/api/me/week-plan/settings', { method: 'PUT', body: JSON.stringify({ pcoToken, pcoFilter }) });
      info.settings = body.settings;
    } catch {}
  }

  // Keep a copy of the work hours on this device, so the calendar can tell work time from personal time.
  function cacheHours() {
    if (info.settings?.hours) writeJson('weeklight-work-hours-v1', info.settings.hours);
    if (info.settings) {
      const before = localStorage.getItem('weeklight-places-v1');
      writeJson('weeklight-places-v1', { home: info.settings.home || null, campus: info.settings.campus || null });
      if (before !== localStorage.getItem('weeklight-places-v1')) window.WeeklightTravel?.update();
    }
  }

  async function refresh() {
    if (!STAFF.token()) {
      info = { available: false, settings: null, plan: null, suggestion: null, working: false };
      return renderBanner();
    }
    try {
      info = await api('/api/me/week-plan');
      if (!info.settings?.connected) await linkPlanningCenter();
    } catch {}
    cacheHours();
    renderBanner();
  }

  button.addEventListener('click', () => open());
  window.addEventListener('weeklight-staff-changed', () => refresh().then(() => dialog.open && draw()));
  refresh().then(linkPlanningCenter);
  setInterval(refresh, POLL_MS);
  try {
    const added = sessionStorage.getItem('weeklight-plan-approved');
    if (added !== null) {
      sessionStorage.removeItem('weeklight-plan-approved');
      setTimeout(() => toast(`Added ${added} planned block${added === '1' ? '' : 's'} to your calendar`), 400);
    }
    const fitted = sessionStorage.getItem('weeklight-fit-approved');
    if (fitted !== null) {
      sessionStorage.removeItem('weeklight-fit-approved');
      setTimeout(() => toast(`“${fitted}” is on your calendar`), 400);
    }
  } catch {}

  // ---- Tasks inside a block: shown in the block's edit window ----
  const blockDialog = document.getElementById('block-dialog');
  const grid = document.getElementById('calendar-grid');
  let openBlockId = null;
  grid?.addEventListener(
    'click',
    (e) => {
      const target = e.target.closest('[data-edit-block]');
      openBlockId = target ? target.dataset.editBlock : null;
    },
    true,
  );
  document.getElementById('add-button')?.addEventListener('click', () => (openBlockId = null), true);
  grid?.addEventListener('dblclick', () => (openBlockId = null), true);

  const section = document.createElement('section');
  section.className = 'block-tasks';
  function drawBlockTasks() {
    const planner = readJson(PLANNER_KEY, {});
    const block = (planner.blocks || []).find((b) => String(b.id) === String(openBlockId));
    if (!blockDialog?.open || !block) return section.remove();
    const tasks = Array.isArray(block.tasks) ? block.tasks : [];
    const done = tasks.filter((t) => t.done).length;
    section.innerHTML = `<div class="block-tasks-head"><b>Tasks in this block</b>${tasks.length ? `<small>${done} of ${tasks.length} done</small>` : ''}</div>
      ${tasks.map((t) => `<label class="block-task${t.done ? ' done' : ''}"><input type="checkbox" data-block-task="${esc(t.id)}" ${t.done ? 'checked' : ''}><span>${esc(t.text)}</span><button type="button" class="block-task-remove" data-block-task-remove="${esc(t.id)}" aria-label="Remove task">×</button></label>`).join('')}
      <div class="block-task-add"><input type="text" maxlength="200" placeholder="Add a task to this block" data-block-task-new><button type="button" class="secondary-button" data-block-task-add>Add</button></div>`;
    const actions = blockDialog.querySelector('.modal-actions');
    if (section.parentNode !== actions?.parentNode) actions?.before(section);
  }
  if (blockDialog) new MutationObserver(() => setTimeout(drawBlockTasks, 0)).observe(blockDialog, { attributes: true, attributeFilter: ['open'] });

  function updateBlock(change) {
    const planner = readJson(PLANNER_KEY, {});
    const block = (planner.blocks || []).find((b) => String(b.id) === String(openBlockId));
    if (!block) return;
    block.tasks = Array.isArray(block.tasks) ? block.tasks : [];
    change(block);
    writeJson(PLANNER_KEY, planner);
    window.WeeklightPlanner?.refresh?.();
    drawBlockTasks();
  }

  // Checking a task off also checks off the task, reminder or Planning Center item it came from.
  function markSource(sourceId, done, blockDate) {
    const [kind, ...rest] = String(sourceId || '').split(':');
    if (kind === 'task') {
      const state = readJson(TASK_KEY, { tasks: [], completedByWeek: {} });
      const task = (state.tasks || []).find((t) => String(t.id) === rest.join(':'));
      if (!task) return;
      if (task.frequency === 'once') task.done = done;
      else {
        state.completedByWeek ||= {};
        const week = mondayOf(parse(blockDate || dateKey(new Date())));
        const set = new Set(state.completedByWeek[week] || []);
        done ? set.add(task.id) : set.delete(task.id);
        state.completedByWeek[week] = [...set];
      }
      writeJson(TASK_KEY, state);
      window.dispatchEvent(new Event('weeklight-taskstate-updated'));
    } else if (kind === 'pco' && rest.length >= 2) {
      const ticks = readJson(TICKS_KEY, {});
      const key = `${rest[0]}:${rest.slice(1).join(':')}`;
      if (done) ticks[key] = Date.now();
      else delete ticks[key];
      writeJson(TICKS_KEY, ticks);
    }
  }

  section.addEventListener('change', (e) => {
    const box = e.target.closest('[data-block-task]');
    if (!box) return;
    updateBlock((block) => {
      const task = block.tasks.find((t) => String(t.id) === box.dataset.blockTask);
      if (!task) return;
      task.done = box.checked;
      markSource(task.sourceId, box.checked, block.date);
    });
  });
  section.addEventListener('click', (e) => {
    const remove = e.target.closest('[data-block-task-remove]');
    if (remove) {
      e.preventDefault();
      return updateBlock((block) => (block.tasks = block.tasks.filter((t) => String(t.id) !== remove.dataset.blockTaskRemove)));
    }
    if (e.target.closest('[data-block-task-add]')) addTask();
  });
  section.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('[data-block-task-new]')) {
      e.preventDefault();
      addTask();
    }
  });
  function addTask() {
    const input = section.querySelector('[data-block-task-new]');
    const text = input?.value.trim();
    if (!text) return;
    updateBlock((block) => block.tasks.push({ id: uid(), text, sourceId: '', done: false }));
    section.querySelector('[data-block-task-new]')?.focus();
  }
})();
