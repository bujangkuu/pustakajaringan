// ============================================================================
// PUSTAKA JARINGAN — GSAP + ScrollTrigger Motion Engine (Scoped gsap.context)
// Mirrors @gsap/react useGSAP lifecycle natively for Vanilla JS ES Modules
// ============================================================================

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let activeContexts = [];
let syncScrollUi = null;

function getGsap() {
  const g = typeof window !== 'undefined' ? window.gsap : null;
  const st = typeof window !== 'undefined' ? window.ScrollTrigger : null;
  if (g && st && !g._pjRegistered) {
    g.registerPlugin(st);
    g._pjRegistered = true;
  }
  return { gsap: g, ScrollTrigger: st };
}

export function cleanupMotion() {
  for (const ctx of activeContexts) {
    try {
      ctx.revert();
    } catch {}
  }
  activeContexts = [];
  if (typeof syncScrollUi === 'function') {
    requestAnimationFrame(() => syncScrollUi?.());
  }
}

export function initScrollProgressBar() {
  const bar = document.getElementById('scroll-progress-bar');
  const topBtn = document.getElementById('scroll-top-btn');
  if (!bar && !topBtn) return;

  const update = () => {
    const doc = document.documentElement;
    const scrollable = Math.max(0, doc.scrollHeight - window.innerHeight);
    const pct = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;

    if (bar) {
      bar.style.transform = `scaleX(${pct})`;
    }

    if (topBtn) {
      const path = window.location?.pathname || '/';
      const isFullscreenMedia = /^\/baca\//.test(path) || /\/tonton\/?$/.test(path);
      const shouldShow = !isFullscreenMedia && scrollable > 80 && window.scrollY > 320;
      topBtn.classList.toggle('is-visible', shouldShow);
      topBtn.setAttribute('aria-hidden', String(!shouldShow));
      topBtn.tabIndex = shouldShow ? 0 : -1;
    }
  };

  syncScrollUi = update;

  if (topBtn && !topBtn.dataset.bound) {
    topBtn.dataset.bound = '1';
    topBtn.addEventListener('click', () => {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    });
  }

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

export function animateHomeHero(root) {
  if (!root || prefersReducedMotion()) return;
  const { gsap, ScrollTrigger } = getGsap();
  if (!gsap) return;

  const ctx = gsap.context(() => {
    // 1. Entrance Stagger (left editorial column + curated cards + 4 bottom stat cards)
    const staggerTargets = root.querySelectorAll(
      '.pj-hero-pill, .pj-hero-eyebrow, .pj-hero-display, .pj-hero-sub-row, .pj-hero-lead, .pj-hero-desc, .pj-hero-ai-box, .pj-hero-ctas, .pj-hero-footnote, .pj-ledger-cell, .pj-spotlight-card, .pj-tonight-card'
    );
    if (staggerTargets.length > 0) {
      gsap.from(staggerTargets, {
        y: 22,
        opacity: 0,
        duration: 0.7,
        ease: 'power3.out',
        stagger: 0.08,
        clearProps: 'transform,opacity',
      });
    }

    // 2. Framed Logo Plate Entrance (scales gently while core emblem remains crisp)
    const logoFrame = root.querySelector('.pj-hero-frame');
    if (logoFrame) {
      gsap.from(logoFrame, {
        scale: 0.94,
        opacity: 0,
        duration: 0.85,
        delay: 0.1,
        ease: 'back.out(1.4)',
        clearProps: 'transform,opacity',
      });
    }

    // 3. Organic Ambient Floating ONLY on surrounding botanical/network ornament layers
    const floatLayers = root.querySelectorAll('.pj-hero-ornament-float');
    let floatTween = null;
    if (floatLayers.length > 0) {
      floatTween = gsap.fromTo(
        floatLayers,
        { y: -5, rotation: -1.5 },
        {
          y: 5,
          rotation: 1.5,
          duration: 4.5,
          ease: 'sine.inOut',
          repeat: -1,
          yoyo: true,
          stagger: 0.6,
        }
      );
    }

    // 4. Tactile Zine Press Micro-Interactions on Hero CTA Buttons
    const cleanups = [];
    root.querySelectorAll('.pj-hero-cta-btn').forEach((btn) => {
      const onEnter = () => {
        btn.classList.remove('is-pressed');
        btn.classList.add('is-lifted');
        gsap.to(btn, { x: -2, y: -2, duration: 0.14, ease: 'power2.out', overwrite: 'auto' });
      };
      const onLeave = () => {
        btn.classList.remove('is-lifted', 'is-pressed');
        gsap.to(btn, { x: 0, y: 0, duration: 0.16, ease: 'power2.out', overwrite: 'auto' });
      };
      const onDown = () => {
        btn.classList.remove('is-lifted');
        btn.classList.add('is-pressed');
        gsap.to(btn, { x: 2, y: 2, duration: 0.08, ease: 'power2.out', overwrite: 'auto' });
      };
      const onUp = () => {
        btn.classList.remove('is-pressed');
        btn.classList.add('is-lifted');
        gsap.to(btn, { x: -2, y: -2, duration: 0.12, ease: 'power2.out', overwrite: 'auto' });
      };

      btn.addEventListener('mouseenter', onEnter);
      btn.addEventListener('mouseleave', onLeave);
      btn.addEventListener('pointerdown', onDown);
      btn.addEventListener('pointerup', onUp);

      cleanups.push(() => {
        btn.removeEventListener('mouseenter', onEnter);
        btn.removeEventListener('mouseleave', onLeave);
        btn.removeEventListener('pointerdown', onDown);
        btn.removeEventListener('pointerup', onUp);
      });
    });

    // 5. Scroll-Visible Stat Counter Animation
    let counted = false;
    const runCountUp = () => {
      if (counted) return;
      counted = true;
      root.querySelectorAll('.pj-ledger-val[data-count]').forEach((el) => {
        const target = Number(el.getAttribute('data-count') || 0);
        if (!Number.isFinite(target) || target <= 0) return;
        const obj = { val: 0 };
        gsap.to(obj, {
          val: target,
          duration: 1.05,
          ease: 'power2.out',
          onUpdate: () => {
            el.textContent = Math.round(obj.val).toLocaleString('id-ID');
          },
        });
      });
    };

    const ledgerBar = root.querySelector('.pj-ledger-bar');
    if (ledgerBar && ScrollTrigger) {
      ScrollTrigger.create({
        trigger: ledgerBar,
        start: 'top 98%',
        once: true,
        onEnter: runCountUp,
      });
      ScrollTrigger.refresh();
    } else {
      runCountUp();
    }

    // 6. Lifelike Periodic Eye-Blink + Auto-Pause when Hero is off-screen or tab is hidden
    const eyelids = root.querySelectorAll('.pj-eyelid');
    let blinkDelay = null;
    let blinkTl = null;
    let isHeroInView = true;
    let isTabVisible = !document.hidden;
    const isAmbientActive = () => isHeroInView && isTabVisible;

    const scheduleBlink = (delaySec) => {
      blinkDelay?.kill();
      blinkDelay = null;
      if (eyelids.length === 0 || !isAmbientActive()) return;

      blinkDelay = gsap.delayedCall(delaySec, () => {
        blinkDelay = null;
        if (!isAmbientActive()) return;

        blinkTl = gsap.timeline({
          onComplete: () => {
            blinkTl = null;
            if (isAmbientActive()) scheduleBlink(3.0 + Math.random() * 1.0);
          },
        });
        blinkTl
          .to(eyelids, { y: 0, duration: 0.085, ease: 'power2.in' })
          .to(eyelids, { y: 0, duration: 0.045 })
          .to(eyelids, { y: -48, duration: 0.115, ease: 'power2.out' });

        if (Math.random() < 0.2) {
          blinkTl
            .to(eyelids, { y: 0, duration: 0.075, ease: 'power2.in' }, '+=0.14')
            .to(eyelids, { y: 0, duration: 0.035 })
            .to(eyelids, { y: -48, duration: 0.1, ease: 'power2.out' });
        }
      });
    };

    const syncAmbientPlayback = () => {
      if (isAmbientActive()) {
        floatTween?.play();
        if (eyelids.length > 0 && !blinkDelay && !blinkTl) {
          scheduleBlink(1.4 + Math.random() * 1.2);
        }
      } else {
        floatTween?.pause();
        blinkDelay?.kill();
        blinkDelay = null;
        blinkTl?.kill();
        blinkTl = null;
        if (eyelids.length > 0) gsap.set(eyelids, { y: -48 });
      }
    };

    if (eyelids.length > 0) {
      gsap.set(eyelids, { y: -48 });
      if (isAmbientActive()) scheduleBlink(1.8);
    }

    const heroSection = root.querySelector('.pj-hero');
    if (heroSection && typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver(
        (entries) => {
          isHeroInView = Boolean(entries[0]?.isIntersecting);
          syncAmbientPlayback();
        },
        { threshold: 0.02 }
      );
      io.observe(heroSection);
      cleanups.push(() => io.disconnect());
    }

    const onVisChange = () => {
      isTabVisible = !document.hidden;
      syncAmbientPlayback();
    };
    document.addEventListener('visibilitychange', onVisChange);
    cleanups.push(() => {
      document.removeEventListener('visibilitychange', onVisChange);
      blinkDelay?.kill();
      blinkTl?.kill();
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, root);

  activeContexts.push(ctx);
}

export function animateLoginPortal(root) {
  if (!root || prefersReducedMotion()) return;
  const { gsap } = getGsap();
  if (!gsap) return;

  const ctx = gsap.context(() => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    tl.from('.auth-split-card', { y: 24, opacity: 0, duration: 0.52, clearProps: 'transform,opacity' })
      .from('.auth-split-art', { y: 16, opacity: 0, scale: 0.97, duration: 0.5, clearProps: 'transform,opacity' }, '-=0.3')
      .from('.auth-role-item', { y: 12, opacity: 0, stagger: 0.08, duration: 0.36, clearProps: 'transform,opacity' }, '-=0.28')
      .from('.auth-stagger', { y: 14, opacity: 0, stagger: 0.06, duration: 0.38, clearProps: 'transform,opacity' }, '-=0.36');
  }, root);

  activeContexts.push(ctx);
}

export function animatePageCards(root) {
  if (!root || prefersReducedMotion()) return;
  const { gsap, ScrollTrigger } = getGsap();
  if (!gsap) return;

  const ctx = gsap.context(() => {
    // Crisp entrance for subpage headers & editorial blocks
    const headers = root.querySelectorAll('.page-header, .hero-strip .container, .about-editorial-card, .about-copyright-section');
    if (headers.length > 0) {
      gsap.from(headers, {
        y: 18,
        opacity: 0,
        duration: 0.48,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }

    // ScrollTrigger staggered reveal for all catalog cards across every page
    const cards = root.querySelectorAll('.book-card, .film-card, .collection-card, .collective-card');
    if (cards.length > 0 && ScrollTrigger) {
      gsap.set(cards, { opacity: 0, y: 22 });
      ScrollTrigger.batch(cards, {
        start: 'top 93%',
        once: true,
        onEnter: (els) => {
          gsap.to(els, {
            opacity: 1,
            y: 0,
            duration: 0.45,
            stagger: 0.045,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          });
        },
      });
      ScrollTrigger.refresh();
    }
  }, root);

  activeContexts.push(ctx);
}

export function initFooterMascot() {
  const video = document.querySelector('.pj-footer-chibi');
  if (!video || video.dataset.bound) return;
  video.dataset.bound = '1';

  if (prefersReducedMotion()) {
    video.pause();
    return;
  }

  let isVisible = false;
  const syncPlayback = () => {
    if (document.hidden || !isVisible) {
      video.pause();
    } else {
      video.play().catch(() => {});
    }
  };

  if (typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        syncPlayback();
      },
      { threshold: 0.05 }
    );
    observer.observe(video);
  } else {
    isVisible = true;
    syncPlayback();
  }

  document.addEventListener('visibilitychange', syncPlayback);
}
