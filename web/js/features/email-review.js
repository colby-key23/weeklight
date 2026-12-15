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
    '<div class="page-heading"><div><p class="eyebrow">NOTHING IS ADDED WITHOUT YOUR OK</p><h1>Request inbox</h1><p class="subheading">Choose Yes to add it or No to move it to Trash for seven days. Weeklight never sends or RSVPs.</p></div><div class="page-heading-actions"><button class="secondary-button" id="request-trash-button" type="button">Trash <span id="request-trash-count">0</span></button><button class="primary-button" id="request-add-button">＋ Add request</button></div></div><div class="request-connection-note"><span class="request-note-icon">↗</span><div><strong>Email import is not connected yet.</strong><span> Add a request here and paste its email link so you can return to the message.</span></div></div><div class="alternate-panel request-list" id="request-list"></div><div class="alternate-panel request-list hidden" id="request-trash-list"></div>';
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
              request.kind === 'event'
                ? `${request.date} · ${request.start}–${request.end}`
                : `Due ${request.date}`,
              request.notes,
            ]
              .filter(Boolean)
              .join(' · ');
            return `<article class="request-card"><div class="request-card-main"><span class="request-type">${request.kind === 'event' ? 'CALENDAR EVENT' : 'TASK / REMINDER'}</span><h2>${esc(request.title)}</h2><p>${esc(detail)}</p>${request.emailUrl ? `<a class="request-email-link" href="${esc(request.emailUrl)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>` : '<span class="request-no-email">No source email linked</span>'}</div><div class="request-actions"><button class="secondary-button" data-deny="${esc(request.id)}">No</button><button class="primary-button" data-approve="${esc(request.id)}">Yes, add it</button></div></article>`;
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
            return `<article class="request-card"><div class="request-card-main"><span class="request-type">MOVED TO TRASH · ${esc(decided)}</span><h2>${esc(title)}</h2><p>${esc(item.reason || (item.source === 'gmail' ? 'Gmail request' : item.source === 'slack' ? 'Slack request' : 'Manual request'))}</p>${url ? `<a class="request-email-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open original email ↗</a>` : ''}</div><div class="request-actions"><button class="primary-button" data-restore="${esc(item.id)}">Restore</button></div></article>`;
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
        const queueNow = readRequests();
        const item = queueNow.find((request) => String(request.id) === button.dataset.approve);
        if (!item) return;
        const state = readPlanner();
        state.blocks ||= [];
        state.goals ||= [];
        state.yearlyGoals ||= [];
        state.reminders ||= [];
        if (item.kind === 'event') {
          const localDate = new Date(`${item.date}T12:00:00`);
          const day = ((localDate.getDay() + 6) % 7) + 1;
          state.blocks.push({
            id: uid(),
            title: item.title,
            day,
            date: item.date,
            category: item.category || 'blue',
            start: item.start,
            end: item.end,
            notes: item.notes || '',
          });
        } else {
          state.reminders.push({
            id: uid(),
            title: item.title,
            due: item.date,
            lead: 0,
            notes: item.notes || '',
          });
        }
        writePlanner(state);
        writeRequests(queueNow.filter((request) => String(request.id) !== button.dataset.approve));
        localStorage.setItem(
          NOTICE_KEY,
          item.kind === 'event' ? 'Added to your schedule' : 'Added as a send-by reminder',
        );
        window.location.reload();
      }),
    );
    trashTarget.querySelectorAll('[data-restore]').forEach((button) =>
      button.addEventListener('click', () => {
        const current = cleanupTrash();
        const item = current.find((row) => String(row.id) === button.dataset.restore);
        if (!item) return;
        let request = item.request;
        if ((item.source === 'gmail' || item.source === 'slack') && item.message) {
          const suggestion = item.message;
          const parsed = suggestion.request || {};
          request = {
            id: uid(),
            title: parsed.title || suggestion.subject || item.title,
            kind: parsed.kind || 'task',
            date: parsed.date || new Date().toLocaleDateString('en-CA'),
            start: parsed.start || '',
            end: parsed.end || '',
            category: /worship|service|rehearsal|church/i.test(
              (parsed.title || '') + ' ' + (parsed.notes || ''),
            )
              ? 'sage'
              : 'blue',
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
      const block = byId.get(String(element.dataset.editBlock));
      if (!block) return;
      const start = Number(block.start.slice(0, 2)) * 60 + Number(block.start.slice(3, 5));
      const end = Number(block.end.slice(0, 2)) * 60 + Number(block.end.slice(3, 5));
      const height = Math.max(0, ((end - start) / 60) * 52 - 6);
      const top = Math.max(3, ((start - 480) / 60) * 52 + 3);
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
