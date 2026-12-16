// Weeklight Present: the operator console.
(() => {
  'use strict';
  const { parseSongText, formatSongText, songSlides, buildRundown, findSong, convertProPresenter, writeZip, titleKey } = window.WLP;
  const { createStage, paint, release, defaultLook, FONTS } = window.WLRender;
  const config = window.WEEKLIGHT_PRESENT_CONFIG || {};
  // In the Mac app, the app opens the screens itself (full screen on the projector when one is connected).
  const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.weeklightPresent;
  // Opened from the Weeklight service, talk to that service; in the Mac app, to the one in config.js.
  const SERVICE = ((!native && /^https?:$/.test(location.protocol) ? location.origin : config.serviceOrigin) || '').replace(/\/+$/, '');
  const TOKEN_KEY = 'weeklight-pco-device-token-v1'; // shared with the Weeklight planner on the same site
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // ---------------------------------------------------------------------------
  // Storage (IndexedDB): songs, and small settings under "kv".
  const db = (() => {
    let opened;
    const open = () =>
      (opened ||= new Promise((resolve, reject) => {
        const req = indexedDB.open('weeklight-present', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('songs', { keyPath: 'id' });
          req.result.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }));
    const run = async (store, mode, fn) => {
      const d = await open();
      return new Promise((resolve, reject) => {
        const tx = d.transaction(store, mode);
        const result = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
        tx.onerror = () => reject(tx.error);
      });
    };
    return {
      songs: () => run('songs', 'readonly', (s) => s.getAll()),
      putSongs: (songs) => run('songs', 'readwrite', (s) => songs.forEach((song) => s.put(song))),
      deleteSong: (id) => run('songs', 'readwrite', (s) => s.delete(id)),
      get: (key) => run('kv', 'readonly', (s) => s.get(key)),
      set: (key, value) => run('kv', 'readwrite', (s) => s.put(value, key)),
    };
  })();

  const state = {
    view: 'show',
    library: [],
    links: {},
    look: defaultLook(),
    lookVersion: 1,
    plans: [],
    planId: '',
    detail: null,
    rundown: [],
    selected: -1, // rundown index shown in the slide grid
    live: null, // { item, slide }
    black: false,
    editingId: null,
    editorDirty: false,
  };

  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const sortLibrary = () => state.library.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));

  // ---------------------------------------------------------------------------
  // Output windows
  const channel = new BroadcastChannel('weeklight-present-v1');
  let sentLook = 0;
  function liveSlide() {
    const live = state.live;
    return live ? state.rundown[live.item]?.slides[live.slide] || null : null;
  }
  function nextPosition(from, step) {
    // The next slide in the service, crossing into the next item with slides.
    let item = from ? from.item : Math.max(0, state.selected);
    let slide = from ? from.slide + step : step > 0 ? 0 : -1;
    for (let guard = 0; guard < 1000; guard++) {
      const entry = state.rundown[item];
      if (!entry) return null;
      if (slide >= 0 && slide < entry.slides.length) return { item, slide };
      item += step;
      const nextEntry = state.rundown[item];
      if (!nextEntry) return null;
      slide = step > 0 ? 0 : nextEntry.slides.length - 1;
    }
    return null;
  }
  function publish(force) {
    const slide = liveSlide();
    const nextPos = nextPosition(state.live, 1);
    const next = nextPos ? state.rundown[nextPos.item].slides[nextPos.slide] : null;
    const withLook = force || sentLook !== state.lookVersion;
    sentLook = state.lookVersion;
    channel.postMessage({
      type: 'state',
      look: withLook ? state.look : undefined,
      slide,
      next,
      black: state.black,
      itemTitle: state.live ? state.rundown[state.live.item]?.title : '',
    });
    paint(liveStage, { text: slide ? slide.text : '', look: state.look, black: state.black, clear: !slide });
    paint(nextStage, { text: next ? next.text : '', look: state.look, clear: !next });
    $('live-notes').textContent = slide?.notes || '';
    $('live-state').textContent = state.black ? '· black' : slide ? '' : '· clear';
    $('black').classList.toggle('active', state.black);
    markLive();
  }
  channel.onmessage = ({ data }) => {
    if (data && data.type === 'hello') publish(true);
  };

  async function openOutput(mode) {
    if (native) return native.postMessage({ open: mode });
    let features = 'popup,width=960,height=540';
    if (mode === 'audience' && 'getScreenDetails' in window) {
      try {
        const details = await window.getScreenDetails();
        const other = details.screens.find((s) => s !== details.currentScreen);
        if (other) features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
      } catch {}
    }
    const win = window.open(`output.html?mode=${mode}`, `weeklight-present-${mode}`, features);
    if (!win) toast('Allow pop-ups for this page to open the output window.');
  }

  // ---------------------------------------------------------------------------
  // Going live
  function goLive(item, slide) {
    state.live = { item, slide };
    state.black = false;
    if (state.selected !== item) selectItem(item);
    publish();
  }
  function step(direction) {
    const pos = nextPosition(state.live, direction);
    if (pos) goLive(pos.item, pos.slide);
  }
  function clearLive() {
    state.live = null;
    publish();
  }
  function markLive() {
    document.querySelectorAll('#slide-grid .slide.live').forEach((el) => el.classList.remove('live'));
    if (state.live && state.live.item === state.selected) {
      const el = document.querySelector(`#slide-grid .slide[data-index="${state.live.slide}"]`);
      if (el) {
        el.classList.add('live');
        el.scrollIntoView({ block: 'nearest' });
      }
    }
    document.querySelectorAll('#rundown li').forEach((li) => li.classList.toggle('live', state.live && Number(li.dataset.index) === state.live.item));
  }

  // ---------------------------------------------------------------------------
  // Rundown and slide grid
  function rebuildRundown() {
    if (!state.detail) {
      state.rundown = [];
    } else {
      const keepLive = state.live && state.rundown[state.live.item]?.id;
      state.rundown = buildRundown(state.detail, state.library, state.links);
      if (keepLive) {
        const index = state.rundown.findIndex((r) => r.id === keepLive);
        state.live = index >= 0 && state.live.slide < state.rundown[index].slides.length ? { item: index, slide: state.live.slide } : null;
      }
    }
    renderRundown();
    if (state.selected < 0 || state.selected >= state.rundown.length) {
      const firstWithSlides = state.rundown.findIndex((r) => r.slides.length);
      state.selected = firstWithSlides >= 0 ? firstWithSlides : state.rundown.findIndex((r) => r.kind !== 'header');
    }
    selectItem(state.selected);
    publish();
  }

  function itemStatus(entry) {
    if (entry.kind === 'header') return '';
    if (entry.slides.length) return entry.source === 'pco' ? 'pco' : 'ready';
    if (entry.kind === 'song') return 'missing';
    return 'empty';
  }
  const STATUS_TEXT = { ready: 'slides ready', pco: 'lyrics from Planning Center', missing: 'no lyrics found', empty: 'no slides' };

  function renderRundown() {
    const list = $('rundown');
    if (!state.rundown.length) {
      list.innerHTML = `<li class="empty-state">${state.detail ? 'This plan has no items.' : 'No plan loaded.'}</li>`;
      return;
    }
    list.innerHTML = state.rundown
      .map((entry, index) => {
        if (entry.kind === 'header') return `<li class="header" data-index="${index}">${esc(entry.title)}</li>`;
        const status = itemStatus(entry);
        const count = entry.slides.length ? `${entry.slides.length}` : '';
        return `<li class="item ${status}" data-index="${index}" tabindex="0" title="${esc(STATUS_TEXT[status])}"><i class="dot"></i><span class="title">${esc(entry.title)}${entry.keyName ? ` <small>${esc(entry.keyName)}</small>` : ''}</span><span class="count">${count}</span></li>`;
      })
      .join('');
    markLive();
    list.querySelectorAll('li.item').forEach((li) => li.classList.toggle('selected', Number(li.dataset.index) === state.selected));
  }

  function slideCard(slide, index, showGroup) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'slide';
    card.dataset.index = index;
    const label = document.createElement('span');
    label.className = 'slide-label';
    label.textContent = `${index + 1}${showGroup && slide.group ? ' · ' + slide.group : ''}`;
    if (slide.color) label.style.setProperty('--group', slide.color);
    const screen = document.createElement('div');
    screen.className = 'screen';
    card.append(screen, label);
    return { card, screen };
  }

  function renderGrid(container, slides, onClick) {
    release(container);
    container.innerHTML = '';
    const stages = [];
    slides.forEach((slide, index) => {
      const { card, screen } = slideCard(slide, index, true);
      if (onClick) card.addEventListener('click', () => onClick(index));
      else card.tabIndex = -1;
      container.append(card);
      stages.push([createStage(screen), slide]);
    });
    for (const [stage, slide] of stages) paint(stage, { text: slide.text, look: state.look, clear: !slide.text });
  }

  function selectItem(index) {
    state.selected = index;
    const entry = state.rundown[index];
    document.querySelectorAll('#rundown li.item').forEach((li) => li.classList.toggle('selected', Number(li.dataset.index) === index));
    const tools = $('item-tools');
    if (!entry) {
      $('item-kind').textContent = '';
      $('item-title').textContent = state.detail ? 'Choose an item' : 'Choose a plan';
      $('item-note').textContent = '';
      tools.hidden = true;
      renderGrid($('slide-grid'), []);
      return;
    }
    $('item-kind').textContent = entry.kind === 'song' ? `Song${entry.keyName ? ' · ' + entry.keyName : ''}` : 'Item';
    $('item-title').textContent = entry.title;
    tools.hidden = false;
    const linkedSong = entry.songId ? state.library.find((s) => s.id === entry.songId) : null;
    $('link-input').value = linkedSong ? linkedSong.title : '';
    $('link-description').hidden = !entry.description;
    $('item-edit').textContent = linkedSong ? 'Edit song' : entry.source === 'pco' ? 'Save to library' : 'Add lyrics';
    $('item-edit').hidden = entry.kind !== 'song' && !linkedSong;
    const notes = [];
    if (entry.source === 'missing') notes.push('No lyrics found for this song. Import it from ProPresenter in Library, add lyrics in Planning Center, or click Add lyrics.');
    if (entry.source === 'pco') notes.push('Lyrics come from Planning Center. Import the ProPresenter version to use its slides.');
    if (entry.source === 'none' && entry.kind !== 'song') notes.push('No slides. Pick a library presentation above, or use the description.');
    if (entry.description) notes.push(`Planning Center note: ${entry.description}`);
    $('item-note').textContent = notes.join('  ');
    renderGrid($('slide-grid'), entry.slides, (slide) => goLive(index, slide));
    markLive();
  }

  async function setLink(entry, value) {
    if (value === undefined) delete state.links[entry.key];
    else state.links[entry.key] = value;
    await db.set('links', state.links);
    rebuildRundown();
  }

  // ---------------------------------------------------------------------------
  // Planning Center
  const token = {
    get: () => localStorage.getItem(TOKEN_KEY) || '',
    set: (v) => localStorage.setItem(TOKEN_KEY, v),
    clear: () => localStorage.removeItem(TOKEN_KEY),
  };
  const pcoMessage = (text) => ($('pco-message').textContent = text || '');

  async function api(path, options = {}) {
    const response = await fetch(SERVICE + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token.get() ? { Authorization: `Bearer ${token.get()}` } : {}) },
    });
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) {
      token.clear();
      showPcoState();
    }
    if (!response.ok) throw Object.assign(new Error(body.error || `The Weeklight service returned ${response.status}.`), { status: response.status });
    return body;
  }

  function showPcoState() {
    const paired = Boolean(token.get());
    $('pco-unpaired').hidden = paired || !SERVICE;
    $('pco-paired').hidden = !paired;
    $('pco-connect').href = SERVICE + '/oauth/start';
    if (!SERVICE) pcoMessage('Open Weeklight Present from your Weeklight service address to use Planning Center.');
  }

  const planLabel = (p) => {
    const date = p.date ? new Date(p.date) : null;
    const day = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : p.dates || '';
    return `${day} · ${p.serviceType} · ${p.title}`;
  };

  function renderPlanSelect() {
    const select = $('plan-select');
    const options = [...state.plans];
    if (state.detail && !options.some((p) => p.id === state.detail.plan.id)) options.unshift({ ...state.detail.plan });
    select.innerHTML = options.length
      ? options.map((p) => `<option value="${esc(p.serviceTypeId)}:${esc(p.id)}">${esc(planLabel(p))}</option>`).join('')
      : '<option value="">No upcoming plans</option>';
    if (state.planId) select.value = state.planId;
  }

  async function loadPlans() {
    if (!token.get()) return;
    try {
      pcoMessage('Loading plans…');
      const { plans } = await api('/api/services/upcoming');
      state.plans = plans || [];
      pcoMessage('');
    } catch (error) {
      pcoMessage(state.detail ? `Offline: ${error.message}` : error.message);
    }
    if (!state.planId && state.plans[0]) state.planId = `${state.plans[0].serviceTypeId}:${state.plans[0].id}`;
    renderPlanSelect();
    if (state.planId) await loadPlan(state.planId);
  }

  async function loadPlan(planKey) {
    const [serviceType, plan] = planKey.split(':');
    if (!serviceType || !plan) return;
    state.planId = planKey;
    await db.set('planId', planKey);
    try {
      pcoMessage('Syncing plan…');
      const detail = await api(`/api/services/plan?serviceType=${encodeURIComponent(serviceType)}&plan=${encodeURIComponent(plan)}`);
      if (state.detail?.plan.id !== detail.plan.id) {
        state.selected = -1;
        state.live = null;
      }
      state.detail = detail;
      await db.set('plan', detail);
      pcoMessage('');
    } catch (error) {
      const cached = await db.get('plan');
      if (cached && `${cached.plan.serviceTypeId}:${cached.plan.id}` === planKey) {
        state.detail = cached;
        pcoMessage(`Couldn’t reach Planning Center (${error.message}). Showing the copy saved ${new Date(cached.syncedAt).toLocaleString()}.`);
      } else pcoMessage(error.message);
    }
    showPlanMeta();
    rebuildRundown();
  }

  function showPlanMeta() {
    const d = state.detail;
    $('plan-meta').innerHTML = d
      ? `${esc(d.plan.serviceType)} · ${esc(d.plan.dates)} · synced ${esc(new Date(d.syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))} · <a href="${esc(/^https:\/\/([a-z0-9-]+\.)*planningcenteronline\.com\//.test(d.plan.url) ? d.plan.url : 'https://services.planningcenteronline.com/')}" target="_blank" rel="noopener">Open in Planning Center</a>`
      : '';
  }

  $('pco-pair').addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = $('pco-code').value.trim();
    if (!code) return;
    try {
      const { token: deviceToken } = await api('/api/pair', { method: 'POST', body: JSON.stringify({ code }) });
      token.set(deviceToken);
      $('pco-code').value = '';
      pcoMessage('');
      showPcoState();
      await loadPlans();
    } catch (error) {
      pcoMessage(error.message);
    }
  });
  $('plan-select').addEventListener('change', (e) => loadPlan(e.target.value));
  $('plan-refresh').addEventListener('click', () => (state.plans.length ? loadPlan(state.planId) : loadPlans()));

  // ---------------------------------------------------------------------------
  // Item tools: choose where an item's slides come from
  const selectedEntry = () => state.rundown[state.selected];
  $('link-input').addEventListener('change', async (e) => {
    const entry = selectedEntry();
    const title = e.target.value.trim();
    if (!entry || !title) return;
    const song = state.library.find((s) => s.title === title) || state.library.find((s) => titleKey(s.title) === titleKey(title));
    if (song) await setLink(entry, song.id);
    else toast('No song with that title in the library.');
  });
  $('link-auto').addEventListener('click', () => selectedEntry() && setLink(selectedEntry(), undefined));
  $('link-none').addEventListener('click', () => selectedEntry() && setLink(selectedEntry(), '#none'));
  $('link-description').addEventListener('click', () => selectedEntry() && setLink(selectedEntry(), '#description'));
  $('item-edit').addEventListener('click', async () => {
    const entry = selectedEntry();
    if (!entry) return;
    if (entry.songId) return openEditor(entry.songId);
    const item = state.detail.items.find((i) => i.id === entry.id) || {};
    const base = entry.song || { title: item.song?.title || entry.title, author: item.song?.author || '', copyright: item.song?.copyright || '', ccli: item.song?.ccli || '', groups: [{ name: 'Verse 1', slides: [{ text: '', notes: '' }] }], arrangements: [] };
    const song = { ...base, id: newId(), source: entry.song ? 'Planning Center' : 'Typed in', updatedAt: Date.now() };
    delete song.warnings;
    await saveSongs([song]);
    openEditor(song.id);
  });

  // ---------------------------------------------------------------------------
  // Library
  function renderLibrary() {
    const query = titleKey($('song-search').value);
    const words = $('song-search').value.toLowerCase().trim();
    const shown = state.library.filter((s) => !query || titleKey(s.title).includes(query) || String(s.ccli) === words || (words.length > 3 && JSON.stringify(s.groups).toLowerCase().includes(words)));
    $('song-count').textContent = `${state.library.length} song${state.library.length === 1 ? '' : 's'}${shown.length !== state.library.length ? ` · ${shown.length} shown` : ''}`;
    $('song-list').innerHTML = shown
      .slice(0, 500)
      .map((s) => `<li><button type="button" data-id="${esc(s.id)}" class="${s.id === state.editingId ? 'selected' : ''}"><b>${esc(s.title)}</b><small>${esc([s.author, s.ccli && 'CCLI ' + s.ccli].filter(Boolean).join(' · '))}</small></button></li>`)
      .join('');
    $('song-titles').innerHTML = state.library.map((s) => `<option value="${esc(s.title)}"></option>`).join('');
  }

  async function saveSongs(songs) {
    await db.putSongs(songs);
    for (const song of songs) {
      const index = state.library.findIndex((s) => s.id === song.id);
      if (index >= 0) state.library[index] = song;
      else state.library.push(song);
    }
    sortLibrary();
    renderLibrary();
    rebuildRundown();
  }

  function openEditor(id) {
    if (state.editorDirty && !confirm('Discard your unsaved changes to this song?')) return;
    const song = state.library.find((s) => s.id === id);
    state.editingId = song ? song.id : null;
    state.editorDirty = false;
    $('song-text').disabled = !song;
    $('song-text').value = song ? formatSongText(song) : '';
    $('editor-title').textContent = song ? song.title : 'Choose a song';
    $('editor-tools').hidden = !song;
    $('editor-message').textContent = song && song.source ? `From ${song.source}.` : '';
    previewEditor();
    renderLibrary();
    if (state.view !== 'library') switchView('library');
  }

  function previewEditor() {
    const text = $('song-text').value;
    const song = text.trim() ? parseSongText(text) : { groups: [] };
    renderGrid($('song-preview'), songSlides(song));
  }
  let previewTimer;
  $('song-text').addEventListener('input', () => {
    state.editorDirty = true;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(previewEditor, 300);
  });

  async function saveEditor() {
    const existing = state.library.find((s) => s.id === state.editingId);
    if (!existing) return;
    const parsed = parseSongText($('song-text').value, existing.title);
    const song = { ...parsed, id: existing.id, source: parsed.source || existing.source || '', updatedAt: Date.now() };
    state.editorDirty = false;
    await saveSongs([song]);
    $('editor-title').textContent = song.title;
    $('editor-message').textContent = 'Saved.';
  }
  $('song-save').addEventListener('click', saveEditor);
  $('song-text').addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault();
      saveEditor();
    }
  });
  $('song-list').addEventListener('click', (e) => {
    const button = e.target.closest('button[data-id]');
    if (button) openEditor(button.dataset.id);
  });
  $('song-search').addEventListener('input', renderLibrary);
  $('song-new').addEventListener('click', async () => {
    const song = { id: newId(), title: 'New song', author: '', ccli: '', copyright: '', notes: '', source: 'Typed in', groups: [{ name: 'Verse 1', color: '', slides: [{ text: 'First line\nSecond line', notes: '' }] }], arrangements: [], updatedAt: Date.now() };
    await saveSongs([song]);
    openEditor(song.id);
  });
  $('song-delete').addEventListener('click', async () => {
    const song = state.library.find((s) => s.id === state.editingId);
    if (!song || !confirm(`Delete “${song.title}” from the library?`)) return;
    await db.deleteSong(song.id);
    state.library = state.library.filter((s) => s.id !== song.id);
    state.editorDirty = false;
    openEditor(null);
    rebuildRundown();
  });

  const fileName = (title) => String(title).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim().slice(0, 120) || 'Untitled';
  function download(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  $('song-export').addEventListener('click', () => {
    const song = state.library.find((s) => s.id === state.editingId);
    if (song) download(`${fileName(song.title)}.txt`, formatSongText(song), 'text/plain;charset=utf-8');
  });
  $('export-all').addEventListener('click', () => {
    if (!state.library.length) return toast('The library is empty.');
    const used = new Set();
    const entries = state.library.map((song) => {
      let name = fileName(song.title);
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${fileName(song.title)} (${n})`;
      used.add(name.toLowerCase());
      return { name: `Weeklight Songs/${name}.txt`, data: formatSongText(song) };
    });
    download('Weeklight Songs.zip', writeZip(entries), 'application/zip');
  });

  // Importing ProPresenter files and song text files
  const inflateRaw = async (bytes) => {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  async function importFiles(files) {
    const report = $('import-report');
    report.innerHTML = '<p>Importing…</p>';
    const converted = [];
    const problems = [];
    for (const file of files) {
      try {
        if (/\.txt$/i.test(file.name)) {
          converted.push({ file: file.name, song: parseSongText(await file.text(), file.name.replace(/\.txt$/i, '')) });
        } else {
          const { songs, errors } = await convertProPresenter(file.name, new Uint8Array(await file.arrayBuffer()), { inflateRaw });
          converted.push(...songs);
          problems.push(...errors);
        }
      } catch (error) {
        problems.push({ file: file.name, error: error.message || String(error) });
      }
    }
    // A song already in the library (same CCLI number, or same title) is updated in place.
    let updated = 0;
    const toSave = [];
    const notes = [];
    for (const { file, song } of converted) {
      if (!song.groups.length) {
        problems.push({ file, error: 'No text slides found.' });
        continue;
      }
      const match = findSong([...state.library, ...toSave], { ccli: song.ccli, title: song.title });
      if (match) updated++;
      const { warnings = [], ...clean } = song;
      if (warnings.length) notes.push(`${song.title}: ${warnings.join(' ')}`);
      const saved = { ...clean, id: match ? match.id : newId(), updatedAt: Date.now() };
      const at = toSave.findIndex((s) => s.id === saved.id);
      if (at >= 0) toSave[at] = saved;
      else toSave.push(saved);
    }
    if (toSave.length) await saveSongs(toSave);
    report.innerHTML =
      `<p><b>${toSave.length} song${toSave.length === 1 ? '' : 's'} imported</b>${updated ? ` (${updated} updated)` : ''}.</p>` +
      (problems.length ? `<details open><summary>${problems.length} skipped</summary><ul>${problems.map((p) => `<li>${esc(p.file)}: ${esc(p.error)}</li>`).join('')}</ul></details>` : '') +
      (notes.length ? `<details><summary>${notes.length} note${notes.length === 1 ? '' : 's'}</summary><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : '');
  }
  $('import-input').addEventListener('change', (e) => {
    importFiles([...e.target.files]);
    e.target.value = '';
  });
  let dragDepth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    $('drop-overlay').hidden = false;
  });
  document.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    if (--dragDepth <= 0) $('drop-overlay').hidden = true;
  });
  document.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    $('drop-overlay').hidden = true;
    switchView('library');
    importFiles([...e.dataTransfer.files]);
  });

  // ---------------------------------------------------------------------------
  // Look
  const lookForm = $('look-form');
  $('look-font').innerHTML = Object.keys(FONTS).map((f) => `<option>${esc(f)}</option>`).join('');
  function fillLookForm() {
    for (const el of lookForm.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') el.checked = Boolean(state.look[el.name]);
      else el.value = state.look[el.name];
    }
    $('size-out').textContent = `${state.look.size}px`;
    paint(lookStage, { text: 'Amazing grace how sweet the sound\nThat saved a wretch like me', look: state.look });
  }
  async function saveLook() {
    state.lookVersion++;
    await db.set('look', state.look);
    fillLookForm();
    publish();
    if (state.selected >= 0) selectItem(state.selected);
  }
  lookForm.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.name) return;
    state.look[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'range' || el.name === 'weight' ? Number(el.value) : el.value;
    saveLook();
  });
  $('look-image').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return toast('Choose a picture under 8 MB.');
    const reader = new FileReader();
    reader.onload = () => {
      state.look.image = reader.result;
      saveLook();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });
  $('look-clear-image').addEventListener('click', () => {
    state.look.image = '';
    saveLook();
  });
  $('look-reset').addEventListener('click', () => {
    state.look = defaultLook();
    saveLook();
  });

  // ---------------------------------------------------------------------------
  // Views, keys, messages
  function switchView(view) {
    state.view = view;
    for (const name of ['show', 'library', 'look']) $(`view-${name}`).hidden = name !== view;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'look') fillLookForm();
  }
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));

  $('rundown').addEventListener('click', (e) => {
    const li = e.target.closest('li.item');
    if (li) selectItem(Number(li.dataset.index));
  });
  $('rundown').addEventListener('dblclick', (e) => {
    const li = e.target.closest('li.item');
    if (li && state.rundown[li.dataset.index]?.slides.length) goLive(Number(li.dataset.index), 0);
  });
  $('next').addEventListener('click', () => step(1));
  $('prev').addEventListener('click', () => step(-1));
  $('clear').addEventListener('click', clearLive);
  $('black').addEventListener('click', () => {
    state.black = !state.black;
    publish();
  });
  $('open-audience').addEventListener('click', () => openOutput('audience'));
  $('open-stage').addEventListener('click', () => openOutput('stage'));

  document.addEventListener('keydown', (e) => {
    if (state.view !== 'show' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest('input, textarea, select')) return;
    const key = e.key;
    if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown' || key === ' ') step(1);
    else if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') step(-1);
    else if (key === 'Escape') clearLive();
    else if (key === 'b' || key === 'B') $('black').click();
    else return;
    e.preventDefault();
  });

  let toastTimer;
  function toast(text) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.append(el);
    }
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 4000);
  }

  window.addEventListener('beforeunload', (e) => {
    if (state.editorDirty) e.preventDefault();
  });

  // ---------------------------------------------------------------------------
  // Start
  const liveStage = createStage($('live-screen'));
  const nextStage = createStage($('next-screen'));
  const lookStage = createStage($('look-screen'));

  (async () => {
    try {
      state.library = (await db.songs()) || [];
      sortLibrary();
      state.links = (await db.get('links')) || {};
      state.look = { ...defaultLook(), ...((await db.get('look')) || {}) };
      state.planId = (await db.get('planId')) || '';
      const cached = await db.get('plan');
      if (cached && `${cached.plan.serviceTypeId}:${cached.plan.id}` === state.planId) state.detail = cached;
    } catch (error) {
      toast(`This browser can’t store the song library (${error.message}).`);
    }
    renderLibrary();
    showPcoState();
    showPlanMeta();
    renderPlanSelect();
    rebuildRundown();
    await loadPlans();
  })();

  if (!native && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
