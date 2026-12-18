// Weeklight colors follow the church year: the app's accent color and logo change
// with the LCMS church year, starting on the day each season or feast begins. Anyone can instead keep one
// liturgical color all year. The choice is saved on this computer for this person.
// Loaded right after config.js so the right color shows before the page paints.
(() => {
  // Each person picks how white seasons look: 'light' (light app, gold buttons) or
  // 'gold' (dark app, white and gold). Asked the first time a white season arrives.
  const WHITE_KEY = 'weeklight-white-style-v1';
  let whitePreview = null; // a style being previewed in the chooser, not yet saved
  const CHOICE_KEY = 'weeklight-color-v1'; // 'season' (default) or a color id
  const LOGO_STYLE = 'a'; // a: colored tile, white mark · b: dark tile, glowing mark · c: light tile
  document.documentElement.dataset.logo = LOGO_STYLE;

  const COLORS = {
    purple: { name: 'Purple', accent: '#7c3aed', rgb: '124, 58, 237', light: '#b79cff', deep: '#5b21b6', glow2: '168, 85, 247', glow3: '192, 132, 252', glow4: '91, 33, 182', bgA: '#0a0710', bgB: '#100b1a', bgC: '#08060d' },
    blue: { name: 'Blue', accent: '#2563eb', rgb: '37, 99, 235', light: '#9dbbff', deep: '#1e40af', glow2: '59, 130, 246', glow3: '147, 180, 255', glow4: '30, 58, 138', bgA: '#06080f', bgB: '#0a1020', bgC: '#05070c' },
    white: { name: 'White', accent: '#b8862b', rgb: '184, 134, 43', light: '#8a6114', deep: '#8a6114', glow2: '255, 236, 190', glow3: '255, 255, 255', glow4: '240, 226, 190', bgA: '#fbf9f4', bgB: '#f4efe4', bgC: '#ede6d6' },
    red: { name: 'Red', accent: '#dc2626', rgb: '220, 38, 38', light: '#fca5a5', deep: '#991b1b', glow2: '239, 68, 68', glow3: '252, 165, 165', glow4: '127, 29, 29', bgA: '#100606', bgB: '#1a0a0a', bgC: '#0c0505' },
    green: { name: 'Green', accent: '#15803d', rgb: '21, 128, 61', light: '#86e0a8', deep: '#166534', glow2: '34, 197, 94', glow3: '134, 224, 168', glow4: '20, 83, 45', bgA: '#060d09', bgB: '#0a1710', bgC: '#050a07' },
    scarlet: { name: 'Scarlet', accent: '#c8102e', rgb: '200, 16, 46', light: '#ff9aa8', deep: '#8b0a20', glow2: '225, 29, 72', glow3: '255, 154, 168', glow4: '127, 10, 30', bgA: '#100507', bgB: '#1a080c', bgC: '#0c0405' },
    gold: { name: 'Gold', accent: '#b8891c', rgb: '184, 137, 28', light: '#f3d68a', deep: '#8a6510', glow2: '234, 190, 90', glow3: '255, 236, 180', glow4: '138, 101, 16', bgA: '#0d0b07', bgB: '#17130b', bgC: '#0a0906' },
    black: { name: 'Black', accent: '#3f3f46', rgb: '113, 113, 122', light: '#d4d4d8', deep: '#18181b', glow2: '82, 82, 91', glow3: '161, 161, 170', glow4: '39, 39, 42', bgA: '#060606', bgB: '#0c0c0d', bgC: '#040404' },
  };

  const WHITE_STYLES = {
    light: { label: 'Light, with gold', color: COLORS.white },
    gold: { label: 'Dark, with white and gold', color: { name: 'White', accent: '#ffffff', rgb: '255, 255, 255', light: '#f3d68a', deep: '#d8c08a', glow2: '234, 190, 90', glow3: '255, 255, 255', glow4: '184, 137, 28', bgA: '#14110b', bgB: '#1d1910', bgC: '#100e09' } },
  };
  const savedWhite = () => {
    try {
      const v = localStorage.getItem(WHITE_KEY);
      return WHITE_STYLES[v] ? v : null;
    } catch {
      return null;
    }
  };
  const whiteStyle = () => whitePreview || savedWhite() || 'light';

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

  // Follows the LCMS church year ("The Colors of the Liturgical Seasons", LCMS Worship),
  // with Colby's choice of blue for Advent. A color starts on the day itself: a season
  // on its first Sunday (or Christmas, Epiphany, Ash Wednesday), and a feast Sunday
  // keeps its color through that week so the office sees it.

  /** The season name and color for one day. */
  function seasonOn(today) {
    const y = today.getFullYear();
    const e = easter(y);
    const ash = addDays(e, -46), palm = addDays(e, -7), goodFriday = addDays(e, -2), pentecost = addDays(e, 49), trinity = addDays(e, 56);
    const transfiguration = addDays(ash, -3);
    const baptism = addDays(sundayOnOrBefore(day(y, 1, 6)), 7); // first Sunday after Jan 6
    const reformation = sundayOnOrBefore(day(y, 10, 31));
    const sameWeek = (sunday) => today >= sunday && today < addDays(sunday, 7);
    const same = (a) => today.getTime() === a.getTime();
    if (today >= day(y, 12, 25) || today <= day(y, 1, 5)) return { name: 'Christmas', color: 'white' };
    if (today >= advent1(y)) return { name: 'Advent', color: 'blue' };
    if (today < baptism) return { name: 'Epiphany', color: 'white' };
    if (sameWeek(baptism)) return { name: 'Baptism of Our Lord', color: 'white' };
    if (today < transfiguration) return { name: 'Epiphany season', color: 'green' };
    if (today < ash) return { name: 'Transfiguration', color: 'white' };
    if (same(ash)) return { name: 'Ash Wednesday', color: 'black' };
    if (today < palm) return { name: 'Lent', color: 'purple' };
    if (today < goodFriday) return { name: same(palm) ? 'Palm Sunday' : 'Holy Week', color: 'scarlet' };
    if (today < e) return { name: same(goodFriday) ? 'Good Friday' : 'Holy Saturday', color: 'black' };
    if (today < pentecost) return { name: 'Easter', color: 'white' };
    if (sameWeek(pentecost)) return { name: 'Pentecost', color: 'red' };
    if (sameWeek(trinity)) return { name: 'Holy Trinity', color: 'white' };
    if (sameWeek(reformation)) return { name: 'Reformation', color: 'red' };
    return { name: 'Time after Pentecost', color: 'green' };
  }

  function seasonFor(date) {
    return seasonOn(new Date(date.getFullYear(), date.getMonth(), date.getDate()));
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
    const color = colorId === 'white' ? WHITE_STYLES[whiteStyle()].color : COLORS[colorId];
    return { choice, season, colorId, color, whiteStyle: whiteStyle() };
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
    document.documentElement.dataset.whiteStyle = whiteStyle();
    // The Mac app (1.3.0 and later) redraws its Dock icon in these colors.
    try {
      const logo =
        colorId === 'white'
          ? whiteStyle() === 'light'
            ? { light: '#d9b36a', accent: '#b8862b', deep: '#8a6114', mark: '#ffffff' }
            : { light: '#ffffff', accent: '#ffffff', deep: '#d8c08a', mark: '#8a6510' }
          : colorId === 'black'
            ? { light: '#71717a', accent: '#3f3f46', deep: '#18181b', mark: '#ffffff' }
            : { light: color.light, accent: color.accent, deep: color.deep, mark: '#ffffff' };
      window.webkit?.messageHandlers?.weeklightAccent?.postMessage(logo);
    } catch {}
    window.dispatchEvent(new Event('weeklight-color-changed'));
  }

  function choose(value) {
    try {
      localStorage.setItem(CHOICE_KEY, value === 'season' || COLORS[value] ? value : 'season');
    } catch {}
    apply();
  }

  function chooseWhite(style, { save = true } = {}) {
    if (!WHITE_STYLES[style]) return;
    if (save) {
      whitePreview = null;
      try {
        localStorage.setItem(WHITE_KEY, style);
      } catch {}
    } else whitePreview = style;
    apply();
  }

  window.WeeklightColors = Object.freeze({ COLORS, seasonFor, current, choose, chooseWhite });
  apply();
  // Check again at midnight-ish so a long-open app moves into the next season.
  setInterval(apply, 60 * 60 * 1000);

  // ---- Logo and color picker (once the page exists) ----
  function whiteChoices(name, preview) {
    const now = whiteStyle();
    return (
      '<p class="eyebrow white-style-title">WHITE SEASONS LOOK</p><div class="color-options white-style-options">' +
      Object.entries(WHITE_STYLES)
        .map(
          ([id, s]) =>
            '<label class="color-option' + (now === id ? ' selected' : '') + '"><input type="radio" name="' + name + '" value="' + id + '"' + (now === id ? ' checked' : '') + '><span class="color-swatch" data-white="' + id + '"></span><span><b>' + s.label + '</b><small>' +
            (id === 'light' ? 'Bright cream app, dark text, gold buttons' : 'Dark app, white buttons, warm gold glow') +
            (preview ? ' · tap to preview' : '') +
            '</small></span></label>',
        )
        .join('') +
      '</div>'
    );
  }
  function paintSwatches(root) {
    root.querySelectorAll('.color-swatch').forEach((el) => {
      if (el.dataset.white === 'light') el.style.background = 'linear-gradient(135deg, #ffffff, #f4efe4 55%, #b8862b)';
      else if (el.dataset.white === 'gold') el.style.background = 'linear-gradient(135deg, #ffffff, #b8891c 55%, #14110b)';
      else if (el.dataset.color === 'white') el.style.background = 'linear-gradient(135deg, #ffffff, #f4efe4 60%, #d8ccab)';
      else {
        const c = COLORS[el.dataset.color];
        el.style.background = 'linear-gradient(135deg, ' + c.light + ', ' + c.accent + ' 55%, ' + c.deep + ')';
      }
    });
  }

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
    // Everyone sees the season's name, even with a color of their own.
    const brandText = document.querySelector('.brand > span:not(.brand-logo)');
    let seasonTag = null;
    if (brandText) {
      seasonTag = document.createElement('small');
      seasonTag.className = 'brand-season';
      brandText.append(seasonTag);
    }
    const label = () => {
      const { choice, season, color } = current();
      if (seasonTag) seasonTag.textContent = season.name;
      button.innerHTML =
        '<span class="color-dot"></span><span><b>' +
        season.name +
        '</b><small>' +
        (choice === 'season' ? COLORS[season.color].name + ' · church year' : 'Your color: ' + color.name) +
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
        '</div>' +
        whiteChoices('wl-white-pick') +
        '<div class="modal-actions"><button class="primary-button" value="done">Done</button></div></form>';
      paintSwatches(dialog);
    };
    dialog.addEventListener('change', (event) => {
      if (event.target.name === 'wl-white-pick') chooseWhite(event.target.value);
      else if (event.target.name === 'wl-color') choose(event.target.value);
      else return;
      draw();
    });

    // The first time a white season arrives, let each person preview both looks and pick one.
    const askWhite = document.createElement('dialog');
    askWhite.className = 'modal color-dialog white-style-dialog';
    document.body.append(askWhite);
    const maybeAskWhite = () => {
      const { choice, colorId } = current();
      if (choice !== 'season' || colorId !== 'white' || savedWhite() || askWhite.open) return;
      const season = current().season;
      askWhite.innerHTML =
        '<form method="dialog"><div class="modal-top"><div><p class="eyebrow">' + season.name.toUpperCase() + ' · WHITE</p><h2>Pick your look for white seasons</h2></div></div>' +
        '<p class="subheading">The church year has turned white. Tap each one to preview it, then choose. You can change it later from the color button in the sidebar.</p>' +
        whiteChoices('wl-white-preview', true) +
        '<div class="modal-actions"><button class="primary-button" value="done">Use this look</button></div></form>';
      paintSwatches(askWhite);
      askWhite.showModal();
    };
    askWhite.addEventListener('change', (event) => {
      if (event.target.name !== 'wl-white-preview') return;
      chooseWhite(event.target.value, { save: false });
      askWhite.querySelectorAll('.color-option').forEach((el) => el.classList.toggle('selected', el.querySelector('input').checked));
    });
    askWhite.addEventListener('close', () => chooseWhite(whiteStyle()));
    window.addEventListener('weeklight-color-changed', () => setTimeout(maybeAskWhite, 0));
    maybeAskWhite();
    button.addEventListener('click', () => {
      draw();
      dialog.showModal();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
})();
