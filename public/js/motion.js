// ============================================================================
// PUSTAKA JARINGAN — GSAP + ScrollTrigger Motion Engine (Scoped gsap.context)
// Mirrors @gsap/react useGSAP lifecycle natively for Vanilla JS ES Modules
// ============================================================================

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let activeContexts = [];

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
}

export function initScrollProgressBar() {
  const bar = document.getElementById('scroll-progress-bar');
  if (!bar) return;
  const update = () => {
    const doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const pct = Math.min(1, Math.max(0, window.scrollY / max));
    bar.style.transform = `scaleX(${pct})`;
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

export function animateHomeHero(root) {
  if (!root || prefersReducedMotion()) return;
  const { gsap } = getGsap();
  if (!gsap) return;

  const ctx = gsap.context(() => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

    tl.from('.pj-hero-eyebrow', { y: 14, opacity: 0, duration: 0.4 })
      .from('.pj-hero-display', { y: 24, opacity: 0, duration: 0.55 }, '-=0.25')
      .from('.pj-hero-sub', { x: -16, opacity: 0, duration: 0.4 }, '-=0.3')
      .from('.pj-hero-lead', { y: 14, opacity: 0, duration: 0.4 }, '-=0.28')
      .from('.pj-hero-ctas > *', { y: 14, opacity: 0, stagger: 0.08, duration: 0.38 }, '-=0.22')
      .from('.pj-hero-art-seamless', { y: 20, opacity: 0, scale: 0.97, duration: 0.68 }, 0.1)
      .from('.pj-ledger-cell', { y: 14, opacity: 0, stagger: 0.06, duration: 0.38 }, '-=0.35');

    // Subtle organic woodcut float on hero illustration
    gsap.to('.pj-hero-art-seamless', {
      y: -6,
      duration: 3.6,
      ease: 'sine.inOut',
      repeat: -1,
      yoyo: true,
    });

    // Animated ledger count-up
    root.querySelectorAll('.pj-ledger-val[data-count]').forEach((el) => {
      const target = Number(el.getAttribute('data-count') || 0);
      if (!Number.isFinite(target) || target <= 0) return;
      const obj = { val: 0 };
      gsap.to(obj, {
        val: target,
        duration: 0.95,
        ease: 'power2.out',
        onUpdate: () => {
          el.textContent = Math.round(obj.val).toLocaleString('id-ID');
        },
      });
    });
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
