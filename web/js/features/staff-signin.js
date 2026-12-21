// One sign-in for Weeklight. When the app opens, staff sign in once with their
// Google account; that keeps the calendar and tasks the same on every device.
// The browser handles Google, and the app checks back until it's finished.
(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  if (!SERVICE) return;
  const TOKEN_KEY = 'weeklight-staff-session-v1';
  const ME_KEY = 'weeklight-staff-me-v1';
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
  let me = null;
  try {
    me = JSON.parse(read(ME_KEY) || 'null');
  } catch {}

  const changed = () => window.dispatchEvent(new Event('weeklight-staff-changed'));
  const setSession = (token, user) => {
    write(TOKEN_KEY, token);
    write(ME_KEY, user ? JSON.stringify(user) : '');
    me = user || null;
    changed();
  };

  // A sign-in link is fetched ahead of time so the button can be a plain link,
  // which the Mac app opens in the default browser.
  let pending = null; // { poll, url, at }
  let polling = null;
  async function freshLink() {
    if (pending && Date.now() - pending.at < 10 * 60 * 1000) return pending;
    const response = await fetch(SERVICE + '/api/staff/start', { method: 'POST', cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Weeklight couldn’t reach the server.');
    pending = { ...body, at: Date.now() };
    return pending;
  }

  function waitForBrowser(poll, onStatus) {
    clearInterval(polling);
    const started = Date.now();
    onStatus('Finish signing in in your browser. Weeklight will continue on its own.');
    polling = setInterval(async () => {
      if (Date.now() - started > 15 * 60 * 1000) {
        clearInterval(polling);
        pending = null;
        return onStatus('That sign-in timed out. Click Sign in to try again.', true);
      }
      try {
        const response = await fetch(SERVICE + '/api/staff/poll?poll=' + encodeURIComponent(poll), { cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (response.status === 410) {
          clearInterval(polling);
          pending = null;
          return onStatus(body.error || 'That sign-in expired. Click Sign in to try again.', true);
        }
        if (body.done) {
          clearInterval(polling);
          pending = null;
          setSession(body.token, body.user);
          onStatus('');
        }
      } catch {
        // Offline for a moment; keep checking.
      }
    }, 2000);
  }

  // Builds a sign-in block: a Google button and a status line.
  function signInBlock(label = 'Sign in with Google') {
    const wrap = document.createElement('div');
    wrap.className = 'staff-signin-block';
    wrap.innerHTML =
      '<a class="primary-button staff-signin-button" target="_blank" rel="noopener" href="#">' + esc(label) + '</a><p class="pco-message staff-signin-status" role="status"></p>';
    const link = wrap.querySelector('a');
    const status = wrap.querySelector('.staff-signin-status');
    const setStatus = (text, retry) => {
      status.textContent = text;
      link.classList.toggle('hidden', Boolean(text) && !retry);
      if (retry) prime();
    };
    const prime = () =>
      freshLink()
        .then((p) => {
          link.href = p.url;
          link.dataset.poll = p.poll;
        })
        .catch((error) => (status.textContent = error.message));
    link.addEventListener('click', (event) => {
      if (!link.dataset.poll) {
        event.preventDefault();
        return;
      }
      waitForBrowser(link.dataset.poll, setStatus);
    });
    prime();
    return wrap;
  }

  async function signOut() {
    const token = read(TOKEN_KEY);
    if (token)
      await fetch(SERVICE + '/api/staff/session', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } }).catch(() => {});
    setSession('', null);
  }

  async function refreshMe() {
    const token = read(TOKEN_KEY);
    if (!token) return;
    try {
      const response = await fetch(SERVICE + '/api/me', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
      if (response.status === 401) return setSession('', null);
      const body = await response.json();
      if (body.user && JSON.stringify(body.user) !== JSON.stringify(me)) setSession(token, body.user);
    } catch {}
  }

  window.WeeklightStaff = Object.freeze({
    token: () => read(TOKEN_KEY),
    me: () => me,
    signInBlock,
    signOut,
    refreshMe,
    expired: () => setSession('', null),
  });

  // Welcome screen when the app opens and nobody is signed in yet.
  function showWelcome() {
    if (read(TOKEN_KEY)) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'modal staff-welcome';
    dialog.innerHTML =
      '<div class="staff-welcome-inner"><img src="assets/icon.png" alt="" class="staff-welcome-icon"><p class="eyebrow">WELCOME TO WEEKLIGHT</p><h2>Sign in to get started</h2><p class="subheading">Use your Saving Grace Google account. Signing in keeps your calendar and tasks the same on your Mac, iPhone and iPad, and lets Claude plan your week.</p><div class="staff-welcome-slot"></div><button class="text-button" type="button" data-later>Not now</button><p class="msg-fine">Weeklight only gets your name and email address from Google.</p></div>';
    dialog.querySelector('.staff-welcome-slot').append(signInBlock());
    dialog.querySelector('[data-later]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove());
    const onChange = () => {
      if (read(TOKEN_KEY) && dialog.open) dialog.close();
    };
    window.addEventListener('weeklight-staff-changed', onChange);
    document.body.append(dialog);
    dialog.showModal();
  }

  // Slack and Gmail were replaced by Weeklight Messages: disconnect each once and
  // forget the pairing on this device.
  const retire = (key, path, extraKeys) => {
    const token = read(key);
    if (!token) return;
    fetch(SERVICE + path, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } })
      .catch(() => {})
      .finally(() => [key, ...extraKeys].forEach((k) => write(k, '')));
  };
  retire('weeklight-slack-device-token-v1', '/api/slack/disconnect', ['weeklight-slack-last-scan-v1']);
  retire('weeklight-google-device-token-v1', '/api/email/disconnect', ['weeklight-gmail-last-scan-v1']);
  if (me?.gmail && read(TOKEN_KEY))
    fetch(SERVICE + '/api/me/email', { method: 'DELETE', headers: { Authorization: 'Bearer ' + read(TOKEN_KEY) } })
      .then(() => refreshMe())
      .catch(() => {});

  refreshMe();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showWelcome);
  else setTimeout(showWelcome, 0);
})();
