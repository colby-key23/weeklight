// Staff sign-in and direct messages between staff members.
// Sign-in opens Google in the browser; the page shows a one-time code to paste here.
(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  if (!SERVICE) return;
  const TOKEN_KEY = 'weeklight-staff-session-v1';
  const ME_KEY = 'weeklight-staff-me-v1';
  const POLL_MS = 8000;
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const read = (key) => {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  };
  const write = (key, value) => {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {}
  };
  const readMe = () => {
    try {
      return JSON.parse(read(ME_KEY) || 'null');
    } catch {
      return null;
    }
  };

  let me = readMe();
  let staff = [];
  let conversations = [];
  let openWith = null; // staff id
  let thread = { messages: [], theirLastRead: 0 };
  let timer = null;
  let filter = '';

  // Navigation item and view
  const sidebar = document.getElementById('sidebar');
  const divider = sidebar?.querySelector('.side-divider');
  const navButton = document.createElement('button');
  navButton.className = 'nav-item';
  navButton.dataset.view = 'messages';
  navButton.innerHTML = '<span class="nav-icon">✉</span> Messages <span class="nav-count hidden" id="message-count">0</span>';
  if (divider) divider.before(navButton);
  const badge = navButton.querySelector('#message-count');

  const view = document.createElement('section');
  view.className = 'content alternate-view hidden';
  view.id = 'messages-view';
  document.querySelector('.main')?.append(view);

  const showView = () => {
    document.querySelectorAll('.content').forEach((el) => el.classList.add('hidden'));
    view.classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach((el) => el.classList.toggle('selected', el === navButton));
    const crumb = document.getElementById('crumb-view');
    if (crumb) crumb.textContent = 'Messages';
    sidebar?.classList.remove('open');
    render();
    refresh();
  };
  navButton.addEventListener('click', showView);
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    if (button !== navButton) button.addEventListener('click', () => navButton.classList.remove('selected'));
  });
  const visible = () => !view.classList.contains('hidden');

  const api = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    const token = read(TOKEN_KEY);
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (options.body) headers.set('Content-Type', 'application/json');
    const result = await fetch(SERVICE + path, { ...options, headers, cache: 'no-store' });
    const body = await result.json().catch(() => ({}));
    if (result.status === 401 && token) signOutLocally();
    if (!result.ok) throw new Error(body.error || 'Weeklight couldn’t reach the server (' + result.status + ').');
    return body;
  };

  const person = (id) => staff.find((s) => s.id === id) || { id, name: 'Former staff member', email: '' };
  const initials = (name) =>
    String(name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  const avatar = (p) => '<span class="msg-avatar" aria-hidden="true">' + esc(initials(p.name)) + '</span>';
  const timeLabel = (iso) => {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };

  function setBadge(count) {
    badge.textContent = String(count);
    badge.classList.toggle('hidden', !count);
    if (window.webkit?.messageHandlers?.weeklightBadge) window.webkit.messageHandlers.weeklightBadge.postMessage(count);
  }

  function signOutLocally() {
    write(TOKEN_KEY, '');
    write(ME_KEY, '');
    me = null;
    staff = [];
    conversations = [];
    openWith = null;
    setBadge(0);
    render();
  }

  // Signed out: sign-in panel
  function renderSignIn(message = '') {
    view.innerHTML =
      '<div class="page-heading"><div><p class="eyebrow">STAFF</p><h1>Messages</h1><p class="subheading">Sign in with your Google account to message other staff members.</p></div></div>' +
      '<section class="panel msg-signin"><ol class="msg-steps"><li><a class="primary-button" href="' +
      esc(SERVICE) +
      '/staff/signin" target="_self">Sign in with Google</a><span>Your browser opens. Choose your account.</span></li><li><span>Copy the code it shows you and paste it here.</span><form id="msg-code-form" class="pco-pair-row"><input id="msg-code" maxlength="8" autocomplete="one-time-code" placeholder="Enter code" aria-label="One-time code"><button class="small-add" type="submit">Sign in</button></form></li></ol><p class="pco-message" role="status">' +
      esc(message) +
      '</p><p class="msg-fine">Weeklight only gets your name and email address from Google. If it says you’re not on the staff list, ask Colby to add you.</p></section>';
    view.querySelector('#msg-code-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const code = view.querySelector('#msg-code').value.trim();
      if (!code) return;
      try {
        const result = await api('/api/staff/session', { method: 'POST', body: JSON.stringify({ code }) });
        write(TOKEN_KEY, result.token);
        write(ME_KEY, JSON.stringify(result.user));
        me = result.user;
        await refresh();
        render();
      } catch (error) {
        renderSignIn(error.message);
      }
    });
  }

  // Signed in: people list and conversation
  function render() {
    if (!me) return renderSignIn();
    const unreadBy = new Map(conversations.map((c) => [c.userId, c]));
    const others = staff.filter((s) => s.id !== me.id && s.active !== false);
    const q = filter.toLowerCase();
    const ordered = [
      ...conversations.map((c) => person(c.userId)).filter((p) => p.active !== false),
      ...others.filter((p) => !unreadBy.has(p.id)),
    ].filter((p) => !q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q));
    const peopleHtml = ordered.length
      ? ordered
          .map((p) => {
            const c = unreadBy.get(p.id);
            const preview = c ? (c.last.from === me.id ? 'You: ' : '') + c.last.text : 'Start a conversation';
            return (
              '<button class="msg-person' + (p.id === openWith ? ' selected' : '') + '" data-person="' + esc(p.id) + '" type="button">' + avatar(p) +
              '<span class="msg-person-text"><b>' + esc(p.name) + '</b><span>' + esc(preview.slice(0, 80)) + '</span></span>' +
              (c?.unread ? '<span class="nav-count">' + c.unread + '</span>' : '') + '</button>'
            );
          })
          .join('')
      : '<div class="pco-empty">' + (q ? 'No one matches that name.' : 'No other staff have signed in yet. Once they do, they’ll show up here.') + '</div>';

    const other = openWith ? person(openWith) : null;
    let threadHtml;
    if (!other) {
      threadHtml = '<div class="msg-empty">Choose someone on the left to send a message.</div>';
    } else {
      const lastMine = [...thread.messages].reverse().find((m) => m.from === me.id);
      // Message rows like a team chat: everything on the left, a name and time over
      // each group, so it never looks like a phone's text messages.
      const items = thread.messages
        .map((m, i) => {
          const prev = thread.messages[i - 1];
          const sameGroup = prev && prev.from === m.from && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60 * 1000;
          const author = m.from === me.id ? me : person(m.from);
          const seen = lastMine && m.id === lastMine.id && thread.theirLastRead >= m.id ? '<span class="msg-seen">Seen</span>' : '';
          const body = '<p>' + esc(m.text).replace(/\n/g, '<br>') + '</p>';
          if (sameGroup) return '<div class="msg-row msg-cont' + (m.from === me.id ? ' msg-own' : '') + '" title="' + esc(timeLabel(m.at)) + '"><span class="msg-gutter"></span><div class="msg-body">' + body + seen + '</div></div>';
          return (
            '<div class="msg-row' + (m.from === me.id ? ' msg-own' : '') + '">' + avatar(author) +
            '<div class="msg-body"><div class="msg-meta"><b>' + esc(m.from === me.id ? 'You' : author.name) + '</b><time>' + esc(timeLabel(m.at)) + '</time></div>' + body + seen + '</div></div>'
          );
        })
        .join('');
      threadHtml =
        '<div class="msg-thread-head">' + avatar(other) + '<div><b>' + esc(other.name) + '</b><span>' + esc(other.email) + '</span></div></div>' +
        '<div class="msg-scroll" id="msg-scroll">' + (items || '<div class="msg-empty">Say hello to ' + esc(other.name.split(' ')[0]) + '.</div>') + '</div>' +
        '<form class="msg-compose" id="msg-compose"><textarea id="msg-text" rows="2" maxlength="4000" placeholder="Message ' + esc(other.name) + '"></textarea><button class="primary-button" type="submit">Send</button></form>' +
        '<p class="pco-message" id="msg-status" role="status"></p>';
    }

    const draft = view.querySelector('#msg-text')?.value || '';
    const hadFocus = document.activeElement?.id === 'msg-text';
    view.innerHTML =
      '<div class="page-heading"><div><p class="eyebrow">STAFF</p><h1>Messages</h1><p class="subheading">Signed in as ' + esc(me.name) + ' (' + esc(me.email) + ').</p></div><div class="page-heading-actions">' +
      (me.admin ? '<button class="secondary-button" id="msg-admin" type="button">Staff list</button>' : '') +
      '<button class="text-button" id="msg-signout" type="button">Sign out</button></div></div>' +
      '<section class="panel msg-layout"><aside class="msg-people"><input class="msg-search" id="msg-search" placeholder="Find a person" value="' + esc(filter) + '">' + peopleHtml + '</aside><div class="msg-thread">' + threadHtml + '</div></section>';

    const text = view.querySelector('#msg-text');
    if (text) {
      text.value = draft;
      if (hadFocus) text.focus();
    }
    const scroll = view.querySelector('#msg-scroll');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  }

  view.addEventListener('click', async (event) => {
    const personButton = event.target.closest('[data-person]');
    if (personButton) {
      if (openWith !== personButton.dataset.person) {
        const field = view.querySelector('#msg-text');
        if (field) field.value = '';
      }
      openWith = personButton.dataset.person;
      thread = { messages: [], theirLastRead: 0 };
      render();
      await loadThread();
      view.querySelector('#msg-text')?.focus();
    }
    if (event.target.id === 'msg-signout') {
      try {
        await api('/api/staff/session', { method: 'DELETE' });
      } catch {}
      signOutLocally();
    }
    if (event.target.id === 'msg-admin') openAdmin();
  });
  view.addEventListener('input', (event) => {
    if (event.target.id !== 'msg-search') return;
    filter = event.target.value;
    const pos = event.target.selectionStart;
    render();
    const box = view.querySelector('#msg-search');
    box.focus();
    box.setSelectionRange(pos, pos);
  });
  view.addEventListener('keydown', (event) => {
    if (event.target.id === 'msg-text' && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      view.querySelector('#msg-compose')?.requestSubmit();
    }
  });
  view.addEventListener('submit', async (event) => {
    if (event.target.id !== 'msg-compose') return;
    event.preventDefault();
    const field = view.querySelector('#msg-text');
    const text = field.value.trim();
    if (!text || !openWith) return;
    field.value = '';
    try {
      const { message } = await api('/api/messages/' + openWith, { method: 'POST', body: JSON.stringify({ text }) });
      thread.messages.push(message);
      await refresh();
    } catch (error) {
      field.value = text;
      const status = view.querySelector('#msg-status');
      if (status) status.textContent = error.message;
    }
  });

  async function loadThread() {
    if (!openWith) return;
    const id = openWith;
    const result = await api('/api/messages/' + id);
    if (openWith !== id) return;
    thread = { messages: result.messages, theirLastRead: result.theirLastRead };
    const lastTheirs = [...result.messages].reverse().find((m) => m.from === id);
    const convo = conversations.find((c) => c.userId === id);
    if (lastTheirs && convo?.unread) {
      await api('/api/messages/' + id + '/read', { method: 'POST', body: JSON.stringify({ upTo: lastTheirs.id }) });
      convo.unread = 0;
      setBadge(conversations.reduce((n, c) => n + c.unread, 0));
    }
    render();
  }

  async function refresh() {
    if (!me) return;
    try {
      const [people, inbox] = await Promise.all([api('/api/staff'), api('/api/messages')]);
      staff = people.staff;
      conversations = inbox.conversations;
      me = staff.find((s) => s.id === me.id) || me;
      setBadge(inbox.unread);
      if (visible()) {
        if (openWith) await loadThread();
        else render();
      }
    } catch {
      // Offline or the server is waking up; the next poll tries again.
    }
  }

  // Admin: approve Gmail addresses and turn accounts off
  async function openAdmin() {
    let dialog = document.getElementById('msg-admin-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'msg-admin-dialog';
      dialog.className = 'modal';
      document.body.append(dialog);
    }
    const draw = async (message = '') => {
      let invites = [];
      let domain = null;
      try {
        ({ invites, domain } = await api('/api/admin/invites'));
      } catch (error) {
        message = error.message;
      }
      dialog.innerHTML =
        '<form method="dialog"><div class="modal-top"><div><p class="eyebrow">ADMIN</p><h2>Staff list</h2></div></div>' +
        '<p class="subheading">' + (domain ? 'Anyone with an @' + esc(domain) + ' Google account can sign in. ' : '') + 'Add a staff member’s Gmail address so they can sign in.</p>' +
        '<div class="pco-pair-row"><input id="msg-invite" type="email" placeholder="name@gmail.com" aria-label="Gmail address"><button class="small-add" type="button" id="msg-invite-add">Add</button></div>' +
        '<p class="pco-message" role="status">' + esc(message) + '</p>' +
        '<h3 class="msg-admin-h">Approved addresses</h3><ul class="msg-admin-list">' +
        (invites.length ? invites.map((e) => '<li><span>' + esc(e) + '</span><button class="text-button" type="button" data-uninvite="' + esc(e) + '">Remove</button></li>').join('') : '<li><span class="msg-fine">None yet.</span></li>') +
        '</ul><h3 class="msg-admin-h">Signed-in staff</h3><ul class="msg-admin-list">' +
        staff
          .map(
            (p) =>
              '<li><span>' + esc(p.name) + ' <small>' + esc(p.email) + (p.admin ? ' · admin' : '') + (p.active === false ? ' · turned off' : '') + '</small></span>' +
              (p.id === me.id ? '' : '<button class="text-button" type="button" data-toggle="' + esc(p.id) + '" data-active="' + (p.active === false ? '1' : '0') + '">' + (p.active === false ? 'Turn back on' : 'Turn off') + '</button>') +
              '</li>',
          )
          .join('') +
        '</ul><div class="modal-actions"><button class="primary-button" value="close">Done</button></div></form>';
    };
    dialog.onclick = async (event) => {
      try {
        if (event.target.id === 'msg-invite-add') {
          const email = dialog.querySelector('#msg-invite').value;
          await api('/api/admin/invites', { method: 'POST', body: JSON.stringify({ email }) });
          await draw('Added. They can sign in now.');
        } else if (event.target.dataset.uninvite) {
          await api('/api/admin/invites', { method: 'DELETE', body: JSON.stringify({ email: event.target.dataset.uninvite }) });
          await draw();
        } else if (event.target.dataset.toggle) {
          const turnOn = event.target.dataset.active === '1';
          const who = person(event.target.dataset.toggle);
          if (!turnOn && !confirm('Turn off ' + who.name + '’s Weeklight account? They’ll be signed out and can’t sign in again until you turn it back on.')) return;
          await api('/api/admin/staff/' + who.id, { method: 'POST', body: JSON.stringify({ active: turnOn }) });
          await refresh();
          await draw();
        }
      } catch (error) {
        await draw(error.message);
      }
    };
    await draw();
    dialog.showModal();
  }

  const start = () => {
    clearInterval(timer);
    timer = setInterval(() => {
      if (document.visibilityState === 'visible' || !visible()) refresh();
    }, POLL_MS);
    refresh();
  };
  render();
  start();
})();
