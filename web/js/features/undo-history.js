// Undo / redo for calendar changes.
// - Command-Z (Ctrl-Z on Windows) undoes the last change: a move, a stretch, an edit, a new block or a delete.
// - Shift-Command-Z redoes it. There is also an Undo button next to "Add block".
// It works by remembering what the planner looked like just before each change the person makes,
// so it covers every feature that saves blocks, including ones that reload the page afterwards.
(() => {
  const TRACKED = ['weeklight-planner-v1', 'weeklight-weekly-tasks-v1', 'weeklight-multi-day-events-v1', 'weeklight-schedule-labels-v1'];
  const PLANNER_KEY = 'weeklight-planner-v1';
  const STACK_KEY = 'weeklight-undo-history-v1';
  const LIMIT = 30;
  const GESTURE_WINDOW = 2500; // a save counts as the person's own if it follows a click or key press
  const GROUP_WINDOW = 400; // saves this close together are one change (e.g. a block and its task)

  const originalSet = Storage.prototype.setItem;
  const originalRemove = Storage.prototype.removeItem;
  const session = window.sessionStorage;

  let lastGesture = 0;
  let restoring = false;
  let openEntry = null; // the change being recorded right now
  let openUntil = 0;

  const loadStacks = () => {
    try {
      const value = JSON.parse(session.getItem(STACK_KEY) || 'null');
      if (value && Array.isArray(value.undo) && Array.isArray(value.redo)) return value;
    } catch {}
    return { undo: [], redo: [] };
  };
  let stacks = loadStacks();
  const saveStacks = () => {
    for (;;) {
      try {
        session.setItem(STACK_KEY, JSON.stringify(stacks));
        return;
      } catch {
        // Too big for the browser's session storage: forget the oldest changes first.
        if (stacks.redo.length) stacks.redo.shift();
        else if (stacks.undo.length) stacks.undo.shift();
        else return;
      }
    }
  };

  const remember = () => {
    lastGesture = Date.now();
  };
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'change', 'submit'])
    window.addEventListener(type, (event) => event.isTrusted && remember(), true);

  // Called just before a tracked key is about to change.
  function beforeWrite(storage, key, nextValue) {
    if (storage !== localStorage || restoring || !TRACKED.includes(String(key))) return;
    if (window.WeeklightSyncApplying) {
      // Another device's changes just arrived; older undo steps no longer line up with them.
      if (stacks.undo.length || stacks.redo.length) {
        stacks = { undo: [], redo: [] };
        saveStacks();
      }
      return;
    }
    if (Date.now() - lastGesture > GESTURE_WINDOW) return; // startup clean-ups, not the person
    const previous = localStorage.getItem(key);
    if (previous === nextValue) return;
    const now = Date.now();
    if (!openEntry || now > openUntil) {
      openEntry = { at: now, before: {} };
      stacks.undo.push(openEntry);
      if (stacks.undo.length > LIMIT) stacks.undo.splice(0, stacks.undo.length - LIMIT);
      stacks.redo = [];
    }
    openUntil = now + GROUP_WINDOW;
    if (!Object.hasOwn(openEntry.before, key)) openEntry.before[key] = previous;
    saveStacks();
    updateButton();
  }

  Storage.prototype.setItem = function (key, value) {
    beforeWrite(this, key, String(value));
    return originalSet.call(this, key, value);
  };
  Storage.prototype.removeItem = function (key) {
    beforeWrite(this, key, null);
    return originalRemove.call(this, key);
  };

  function apply(from, to, doneMessage, emptyMessage) {
    openEntry = null;
    const entry = stacks[from].pop();
    const toast = (message) => window.WeeklightPlanner?.toast(message);
    if (!entry) {
      toast(emptyMessage);
      return;
    }
    const opposite = { at: entry.at, before: {} };
    restoring = true;
    try {
      for (const [key, value] of Object.entries(entry.before)) {
        opposite.before[key] = localStorage.getItem(key);
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    } finally {
      restoring = false;
    }
    stacks[to].push(opposite);
    saveStacks();
    updateButton();
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    const keys = Object.keys(entry.before);
    if (keys.length === 1 && keys[0] === PLANNER_KEY && window.WeeklightPlanner) {
      window.WeeklightPlanner.refresh();
      toast(doneMessage);
    } else {
      // Tasks and multi-day events draw themselves on load, so reload to show them correctly.
      session.setItem('weeklight-undo-toast', doneMessage);
      window.location.reload();
    }
  }
  const undo = () => apply('undo', 'redo', 'Undone', 'Nothing to undo');
  const redo = () => apply('redo', 'undo', 'Redone', 'Nothing to redo');

  window.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return;
    // Inside a text box, Command-Z keeps undoing typing as usual.
    const target = event.target;
    if (target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  });
  // Ctrl-Y is the usual redo on Windows.
  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.metaKey || event.key.toLowerCase() !== 'y') return;
    if (event.target?.closest?.('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    redo();
  });

  // ---- Undo button next to "Add block" ----
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  let button = null;
  const addButton = document.getElementById('add-button');
  if (addButton) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-button undo-button';
    button.id = 'undo-button';
    button.innerHTML = '<span aria-hidden="true">↶</span> Undo';
    button.title = `Undo the last change (${isMac ? '⌘Z' : 'Ctrl+Z'})`;
    button.addEventListener('click', undo);
    addButton.before(button);
  }
  function updateButton() {
    if (button) button.disabled = !stacks.undo.length;
  }
  updateButton();

  const pending = session.getItem('weeklight-undo-toast');
  if (pending) {
    session.removeItem('weeklight-undo-toast');
    setTimeout(() => window.WeeklightPlanner?.toast(pending), 250);
  }

  const style = document.createElement('style');
  style.textContent =
    '.undo-button{margin-right:8px}.undo-button:disabled{opacity:.45;cursor:default}' +
    '.undo-button span{font-size:13px;margin-right:2px}';
  document.head.append(style);

  window.WeeklightHistory = Object.freeze({ undo, redo });
})();
