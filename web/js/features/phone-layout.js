// iPhone layout (screens 700px wide or less): a tab bar along the bottom instead of the
// side menu, a shorter top bar, and the Calendar opens on one day (Week and Month stay one tap away).
// Inside the Weeklight iPhone/iPad app the page also gets the class "in-ios-app".
(() => {
  const phone = matchMedia('(max-width: 700px)');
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

  // ---- Calendar opens on one day on the phone (once per launch, so a chosen Week view stays) ----
  if (phone.matches && !sessionStorage.getItem('weeklight-phone-day-v1')) {
    sessionStorage.setItem('weeklight-phone-day-v1', '1');
    document.querySelector('[data-mode="day"]')?.click();
  }
})();
