(() => {
  const SERVICE = window.WEEKLIGHT_CONFIG.serviceOrigin;
  if (!SERVICE) return;
  const TOKEN_KEY = 'weeklight-planner-device-token-v1';
  const BASE_KEY = 'weeklight-cloud-sync-base-v1';
  const REVISION_KEY = 'weeklight-cloud-sync-revision-v1';
  const KEYS = [
    'weeklight-planner-v1',
    'weeklight-weekly-tasks-v1',
    'weeklight-email-review-v1',
    'weeklight-email-review-history-v1',
    'weeklight-email-ignored-v1',
    'weeklight-email-imported-v1',
    'weeklight-email-trash-v1',
    'weeklight-multi-day-events-v1',
    'weeklight-new-songs-v1',
  ];
  const schoolIds = new Set([
    'seed-mon-paper',
    'seed-mon-discussion',
    'seed-tue-essay',
    'seed-tue-upload',
    'seed-wed-final',
  ]);
  const schoolWords =
    /\b(?:school|schoolwork|college|university|campus|student|homework|coursework|course|classes?|classwork|assignments?|semester|syllabus|lectures?|exams?|midterms?|quizzes|professor|tuition|essays?|canvas|academic|grades?)\b|\bunit\s*\d+\b|discussion\s+(?:post|board)\b|theology project submission/i;
  let revision = Number(localStorage.getItem(REVISION_KEY) || 0);
  let base = readJson(BASE_KEY, {});
  let applying = false;
  let busy = false;
  let queued = false;
  let poll = null;

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
    } catch {
      return fallback;
    }
  }
  function snapshot() {
    const data = {};
    for (const key of KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) data[key] = value;
    }
    return data;
  }
  function encodeSnapshot() {
    const data = {};
    for (const key of KEYS) {
      const value = localStorage.getItem(key);
      if (value === null) continue;
      try {
        data[key] = JSON.parse(value);
      } catch {
        // A value that isn't valid JSON (for example the text "undefined" left by an
        // older version) is dropped instead of stopping sync.
        localStorage.removeItem(key);
      }
    }
    return data;
  }
  function cleanData(data) {
    const out = { ...(data || {}) };
    const planner = out['weeklight-planner-v1'];
    if (planner) {
      for (const key of ['blocks', 'goals', 'yearlyGoals', 'reminders'])
        if (Array.isArray(planner[key]))
          planner[key] = planner[key].filter(
            (item) =>
              !schoolIds.has(String(item?.id || '')) &&
              !['title', 'name', 'notes', 'description', 'category'].some((field) =>
                schoolWords.test(String(item?.[field] || '')),
              ),
          );
    }
    const tasks = out['weeklight-weekly-tasks-v1'];
    if (tasks && Array.isArray(tasks.tasks)) {
      const removed = new Set(
        tasks.tasks
          .filter((item) => schoolWords.test(String(item?.title || '')))
          .map((item) => String(item.id)),
      );
      tasks.tasks = tasks.tasks.filter((item) => !removed.has(String(item.id)));
      for (const week of Object.keys(tasks.completedByWeek || {}))
        tasks.completedByWeek[week] = (tasks.completedByWeek[week] || []).filter(
          (id) => !removed.has(String(id)),
        );
    }
    return out;
  }
  function persistMeta(data, rev) {
    base = data || {};
    revision = Number(rev || 0);
    try {
      localStorage.setItem(BASE_KEY, JSON.stringify(base));
      localStorage.setItem(REVISION_KEY, String(revision));
    } catch {}
  }
  function hasToken() {
    return Boolean(localStorage.getItem(TOKEN_KEY));
  }
  async function api(method = 'GET', body) {
    const headers = new Headers({ Authorization: 'Bearer ' + localStorage.getItem(TOKEN_KEY) });
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(SERVICE + '/api/planner/state', {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok)
      throw Object.assign(new Error(result.error || 'Planner sync failed.'), {
        status: response.status,
        data: result,
      });
    return result;
  }
  function mergeArray(key, baseArr, localArr, remoteArr) {
    const idOf = (item) => String(item?.id || item?.messageId || '');
    if (![baseArr, localArr, remoteArr].every(Array.isArray)) return localArr;
    const b = new Map(baseArr.map((x) => [idOf(x), x])),
      l = new Map(localArr.map((x) => [idOf(x), x])),
      r = new Map(remoteArr.map((x) => [idOf(x), x]));
    const ids = new Set([...b.keys(), ...l.keys(), ...r.keys()]);
    const out = [];
    for (const id of ids) {
      const had = b.has(id),
        hasL = l.has(id),
        hasR = r.has(id);
      if ((had && !hasL) || (had && !hasR)) continue;
      if (hasL && hasR) {
        const localChanged = JSON.stringify(l.get(id)) !== JSON.stringify(b.get(id));
        const remoteChanged = JSON.stringify(r.get(id)) !== JSON.stringify(b.get(id));
        out.push(localChanged || !remoteChanged ? l.get(id) : r.get(id));
      } else if (hasL) out.push(l.get(id));
      else if (hasR) out.push(r.get(id));
    }
    return out;
  }
  function mergeValue(key, baseValue, localValue, remoteValue) {
    if (key === 'weeklight-planner-v1') {
      const out = { ...(remoteValue || {}), ...(localValue || {}) };
      for (const collection of ['blocks', 'goals', 'yearlyGoals', 'reminders'])
        out[collection] = mergeArray(
          key,
          baseValue?.[collection] || [],
          localValue?.[collection] || [],
          remoteValue?.[collection] || [],
        );
      return out;
    }
    if (key === 'weeklight-multi-day-events-v1' && Array.isArray(localValue) && Array.isArray(remoteValue))
      return mergeArray(key, baseValue || [], localValue, remoteValue);
    if (key === 'weeklight-weekly-tasks-v1') {
      const out = { ...(remoteValue || {}), ...(localValue || {}) };
      out.tasks = mergeArray(key, baseValue?.tasks || [], localValue?.tasks || [], remoteValue?.tasks || []);
      out.completedByWeek = {
        ...(remoteValue?.completedByWeek || {}),
        ...(localValue?.completedByWeek || {}),
      };
      return out;
    }
    if (Array.isArray(localValue) && Array.isArray(remoteValue))
      return mergeArray(key, baseValue || [], localValue, remoteValue);
    if (JSON.stringify(localValue) === JSON.stringify(baseValue)) return remoteValue;
    return localValue;
  }
  function applyData(data) {
    applying = true;
    window.WeeklightSyncApplying = true; // tells undo history these changes came from another device
    try {
      for (const key of KEYS) {
        if (Object.hasOwn(data || {}, key) && data[key] !== undefined) localStorage.setItem(key, JSON.stringify(data[key]));
        else localStorage.removeItem(key);
      }
    } finally {
      applying = false;
      window.WeeklightSyncApplying = false;
    }
  }
  async function push() {
    if (!hasToken() || busy) return;
    busy = true;
    try {
      const data = cleanData(encodeSnapshot());
      try {
        const result = await api('PUT', { revision, data });
        persistMeta(data, result.revision);
        window.WeeklightPlanner?.toast('Weeklight synced');
      } catch (error) {
        if (error.status !== 409) throw error;
        const remote = await api();
        const local = cleanData(encodeSnapshot());
        const merged = {};
        for (const key of KEYS) {
          const value = mergeValue(key, base[key], local[key], remote.data?.[key]);
          if (value !== undefined) merged[key] = value;
        }
        const sanitized = cleanData(merged);
        const changed = JSON.stringify(sanitized) !== JSON.stringify(local);
        applyData(sanitized);
        const result = await api('PUT', { revision: remote.revision, data: sanitized });
        persistMeta(sanitized, result.revision);
        if (changed) window.location.reload();
      }
    } catch (error) {
      window.WeeklightPlanner?.toast(error.message || 'Weeklight sync paused');
    } finally {
      busy = false;
      if (queued) {
        queued = false;
        push();
      }
    }
  }
  function schedulePush() {
    if (applying || !hasToken()) return;
    queued = true;
    clearTimeout(schedulePush.timer);
    schedulePush.timer = setTimeout(() => {
      queued = false;
      push();
    }, 700);
  }
  async function syncFromCloud() {
    if (!hasToken() || busy) return;
    busy = true;
    try {
      const remote = await api();
      if (remote.data) {
        const local = cleanData(encodeSnapshot());
        const merged = {};
        if (!Object.keys(base).length) Object.assign(merged, remote.data);
        else
          for (const key of KEYS) {
            const value = mergeValue(key, base[key], local[key], remote.data[key]);
            if (value !== undefined) merged[key] = value;
          }
        const sanitized = cleanData(merged);
        const changed = JSON.stringify(sanitized) !== JSON.stringify(local);
        if (changed) applyData(sanitized);
        if (JSON.stringify(sanitized) !== JSON.stringify(remote.data)) {
          const result = await api('PUT', { revision: remote.revision, data: sanitized });
          persistMeta(sanitized, result.revision);
        } else persistMeta(remote.data, remote.revision);
        if (changed) window.location.reload();
      } else {
        const data = cleanData(encodeSnapshot());
        const changed = JSON.stringify(data) !== JSON.stringify(encodeSnapshot());
        if (changed) applyData(data);
        const result = await api('PUT', { revision: 0, data });
        persistMeta(data, result.revision);
        if (changed) window.location.reload();
      }
    } catch (error) {
      window.WeeklightPlanner?.toast(error.message || 'Couldn’t sync Weeklight');
    } finally {
      busy = false;
    }
  }
  const originalSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    originalSet.call(this, key, value);
    if (this === localStorage && KEYS.includes(String(key))) schedulePush();
  };
  window.addEventListener('weeklight-planner-paired', () => {
    revision = 0;
    syncFromCloud();
    startPolling();
  });
  function startPolling() {
    if (poll) return;
    poll = setInterval(async () => {
      if (document.visibilityState === 'visible' && !busy && hasToken()) {
        try {
          const remote = await api();
          if (Number(remote.revision) > revision) {
            persistMeta(base, revision);
            await syncFromCloud();
          }
        } catch {}
      }
    }, 30000);
  }
  const token = hasToken();
  const syncDot = document.querySelector('.sync-mark');
  if (syncDot && token) {
    const textNode = [...syncDot.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
    if (textNode) textNode.nodeValue = ' Synced across your devices';
  }
  if (token) {
    syncFromCloud();
    startPolling();
  }
})();
