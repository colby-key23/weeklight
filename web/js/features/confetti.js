// A short confetti burst, used when a yearly goal is checked off.
// window.WeeklightConfetti(element?) bursts from the element (or the top middle of the window).
(() => {
  const COLORS = ['#a78bfa', '#7c3aed', '#facc15', '#34d399', '#60a5fa', '#f472b6', '#fb923c', '#ffffff'];
  window.WeeklightConfetti = (from) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = from?.getBoundingClientRect?.();
    const ox = rect && rect.width ? rect.left + rect.width / 2 : innerWidth / 2;
    const oy = rect && rect.width ? rect.top + rect.height / 2 : innerHeight / 4;
    const canvas = document.createElement('canvas');
    canvas.className = 'weeklight-confetti';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647';
    const ratio = devicePixelRatio || 1;
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const pieces = Array.from({ length: 160 }, () => {
      const angle = Math.random() * Math.PI * 2,
        speed = 4 + Math.random() * 9;
      return {
        x: ox,
        y: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 6,
        w: 6 + Math.random() * 6,
        h: 3 + Math.random() * 5,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.4,
        color: COLORS[(Math.random() * COLORS.length) | 0],
      };
    });
    const start = performance.now(),
      LIFE = 2200;
    const frame = (now) => {
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - LIFE * 0.6) / (LIFE * 0.4));
      for (const p of pieces) {
        p.vy += 0.32;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (t < LIFE) requestAnimationFrame(frame);
      else canvas.remove();
    };
    requestAnimationFrame(frame);
  };
})();
