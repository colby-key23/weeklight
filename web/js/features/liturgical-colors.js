// Weeklight colors follow the church year: the app's accent color and logo change
// with the liturgical season. Advent blue, Lent purple, Christmas, Epiphany and
// Easter white, Pentecost and Reformation red, ordinary time green. A new color
// starts on the Monday before the Sunday it belongs to. Anyone can instead keep one
// liturgical color all year. The choice is saved on this computer for this person.
// Loaded right after config.js so the right color shows before the page paints.
(() => {
  const CHOICE_KEY = 'weeklight-color-v1'; // 'season' (default) or a color id
  const LOGO_STYLE = 'a'; // a: colored tile, white mark · b: dark tile, glowing mark · c: light tile
  document.documentElement.dataset.logo = LOGO_STYLE;

  const COLORS = {
    purple: { name: 'Purple', accent: '#7c3aed', rgb: '124, 58, 237', light: '#b79cff', deep: '#5b21b6', glow2: '168, 85, 247', glow3: '192, 132, 252', glow4: '91, 33, 182', bgA: '#0a0710', bgB: '#100b1a', bgC: '#08060d' },
    blue: { name: 'Blue', accent: '#2563eb', rgb: '37, 99, 235', light: '#9dbbff', deep: '#1e40af', glow2: '59, 130, 246', glow3: '147, 180, 255', glow4: '30, 58, 138', bgA: '#06080f', bgB: '#0a1020', bgC: '#05070c' },
    white: { name: 'White', accent: '#ece6d6', rgb: '236, 230, 214', light: '#fffdf7', deep: '#b9ad8d', glow2: '255, 246, 220', glow3: '255, 255, 255', glow4: '150, 138, 105', bgA: '#0c0b09', bgB: '#17150f', bgC: '#0a0907' },
    red: { name: 'Red', accent: '#dc2626', rgb: '220, 38, 38', light: '#fca5a5', deep: '#991b1b', glow2: '239, 68, 68', glow3: '252, 165, 165', glow4: '127, 29, 29', bgA: '#100606', bgB: '#1a0a0a', bgC: '#0c0505' },
    green: { name: 'Green', accent: '#15803d', rgb: '21, 128, 61', light: '#86e0a8', deep: '#166534', glow2: '34, 197, 94', glow3: '134, 224, 168', glow4: '20, 83, 45', bgA: '#060d09', bgB: '#0a1710', bgC: '#050a07' },
  };

  // ---- The church year ----
  const day = (y, m, d) => new Date(y, m - 1, d);
  const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
  const sundayOnOrBefore = (date) => addDays(date, -date.getDay());
  function easter(y) {
    // Anonymous Gregorian algorithm.
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
    return day(y, month, dayOfMonth);
  }
  const advent1 = (y) => addDays(sundayOnOrBefore(day(y, 12, 24)), -21);

  /** The season and color of a Sunday. */
  function sundaySeason(S) {
    const y = S.getFullYear();
    const e = easter(y);
    const lent1 = addDays(e, -42), palm = addDays(e, -7), pentecost = addDays(e, 49);
    const adv = advent1(y);
    const reformation = sundayOnOrBefore(day(y, 10, 31));
    const same = (a, b) => a.getTime() === b.getTime();
    if (S >= day(y, 12, 25) || S <= day(y, 1, 5)) return { name: 'Christmas', color: 'white' };
    if (S >= adv) return { name: 'Advent', color: 'blue' };
    if (S >= day(y, 1, 6) && S <= day(y, 1, 12)) return { name: 'Epiphany', color: 'white' };
    if (S >= lent1 && S <= palm) return { name: 'Lent', color: 'purple' };
    if (S >= e && S < pentecost) return { name: 'Easter', color: 'white' };
    if (same(S, pentecost)) return { name: 'Pentecost', color: 'red' };
    if (same(S, reformation)) return { name: 'Reformation', color: 'red' };
    return { name: 'Ordinary time', color: 'green' };
  }

  /** Colors change on Monday: each Monday–Sunday week takes the color of the Sunday it leads up to. */
  function seasonFor(date) {
    const today = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const sunday = addDays(today, (7 - today.getDay()) % 7);
    return { ...sundaySeason(sunday), sunday };
  }

  const readChoice = () => {
    try {
      const v = localStorage.getItem(CHOICE_KEY) || 'season';
      return v === 'season' || COLORS[v] ? v : 'season';
    } catch {
      return 'season';
    }
  };

  function current() {
    const choice = readChoice();
    const season = seasonFor(new Date());
    const colorId = choice === 'season' ? season.color : choice;
    return { choice, season, colorId, color: COLORS[colorId] };
  }

  function apply() {
    const { color, colorId } = current();
    const s = document.documentElement.style;
    s.setProperty('--accent', color.accent);
    s.setProperty('--accent-rgb', color.rgb);
    s.setProperty('--accent-light', color.light);
    s.setProperty('--accent-deep', color.deep);
    s.setProperty('--glow2-rgb', color.glow2);
    s.setProperty('--glow3-rgb', color.glow3);
    s.setProperty('--glow4-rgb', color.glow4);
    s.setProperty('--bg-a', color.bgA);
    s.setProperty('--bg-b', color.bgB);
    s.setProperty('--bg-c', color.bgC);
    document.documentElement.dataset.liturgicalColor = colorId;
    // The Mac app can match its Dock icon when it knows how.
    try {
      window.webkit?.messageHandlers?.weeklightAccent?.postMessage(color.accent);
    } catch {}
    window.dispatchEvent(new Event('weeklight-color-changed'));
  }

  function choose(value) {
    try {
      localStorage.setItem(CHOICE_KEY, value === 'season' || COLORS[value] ? value : 'season');
    } catch {}
    apply();
  }

  window.WeeklightColors = Object.freeze({ COLORS, seasonFor, current, choose });
  apply();
  // Check again at midnight-ish so a long-open app moves into the next season.
  setInterval(apply, 60 * 60 * 1000);

  // ---- Logo and color picker (once the page exists) ----
  function setup() {
    // Logo: the wave mark on a tile in the current color.
    document.querySelectorAll('img.brand-mark, img.staff-welcome-icon').forEach((img) => {
      const tile = document.createElement('span');
      tile.className = img.className + ' brand-logo';
      tile.setAttribute('aria-hidden', 'true');
      img.replaceWith(tile);
    });
    new MutationObserver(() =>
      document.querySelectorAll('img.staff-welcome-icon').forEach((img) => {
        const tile = document.createElement('span');
        tile.className = 'staff-welcome-icon brand-logo';
        img.replaceWith(tile);
      }),
    ).observe(document.body, { childList: true, subtree: true });

    // Picker in the sidebar
    const bottom = document.querySelector('.sidebar-bottom');
    if (!bottom) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'color-choice-button';
    bottom.prepend(button);
    const label = () => {
      const { choice, season, color } = current();
      button.innerHTML =
        '<span class="color-dot"></span><span><b>' +
        (choice === 'season' ? season.name : color.name) +
        '</b><small>' +
        (choice === 'season' ? color.name + ' · follows the church year' : 'Your color all year') +
        '</small></span>';
    };
    label();
    window.addEventListener('weeklight-color-changed', label);

    const dialog = document.createElement('dialog');
    dialog.className = 'modal color-dialog';
    document.body.append(dialog);
    const draw = () => {
      const { choice, season } = current();
      const option = (value, title, sub, colorId) =>
        '<label class="color-option' + (choice === value ? ' selected' : '') + '"><input type="radio" name="wl-color" value="' + value + '"' + (choice === value ? ' checked' : '') + '><span class="color-swatch" data-color="' + colorId + '"></span><span><b>' + title + '</b><small>' + sub + '</small></span></label>';
      dialog.innerHTML =
        '<form method="dialog"><div class="modal-top"><div><p class="eyebrow">YOUR COLOR</p><h2>Weeklight color</h2></div></div>' +
        '<p class="subheading">Follow the church year, or keep one liturgical color all year. This only changes Weeklight for you.</p><div class="color-options">' +
        option('season', 'Follow the church year', 'Now: ' + season.name + ' · ' + COLORS[season.color].name, season.color) +
        Object.entries(COLORS)
          .map(([id, c]) => option(id, c.name, 'All year', id))
          .join('') +
        '</div><div class="modal-actions"><button class="primary-button" value="done">Done</button></div></form>';
      dialog.querySelectorAll('.color-swatch').forEach((el) => {
        const c = COLORS[el.dataset.color];
        el.style.background = 'linear-gradient(135deg, ' + c.light + ', ' + c.accent + ' 55%, ' + c.deep + ')';
      });
    };
    dialog.addEventListener('change', (event) => {
      if (event.target.name !== 'wl-color') return;
      choose(event.target.value);
      draw();
    });
    button.addEventListener('click', () => {
      draw();
      dialog.showModal();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
})();
