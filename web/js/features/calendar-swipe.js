// The calendar now scrolls like a phone calendar on every device (see calendar-flow.js):
// up and down moves through the hours, sideways glides from day to day.
// This file only stops a Mac trackpad's sideways swipe from also going "Back" in the web view,
// and lets Shift + mouse wheel scroll the days sideways.
(() => {
  const scroller = document.querySelector('.calendar-scroll');
  if (!scroller) return;
  scroller.addEventListener(
    'wheel',
    (event) => {
      if (event.ctrlKey || !(mode === 'day' || mode === 'week')) return;
      if (event.shiftKey && !event.deltaX) {
        event.preventDefault();
        scroller.scrollLeft += event.deltaY;
      }
    },
    { passive: false },
  );
})();
