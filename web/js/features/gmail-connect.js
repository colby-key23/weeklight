(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  if (!SERVICE) return;
  const TOKEN_KEY = 'weeklight-google-device-token-v1';
  const IGNORED_KEY = 'weeklight-email-ignored-v1';
  const IMPORTED_KEY = 'weeklight-email-imported-v1';
  const LAST_SCAN_KEY = 'weeklight-gmail-last-scan-v1';
  const REQUEST_KEY = 'weeklight-email-review-v1';
  const TRASH_KEY = 'weeklight-email-trash-v1';
  const esc = (value) =>
    String(value || '').replace(
      /[&<>"']/g,
      (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
    );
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
  const readToken = () => {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  };
  const panel = document.createElement('section');
  panel.className = 'panel gmail-connection-panel';
  panel.innerHTML =
    '<div class="panel-head"><div><p class="eyebrow">READ ONLY · GMAIL</p><h2>Google connection</h2></div><span class="pco-status" id="gmail-status">Not connected</span></div><p class="pco-intro">Weeklight keeps direct requests addressed to you and calendar invitations sent to you. It scans the last four weeks automatically when opened and every 30 minutes while it stays open. General announcements and mailing-list messages are filtered out.</p><div class="pco-actions"><a class="secondary-button pco-connect" id="gmail-connect" href="' +
    SERVICE +
    '/google/oauth/start" target="_self">Connect Gmail</a><button class="secondary-button hidden" id="gmail-scan" type="button">Scan inbox</button><button class="text-button hidden" id="gmail-disconnect" type="button">Disconnect Gmail</button></div><form id="gmail-pair-form" class="pco-pair-form hidden"><label for="gmail-pair-code">One-time code from Google</label><div class="pco-pair-row"><input id="gmail-pair-code" maxlength="8" autocomplete="one-time-code" placeholder="Enter code"><button class="small-add" type="submit">Pair this device</button></div></form><p class="pco-message" id="gmail-message" role="status"></p><div id="gmail-candidate-list" class="gmail-candidate-list"><div class="pco-empty">Connect Gmail to find recent planning emails.</div></div>';
  const view = document.getElementById('requests-view');
  const heading = view?.querySelector('.page-heading');
  if (!view || !heading) return;
  view.querySelector('.request-connection-note')?.remove();
  heading.after(panel);
  const status = panel.querySelector('#gmail-status');
  const connect = panel.querySelector('#gmail-connect');
  const pairForm = panel.querySelector('#gmail-pair-form');
  const scan = panel.querySelector('#gmail-scan');
  const disconnect = panel.querySelector('#gmail-disconnect');
  const message = panel.querySelector('#gmail-message');
  const candidates = panel.querySelector('#gmail-candidate-list');
  const setMessage = (value) => {
    message.textContent = value || '';
  };
  const api = async (path, options = {}, authenticated = true) => {
    const headers = new Headers(options.headers || {});
    if (authenticated && readToken()) headers.set('Authorization', 'Bearer ' + readToken());
    if (options.body) headers.set('Content-Type', 'application/json');
    const result = await fetch(SERVICE + path, { ...options, headers, cache: 'no-store' });
    const body = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(body.error || 'Connection request failed (' + result.status + ').');
    return body;
  };
  const setConnected = (connected, account = '') => {
    status.textContent = connected ? account || 'Connected' : 'Not connected';
    status.classList.toggle('is-connected', connected);
    connect.classList.toggle('hidden', connected);
    pairForm.classList.toggle('hidden', connected);
    scan.classList.toggle('hidden', !connected);
    disconnect.classList.toggle('hidden', !connected);
    if (connected) {
      pairForm.classList.add('hidden');
      connect.classList.add('hidden');
    }
  };
  const importedSet = () => new Set(readList(IMPORTED_KEY));
  const ignoredSet = () => new Set(readList(IGNORED_KEY));
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const approveSuggestion = (item) => {
    const request = item.request || {};
    const title = String(request.title || item.subject || 'Email request').trim();
    const date = request.date || todayKey();
    const notes = [
      request.notes || item.body || item.snippet,
      request.location ? `Location: ${request.location}` : '',
      !request.date
        ? 'No date was detected in the email; this was added to today’s reminders so you can move it.'
        : '',
      request.allDay ? 'This is an all-day calendar item.' : '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 900);
    const state = (() => {
      try {
        return JSON.parse(localStorage.getItem('weeklight-planner-v1') || '{}');
      } catch {
        return {};
      }
    })();
    state.blocks ||= [];
    state.goals ||= [];
    state.yearlyGoals ||= [];
    state.reminders ||= [];
    if (
      request.kind === 'event' &&
      request.date &&
      request.start &&
      request.end &&
      request.end > request.start
    ) {
      const localDate = new Date(`${date}T12:00:00`);
      const day = ((localDate.getDay() + 6) % 7) + 1;
      const category = /worship|service|rehearsal|church/i.test(title + ' ' + notes) ? 'sage' : 'blue';
      state.blocks.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `gmail-${Date.now()}`,
        title,
        date,
        day,
        start: request.start,
        end: request.end,
        category,
        notes,
      });
    } else {
      state.reminders.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `gmail-${Date.now()}`,
        title,
        due: date,
        lead: 0,
        notes,
      });
    }
    localStorage.setItem('weeklight-planner-v1', JSON.stringify(state));
    writeList(IMPORTED_KEY, [...importedSet(), String(item.id)]);
    localStorage.setItem(
      'weeklight-request-review-notice',
      request.kind === 'event' && request.date && request.start
        ? 'Added email event to your schedule'
        : 'Added email request to your reminders',
    );
    window.location.reload();
  };
  const renderCandidates = (items) => {
    const done = new Set([...importedSet(), ...ignoredSet()]);
    const fresh = items.filter((item) => !done.has(String(item.id)));
    if (!fresh.length) {
      candidates.innerHTML =
        '<div class="pco-empty">No new matching emails. Scan again later to check for updates.</div>';
      return;
    }
    candidates.innerHTML = fresh
      .map((item) => {
        const request = item.request || {};
        const schedule =
          request.kind === 'event' && request.date && request.start
            ? `${request.date} · ${request.start}${request.end ? `–${request.end}` : ''}`
            : request.date
              ? `Reminder · ${request.date}`
              : 'No date found · Yes adds it to today’s reminders';
        const notes = (request.notes || item.body || item.snippet || '').slice(0, 420);
        return (
          '<article class="gmail-candidate"><div class="request-card-main"><span class="request-type">' +
          (request.kind === 'event' ? 'CALENDAR EVENT' : 'TASK / REMINDER') +
          '</span><h3>' +
          esc(request.title || item.subject) +
          '</h3><p>' +
          esc(item.from) +
          ' · ' +
          esc(schedule) +
          '</p>' +
          (notes ? '<p>' + esc(notes) + '</p>' : '') +
          '<a class="request-email-link" href="' +
          esc(item.url) +
          '" target="_blank" rel="noopener noreferrer">Open original email ↗</a></div><div class="request-actions"><button class="secondary-button" type="button" data-ignore="' +
          esc(item.id) +
          '">No</button><button class="primary-button" type="button" data-approve="' +
          esc(item.id) +
          '">Yes, add it</button></div></article>'
        );
      })
      .join('');
    candidates.querySelectorAll('[data-ignore]').forEach((button) =>
      button.addEventListener('click', () => {
        const item = fresh.find((candidate) => String(candidate.id) === button.dataset.ignore);
        if (!item) return;
        writeList(IGNORED_KEY, [...ignoredSet(), String(item.id)]);
        const trash = readList(TRASH_KEY).filter(
          (row) => Date.now() - Number(row.decidedAt || 0) < 7 * 24 * 60 * 60 * 1000,
        );
        trash.unshift({
          id: `gmail-${item.id}`,
          source: 'gmail',
          title: item.request?.title || item.subject,
          kind: item.request?.kind || 'task',
          emailUrl: item.url || '',
          message: item,
          reason: 'Declined email request',
          decidedAt: Date.now(),
        });
        writeList(TRASH_KEY, trash);
        renderCandidates(items);
        window.dispatchEvent(new Event('weeklight-email-trash-changed'));
        window.WeeklightPlanner?.toast('Moved to Trash for 7 days');
      }),
    );
    candidates.querySelectorAll('[data-approve]').forEach((button) =>
      button.addEventListener('click', () => {
        const item = fresh.find((candidate) => String(candidate.id) === button.dataset.approve);
        if (item) approveSuggestion(item);
      }),
    );
  };
  let lastSuggestions = [];
  window.addEventListener('weeklight-email-trash-changed', () => renderCandidates(lastSuggestions));
  let scanInProgress = false;
  const syncInbox = async () => {
    if (!readToken() || scanInProgress) return;
    scanInProgress = true;
    scan.disabled = true;
    setMessage('Looking for direct requests in the last four weeks…');
    try {
      const result = await api('/api/email/suggestions');
      lastSuggestions = result.suggestions || [];
      localStorage.setItem(LAST_SCAN_KEY, String(Date.now()));
      setConnected(true, result.accountEmail || 'Connected');
      renderCandidates(lastSuggestions);
      const scanned = Number(result.scannedCount || lastSuggestions.length);
      const filtered = Number(result.filteredCount || 0);
      setMessage(
        scanned
          ? `Checked ${scanned} emails · filtered ${filtered} general or bulk messages · ${lastSuggestions.length} direct request${lastSuggestions.length === 1 ? '' : 's'} need your decision.`
          : 'No recent matching emails found.',
      );
    } catch (error) {
      if (/isn’t paired|isn't paired|no longer connected|not paired/i.test(error.message)) {
        localStorage.removeItem(TOKEN_KEY);
        setConnected(false);
        setMessage('Pair this device with your Google account.');
      } else setMessage(error.message);
    } finally {
      scan.disabled = false;
      scanInProgress = false;
    }
  };
  const autoScanIfDue = () => {
    if (!readToken()) return;
    let last = 0;
    try {
      last = Number(localStorage.getItem(LAST_SCAN_KEY) || 0);
    } catch {}
    if (Date.now() - last >= 30 * 60 * 1000) syncInbox();
  };
  const token = readToken();
  setConnected(Boolean(token));
  if (token) syncInbox();
  setInterval(
    () => {
      if (!document.hidden) autoScanIfDue();
    },
    5 * 60 * 1000,
  );
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) autoScanIfDue();
  });
  document
    .querySelector('.nav-item[data-view="requests"]')
    ?.addEventListener('click', () => setTimeout(autoScanIfDue, 0));
  pairForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = panel.querySelector('#gmail-pair-code').value.trim().toUpperCase();
    if (!code) return;
    setMessage('Pairing this device…');
    try {
      const result = await api('/api/email/pair', { method: 'POST', body: JSON.stringify({ code }) });
      localStorage.setItem(TOKEN_KEY, result.token);
      pairForm.reset();
      setConnected(true);
      try {
        const paired = await api(
          '/api/planner/pair',
          { method: 'POST', body: JSON.stringify({ code }) },
          false,
        );
        localStorage.setItem('weeklight-planner-device-token-v1', paired.token);
        window.dispatchEvent(new Event('weeklight-planner-paired'));
        setMessage('Gmail and planner sync are connected on this device.');
      } catch (error) {
        setMessage('Gmail is connected, but planner sync could not pair: ' + error.message);
      }
      await syncInbox();
    } catch (error) {
      setMessage(error.message);
    }
  });
  scan.addEventListener('click', syncInbox);
  disconnect.addEventListener('click', async () => {
    if (!confirm('Disconnect Gmail from all Weeklight devices?')) return;
    try {
      await api('/api/email/disconnect', { method: 'DELETE' });
    } catch {}
    localStorage.removeItem(TOKEN_KEY);
    setConnected(false);
    candidates.innerHTML = '<div class="pco-empty">Gmail is disconnected.</div>';
    setMessage('Gmail disconnected from Weeklight.');
  });
  const form = document.querySelector('#email-request-dialog form');
})();
