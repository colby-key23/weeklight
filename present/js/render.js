// Draws one slide. The same code draws thumbnails, the operator's preview and the audience screen,
// so what the operator sees is what the room sees. Slides are laid out at 1920×1080 and scaled.
(function (root) {
  'use strict';
  const W = 1920;
  const H = 1080;

  const FONTS = {
    'Helvetica Neue': '"Helvetica Neue", Helvetica, Arial, sans-serif',
    Arial: 'Arial, Helvetica, sans-serif',
    Avenir: 'Avenir, "Avenir Next", "Segoe UI", sans-serif',
    'Gill Sans': '"Gill Sans", "Gill Sans MT", Calibri, sans-serif',
    Futura: 'Futura, "Century Gothic", sans-serif',
    Verdana: 'Verdana, Geneva, sans-serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    Palatino: 'Palatino, "Palatino Linotype", "Book Antiqua", serif',
    'System UI': 'system-ui, -apple-system, "Segoe UI", sans-serif',
  };

  const defaultLook = () => ({
    font: 'Helvetica Neue',
    weight: 600,
    size: 100,
    color: '#ffffff',
    background: '#000000',
    image: '',
    dim: 0.35,
    shadow: true,
    uppercase: false,
    position: 'middle', // middle | lower (lower third, for livestreams)
  });

  const observer =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) =>
          entries.forEach((e) => {
            const stage = e.target.__wlStage;
            if (!stage) return;
            scale(stage);
            // Text drawn while hidden could not be measured; fit it now.
            if (stage.pending && stage.box.clientHeight) {
              fit(stage, stage.pending);
              stage.pending = 0;
            }
          }),
        )
      : null;

  function scale(stage) {
    const host = stage.host;
    const s = Math.min(host.clientWidth / W, host.clientHeight / H) || 0;
    stage.el.style.transform = `translate(${(host.clientWidth - W * s) / 2}px, ${(host.clientHeight - H * s) / 2}px) scale(${s})`;
  }

  // host: an element sized by CSS; the slide is fitted inside it.
  function createStage(host) {
    host.classList.add('wl-host');
    host.innerHTML = '<div class="wl-stage"><div class="wl-bg"></div><div class="wl-dim"></div><div class="wl-box"><div class="wl-text"></div></div><div class="wl-black"></div></div>';
    const stage = {
      host,
      el: host.firstChild,
      bg: host.querySelector('.wl-bg'),
      dim: host.querySelector('.wl-dim'),
      box: host.querySelector('.wl-box'),
      text: host.querySelector('.wl-text'),
      black: host.querySelector('.wl-black'),
      last: null,
    };
    host.__wlStage = stage;
    if (observer) observer.observe(host);
    scale(stage);
    return stage;
  }

  function applyLook(stage, look) {
    const l = { ...defaultLook(), ...(look || {}) };
    const s = stage.el.style;
    s.background = l.background;
    stage.bg.style.backgroundImage = l.image ? `url("${l.image}")` : 'none';
    stage.dim.style.opacity = l.image ? String(l.dim) : '0';
    const t = stage.text.style;
    t.fontFamily = FONTS[l.font] || FONTS['Helvetica Neue'];
    t.fontWeight = String(l.weight);
    t.color = l.color;
    t.textTransform = l.uppercase ? 'uppercase' : 'none';
    t.textShadow = l.shadow ? '0 4px 18px rgba(0,0,0,.75), 0 2px 4px rgba(0,0,0,.6)' : 'none';
    stage.box.classList.toggle('lower', l.position === 'lower');
    return l;
  }

  // Largest font size (up to look.size) at which the text fits the box.
  function fit(stage, max) {
    const box = stage.box;
    const text = stage.text;
    const fits = (size) => {
      text.style.fontSize = size + 'px';
      return text.scrollHeight <= box.clientHeight && text.scrollWidth <= box.clientWidth;
    };
    if (fits(max)) return;
    let lo = 20;
    let hi = max;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    text.style.fontSize = lo + 'px';
  }

  // state: { text, look, black, clear }
  function paint(stage, state) {
    const look = applyLook(stage, state.look);
    const text = state.clear ? '' : String(state.text || '');
    const key = text + '\u0000' + JSON.stringify([look.font, look.weight, look.size, look.uppercase, look.position]);
    stage.black.classList.toggle('on', Boolean(state.black));
    if (stage.last === key) return;
    stage.last = key;
    stage.text.textContent = text;
    stage.pending = 0;
    if (!text) return;
    if (stage.box.clientHeight) fit(stage, look.size);
    else stage.pending = look.size;
  }

  // Stop tracking every slide inside container (call before replacing its contents).
  function release(container) {
    if (!observer) return;
    container.querySelectorAll('.wl-host').forEach((host) => {
      observer.unobserve(host);
      host.__wlStage = null;
    });
  }

  root.WLRender = { createStage, paint, release, defaultLook, FONTS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
