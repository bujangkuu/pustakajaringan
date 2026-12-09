// ============================================================================
// PUSTAKA JARINGAN — Woodcut / Zine Custom Cursor Trail (HTML5 Canvas, 60fps)
// Zero external requests, CSP-safe, Desktop-only, prefers-reduced-motion safe,
// active across all Pustaka Jaringan pages (public, login, admin CMS, reader).
// ============================================================================

(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. Desktop-only & Accessibility guards
  const isTouchDevice =
    window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const hasFineHover =
    !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reducedMotionMq =
    window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  if (isTouchDevice || !hasFineHover) return;
  if (reducedMotionMq && reducedMotionMq.matches) return;

  const MAX_PARTICLES = 20;
  const DIST_THRESHOLD = 46; // px of mouse travel per particle
  const PALETTE = {
    terracotta: '#B8432E',
    olive: '#4A5D3B',
    ochre: '#D99B38',
    charcoal: '#1F1E1C',
    cream: '#F4EFE6',
    darkFill: '#22201D',
  };

  // Create full-viewport overlay canvas
  const canvas = document.createElement('canvas');
  canvas.id = 'pj-cursor-trail';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '9999';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }

  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize, { passive: true });

  function isDarkMode() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function shouldPauseAt() {
    if (reducedMotionMq && reducedMotionMq.matches) return true;
    return false;
  }

  // --------------------------------------------------------------------------
  // 6 Linocut / Woodcut Micro-Icons drawn in normalized [-10..10] coordinates
  // --------------------------------------------------------------------------
  function drawIcon(c, type, dark) {
    const ink = dark ? PALETTE.cream : PALETTE.charcoal;
    const paper = dark ? PALETTE.darkFill : PALETTE.cream;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    switch (type) {
      case 0: {
        // 1. Buku Mini (open book with terracotta cover)
        c.fillStyle = PALETTE.terracotta;
        c.strokeStyle = ink;
        c.lineWidth = 1.3;
        c.beginPath();
        c.moveTo(-9, -4);
        c.lineTo(0, -2);
        c.lineTo(9, -4);
        c.lineTo(8, 7);
        c.lineTo(0, 9);
        c.lineTo(-8, 7);
        c.closePath();
        c.fill();
        c.stroke();

        // Inner open pages
        c.fillStyle = paper;
        c.beginPath();
        c.moveTo(-7.5, -5.5);
        c.quadraticCurveTo(-3.5, -6.5, 0, -3.5);
        c.quadraticCurveTo(3.5, -6.5, 7.5, -5.5);
        c.lineTo(6.8, 5.2);
        c.quadraticCurveTo(3.5, 4.2, 0, 6.8);
        c.quadraticCurveTo(-3.5, 4.2, -6.8, 5.2);
        c.closePath();
        c.fill();
        c.stroke();

        // Center spine & tiny page lines
        c.beginPath();
        c.moveTo(0, -3.5);
        c.lineTo(0, 6.8);
        c.moveTo(-5, -1.8);
        c.lineTo(-2, -1);
        c.moveTo(-5, 1.2);
        c.lineTo(-2, 2);
        c.moveTo(2, -1);
        c.lineTo(5, -1.8);
        c.moveTo(2, 2);
        c.lineTo(5, 1.2);
        c.stroke();
        break;
      }

      case 1: {
        // 2. Simpul Jejaring (3-4 nodes & connecting lines)
        c.strokeStyle = ink;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-6, -6);
        c.lineTo(6, 5);
        c.moveTo(6, -5);
        c.lineTo(-5, 5);
        c.moveTo(-5, 5);
        c.lineTo(6, 5);
        c.stroke();

        const nodes = [
          { x: -6, y: -6, r: 2.2, col: ink },
          { x: 6, y: -5, r: 2.8, col: PALETTE.terracotta },
          { x: -5, y: 5, r: 2.1, col: PALETTE.ochre },
          { x: 6, y: 5, r: 2.7, col: PALETTE.olive },
        ];
        for (const n of nodes) {
          c.fillStyle = n.col;
          c.beginPath();
          c.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
        break;
      }

      case 2: {
        // 3. Pita Film (celluloid strip with olive & ochre frames)
        c.fillStyle = ink;
        c.strokeStyle = ink;
        c.lineWidth = 1.1;
        c.fillRect(-9, -6, 18, 12);

        // Inner ochre center frame + olive side frames
        c.fillStyle = PALETTE.ochre;
        c.fillRect(-4, -3.5, 8, 7);
        c.fillStyle = PALETTE.olive;
        c.fillRect(-8, -3.5, 3, 7);
        c.fillRect(5, -3.5, 3, 7);

        // Sprocket holes top & bottom
        c.fillStyle = paper;
        for (let sx = -7.5; sx <= 6.5; sx += 3.5) {
          c.fillRect(sx, -5.2, 1.6, 1.1);
          c.fillRect(sx, 4.1, 1.6, 1.1);
        }
        break;
      }

      case 3: {
        // 4. Daun Zaitun (olive sprig)
        c.strokeStyle = ink;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-8, 7);
        c.quadraticCurveTo(-1, 1, 7, -7);
        c.stroke();

        const leaves = [
          { x: -3, y: 2, a: -0.9 },
          { x: 1, y: -1.5, a: -1.1 },
          { x: 5.5, y: -5.5, a: -0.6 },
          { x: 0.5, y: 3.5, a: 0.3 },
          { x: 4.5, y: 0, a: 0.2 },
        ];
        c.fillStyle = PALETTE.olive;
        c.lineWidth = 1.1;
        for (const lf of leaves) {
          c.save();
          c.translate(lf.x, lf.y);
          c.rotate(lf.a);
          c.beginPath();
          c.ellipse(0, 0, 3.6, 1.7, 0, 0, Math.PI * 2);
          c.fill();
          c.stroke();
          c.restore();
        }
        break;
      }

      case 4: {
        // 5. Serpihan Kertas (floating zine sheet)
        c.fillStyle = paper;
        c.strokeStyle = ink;
        c.lineWidth = 1.35;
        c.beginPath();
        c.moveTo(-4, -8);
        c.lineTo(7, -5);
        c.quadraticCurveTo(4, 2, 1, 8);
        c.lineTo(-8, 4);
        c.quadraticCurveTo(-5, -2, -4, -8);
        c.closePath();
        c.fill();
        c.stroke();

        // Tiny text lines
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(-2, -3.5);
        c.lineTo(3.5, -2);
        c.moveTo(-3.2, -0.5);
        c.lineTo(2.4, 1);
        c.moveTo(-4.5, 2.5);
        c.lineTo(0.8, 3.8);
        c.stroke();
        break;
      }

      case 5:
      default: {
        // 6. Percikan Cahaya (ochre 4-point starburst)
        c.fillStyle = PALETTE.ochre;
        c.strokeStyle = ink;
        c.lineWidth = 1.25;
        c.beginPath();
        c.moveTo(0, -6);
        c.quadraticCurveTo(1, -1, 6, 0);
        c.quadraticCurveTo(1, 1, 0, 6);
        c.quadraticCurveTo(-1, 1, -6, 0);
        c.quadraticCurveTo(-1, -1, 0, -6);
        c.closePath();
        c.fill();
        c.stroke();

        // Radiating ochre ticks
        c.strokeStyle = PALETTE.ochre;
        c.lineWidth = 1.2;
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          c.beginPath();
          c.moveTo(Math.cos(ang) * 7.2, Math.sin(ang) * 7.2);
          c.lineTo(Math.cos(ang) * 9.6, Math.sin(ang) * 9.6);
          c.stroke();
        }
        break;
      }
    }
  }

  // --------------------------------------------------------------------------
  // Particle Pool & 60fps rAF Loop (auto-stops when idle)
  // --------------------------------------------------------------------------
  const particles = [];
  let rafId = 0;
  let lastX = null;
  let lastY = null;
  let nextType = 0;

  function spawnParticle(x, y) {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    const now = performance.now();
    const angleDeg = (Math.random() * 40 - 20); // -20deg to +20deg
    particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 0.75,
      vy: -(0.45 + Math.random() * 0.45),
      size: 15 + Math.random() * 5, // 15px–20px
      rot: (angleDeg * Math.PI) / 180,
      vrot: (Math.random() - 0.5) * 0.025,
      type: nextType % 6,
      born: now,
      life: 680 + Math.random() * 120, // 680ms–800ms
    });
    nextType = (nextType + 1) % 6;

    if (!rafId) {
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const dark = isDarkMode();

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      const age = now - p.born;
      if (age >= p.life) {
        particles.splice(i, 1);
        continue;
      }

      const progress = age / p.life; // 0 -> 1
      const easeOut = 1 - (1 - progress) * (1 - progress);
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;

      const opacity = 0.9 * (1 - easeOut);
      const scale = (p.size / 20) * (1 - progress * 0.42);

      ctx.save();
      ctx.globalAlpha = Math.max(0, opacity);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(scale, scale);
      drawIcon(ctx, p.type, dark);
      ctx.restore();
    }

    if (particles.length > 0) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  }

  window.addEventListener(
    'mousemove',
    (e) => {
      if (shouldPauseAt(e.target)) {
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      if (lastX === null || lastY === null) {
        lastX = e.clientX;
        lastY = e.clientY;
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (dx * dx + dy * dy >= DIST_THRESHOLD * DIST_THRESHOLD) {
        spawnParticle(e.clientX, e.clientY);
        lastX = e.clientX;
        lastY = e.clientY;
      }
    },
    { passive: true }
  );

  // Clear trail smoothly when tab loses visibility
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && particles.length > 0) {
      particles.length = 0;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }
  });
})();
