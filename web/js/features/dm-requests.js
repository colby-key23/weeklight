// Requests from staff messages: direct messages that ask you to do something
// show up in the Request inbox for a Yes or No, the way email requests used to.
(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  const STAFF = window.WeeklightStaff;
  if (!SERVICE || !STAFF) return;
  const IGNORED_KEY = 'weeklight-email-ignored-v1';
  const IMPORTED_KEY = 'weeklight-email-imported-v1';
  const TRASH_KEY = 'weeklight-email-trash-v1';
  const CHECK_MS = 2 * 60 * 1000;
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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

  const view = document.getElementById('requests-view');
  const heading = view?.querySelector('.page-heading');
  if (!view || !heading) return;
  view.querySelector('.request-connection-note')?.remove();
  const panel = document.createElement('section');
  panel.className = 'panel gmail-connection-panel dm-requests-panel';
  panel.innerHTML =
    '<div class="panel-head"><div><p class="eyebrow">FROM STAFF MESSAGES</p><h2>Requests sent to you</h2></div><span class="pco-status" id="dm-req-status">Not signed in</span></div>' +
    '<p class="pco-intro">When someone sends you a message in Weeklight that asks you to do something, it shows up here. Choose Yes to add it to your to-do list or No to move it to Trash.</p>' +
    '<div class="dm-req-signin"></div><p class="pco-message" id="dm-req-message" role="status"></p><div id="dm-req-list" class="gmail-candidate-list"></div>';
  heading.after(panel);
  const status = panel.querySelector('#dm-req-status');
  const message = panel.querySelector('#dm-req-message');
  const list = panel.querySelector('#dm-req-list');
  const signinSlot = panel.querySelector('.dm-req-signin');
  let items = [];
  let busy = false;

  const done = () => new Set([...readList(IMPORTED_KEY), ...readList(IGNORED_KEY)]);

  function render() {
    const signedIn = Boolean(STAFF.token());
    status.textContent = signedIn ? STAFF.me()?.email || 'Signed in' : 'Not signed in';
    status.classList.toggle('is-connected', signedIn);
    if (!signedIn) {
      if (!signinSlot.childElementCount) signinSlot.append(STAFF.signInBlock());
      list.innerHTML = '<div class="pco-empty">Sign in to see requests from staff messages.</div>';
      return;
    }
    signinSlot.innerHTML = '';
    const skip = done();
    const fresh = items.filter((item) => !skip.has(String(item.id)));
    if (!fresh.length) {
      list.innerHTML = '<div class="pco-empty">No new requests from staff messages.</div>';
      return;
    }
    list.innerHTML = fresh
      .map((item) => {
        const r = item.request || {};
        const when = r.date ? 'Reminder · ' + r.date : 'No date found · Yes adds it to today’s reminders';
        return (
          '<article class="gmail-candidate"><div class="request-card-main"><span class="request-type">TASK / REMINDER</span><h3>' +
          esc(r.title || item.subject) +
          '</h3><p>' +
          esc(item.from) +
          ' · ' +
          esc(when) +
          '</p><p>' +
          esc((item.body || '').slice(0, 420)) +
          '</p><button class="request-email-link text-button" type="button" data-open="' +
          esc(item.fromId) +
          '">Open conversation ↗</button></div><div class="request-actions"><button class="secondary-button" type="button" data-ignore="' +
          esc(item.id) +
          '">No</button><button class="primary-button" type="button" data-approve="' +
          esc(item.id) +
          '">Yes, add to my list</button></div></article>'
        );
      })
      .join('');
  }

  list.addEventListener('click', (event) => {
    const open = event.target.closest('[data-open]');
    if (open) return window.WeeklightMessages?.open(open.dataset.open);
    const ignore = event.target.closest('[data-ignore]');
    const approve = event.target.closest('[data-approve]');
    const id = ignore?.dataset.ignore || approve?.dataset.approve;
    const item = items.find((x) => String(x.id) === id);
    if (!item) return;
    if (approve) {
      const r = item.request || {};
      window.WeeklightRequests?.approve(
        {
          title: String(r.title || item.subject || 'Request').trim(),
          kind: r.kind,
          date: r.date,
          start: r.start,
          end: r.end,
          notes: [item.from ? 'From ' + item.from + ' (Weeklight message)' : '', r.notes || item.body].filter(Boolean).join('\n'),
          source: 'messages',
        },
        () => {
          writeList(IMPORTED_KEY, [...new Set([...readList(IMPORTED_KEY), String(item.id)])]);
          render();
        },
      );
      return;
    }
    writeList(IGNORED_KEY, [...new Set([...readList(IGNORED_KEY), String(item.id)])]);
    const trash = readList(TRASH_KEY).filter((row) => Date.now() - Number(row.decidedAt || 0) < 7 * 86400000);
    trash.unshift({
      id: String(item.id),
      source: 'messages',
      title: item.request?.title || item.subject,
      kind: 'task',
      message: item,
      reason: 'Declined request from ' + item.from,
      decidedAt: Date.now(),
    });
    writeList(TRASH_KEY, trash);
    render();
    window.dispatchEvent(new Event('weeklight-email-trash-changed'));
    window.WeeklightPlanner?.toast('Moved to Trash for 7 days');
  });

  async function check() {
    const token = STAFF.token();
    if (!token || busy) return render();
    busy = true;
    try {
      const response = await fetch(SERVICE + '/api/me/requests', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      if (response.status === 401) STAFF.expired();
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Weeklight couldn’t check for requests.');
      items = body.suggestions || [];
      message.textContent = '';
    } catch (error) {
      message.textContent = error.message;
    } finally {
      busy = false;
      render();
    }
  }

  window.addEventListener('weeklight-staff-changed', check);
  window.addEventListener('weeklight-requests-check', check);
  window.addEventListener('weeklight-email-trash-changed', render);
  document.querySelector('.nav-item[data-view="requests"]')?.addEventListener('click', () => setTimeout(check, 0));
  setInterval(() => {
    if (!document.hidden) check();
  }, CHECK_MS);
  check();
})();
