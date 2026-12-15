(() => {
  const PLANNER_KEY = 'weeklight-planner-v1';
  const TASK_KEY = 'weeklight-weekly-tasks-v1';
  const CLEANUP_KEY = 'weeklight-school-cleanup-v1';
  const PENDING_NOTICE_KEY = 'weeklight-school-cleanup-count';
  const schoolSeedIds = new Set([
    'seed-mon-paper',
    'seed-mon-discussion',
    'seed-tue-essay',
    'seed-tue-upload',
    'seed-wed-final',
  ]);
  const schoolWords =
    /\b(?:school|schoolwork|college|university|campus|student|homework|coursework|course|classes?|classwork|assignments?|semester|syllabus|lectures?|exams?|midterms?|quizzes|professor|tuition|essays?|canvas|academic|grades?)\b|\bunit\s*\d+\b|discussion\s+(?:post|board)\b|theology project submission/i;
  const isSchoolItem = (item) => {
    if (!item || typeof item !== 'object') return false;
    if (schoolSeedIds.has(String(item.id || ''))) return true;
    return ['title', 'name', 'notes', 'description', 'category'].some((key) =>
      schoolWords.test(String(item[key] || '')),
    );
  };

  try {
    if (localStorage.getItem(CLEANUP_KEY) !== '1') {
      let removed = 0;
      let changed = false;
      const planner = JSON.parse(localStorage.getItem(PLANNER_KEY) || '{}');
      for (const collection of ['blocks', 'goals', 'yearlyGoals', 'reminders']) {
        if (!Array.isArray(planner[collection])) planner[collection] = [];
        const kept = planner[collection].filter((item) => !isSchoolItem(item));
        removed += planner[collection].length - kept.length;
        if (kept.length !== planner[collection].length) changed = true;
        planner[collection] = kept;
      }
      if (changed) localStorage.setItem(PLANNER_KEY, JSON.stringify(planner));

      const weekly = JSON.parse(localStorage.getItem(TASK_KEY) || 'null');
      if (weekly && Array.isArray(weekly.tasks)) {
        const removedIds = new Set(weekly.tasks.filter(isSchoolItem).map((task) => String(task.id)));
        const kept = weekly.tasks.filter((task) => !removedIds.has(String(task.id)));
        removed += weekly.tasks.length - kept.length;
        if (kept.length !== weekly.tasks.length) {
          weekly.tasks = kept;
          if (weekly.completedByWeek && typeof weekly.completedByWeek === 'object') {
            for (const week of Object.keys(weekly.completedByWeek)) {
              weekly.completedByWeek[week] = (weekly.completedByWeek[week] || []).filter(
                (id) => !removedIds.has(String(id)),
              );
            }
          }
          localStorage.setItem(TASK_KEY, JSON.stringify(weekly));
          changed = true;
        }
      }

      // The bundled planner seeds a school-heavy sample week on first launch.
      // Mark it as initialized so those entries cannot be re-added after cleanup.
      localStorage.setItem('weeklight-week-plan-2026-12-07', '1');
      localStorage.setItem(CLEANUP_KEY, '1');
      if (removed > 0) {
        localStorage.setItem(PENDING_NOTICE_KEY, String(removed));
        window.location.reload();
        return;
      }
    }

    const notice = Number(localStorage.getItem(PENDING_NOTICE_KEY) || 0);
    if (notice) {
      localStorage.removeItem(PENDING_NOTICE_KEY);
      window.WeeklightPlanner?.toast(`Removed ${notice} school-related item${notice === 1 ? '' : 's'}`);
    }
  } catch {}

  const palette = [
    { value: 'sage', label: 'Worship planning' },
    { value: 'blue', label: 'Meetings & admin' },
    { value: 'plum', label: 'Focus work' },
    { value: 'amber', label: 'Personal / buffer' },
    { value: 'teal', label: 'Music & creative' },
    { value: 'sky', label: 'Media & tech' },
    { value: 'rose', label: 'Communication & follow-up' },
    { value: 'coral', label: 'Planning & preparation' },
  ];

  const colorSelect = document.querySelector('#block-form select[name="category"]');
  if (colorSelect) {
    for (const item of palette) {
      if (![...colorSelect.options].some((option) => option.value === item.value)) {
        colorSelect.add(new Option(item.label, item.value));
      }
    }
  }

  const sidebar = document.getElementById('sidebar');
  const colorHeading = [...(sidebar?.querySelectorAll('.side-label') || [])].find(
    (el) => el.textContent.trim() === 'SCHEDULE COLORS',
  );
  if (colorHeading) {
    let sibling = colorHeading.nextElementSibling;
    while (sibling?.classList.contains('legend')) {
      const next = sibling.nextElementSibling;
      sibling.remove();
      sibling = next;
    }
    const fragment = document.createDocumentFragment();
    for (const item of palette) {
      const row = document.createElement('div');
      row.className = 'legend';
      const dot = document.createElement('span');
      dot.className = `dot ${item.value}`;
      row.append(dot, document.createTextNode(item.label));
      fragment.append(row);
    }
    colorHeading.after(fragment);
  }

  // Use the visible Cancel control to dismiss dialogs, and remove the redundant X.
  document.querySelectorAll('.modal .close-button').forEach((button) => button.remove());
  document.querySelectorAll('.modal .secondary-button[value="cancel"]').forEach((button) => {
    if (button.dataset.cancelBound) return;
    button.dataset.cancelBound = '1';
    button.type = 'button';
    button.addEventListener('click', (event) => {
      event.preventDefault();
      button.closest('dialog')?.close('cancel');
    });
  });
})();
