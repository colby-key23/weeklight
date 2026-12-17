const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function page(title, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Weeklight</title>
<style>
:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101111;color:#e9ece9;font:16px/1.5 -apple-system,BlinkMacSystemFont,"DM Sans","Segoe UI",sans-serif}
.card{max-width:440px;margin:24px;padding:32px;border:1px solid #2a2e2d;border-radius:18px;background:#171919;text-align:center}
.eyebrow{font-size:11px;letter-spacing:.14em;color:#8f9a94;margin:0 0 6px}h1{font-size:22px;margin:0 0 12px}p{color:#b7beb9}
.code{font:700 34px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.18em;padding:18px;margin:18px 0;border-radius:12px;background:#1d2020;border:1px solid #33403a;color:#cfe3d6;user-select:all}
button{font:inherit;border:0;border-radius:10px;padding:10px 16px;background:#9fb8a6;color:#101111;font-weight:600;cursor:pointer}small{color:#7d8680}
</style></head><body><main class="card">${inner}</main></body></html>`;
}

export function codePage({ service, code, kinds }) {
  const where = kinds.includes('slack')
    ? 'Paste it into <b>Request inbox → Slack connection</b>.'
    : kinds.includes('planner')
      ? 'Paste it into <b>Request inbox → Google connection</b>. The same code also turns on planner sync for this device.'
      : 'Paste it into <b>Planning Center Services</b> on the Weeklight calendar page.';
  return page(
    `${service} connected`,
    `<p class="eyebrow">WEEKLIGHT</p><h1>${esc(service)} is connected</h1><p>Enter this one-time code in Weeklight to pair your device. ${where}</p>
<div class="code" id="code">${esc(code)}</div><button type="button" onclick="navigator.clipboard.writeText('${esc(code)}').then(()=>this.textContent='Copied')">Copy code</button>
<p><small>The code works for 15 minutes. You can close this page after pairing.</small></p>`,
  );
}

export function staffCodePage({ code }) {
  return page(
    'Signed in',
    `<p class="eyebrow">WEEKLIGHT</p><h1>You’re signed in</h1><p>Enter this one-time code in Weeklight to finish signing in on this device.</p>
<div class="code" id="code">${esc(code)}</div><button type="button" onclick="navigator.clipboard.writeText('${esc(code)}').then(()=>this.textContent='Copied')">Copy code</button>
<p><small>The code works for 15 minutes. You can close this page after signing in.</small></p>`,
  );
}

export function errorPage(message) {
  return page('Connection problem', `<p class="eyebrow">WEEKLIGHT</p><h1>That didn’t connect</h1><p>${esc(message)}</p><p><small>Close this page and try again from Weeklight.</small></p>`);
}

export function homePage(status) {
  return page(
    'Connection service',
    `<p class="eyebrow">WEEKLIGHT</p><h1>Connection service is running</h1><p>Planning Center: ${status.pco ? 'connected' : 'not connected'}<br>Gmail: ${status.google ? 'connected' : 'not connected'}<br>Slack: ${status.slack ? 'connected' : 'not connected'}<br>Planner sync revision: ${status.revision}</p>`,
  );
}
