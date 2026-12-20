(() => {
  const REQUEST_KEY = 'weeklight-email-review-v1';
  const TRASH_KEY = 'weeklight-email-trash-v1';
  const IMPORTED_KEY = 'weeklight-email-imported-v1';
  const IGNORED_KEY = 'weeklight-email-ignored-v1';
  const PLANNER_KEY = 'weeklight-planner-v1';
  const NOTICE_KEY = 'weeklight-request-review-notice';
  const esc = (value) =>
    String(value || '').replace(
      /[&<>"']/g,
      (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
    );
  const uid = () =>
    crypto.randomUUID ? crypto.randomUUID() : `request-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const readRequests = () => {
    try {
      const x = JSON.parse(localStorage.getItem(REQUEST_KEY) || '[]');
      return Array.isArray(x) ? x : [];
    } catch {
      return [];
    }
  };
  const writeRequests = (items) => {
    try {
      localStorage.setItem(REQUEST_KEY, JSON.stringify(items));
    } catch {}
  };
  const readList = (key) => {
    try {
      const x = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(x) ? x : [];
    } catch {
      return [];
    }
  };
  const writeList = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  };
  const readTrash = () => readList(TRASH_KEY);
  const writeTrash = (items) => {
    try {
      localStorage.setItem(TRASH_KEY, JSON.stringify(items));
    } catch {}
  };
  const TRASH_TTL = 7 * 24 * 60 * 60 * 1000;
  const cleanupTrash = () => {
    const now = Date.now();
    const current = readTrash();
    const keep = current.filter((item) => now - Number(item.decidedAt || 0) < TRASH_TTL);
    if (keep.length !== current.length) writeTrash(keep);
    return keep;
  };
  const readPlanner = () => {
    try {
      return JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
    } catch {
      return {};
    }
  };
  const writePlanner = (value) => {
    try {
      localStorage.setItem(PLANNER_KEY, JSON.stringify(value));
    } catch {}
  };
  const dialog = document.createElement('dialog');
  dialog.id = 'email-request-dialog';
  dialog.className = 'modal';
  dialog.innerHTML =
    '<form id="email-request-form"><div class="modal-top"><div><p class="eyebrow">REVIEW A SUGGESTION</p><h2>Add a request</h2></div></div><label>What needs to be planned?<input name="title" required maxlength="120" placeholder="e.g. Prepare Sunday service slides"></label><label>Request type<select name="kind"><option value="event">Calendar event</option><option value="task">Task / send-by reminder</option></select></label><label>Date<input name="date" type="date" required></label><div class="form-row request-times"><label>Start<input name="start" type="time" value="09:00"></label><label>End<input name="end" type="time" value="10:00"></label></div><label class="request-color">Schedule color<select name="category"><option value="sage">Worship planning</option><option value="blue">Meetings &amp; admin</option><option value="plum">Focus work</option><option value="amber">Personal / buffer</option><option value="teal">Music &amp; creative</option><option value="sky">Media &amp; tech</option><option value="rose">Communication &amp; follow-up</option><option value="coral">Planning &amp; preparation</option></select></label><label>Details <span class="optional">optional</span><textarea name="notes" rows="3" maxlength="500" placeholder="What did the message ask for?"></textarea></label><label>Link to the original email <span class="optional">optional</span><input name="emailUrl" type="url" placeholder="Paste the Gmail message link"></label><div class="modal-actions"><button class="secondary-button" type="button" data-request-cancel>Cancel</button><button class="primary-button" type="submit">Add to review</button></div></form>';
  document.body.append(dialog);

  const nav = document.getElementById('sidebar');
  const divider = nav?.querySelector('.side-divider');
  const navButton = document.createElement('button');
  navButton.className = 'nav-item';
  navButton.dataset.view = 'requests';
  navButton.innerHTML =
    '<span class="nav-icon">▤</span> Request inbox <span class="nav-count" id="request-count">0</span>';
  if (divider) divider.before(navButton);

  const main = document.querySelector('.main');
  const view = document.createElement('section');
  view.className = 'content alternate-view hidden';
  view.id = 'requests-view';
  view.innerHTML =
    '<div class="page-heading"><div><p class="eyebrow">NOTHING IS ADDED WITHOUT YOUR OK</p><h1>Request inbox</h1><p class="subheading">Choose Yes to add it to your to-do list (you’ll pick how long it takes) or No to move it to Trash for seven days. Weeklight never sends or RSVPs.</p></div><div class="page-heading-actions"><button class="secondary-button" id="request-trash-button" type="button">Trash <span id="request-trash-count">0</span></button><button class="primary-button" id="request-add-button">＋ Add request</button></div></div><div class="request-connection-note"><span class="request-note-icon">↗</span><div><strong>Email import is not connected yet.</strong><span> Add a request here and paste its email link so you can return to the message.</span></div></div><div class="alternate-panel request-list" id="request-list"></div><div class="alternate-panel request-list hidden" id="request-trash-list"></div>';
  main?.append(view);
  let showingTrash = false;
  const trashButton = view.querySelector('#request-trash-button');
  trashButton?.addEventListener('click', () => {
    showingTrash = !showingTrash;
    render();
  });

  const showView = () => {
    showingTrash = false;
    document.querySelectorAll('.content').forEach((el) => el.classList.add('hidden'));
    view.classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('selected', el === navButton));
    const crumb = document.getElementById('crumb-view');
    if (crumb) crumb.textContent = 'Request inbox';
    nav?.classList.remove('open');
    render();
  };
  navButton.addEventListener('click', showView);
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    if (button === navButton || button.dataset.requestNavBound) return;
    button.dataset.requestNavBound = '1';
    button.addEventListener('click', () => navButton.classList.remove('selected'));
  });

  const kindField = dialog.querySelector('[name="kind"]');
  const timesRow = dialog.querySelector('.request-times');
  const colorRow = dialog.querySelector('.request-color');
  const syncKind = () => {
    const isEvent = kindField.value === 'event';
    timesRow.classList.toggle('hidden', !isEvent);
    colorRow.classList.toggle('hidden', !isEvent);
    dialog.querySelector('form').elements.start.required = isEvent;
    dialog.querySelector('form').elements.end.required = isEvent;
  };
  kindField.addEventListener('change', syncKind);
  dialog.querySelector('[data-request-cancel]').addEventListener('click', () => dialog.close('cancel'));
  dialog.addEventListener('close', () => {
    window.__weeklightPendingEmailSuggestion = '';
  });
  document.getElementById('request-add-button').addEventListener('click', () => {
    dialog.querySelector('form').reset();
    dialog.querySelector('form').elements.date.value = new Date().toISOString().slice(0, 10);
    syncKind();
    dialog.showModal();
  });

  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const request = {
      id: uid(),
      title: form.elements.title.value.trim(),
      kind: form.elements.kind.value,
      date: form.elements.date.value,
      start: form.elements.start.value,
      end: form.elements.end.value,
      category: form.elements.category.value,
      notes: form.elements.notes.value.trim(),
      emailUrl: form.elements.emailUrl.value.trim(),
      createdAt: new Date().toISOString(),
    };
    if (request.kind === 'event' && request.end <= request.start) {
      window.WeeklightPlanner?.toast('End time needs to be later than start time');
      return;
    }
    const queue = readRequests();
    queue.unshift(request);
    writeRequests(queue);
    dialog.close();
    render();
    window.WeeklightPlanner?.toast('Added to request inbox');
  });

  // ---- Shared "Yes" flow for Gmail, Slack and manual requests ----
  // Asks how long the work takes, then adds it to the to-do list and (optionally) the calendar.
  const TASK_KEY = 'weeklight-weekly-tasks-v1';
  const pad2 = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const addDaysKey = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return keyOf(d);
  };
  const toMin = (t) => {
    const [h, m] = String(t || '0:0')
      .split(':')
      .map(Number);
    return h * 60 + m;
  };
  const toClock = (m) => `${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
  const niceTime = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    return `${h % 12 || 12}:${pad2(m)} ${h >= 12 ? 'PM' : 'AM'}`;
  };
  const niceDate = (key) =>
    new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const guessCategory = (text) =>
    labelFor(/worship|service|rehearsal|church|liturg|song|band|choir/i.test(text) ? 'sage' : 'rose');
  const labelFor = (guess) => (window.WeeklightLabels?.pick || ((v) => v))(guess);
  const readTaskState = () => {
    try {
      const v = JSON.parse(localStorage.getItem(TASK_KEY) || 'null') || {};
      v.tasks ||= [];
      v.completedByWeek ||= {};
      return v;
    } catch {
      return { tasks: [], completedByWeek: {} };
    }
  };
  const approveDialog = document.createElement('dialog');
  approveDialog.id = 'request-approve-dialog';
  approveDialog.className = 'modal approve-dialog';
  approveDialog.innerHTML = `<form method="dialog" id="request-approve-form"><div class="modal-top"><div><p class="eyebrow">ADD TO YOUR TO-DO LIST</p><h2>How long will this take?</h2></div></div>
    <label>Task<input name="title" required maxlength="120"></label>
    <div class="approve-durations" role="radiogroup" aria-label="How long it takes">${[
      [15, '15 min'],
      [30, '30 min'],
      [45, '45 min'],
      [60, '1 hr'],
      [90, '1.5 hr'],
      [120, '2 hr'],
      [180, '3 hr'],
    ]
      .map(
        ([v, l]) =>
          `<label class="approve-chip"><input type="radio" name="duration" value="${v}"${v === 30 ? ' checked' : ''}><span>${l}</span></label>`,
      )
      .join('')}</div>
    <label>Due date<input name="due" type="date" required></label>
    <fieldset class="approve-where"><legend>Where should it go?</legend>
      <label class="approve-option approve-invite hidden"><input type="radio" name="where" value="invite"><span><b>On my calendar at the invite time</b><small data-invite-time></small></span></label>
      <label class="approve-option"><input type="radio" name="where" value="auto" checked><span><b>To-do list, and find a time for me</b><small>Weeklight puts it in an open spot before the due date.</small></span></label>
      <label class="approve-option"><input type="radio" name="where" value="pick"><span><b>To-do list, and I’ll pick the time</b><small>Choose a day and start time below.</small></span></label>
      <div class="form-row approve-pick hidden"><label>Day<input name="pickDate" type="date"></label><label>Start<input name="pickStart" type="time" step="900" value="09:00"></label></div>
      <label class="approve-option"><input type="radio" name="where" value="list"><span><b>Just my to-do list</b><small>No calendar block. You can schedule it later.</small></span></label>
    </fieldset>
    <div class="modal-actions"><button class="secondary-button" type="button" data-approve-cancel>Cancel</button><button class="primary-button" type="submit">Add it</button></div></form>`;
  document.body.append(approveDialog);
  const approveForm = approveDialog.querySelector('form');
  const syncWhere = () => {
    const where = approveForm.elements.where.value;
    approveDialog.querySelector('.approve-pick').classList.toggle('hidden', where !== 'pick');
    approveForm.elements.pickDate.required = where === 'pick';
  };
  approveForm.addEventListener('change', syncWhere);
  approveDialog.querySelector('[data-approve-cancel]').addEventListener('click', () => approveDialog.close('cancel'));
  let pendingApproval = null;

  /** Opens the Yes dialog. onAdded runs after the item is saved, before the page refreshes. */
  function approveRequest(input, onAdded) {
    const request = input || {};
    pendingApproval = { request, onAdded };
    approveForm.reset();
    approveForm.elements.title.value = String(request.title || 'Request').slice(0, 120);
    approveForm.elements.due.value = request.date || addDaysKey(3);
    approveForm.elements.pickDate.value =
      request.date && request.date >= keyOf(new Date()) ? request.date : keyOf(new Date());
    const isInvite =
      request.kind === 'event' && request.date && request.start && request.end && request.end > request.start;
    const invite = approveDialog.querySelector('.approve-invite');
    invite.classList.toggle('hidden', !isInvite);
    if (isInvite) {
      invite.querySelector('[data-invite-time]').textContent =
        `${niceDate(request.date)} · ${niceTime(request.start)}–${niceTime(request.end)}`;
      approveForm.elements.where.value = 'invite';
      const minutes = toMin(request.end) - toMin(request.start);
      const chip = [...approveForm.elements.duration].find((r) => Number(r.value) >= minutes);
      if (chip) chip.checked = true;
    }
    syncWhere();
    approveDialog.showModal();
    approveForm.elements.title.select();
  }
  approveForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!pendingApproval) return approveDialog.close();
    const { request, onAdded } = pendingApproval;
    const f = approveForm.elements;
    const title = f.title.value.trim() || 'Request';
    const duration = Number(f.duration.value) || 30;
    const due = f.due.value;
    const where = f.where.value;
    const notes = String(request.notes || '').slice(0, 900);
    const planner = readPlanner();
    planner.blocks ||= [];
    planner.goals ||= [];
    planner.yearlyGoals ||= [];
    planner.reminders ||= [];
    let notice = '';
    if (where === 'invite') {
      const day = ((new Date(`${request.date}T12:00:00`).getDay() + 6) % 7) + 1;
      planner.blocks.push({
        id: uid(),
        title,
        date: request.date,
        day,
        start: request.start,
        end: request.end,
        category: /meeting|call|zoom|interview|1:1/i.test(title) ? labelFor('blue') : guessCategory(`${title} ${notes}`),
        notes,
      });
      writePlanner(planner);
      notice = `Added to your calendar · ${niceDate(request.date)} ${niceTime(request.start)}`;
    } else {
      const tasks = readTaskState();
      const task = {
        id: uid(),
        title,
        due,
        duration,
        frequency: 'once',
        done: false,
        scheduleStatus: where === 'list' ? 'list-only' : 'pending',
        notes,
        source: request.source || 'request',
      };
      if (where === 'pick') {
        const start = toMin(f.pickStart.value || '09:00');
        const end = Math.min(24 * 60 - 1, start + duration);
        const day = ((new Date(`${f.pickDate.value}T12:00:00`).getDay() + 6) % 7) + 1;
        const block = {
          id: uid(),
          title,
          date: f.pickDate.value,
          day,
          start: toClock(start),
          end: toClock(end),
          category: guessCategory(`${title} ${notes}`),
          notes: `Weeklight task schedule:${task.id}`,
        };
        planner.blocks.push(block);
        task.blockId = String(block.id);
        task.scheduleStatus = 'scheduled';
        writePlanner(planner);
        notice = `Added to your to-do list and calendar · ${niceDate(block.date)} ${niceTime(block.start)}`;
      }
      tasks.tasks.push(task);
      localStorage.setItem(TASK_KEY, JSON.stringify(tasks));
      if (where === 'auto') {
        try {
          window.WeeklightTaskScheduler?.assignPending();
        } catch {}
        const saved = readTaskState().tasks.find((t) => String(t.id) === String(task.id));
        const block = saved?.blockId && readPlanner().blocks?.find((b) => String(b.id) === String(saved.blockId));
        notice = block
          ? `Added to your to-do list · scheduled ${niceDate(block.date)} ${niceTime(block.start)}`
          : 'Added to your to-do list · no open time before the due date, so pick one in Tasks';
      } else if (where === 'list') notice = 'Added to your to-do list';
    }
    try {
      onAdded?.();
    } catch {}
    pendingApproval = null;
    approveDialog.close();
    localStorage.setItem(NOTICE_KEY, notice);
    window.location.reload();
  });
  window.WeeklightRequests = Object.freeze({
    approve: approveRequest,
    // Show the requests box without switching pages (used inside Messages).
    showInline: () => {
      showingTrash = false;
      view.classList.remove('hidden');
      render();
    },
  });

  function render() {
    const queue = readRequests();
    const trash = cleanupTrash();
    const count = document.getElementById('request-count');
    if (count) {
      count.textContent = String(queue.length);
      count.hidden = queue.length === 0;
    }
    const trashCount = document.getElementById('request-trash-count');
    if (trashCount) trashCount.textContent = String(trash.length);
    const target = document.getElementById('request-list');
    const trashTarget = document.getElementById('request-trash-list');
    if (!target || !trashTarget) return;
    target.classList.toggle('hidden', showingTrash);
    trashTarget.classList.toggle('hidden', !showingTrash);
    if (trashButton) trashButton.textContent = showingTrash ? '← Back to inbox' : `Trash (${trash.length})`;
    target.innerHTML = queue.length
      ? queue
          .map((request) => {
            const detail = [
              request.kind === 'event' ? `${request.date} · ${request.start}–${request.end}` : `Due ${request.date}`,
              request.notes,
            ]
              .filter(Boolean)
              .join(' · ');
            return `<article class="request-card"><div class="request-card-main"><span class="request-type">${request.kind === 'event' ? 'CALENDAR EVENT' : 'TASK / REMINDER'}</span><h2>${esc(request.title)}</h2><p>${esc(detail)}</p>${request.emailUrl ? `<a class="request-email-link" href="${esc(request.emailUrl)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>` : ''}</div><div class="request-actions"><button class="secondary-button" data-deny="${esc(request.id)}">No</button><button class="primary-button" data-approve="${esc(request.id)}">Yes, add to my list</button></div></article>`;
          })
          .join('')
      : '<div class="empty-state"><div><b>No requests to review</b>New requests appear here until you choose Yes or No.</div></div>';
    trashTarget.innerHTML = trash.length
      ? '<div class="trash-explainer">Items in Trash are automatically deleted seven days after you choose No.</div>' +
        trash
          .map((item) => {
            const request = item.request || item.message?.request || {};
            const title = item.title || request.title || item.message?.subject || 'Email request';
            const url = item.emailUrl || item.message?.url || request.emailUrl || '';
            const decided = new Date(Number(item.decidedAt || Date.now())).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            });
            return `<article class="request-card"><div class="request-card-main"><span class="request-type">MOVED TO TRASH · ${esc(decided)}</span><h2>${esc(title)}</h2><p>${esc(item.reason || (item.source === 'gmail' ? 'Gmail request' : item.source === 'slack' ? 'Slack request' : item.source === 'messages' ? 'Staff message' : 'Manual request'))}</p>${url ? `<a class="request-email-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>` : ''}</div><div class="request-actions"><button class="primary-button" data-restore="${esc(item.id)}">Restore</button></div></article>`;
          })
          .join('')
      : '<div class="empty-state"><div><b>Trash is empty</b>Requests you decline stay here for seven days.</div></div>';

    target.querySelectorAll('[data-deny]').forEach((button) =>
      button.addEventListener('click', () => {
        const current = readRequests();
        const request = current.find((item) => String(item.id) === button.dataset.deny);
        if (!request) return;
        const trashItem = {
          id: `manual-${request.id}`,
          source: 'manual',
          title: request.title,
          kind: request.kind,
          emailUrl: request.emailUrl || '',
          request,
          reason: 'Declined request',
          decidedAt: Date.now(),
        };
        writeTrash([trashItem, ...cleanupTrash()]);
        writeRequests(current.filter((item) => String(item.id) !== button.dataset.deny));
        render();
        window.dispatchEvent(new Event('weeklight-email-trash-changed'));
        window.WeeklightPlanner?.toast('Moved to Trash for 7 days');
      }),
    );
    target.querySelectorAll('[data-approve]').forEach((button) =>
      button.addEventListener('click', () => {
        const item = readRequests().find((request) => String(request.id) === button.dataset.approve);
        if (!item) return;
        approveRequest(
          {
            title: item.title,
            kind: item.kind,
            date: item.date,
            start: item.start,
            end: item.end,
            notes: [item.notes, item.emailUrl ? `Source: ${item.emailUrl}` : ''].filter(Boolean).join('\n'),
            source: 'manual',
          },
          () => writeRequests(readRequests().filter((request) => String(request.id) !== String(item.id))),
        );
      }),
    );
    trashTarget.querySelectorAll('[data-restore]').forEach((button) =>
      button.addEventListener('click', () => {
        const current = cleanupTrash();
        const item = current.find((row) => String(row.id) === button.dataset.restore);
        if (!item) return;
        let request = item.request;
        if ((item.source === 'gmail' || item.source === 'slack' || item.source === 'messages') && item.message) {
          const suggestion = item.message;
          const parsed = suggestion.request || {};
          request = {
            id: uid(),
            title: parsed.title || suggestion.subject || item.title,
            kind: parsed.kind || 'task',
            date: parsed.date || new Date().toLocaleDateString('en-CA'),
            start: parsed.start || '',
            end: parsed.end || '',
            category: labelFor(
              /worship|service|rehearsal|church/i.test((parsed.title || '') + ' ' + (parsed.notes || ''))
                ? 'sage'
                : 'blue',
            ),
            notes: parsed.notes || suggestion.body || suggestion.snippet || '',
            emailUrl: suggestion.url || item.emailUrl || '',
            createdAt: new Date().toISOString(),
          };
          writeList(IMPORTED_KEY, [...new Set([...readList(IMPORTED_KEY), String(suggestion.id)])]);
        }
        if (request) writeRequests([request, ...readRequests()]);
        writeTrash(current.filter((row) => String(row.id) !== button.dataset.restore));
        showingTrash = false;
        render();
        window.dispatchEvent(new Event('weeklight-email-trash-changed'));
        window.WeeklightPlanner?.toast('Request restored to your inbox');
      }),
    );
  }
  window.addEventListener('weeklight-email-trash-changed', render);
  setInterval(() => {
    const before = readTrash().length;
    const remaining = cleanupTrash().length;
    if (remaining !== before) render();
  }, 60 * 1000);
  const grid = document.getElementById('calendar-grid');
  const spaceBlocks = () => {
    const planner = window.WeeklightPlanner?.getState?.();
    if (!planner || !grid) return;
    const byId = new Map((planner.blocks || []).map((block) => [String(block.id), block]));
    grid.querySelectorAll('.schedule-block').forEach((element) => {
      // The block being dragged follows the mouse; don't snap it back to its saved time.
      if (element.classList.contains('is-dragging')) return;
      const block = byId.get(String(element.dataset.editBlock));
      if (!block) return;
      const start = Number(block.start.slice(0, 2)) * 60 + Number(block.start.slice(3, 5));
      const end = Number(block.end.slice(0, 2)) * 60 + Number(block.end.slice(3, 5));
      const hourPx = window.WeeklightGrid?.hourPx || 52;
      const height = Math.max(10, ((end - start) / 60) * hourPx - 4);
      const top = Math.max(1, (start / 60) * hourPx + 2);
      element.style.top = `${top}px`;
      element.style.height = `${height}px`;
      element.style.minHeight = '0';
      element.classList.toggle('compact', height < 40);
      element.classList.toggle('micro', height < 18);
      element.title = `${block.title} · ${block.start}–${block.end}`;
    });
  };
  if (grid) {
    new MutationObserver(spaceBlocks).observe(grid, { childList: true, subtree: true });
    spaceBlocks();
  }
  const notice = localStorage.getItem(NOTICE_KEY);
  if (notice) {
    localStorage.removeItem(NOTICE_KEY);
    setTimeout(() => window.WeeklightPlanner?.toast(notice), 50);
  }
  render();
})();
