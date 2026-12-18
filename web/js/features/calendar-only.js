// The Calendar page shows only the calendar. Panels that used to sit under it
// move to their own pages in the sidebar: Weekly tasks and Planning Center.
(() => {
  const move = (panelId, hostId, navId) => {
    const panel = document.getElementById(panelId),
      host = document.getElementById(hostId);
    if (!panel || !host) return false;
    host.append(panel);
    if (navId) document.getElementById(navId)?.classList.remove('hidden');
    return true;
  };
  move('weekly-tasks-panel', 'weekly-host');
  move('pco-services-panel', 'pco-host', 'pco-nav');
})();
