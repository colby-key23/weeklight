// Swipe through the calendar.
// - Day view: swipe left or right to move one day.
// - Week view: swipe up or down to move one week (the hours stay put; zoom out to see the whole day).
// - Month view scrolls smoothly on its own (see renderMonth in app.js).
// Works with a Mac trackpad, a mouse wheel, and touch screens.
(() => {
  const scroller = document.querySelector('.calendar-scroll');
  const grid = document.getElementById('calendar-grid');
  if (!scroller || !grid) return;
  const THRESHOLD = 60; // how far a swipe travels before it counts
  const QUIET_MS = 220; // a trackpad's coasting ends when events stop this long
  const phone = () => Boolean(window.weeklightSundayFirst?.());
  let total = 0,
    used = false,
    quietTimer = 0;

  const go = (dir, axis) => {
    const prev = document.getElementById('prev-week'),
      next = document.getElementById('next-week');
    const button = dir < 0 ? prev : next;
    if (!button || button.disabled) return;
    const keep = scroller.scrollTop;
    stepCalendar(dir);
    scroller.scrollTop = keep;
    grid.classList.remove('swipe-from-left', 'swipe-from-right', 'swipe-from-top', 'swipe-from-bottom');
    void grid.offsetWidth; // restart the slide animation
    grid.classList.add(
      axis === 'x' ? (dir > 0 ? 'swipe-from-right' : 'swipe-from-left') : dir > 0 ? 'swipe-from-bottom' : 'swipe-from-top',
    );
  };

  scroller.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || mode === 'month') return; // ctrl + wheel is pinch-to-zoom
      const dx = event.deltaX,
        dy = event.deltaY;
      let delta;
      if (mode === 'day') {
        if (Math.abs(dx) <= Math.abs(dy)) return; // up/down still scrolls the hours
        delta = dx;
      } else {
        if (Math.abs(dy) < Math.abs(dx)) return;
        delta = event.shiftKey ? 0 : dy;
      }
      event.preventDefault();
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        total = 0;
        used = false;
      }, QUIET_MS);
      if (used) return; // one swipe moves one step, however long it coasts
      total += delta * (event.deltaMode === 1 ? 16 : 1);
      if (Math.abs(total) >= THRESHOLD) {
        used = true;
        go(Math.sign(total), mode === 'day' ? 'x' : 'y');
      }
    },
    { passive: false },
  );

  // Touch screens (iPhone, iPad, touch laptops).
  let start = null;
  scroller.addEventListener(
    'touchstart',
    (e) => {
      if (mode === 'month' || e.touches.length !== 1 || e.target.closest('.schedule-block')) return (start = null);
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, axis: null };
    },
    { passive: true },
  );
  scroller.addEventListener(
    'touchmove',
    (e) => {
      if (!start || mode !== 'week' || phone()) return;
      // Decide once per touch: up/down changes the week (so the page must not scroll),
      // left/right scrolls sideways through the days when they don't all fit (iPhone).
      if (!start.axis) {
        const t = e.touches[0];
        const dx = Math.abs(t.clientX - start.x),
          dy = Math.abs(t.clientY - start.y);
        if (dx < 6 && dy < 6) return;
        start.axis = dx > dy ? 'x' : 'y';
      }
      if (start.axis === 'y') e.preventDefault(); // weeks, not hours, move up and down
    },
    { passive: false },
  );
  scroller.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x,
      dy = t.clientY - start.y;
    start = null;
    if (mode === 'day' && Math.abs(dx) > THRESHOLD && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1, 'x');
    if (mode === 'week' && !phone() && Math.abs(dy) > THRESHOLD && Math.abs(dy) > Math.abs(dx)) go(dy < 0 ? 1 : -1, 'y');
  });

  // Week view: the hours don't scroll by hand, so they stay put while weeks change.
  // On the iPhone the hours scroll up and down instead; the date strip changes the week.
  const sync = () => scroller.classList.toggle('week-swipe', mode === 'week' && !phone());
  sync();
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', sync));
  window.addEventListener('resize', sync);
})();
