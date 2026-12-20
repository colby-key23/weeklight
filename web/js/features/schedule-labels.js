// Schedule labels: each person types their own labels and gives each one a color.
// A color can only belong to one label at a time. Blocks remember the label, so
// changing a label's color recolors every block that uses it.
//
// Labels live in their own key (synced per person by cloud-sync.js). Until a person
// edits their labels nothing is saved: people who already have blocks keep the old
// eight labels, and everyone else starts with Meetings, Focus work and
// Planning & preparation.
(() => {
  const KEY = 'weeklight-schedule-labels-v1';
  const PLANNER_KEY = 'weeklight-planner-v1';
  const NEW = '__new_label__';

  // 16 colors tuned for the glass blocks (the block mixes its color with the dark glass).
  const COLORS = [
    { key: 'blue', name: 'Periwinkle', hex: '#8f96ff' },
    { key: 'plum', name: 'Lavender', hex: '#d08cff' },
    { key: 'coral', name: 'Coral', hex: '#ff977f' },
    { key: 'sage', name: 'Mint', hex: '#5ccfa4' },
    { key: 'amber', name: 'Gold', hex: '#f2c46b' },
    { key: 'teal', name: 'Teal', hex: '#52c7d4' },
    { key: 'sky', name: 'Sky', hex: '#7cb6ff' },
    { key: 'rose', name: 'Pink', hex: '#f585b9' },
    { key: 'red', name: 'Red', hex: '#ef5b5b' },
    { key: 'orange', name: 'Orange', hex: '#ff8a3d' },
    { key: 'lemon', name: 'Lemon', hex: '#ece15f' },
    { key: 'lime', name: 'Lime', hex: '#a7d65a' },
    { key: 'magenta', name: 'Magenta', hex: '#e46ee0' },
    { key: 'slate', name: 'Slate', hex: '#9aa7bd' },
    { key: 'sand', name: 'Sand', hex: '#d6b48c' },
    { key: 'brown', name: 'Brown', hex: '#b9805c' },
  ];
  const colorOf = (key) => COLORS.find((c) => c.key === key) || null;

  const LEGACY = [
    { id: 'sage', name: 'Worship planning', color: 'sage' },
    { id: 'blue', name: 'Meetings & admin', color: 'blue', lock: true },
    { id: 'plum', name: 'Focus work', color: 'plum' },
    { id: 'amber', name: 'Personal / buffer', color: 'amber' },
    { id: 'teal', name: 'Music & creative', color: 'teal' },
    { id: 'sky', name: 'Media & tech', color: 'sky' },
    { id: 'rose', name: 'Communication & follow-up', color: 'rose' },
    { id: 'coral', name: 'Planning & preparation', color: 'coral' },
  ];
  const DEFAULTS = [
    { id: 'blue', name: 'Meetings', color: 'blue', lock: true },
    { id: 'plum', name: 'Focus work', color: 'plum' },
    { id: 'coral', name: 'Planning & preparation', color: 'coral' },
  ];
  const DEFAULT_IDS = new Set(DEFAULTS.map((l) => l.id));

  const readJson = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  };
  const planner = () => {
    const p = readJson(PLANNER_KEY, {});
    p.blocks = Array.isArray(p.blocks) ? p.blocks : [];
    return p;
  };

  // Keep labels tidy: valid colors, and never two labels with the same color.
  const tidy = (list) => {
    const used = new Set();
    const out = [];
    for (const raw of list) {
      if (!raw || !raw.id || out.some((l) => l.id === raw.id)) continue;
      const label = { id: String(raw.id), name: String(raw.name || 'Untitled').slice(0, 40), color: raw.color };
      if (raw.lock) label.lock = true;
      if (!colorOf(label.color) || used.has(label.color)) {
        const free = COLORS.find((c) => !used.has(c.key));
        if (!free) continue;
        label.color = free.key;
      }
      used.add(label.color);
      out.push(label);
    }
    return out;
  };

  function labels() {
    const saved = readJson(KEY, null);
    if (Array.isArray(saved)) return tidy(saved);
    const usesOld = planner().blocks.some((b) => b.category && !DEFAULT_IDS.has(String(b.category)));
    return tidy(usesOld ? LEGACY : DEFAULTS);
  }
  function save(list) {
    localStorage.setItem(KEY, JSON.stringify(tidy(list)));
    refreshEverything();
  }
  const find = (id) => labels().find((l) => l.id === String(id)) || null;

  // Other features guess a category from a title (e.g. 'sage' for worship). Turn the
  // guess into one of this person's labels.
  function pick(guess) {
    const list = labels();
    if (!list.length) return String(guess || '');
    if (list.some((l) => l.id === String(guess))) return String(guess);
    if (String(guess) === 'blue') {
      const lock = list.find((l) => l.lock);
      if (lock) return lock.id;
    }
    return (list.find((l) => !l.lock) || list[0]).id;
  }
  const isLock = (id) => Boolean(find(id)?.lock);

  // ---------- Colors on the page ----------
  const styleEl = document.createElement('style');
  styleEl.id = 'schedule-label-colors';
  document.head.append(styleEl);
  const cssId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
  function paintColors() {
    const rules = labels().map((l) => {
      const hex = colorOf(l.color).hex,
        id = cssId(l.id);
      return `:root .schedule-block.schedule-block.${id}{--tint:${hex}}:root .dot.dot.${id}{background:${hex}}`;
    });
    // Blocks whose label is gone show a neutral gray.
    styleEl.textContent = `:root .schedule-block{--tint:#8e8e98}${rules.join('')}`;
  }

  // ---------- Sidebar list ----------
  function paintSidebar() {
    const sidebar = document.getElementById('sidebar');
    const heading = [...(sidebar?.querySelectorAll('.side-label') || [])].find(
      (el) => el.textContent.trim() === 'SCHEDULE COLORS',
    );
    if (!heading) return;
    let next = heading.nextElementSibling;
    while (next?.classList.contains('legend')) {
      const after = next.nextElementSibling;
      next.remove();
      next = after;
    }
    const frag = document.createDocumentFragment();
    for (const l of labels()) {
      const row = document.createElement('div');
      row.className = 'legend';
      const dot = document.createElement('span');
      dot.className = `dot ${cssId(l.id)}`;
      row.append(dot, document.createTextNode(' ' + l.name));
      if (l.lock) {
        const lockMark = document.createElement('span');
        lockMark.className = 'legend-lock';
        lockMark.title = 'Blocks with this label lock automatically';
        lockMark.textContent = '🔒';
        row.append(lockMark);
      }
      frag.append(row);
    }
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'legend legend-edit';
    edit.textContent = 'Edit labels';
    edit.addEventListener('click', () => openManager());
    frag.append(edit);
    heading.after(frag);
  }

  // ---------- Dropdowns (Add block, requests) ----------
  function fillSelect(select) {
    const list = labels();
    const current = select.value;
    select.innerHTML = '';
    const first = list.find((l) => !l.lock) || list[0];
    // The first non-meeting label is the starting choice, so new blocks don't lock by default.
    for (const l of list) select.add(new Option(l.name, l.id, l === first));
    if (current && current !== NEW && !list.some((l) => l.id === current)) {
      // Keep an old value visible so editing a block doesn't silently change it.
      select.add(new Option('No label', current));
    }
    const full = list.length >= COLORS.length;
    const create = new Option(full ? 'All 16 colors are in use' : '＋ Create new label', NEW);
    create.disabled = full;
    create.className = 'label-create-option';
    select.add(create);
    if (current && current !== NEW) select.value = current;
    if (!select.value || select.value === NEW) select.value = pick(current);
  }
  const allSelects = () => [...document.querySelectorAll('select[name="category"]')];
  const fillAll = () => allSelects().forEach(fillSelect);

  const lastValue = new WeakMap();
  document.addEventListener(
    'focusin',
    (e) => {
      const select = e.target.closest?.('select[name="category"]');
      if (!select) return;
      if (select.value !== NEW) lastValue.set(select, select.value);
    },
    true,
  );
  document.addEventListener(
    'change',
    (e) => {
      const select = e.target.closest?.('select[name="category"]');
      if (!select) return;
      if (select.value !== NEW) {
        lastValue.set(select, select.value);
        return;
      }
      // Stop other listeners (like the Meetings auto-lock) from seeing the placeholder.
      e.stopImmediatePropagation();
      const previous = lastValue.get(select) || pick('');
      select.value = previous;
      openEditor(null, (created) => {
        fillAll();
        if (created) {
          select.value = created.id;
          lastValue.set(select, created.id);
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    },
    true,
  );
  // Make sure the label is still real when a block is saved.
  document.addEventListener(
    'submit',
    (e) => {
      const select = e.target.querySelector?.('select[name="category"]');
      if (select && select.value === NEW) select.value = pick('');
    },
    true,
  );

  // ---------- Dialog ----------
  const dialog = document.createElement('dialog');
  dialog.className = 'modal labels-modal';
  dialog.id = 'labels-dialog';
  dialog.innerHTML = `
    <div class="labels-pane" data-pane="list">
      <div class="modal-top"><div><p class="eyebrow">SCHEDULE COLORS</p><h2>Your labels</h2></div></div>
      <p class="labels-help">Type a label and give it a color. Each color can belong to one label at a time.</p>
      <ul class="labels-list" data-labels-list></ul>
      <div class="modal-actions">
        <button class="secondary-button" type="button" data-labels-close>Done</button>
        <button class="primary-button" type="button" data-labels-add>＋ New label</button>
      </div>
    </div>
    <form class="labels-pane" data-pane="edit" hidden>
      <div class="modal-top"><div><p class="eyebrow">SCHEDULE LABEL</p><h2 data-edit-title>New label</h2></div></div>
      <label>Label<input name="labelName" required maxlength="40" placeholder="e.g. Hospital visits" autocomplete="off"></label>
      <div class="labels-color-heading">Color</div>
      <div class="labels-swatches" data-swatches role="radiogroup" aria-label="Label color"></div>
      <p class="labels-note" data-lock-note hidden>🔒 Blocks with this label lock automatically, like meetings.</p>
      <div class="modal-actions">
        <button class="danger-link" type="button" data-label-delete hidden>Delete label</button>
        <button class="secondary-button" type="button" data-edit-cancel>Cancel</button>
        <button class="primary-button" type="submit">Save label</button>
      </div>
    </form>
    <form class="labels-pane" data-pane="delete" hidden>
      <div class="modal-top"><div><p class="eyebrow">DELETE LABEL</p><h2 data-delete-title>Delete label</h2></div></div>
      <p class="labels-help" data-delete-help></p>
      <label class="labels-choice" data-move-choice><input type="radio" name="deleteMode" value="move" checked><span data-move-text>Move them to another label</span></label>
      <select name="moveTo" class="labels-move-select"></select>
      <label class="labels-choice"><input type="radio" name="deleteMode" value="delete"><span data-delete-text>Delete those blocks too</span></label>
      <div class="modal-actions">
        <button class="secondary-button" type="button" data-delete-cancel>Cancel</button>
        <button class="primary-button danger" type="submit">Delete label</button>
      </div>
    </form>`;
  document.body.append(dialog);

  const panes = {
    list: dialog.querySelector('[data-pane="list"]'),
    edit: dialog.querySelector('[data-pane="edit"]'),
    delete: dialog.querySelector('[data-pane="delete"]'),
  };
  const show = (name) => {
    for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== name;
  };
  let editing = null; // label id being edited, or null for a new label
  let pickedColor = null;
  let afterEdit = null; // callback when the editor was opened from a dropdown
  let openedForCreate = false;

  const blocksUsing = (id) => planner().blocks.filter((b) => String(b.category) === String(id));
  const countText = (n) => `${n} block${n === 1 ? '' : 's'}`;

  function paintList() {
    const ul = dialog.querySelector('[data-labels-list]');
    ul.innerHTML = '';
    const list = labels();
    for (const l of list) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'labels-row';
      const dot = document.createElement('span');
      dot.className = 'labels-dot';
      dot.style.background = colorOf(l.color).hex;
      const name = document.createElement('span');
      name.className = 'labels-name';
      name.textContent = l.name + (l.lock ? ' 🔒' : '');
      const used = document.createElement('span');
      used.className = 'labels-count';
      const n = blocksUsing(l.id).length;
      used.textContent = n ? countText(n) : '';
      const edit = document.createElement('span');
      edit.className = 'labels-edit';
      edit.textContent = 'Edit';
      button.append(dot, name, used, edit);
      button.addEventListener('click', () => openEditor(l.id));
      li.append(button);
      ul.append(li);
    }
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'labels-empty';
      li.textContent = 'No labels yet. Add one to color your blocks.';
      ul.append(li);
    }
    const add = dialog.querySelector('[data-labels-add]');
    add.disabled = list.length >= COLORS.length;
    add.title = add.disabled ? 'All 16 colors are in use' : '';
  }

  function paintSwatches() {
    const box = dialog.querySelector('[data-swatches]');
    box.innerHTML = '';
    const taken = new Map(labels().filter((l) => l.id !== editing).map((l) => [l.color, l.name]));
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'labels-swatch';
      b.style.setProperty('--swatch', c.hex);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(pickedColor === c.key));
      const owner = taken.get(c.key);
      if (owner) {
        b.disabled = true;
        b.classList.add('is-taken');
        b.title = `${c.name} · used by “${owner}”`;
        b.setAttribute('aria-label', `${c.name}, used by ${owner}`);
      } else {
        b.title = c.name;
        b.setAttribute('aria-label', c.name);
        b.addEventListener('click', () => {
          pickedColor = c.key;
          paintSwatches();
        });
      }
      if (pickedColor === c.key) b.classList.add('is-picked');
      box.append(b);
    }
  }

  function openManager() {
    afterEdit = null;
    openedForCreate = false;
    paintList();
    show('list');
    if (!dialog.open) dialog.showModal();
  }

  function openEditor(id, callback) {
    const label = id ? find(id) : null;
    editing = label ? label.id : null;
    if (callback) {
      afterEdit = callback;
      openedForCreate = true;
    }
    const form = panes.edit;
    form.reset();
    form.elements.labelName.value = label ? label.name : '';
    const taken = new Set(labels().filter((l) => l.id !== editing).map((l) => l.color));
    pickedColor = label ? label.color : COLORS.find((c) => !taken.has(c.key))?.key || null;
    dialog.querySelector('[data-edit-title]').textContent = label ? 'Edit label' : 'New label';
    dialog.querySelector('[data-label-delete]').hidden = !label;
    dialog.querySelector('[data-lock-note]').hidden = !label?.lock;
    paintSwatches();
    show('edit');
    if (!dialog.open) dialog.showModal();
    setTimeout(() => form.elements.labelName.focus(), 0);
  }

  function finishEdit(result) {
    if (openedForCreate) {
      const cb = afterEdit;
      afterEdit = null;
      openedForCreate = false;
      dialog.close();
      cb?.(result || null);
    } else {
      paintList();
      show('list');
    }
  }

  panes.edit.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = panes.edit.elements.labelName.value.trim();
    if (!name) return;
    const list = labels();
    if (list.some((l) => l.id !== editing && l.name.toLowerCase() === name.toLowerCase())) {
      window.WeeklightPlanner?.toast('You already have a label with that name');
      return;
    }
    if (!pickedColor || list.some((l) => l.id !== editing && l.color === pickedColor)) {
      window.WeeklightPlanner?.toast('Pick a color that isn’t in use');
      return;
    }
    let result;
    if (editing) {
      result = list.find((l) => l.id === editing);
      result.name = name;
      result.color = pickedColor;
    } else {
      result = { id: 'lbl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, color: pickedColor };
      list.push(result);
    }
    save(list);
    window.WeeklightPlanner?.toast(editing ? 'Label updated' : 'Label added');
    finishEdit(result);
  });
  dialog.querySelector('[data-edit-cancel]').addEventListener('click', () => finishEdit(null));
  dialog.querySelector('[data-labels-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-labels-add]').addEventListener('click', () => openEditor(null));
  dialog.addEventListener('cancel', (e) => {
    // Escape steps back to the list instead of closing everything.
    if (!panes.list.hidden || openedForCreate) {
      if (openedForCreate) {
        e.preventDefault();
        finishEdit(null);
      }
      return;
    }
    e.preventDefault();
    paintList();
    show('list');
  });

  // Deleting: a label that blocks still use asks where those blocks go.
  dialog.querySelector('[data-label-delete]').addEventListener('click', () => {
    const label = find(editing);
    if (!label) return;
    const using = blocksUsing(label.id);
    if (!using.length) {
      save(labels().filter((l) => l.id !== label.id));
      window.WeeklightPlanner?.toast(`Deleted “${label.name}”`);
      finishEdit(null);
      return;
    }
    const form = panes.delete;
    dialog.querySelector('[data-delete-title]').textContent = `Delete “${label.name}”?`;
    dialog.querySelector('[data-delete-help]').textContent =
      `${countText(using.length)} on your calendar ${using.length === 1 ? 'uses' : 'use'} this label. What should happen to ${using.length === 1 ? 'it' : 'them'}?`;
    const one = using.length === 1;
    form.querySelector('[data-move-text]').textContent = `Move ${one ? 'it' : 'them'} to another label`;
    form.querySelector('[data-delete-text]').textContent = `Delete ${one ? 'that block' : 'those blocks'} too`;
    const select = form.elements.moveTo;
    select.innerHTML = '';
    for (const other of labels().filter((l) => l.id !== label.id)) select.add(new Option(other.name, other.id));
    const canMove = select.options.length > 0;
    form.querySelector('[data-move-choice]').hidden = !canMove;
    select.hidden = !canMove;
    if (!canMove)
      dialog.querySelector('[data-delete-help]').textContent +=
        ' This is your only label, so to keep them, add another label first.';
    form.elements.deleteMode.value = canMove ? 'move' : 'delete';
    select.disabled = !canMove;
    show('delete');
  });
  panes.delete.addEventListener('change', (e) => {
    if (e.target.name === 'deleteMode')
      panes.delete.elements.moveTo.disabled = panes.delete.elements.deleteMode.value !== 'move';
  });
  dialog.querySelector('[data-delete-cancel]').addEventListener('click', () => {
    show('edit');
  });
  panes.delete.addEventListener('submit', (e) => {
    e.preventDefault();
    const label = find(editing);
    if (!label) return finishEdit(null);
    const mode = panes.delete.elements.deleteMode.value;
    const target = panes.delete.elements.moveTo.value;
    const apply = (moveTo) => {
      const p = planner();
      const n = blocksUsing(label.id).length;
      if (mode === 'delete') p.blocks = p.blocks.filter((b) => String(b.category) !== label.id);
      else p.blocks = p.blocks.map((b) => (String(b.category) === label.id ? { ...b, category: moveTo } : b));
      localStorage.setItem(PLANNER_KEY, JSON.stringify(p));
      save(labels().filter((l) => l.id !== label.id));
      window.WeeklightPlanner?.refresh();
      window.WeeklightPlanner?.toast(
        mode === 'delete'
          ? `Deleted “${label.name}” and ${countText(n)}`
          : `Deleted “${label.name}” · ${countText(n)} moved to “${find(moveTo)?.name || 'new label'}”`,
      );
    };
    apply(target);
    editing = null;
    paintList();
    show('list');
  });

  function refreshEverything() {
    paintColors();
    paintSidebar();
    fillAll();
    if (dialog.open && !panes.list.hidden) paintList();
  }

  // Another device changed the labels (cloud sync writes localStorage).
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === PLANNER_KEY) refreshEverything();
  });

  window.WeeklightLabels = Object.freeze({ list: labels, pick, isLock, find, colors: COLORS, open: openManager });
  refreshEverything();
  // Some forms are added by later scripts; fill their dropdowns once everything has loaded.
  window.addEventListener('load', fillAll);
  setTimeout(fillAll, 0);
})();
