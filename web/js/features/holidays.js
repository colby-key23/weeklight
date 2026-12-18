// Popular American holidays and LCMS church holidays, labeled on the calendar.
// Loaded before app.js so Week, Day and Month views can all ask for a day's labels.
(() => {
  const day = (y, m, d) => new Date(y, m - 1, d);
  const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
  const sundayOnOrBefore = (date) => addDays(date, -date.getDay());
  const sundayOnOrAfter = (date) => addDays(date, (7 - date.getDay()) % 7);
  // The nth weekday (0 = Sunday) of a month; n = -1 means the last one.
  function nthWeekday(y, m, weekday, n) {
    if (n < 0) {
      const last = day(y, m + 1, 0);
      return addDays(last, -((last.getDay() - weekday + 7) % 7));
    }
    const first = day(y, m, 1);
    return addDays(first, ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
  }
  function easter(y) {
    // Anonymous Gregorian algorithm.
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31), dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
    return day(y, month, dayOfMonth);
  }
  const key = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  /** Every labeled day in one year, in date order: [{ date, name, type: 'us' | 'church' }]. */
  function forYear(y) {
    const list = [];
    const us = (date, name) => list.push({ date: key(date), name, type: 'us' });
    const church = (date, name) => list.push({ date: key(date), name, type: 'church' });

    // ---- American ----
    us(day(y, 1, 1), "New Year's Day");
    us(nthWeekday(y, 1, 1, 3), 'Martin Luther King Jr. Day');
    us(day(y, 2, 14), "Valentine's Day");
    us(nthWeekday(y, 2, 1, 3), "Presidents' Day");
    us(day(y, 3, 17), "St. Patrick's Day");
    us(nthWeekday(y, 5, 0, 2), "Mother's Day");
    us(nthWeekday(y, 5, 1, -1), 'Memorial Day');
    us(nthWeekday(y, 6, 0, 3), "Father's Day");
    us(day(y, 6, 19), 'Juneteenth');
    us(day(y, 7, 4), 'Independence Day');
    us(nthWeekday(y, 9, 1, 1), 'Labor Day');
    us(nthWeekday(y, 10, 1, 2), 'Columbus Day');
    us(day(y, 10, 31), 'Halloween');
    us(day(y, 11, 11), 'Veterans Day');
    us(nthWeekday(y, 11, 4, 4), 'Thanksgiving');
    us(day(y, 12, 31), "New Year's Eve");

    // ---- Church year (LCMS) ----
    const e = easter(y);
    const ash = addDays(e, -46);
    church(day(y, 1, 6), 'Epiphany of Our Lord');
    church(addDays(sundayOnOrBefore(day(y, 1, 6)), 7), 'Baptism of Our Lord');
    church(addDays(ash, -3), 'Transfiguration of Our Lord');
    church(ash, 'Ash Wednesday');
    church(addDays(e, -7), 'Palm Sunday');
    church(addDays(e, -3), 'Maundy Thursday');
    church(addDays(e, -2), 'Good Friday');
    church(addDays(e, -1), 'Holy Saturday');
    church(e, 'Easter Sunday');
    church(addDays(e, 39), 'Ascension of Our Lord');
    church(addDays(e, 49), 'Pentecost');
    church(addDays(e, 56), 'Holy Trinity');
    const reformationSunday = sundayOnOrBefore(day(y, 10, 31));
    if (reformationSunday.getDate() !== 31) church(reformationSunday, 'Reformation Sunday');
    church(day(y, 10, 31), 'Reformation Day');
    church(day(y, 11, 1), "All Saints' Day");
    const allSaintsSunday = sundayOnOrAfter(day(y, 11, 1));
    if (allSaintsSunday.getDate() !== 1) church(allSaintsSunday, "All Saints' Sunday");
    const advent1 = addDays(sundayOnOrBefore(day(y, 12, 24)), -21);
    church(addDays(advent1, -7), 'Last Sunday of the Church Year');
    ['1st', '2nd', '3rd', '4th'].forEach((n, i) => church(addDays(advent1, i * 7), `${n} Sunday in Advent`));
    church(day(y, 12, 24), 'Christmas Eve');
    church(day(y, 12, 25), 'Christmas Day');

    return list.sort((a, b) => a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'church' ? -1 : 1));
  }

  const cache = new Map();
  function yearMap(y) {
    if (!cache.has(y)) {
      const map = new Map();
      forYear(y).forEach((h) => {
        if (!map.has(h.date)) map.set(h.date, []);
        map.get(h.date).push({ name: h.name, type: h.type });
      });
      cache.set(y, map);
    }
    return cache.get(y);
  }

  /** The labels for one day: a Date or a 'YYYY-MM-DD' string. */
  function on(date) {
    const k = typeof date === 'string' ? date : key(date);
    return yearMap(Number(k.slice(0, 4))).get(k) || [];
  }

  window.WeeklightHolidays = Object.freeze({ forYear, on, easter });
})();
