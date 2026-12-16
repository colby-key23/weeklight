// The audience screen (projector/TV) and the stage screen (confidence monitor).
// Both follow the operator window through a BroadcastChannel; no network needed.
(() => {
  'use strict';
  const mode = new URLSearchParams(location.search).get('mode') === 'stage' ? 'stage' : 'audience';
  const channel = new BroadcastChannel('weeklight-present-v1');
  const hint = document.getElementById('output-hint');
  document.title = `Weeklight Present · ${mode === 'stage' ? 'Stage' : 'Audience'}`;

  let look = null;
  let stage = null;
  const els = {};
  if (mode === 'audience') stage = WLRender.createStage(document.getElementById('audience'));
  else {
    document.getElementById('audience').hidden = true;
    document.getElementById('stage').hidden = false;
    for (const id of ['stage-item', 'stage-clock', 'stage-group', 'stage-current', 'stage-next', 'stage-notes']) els[id] = document.getElementById(id);
    const tick = () => (els['stage-clock'].textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    tick();
    setInterval(tick, 1000);
  }

  channel.onmessage = ({ data }) => {
    if (!data || data.type !== 'state') return;
    hint.hidden = true;
    if (data.look) look = data.look;
    if (mode === 'audience') {
      WLRender.paint(stage, { text: data.slide ? data.slide.text : '', look, black: data.black, clear: !data.slide });
    } else {
      els['stage-item'].textContent = data.itemTitle || '';
      els['stage-group'].textContent = data.slide && data.slide.group ? data.slide.group : 'Now';
      els['stage-current'].textContent = data.black ? '(black)' : data.slide ? data.slide.text : '';
      els['stage-next'].textContent = data.next ? (data.next.group && data.next.first ? `[${data.next.group}]  ` : '') + data.next.text : '';
      els['stage-notes'].textContent = data.slide && data.slide.notes ? data.slide.notes : '';
    }
  };
  channel.postMessage({ type: 'hello', mode });

  // Full screen on double-click or F; hide the pointer when it stops moving.
  const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  document.addEventListener('dblclick', toggleFullscreen);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  });
  let idle;
  document.addEventListener('mousemove', () => {
    document.body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.add('idle'), 2000);
  });
})();
