// iPhone layout (screens 700px wide or less): a tab bar along the bottom instead of the
// side menu, a shorter top bar, and the Calendar opens on one day (Week and Month stay one tap away).
// Inside the Weeklight iPhone/iPad app the page also gets the class "in-ios-app".
(() => {
  const phone = matchMedia('(max-width: 700px)');
  // On the iPhone, weeks run Sunday to Saturday (app.js asks this when it draws the week).
  window.weeklightSundayFirst = () => phone.matches;
  // The number of days the iPhone shows in Week view (pinch changes it; see calendar-flow.js).
  window.weeklightPhoneDays = () =>
    phone.matches ? Math.min(7, Math.max(1, Number(localStorage.getItem('weeklight-phone-week-days-v1')) || 2)) : 7;
  if (phone.matches && typeof render === 'function') render();
  const sidebar = document.getElementById('sidebar');
  if (/WeeklightiOS/.test(navigator.userAgent)) document.documentElement.classList.add('in-ios-app');
  if (!sidebar) return;

  // ---- Bottom tab bar: the same tabs as the sidebar, kept in step with it ----
  const bar = document.createElement('nav');
  bar.className = 'phone-tabs';
  bar.setAttribute('aria-label', 'Pages');
  document.body.append(bar);

  const tabs = () =>
    [...sidebar.querySelectorAll('.nav-item[data-view]')].filter((b) => !b.classList.contains('hidden'));
  function build() {
    bar.innerHTML = '';
    for (const item of tabs()) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'phone-tab' + (item.classList.contains('selected') ? ' selected' : '');
      tab.dataset.view = item.dataset.view;
      const icon = item.querySelector('.nav-icon');
      const badge = item.querySelector('.nav-count');
      const name = [...item.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
      tab.innerHTML = `<span class="phone-tab-icon">${icon ? icon.innerHTML : ''}</span><span class="phone-tab-name"></span>`;
      tab.querySelector('.phone-tab-name').textContent = name || item.textContent.trim();
      if (badge && !badge.hidden && Number(badge.textContent)) {
        const dot = document.createElement('span');
        dot.className = 'phone-tab-badge';
        dot.textContent = badge.textContent.trim();
        tab.append(dot);
      }
      tab.addEventListener('click', () => item.click());
      bar.append(tab);
    }
  }
  build();
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      build();
    });
  }).observe(sidebar, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], childList: true, characterData: true });


  // ---- Touch and hold a block: a bigger card shows all of it (calendar-interactions.js sends the hold) ----
  const peek = document.createElement('div');
  peek.className = 'block-peek';
  peek.hidden = true;
  peek.setAttribute('role', 'status');
  document.body.append(peek);
  const hidePeek = () => (peek.hidden = true);
  document.addEventListener('weeklight-block-hold', (e) => {
    const el = e.target.closest?.('.schedule-block');
    let block;
    try {
      block = (JSON.parse(localStorage.getItem('weeklight-planner-v1') || '{}').blocks || []).find((b) => String(b.id) === String(e.detail.id));
    } catch {}
    if (!el || !block) return;
    const time = el.querySelector('.block-time')?.firstChild?.textContent?.trim() || '';
    const tasks = Array.isArray(block.tasks) ? block.tasks : [];
    peek.innerHTML = '<div class="peek-title"></div><div class="peek-time"></div><div class="peek-notes"></div><ul class="peek-tasks"></ul><div class="peek-hint"></div>';
    peek.querySelector('.peek-title').textContent = block.title || 'Untitled block';
    peek.querySelector('.peek-time').textContent = time;
    const notes = peek.querySelector('.peek-notes');
    notes.textContent = block.notes || '';
    notes.hidden = !block.notes;
    const list = peek.querySelector('.peek-tasks');
    list.hidden = !tasks.length;
    for (const t of tasks) {
      const li = document.createElement('li');
      li.className = t.done ? 'done' : '';
      li.textContent = `${t.done ? '✓' : '○'} ${t.text}`;
      list.append(li);
    }
    const locked = el.classList.contains('meeting-locked') || el.querySelector('.meeting-anchor-badge');
    peek.querySelector('.peek-hint').textContent = locked ? 'Locked meeting · lift to open it' : 'Lift to open it · move your finger to drag it';
    peek.style.setProperty('--peek-color', getComputedStyle(el).borderLeftColor || 'var(--accent)');
    peek.hidden = false;
    // Sit above the finger's block, or below it when there's no room.
    const r = el.getBoundingClientRect();
    const h = peek.offsetHeight;
    const top = r.top - h - 10 > 60 ? r.top - h - 10 : Math.min(innerHeight - h - 80, r.bottom + 10);
    peek.style.top = `${Math.max(10, top)}px`;
  });
  // Lifting the finger without dragging opens the block to read or change it.
  document.addEventListener('weeklight-block-release', (e) => {
    hidePeek();
    if (!e.detail?.dragged && typeof openBlock === 'function') openBlock(e.detail.id);
  });
  document.addEventListener('weeklight-block-drag', hidePeek);

  // ---- Block popup on the phone: X in the top left, tap outside to close, Confirm saves ----
  // Closing after a change asks first, so changes aren't lost by accident.
  const blockDialog = document.getElementById('block-dialog');
  const blockForm = document.getElementById('block-form');
  if (blockDialog && blockForm) {
    let snapshot = '';
    const read = () => JSON.stringify([...new FormData(blockForm).entries()]);
    const dirty = () => phone.matches && blockDialog.open && snapshot && read() !== snapshot;
    const okToClose = () => !dirty() || confirm('Discard your changes to this block?');
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'phone-popup-x';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '✕';
    x.addEventListener('click', () => okToClose() && blockDialog.close('cancel'));
    blockDialog.querySelector('.modal-top')?.prepend(x);
    new MutationObserver(() => {
      if (!blockDialog.open) return (snapshot = '');
      setTimeout(() => {
        snapshot = read();
        const save = document.getElementById('block-save');
        if (phone.matches && save && /changes/i.test(save.textContent)) save.textContent = 'Confirm';
      }, 0);
    }).observe(blockDialog, { attributes: true, attributeFilter: ['open'] });
    // X and Cancel buttons (they close the popup in a capture listener of their own).
    blockDialog.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('button[value="cancel"]') && !okToClose()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
    // A tap on the dimmed space around the popup closes it.
    blockDialog.addEventListener('click', (e) => {
      if (!phone.matches || e.target !== blockDialog) return;
      const r = blockDialog.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside && okToClose()) blockDialog.close('cancel');
    });
    blockDialog.addEventListener('cancel', (e) => {
      if (!okToClose()) e.preventDefault();
    });
  }
})();
