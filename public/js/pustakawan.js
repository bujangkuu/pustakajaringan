import { api } from './api.js';
import { getLang } from './i18n.js';

const MOOD_CHIPS = [
  { key: 'galau', id: 'Galau', en: 'Restless', promptId: 'Lagi galau nih, ada zine atau bacaan yang pas?', promptEn: 'Feeling restless today, any zine or read that fits?' },
  { key: 'tenang', id: 'Tenang', en: 'Calm', promptId: 'Lagi pengen bacaan yang tenang dan kontemplatif.', promptEn: 'Looking for something calm and contemplative to read.' },
  { key: 'pergerakan', id: 'Pergerakan', en: 'Movement', promptId: 'Lagi pengen bacaan tentang pergerakan yang nggak terlalu berat', promptEn: 'Looking for movement & solidarity reads that are easy to digest.' },
  { key: 'ekologi', id: 'Ekologi', en: 'Ecology', promptId: 'Mau cari bacaan tentang ekologi, agraria, atau alam.', promptEn: 'Looking for archives on ecology, land, or nature.' },
  { key: 'sejarah', id: 'Sejarah', en: 'History', promptId: 'Ada arsip sejarah atau catatan masa lalu di rak?', promptEn: 'Any historical archives or grassroots memory reads?' },
];

const QUICK_QUESTIONS = [
  {
    id: 'Cara baca & unduh PDF',
    en: 'How to read & PDF',
    promptId: 'Cara baca buku di flipbook dan unduh PDF gimana?',
    promptEn: 'How do I read books online and download PDFs?',
  },
  {
    id: 'Info kolektif & sketsa',
    en: 'Collectives & sketches',
    promptId: 'Info kolektif dan sketsa mewarnai anak ada di mana?',
    promptEn: 'Where can I find collectives and kids coloring sketches?',
  },
  {
    id: 'Donasi & akses gratis',
    en: 'Donation & free access',
    promptId: 'Apakah semua bacaan gratis dan gimana aturan donasi?',
    promptEn: 'Is everything free to access and how does donation work?',
  },
];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFallbackLogoDataUri() {
  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="32" fill="#FAF7F2"/><circle cx="32" cy="32" r="26" stroke="#141413" stroke-width="2.5"/><path d="M20 26h24v16H20z" stroke="#B24A34" stroke-width="2.5"/><path d="M32 26v16" stroke="#141413" stroke-width="2"/></svg>'
    )
  );
}

function getPageContextLabel(en) {
  const p = window.location.pathname || '/';
  if (p === '/' || p === '') return en ? 'Home' : 'Beranda';
  if (p.startsWith('/buku/')) return en ? 'Book Detail' : 'Detail Buku';
  if (p.startsWith('/baca/')) return en ? '3D Reader' : 'Pembaca 3D';
  if (p.startsWith('/film')) return en ? 'Films' : 'Film';
  if (p.startsWith('/koleksi')) return en ? 'Collections' : 'Koleksi';
  if (p.startsWith('/kolektif')) return en ? 'Collectives' : 'Kolektif';
  if (p.startsWith('/donate')) return en ? 'Donate' : 'Donasi';
  if (p.startsWith('/pustaka')) return en ? 'My Library' : 'Pustaka Saya';
  if (p.startsWith('/cari')) return en ? 'Search' : 'Pencarian';
  if (p.startsWith('/tentang')) return en ? 'About' : 'Tentang';
  return en ? 'Archive' : 'Arsip';
}

export function initPustakawanChat() {
  if (typeof document === 'undefined' || document.getElementById('pj-pustakawan-root')) return;

  const state = {
    open: false,
    lang: getLang() === 'en' ? 'en' : 'id',
    activeMood: '',
    busy: false,
    menuOpen: false,
    messages: [],
    gsapCtx: null,
  };

  const root = document.createElement('div');
  root.id = 'pj-pustakawan-root';
  root.className = 'pj-pk-root';
  root.innerHTML = `
    <div class="pj-floating-br" id="pj-floating-br">
      <button type="button" class="pj-pk-trigger" id="pj-pk-trigger" aria-label="Ask Fatima" aria-expanded="false" aria-controls="pj-pk-drawer" title="Ask Fatima — Pustakawan AI Pusjar">
        <img src="/assets/favicon-512.png" alt="" class="pj-pk-trigger-img" aria-hidden="true">
        <span class="pj-pk-trigger-text">Ask Fatima</span>
        <svg class="pj-pk-trigger-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
      </button>
    </div>

    <section class="pj-pk-drawer hidden" id="pj-pk-drawer" role="dialog" aria-modal="false" aria-labelledby="pj-pk-title">
      <header class="pj-pk-header">
        <div class="pj-pk-header-left">
          <img src="/assets/favicon-512.png" alt="Ask Fatima" class="pj-pk-header-logo">
          <div class="pj-pk-title-stack">
            <h2 class="pj-pk-title" id="pj-pk-title">Ask Fatima</h2>
            <span class="pj-pk-subtitle">PUSTAKAWAN AI • PUSJAR</span>
          </div>
        </div>
        <div class="pj-pk-header-actions">
          <button type="button" class="pj-pk-icon-btn" id="pj-pk-more" aria-label="Opsi obrolan" title="Bahasa / Reset Obrolan">•••</button>
          <button type="button" class="pj-pk-close-btn" id="pj-pk-close" aria-label="Tutup Ask Fatima">✕</button>
        </div>
      </header>

      <div class="pj-pk-menu hidden" id="pj-pk-menu">
        <button type="button" class="pj-pk-menu-item" id="pj-pk-lang-toggle"></button>
        <button type="button" class="pj-pk-menu-item" id="pj-pk-clear-chat"></button>
      </div>

      <div class="pj-pk-context-bar" id="pj-pk-context-bar">
        <span class="pj-pk-context-text" id="pj-pk-context-text"></span>
        <button type="button" class="pj-pk-context-chevron" id="pj-pk-context-btn" aria-label="Info halaman aktif">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
      </div>

      <div class="pj-pk-chips-row pj-pk-moods" id="pj-pk-moods" role="group" aria-label="Pilihan Mood"></div>
      <div class="pj-pk-chips-row pj-pk-quick hidden" id="pj-pk-quick" role="group" aria-label="Saran Pertanyaan"></div>

      <div class="pj-pk-thread" id="pj-pk-thread" aria-live="polite"></div>

      <form class="pj-pk-composer" id="pj-pk-form">
        <button type="button" class="pj-pk-mic-btn" id="pj-pk-mic" aria-label="Input suara" title="Bicara ke Fatima">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>
        </button>
        <input type="text" id="pj-pk-input" class="pj-pk-input" maxlength="500" autocomplete="off" placeholder="">
        <button type="submit" id="pj-pk-send" class="pj-pk-send-btn" aria-label="Kirim pesan">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
        </button>
      </form>
    </section>
  `;
  document.body.appendChild(root);

  const brWrap = document.getElementById('pj-floating-br');
  const existingTopBtn = document.getElementById('scroll-top-btn');
  if (brWrap && existingTopBtn) {
    brWrap.prepend(existingTopBtn);
  }

  const triggerBtn = document.getElementById('pj-pk-trigger');
  const drawer = document.getElementById('pj-pk-drawer');
  const subtitleEl = root.querySelector('.pj-pk-subtitle');
  const moreBtn = document.getElementById('pj-pk-more');
  const menuEl = document.getElementById('pj-pk-menu');
  const langToggleBtn = document.getElementById('pj-pk-lang-toggle');
  const clearChatBtn = document.getElementById('pj-pk-clear-chat');
  const closeBtn = document.getElementById('pj-pk-close');
  const contextTextEl = document.getElementById('pj-pk-context-text');
  const contextBtn = document.getElementById('pj-pk-context-btn');
  const moodsEl = document.getElementById('pj-pk-moods');
  const quickEl = document.getElementById('pj-pk-quick');
  const threadEl = document.getElementById('pj-pk-thread');
  const formEl = document.getElementById('pj-pk-form');
  const micBtn = document.getElementById('pj-pk-mic');
  const inputEl = document.getElementById('pj-pk-input');
  const sendBtn = document.getElementById('pj-pk-send');

  const fallbackSvg = getFallbackLogoDataUri();
  root.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => {
      if (img.src !== fallbackSvg) img.src = fallbackSvg;
    });
  });

  const isEn = () => state.lang === 'en';

  function seedWelcomeIfEmpty() {
    if (state.messages.length > 0) return;
    state.messages.push({
      role: 'model',
      text: isEn()
        ? 'Salam! I’m Fatima, your Pustaka Jaringan librarian. Tell me your mood, or ask about zines, films, coloring sketches, or how the archive works.'
        : 'Salam! Aku Fatima, pustakawan AI Pustaka Jaringan. Ceritakan suasana hatimu atau tanyakan arsip buku, zine, film, dan sketsa mewarnai di sini.',
      recommendations: [],
    });
  }

  function renderHeaderContextAndChips() {
    const en = isEn();
    const pageLabel = getPageContextLabel(en);
    if (subtitleEl) {
      subtitleEl.textContent = en ? 'AI LIBRARIAN • PUSJAR' : 'PUSTAKAWAN AI • PUSJAR';
    }
    contextTextEl.innerHTML = `<span class="pj-pk-ctx-tag">${en ? 'ON THIS PAGE' : 'DI HALAMAN INI'}</span> • <strong>${esc(pageLabel)}</strong>`;
    langToggleBtn.textContent = en ? '🌐 Ganti ke Bahasa Indonesia (ID)' : '🌐 Switch to English (EN)';
    clearChatBtn.textContent = en ? '↺ Reset conversation' : '↺ Mulai obrolan baru';

    inputEl.placeholder = en
      ? 'Ask Fatima, or search the archive...'
      : 'Tanya Fatima, atau cari arsip...';

    moodsEl.innerHTML = MOOD_CHIPS.map(
      (m) =>
        `<button type="button" class="pj-pk-chip pj-pk-mood-chip ${state.activeMood === m.key ? 'active' : ''}" data-mood="${m.key}">${esc(en ? m.en : m.id)}</button>`
    ).join('');

    quickEl.innerHTML = QUICK_QUESTIONS.map(
      (q, idx) =>
        `<button type="button" class="pj-pk-chip pj-pk-quick-chip" data-quick="${idx}">${esc(en ? q.en : q.id)}</button>`
    ).join('');
  }

  function renderRecCard(rec) {
    const en = isEn();
    const isFilm = rec.type === 'film';
    const ctaLabel =
      rec.type === 'film'
        ? en ? 'Watch Film →' : 'Tonton Film →'
        : rec.type === 'sketch'
        ? en ? 'Open Sketches →' : 'Buka Sketsa →'
        : en ? 'Read Flipbook →' : 'Baca Flipbook →';
    const badgeText = rec.badge || (isFilm ? 'FILM' : rec.type === 'sketch' ? 'SKETSA' : 'ZINE');
    const metaParts = [rec.creator];
    if (rec.page_count > 0) metaParts.push(`${rec.page_count} hlm`);

    return `
      <article class="pj-pk-rec-card">
        <div class="pj-pk-rec-main">
          <div class="pj-pk-rec-copy">
            <span class="pj-pk-rec-badge">[ ${esc(badgeText)} ]</span>
            <div class="pj-pk-rec-meta">${esc(metaParts.filter(Boolean).join(' • '))}</div>
            <h3 class="pj-pk-rec-title">${esc(rec.title)}</h3>
            <p class="pj-pk-rec-reason">${esc(rec.reason || '')}</p>
          </div>
          <a href="${esc(rec.url)}" data-link class="pj-pk-rec-thumb ${isFilm ? 'is-film' : 'is-book'}">
            <img src="${esc(rec.cover_url || '/assets/favicon-512.png')}" alt="${esc(rec.title)}" loading="lazy">
          </a>
        </div>
        <div class="pj-pk-rec-actions">
          <a href="${esc(rec.url)}" data-link class="pj-pk-rec-cta">${esc(ctaLabel)}</a>
          ${
            rec.type === 'book' && rec.download_url
              ? `<a href="${esc(rec.download_url)}" class="pj-pk-rec-pdf" download>PDF</a>`
              : ''
          }
        </div>
      </article>
    `;
  }

  function renderThread() {
    const html = state.messages
      .map((msg) => {
        if (msg.role === 'user') {
          return `
            <div class="pj-pk-msg is-user">
              <div class="pj-pk-bubble-user">${esc(msg.text)}</div>
            </div>
          `;
        }
        const recsHtml =
          Array.isArray(msg.recommendations) && msg.recommendations.length > 0
            ? `<div class="pj-pk-recs">${msg.recommendations.slice(0, 3).map(renderRecCard).join('')}</div>`
            : '';
        return `
          <div class="pj-pk-msg is-model">
            <div class="pj-pk-model-row">
              <img src="/assets/favicon-512.png" alt="" class="pj-pk-model-avatar" aria-hidden="true">
              <div class="pj-pk-bubble-model">${esc(msg.text)}</div>
            </div>
            ${recsHtml}
          </div>
        `;
      })
      .join('');

    const typingHtml = state.busy
      ? `<div class="pj-pk-msg is-model">
           <div class="pj-pk-model-row">
             <img src="/assets/favicon-512.png" alt="" class="pj-pk-model-avatar" aria-hidden="true">
             <div class="pj-pk-bubble-model pj-pk-typing">${isEn() ? 'Fatima is checking the shelves...' : 'Fatima sedang mengecek rak arsip...'}</div>
           </div>
         </div>`
      : '';

    threadEl.innerHTML = html + typingHtml;
    threadEl.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', () => {
        if (img.src !== fallbackSvg) img.src = fallbackSvg;
      });
    });
    threadEl.scrollTop = threadEl.scrollHeight;
  }

  function cleanupGsap() {
    if (state.gsapCtx) {
      try { state.gsapCtx.revert(); } catch {}
      state.gsapCtx = null;
    }
  }

  function setDrawerOpen(nextOpen) {
    state.open = Boolean(nextOpen);
    triggerBtn.setAttribute('aria-expanded', String(state.open));
    document.body.classList.toggle('pj-fatima-open', state.open);

    if (state.open) {
      state.lang = getLang() === 'en' ? 'en' : state.lang;
      state.menuOpen = false;
      menuEl.classList.add('hidden');
      seedWelcomeIfEmpty();
      renderHeaderContextAndChips();
      renderThread();
      drawer.classList.remove('hidden');
      cleanupGsap();
      const g = window.gsap;
      const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (g && !reduce) {
        state.gsapCtx = g.context(() => {
          g.fromTo(
            drawer,
            { opacity: 0, y: 24, scale: 0.98 },
            { opacity: 1, y: 0, scale: 1, duration: 0.28, ease: 'power3.out', clearProps: 'transform,opacity' }
          );
        }, root);
      }
      if (window.innerWidth > 768) {
        setTimeout(() => inputEl.focus(), 50);
      }
    } else {
      cleanupGsap();
      drawer.classList.add('hidden');
    }
  }

  async function sendMessage(text, moodKey = '') {
    const clean = String(text || '').trim();
    if (!clean || state.busy) return;

    state.messages.push({ role: 'user', text: clean });
    state.busy = true;
    inputEl.value = '';
    sendBtn.disabled = true;
    renderThread();

    const historyPayload = state.messages
      .slice(-7, -1)
      .filter((m) => m.text)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 450) }));

    try {
      const res = await api.pustakawanChat({
        message: clean,
        lang: state.lang,
        mood: moodKey || '',
        history: historyPayload,
      });
      state.messages.push({
        role: 'model',
        text: res.reply || (isEn() ? 'Here is what I found on our shelves:' : 'Ini yang kutemukan di rak arsip kita:'),
        recommendations: Array.isArray(res.recommendations) ? res.recommendations.slice(0, 3) : [],
      });
    } catch (err) {
      state.messages.push({
        role: 'model',
        text:
          err?.message ||
          (isEn()
            ? 'Sorry, Fatima’s desk is busy right now. Try again in a moment or use /cari.'
            : 'Maaf, meja Fatima lagi padat. Coba sebentar lagi atau pakai menu /cari ya.'),
        recommendations: [],
      });
    } finally {
      state.busy = false;
      sendBtn.disabled = false;
      renderThread();
    }
  }

  triggerBtn.addEventListener('click', () => setDrawerOpen(!state.open));
  closeBtn.addEventListener('click', () => setDrawerOpen(false));

  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.menuOpen = !state.menuOpen;
    menuEl.classList.toggle('hidden', !state.menuOpen);
  });

  contextBtn.addEventListener('click', () => {
    quickEl.classList.toggle('hidden');
  });

  langToggleBtn.addEventListener('click', () => {
    state.lang = state.lang === 'id' ? 'en' : 'id';
    state.menuOpen = false;
    menuEl.classList.add('hidden');
    if (state.messages.length === 1 && state.messages[0].role === 'model') {
      state.messages = [];
      seedWelcomeIfEmpty();
    }
    renderHeaderContextAndChips();
    renderThread();
  });

  clearChatBtn.addEventListener('click', () => {
    state.messages = [];
    state.activeMood = '';
    state.menuOpen = false;
    menuEl.classList.add('hidden');
    seedWelcomeIfEmpty();
    renderHeaderContextAndChips();
    renderThread();
  });

  moodsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mood]');
    if (!btn) return;
    const key = btn.getAttribute('data-mood');
    const chip = MOOD_CHIPS.find((m) => m.key === key);
    if (!chip) return;
    state.activeMood = key;
    renderHeaderContextAndChips();
    sendMessage(isEn() ? chip.promptEn : chip.promptId, key);
  });

  quickEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick]');
    if (!btn) return;
    const q = QUICK_QUESTIONS[Number(btn.getAttribute('data-quick'))];
    if (!q) return;
    sendMessage(isEn() ? q.promptEn : q.promptId, '');
  });

  micBtn.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      inputEl.focus();
      inputEl.placeholder = isEn() ? 'Type your question here...' : 'Ketik pertanyaanmu di sini...';
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = isEn() ? 'en-US' : 'id-ID';
      rec.interimResults = false;
      micBtn.classList.add('is-listening');
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          inputEl.value = transcript;
          inputEl.focus();
        }
      };
      rec.onerror = () => micBtn.classList.remove('is-listening');
      rec.onend = () => micBtn.classList.remove('is-listening');
      rec.start();
    } catch {
      micBtn.classList.remove('is-listening');
    }
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const g = window.gsap;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (g && !reduce) {
      g.fromTo(sendBtn, { scale: 0.92 }, { scale: 1, duration: 0.16, ease: 'power2.out' });
    }
    if (state.activeMood) {
      state.activeMood = '';
      renderHeaderContextAndChips();
    }
    sendMessage(inputEl.value, '');
  });

  threadEl.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (link && window.innerWidth <= 768) {
      setDrawerOpen(false);
    }
  });

  document.addEventListener('click', (e) => {
    if (state.menuOpen && !menuEl.contains(e.target) && e.target !== moreBtn) {
      state.menuOpen = false;
      menuEl.classList.add('hidden');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      setDrawerOpen(false);
    }
  });

  window.addEventListener('popstate', () => {
    cleanupGsap();
    if (state.open) renderHeaderContextAndChips();
  });

  if (typeof window !== 'undefined') {
    window.pjFatima = {
      open: () => setDrawerOpen(true),
      close: () => setDrawerOpen(false),
      openWithQuery: (query, mood = '') => {
        setDrawerOpen(true);
        const clean = String(query || '').trim();
        if (clean) {
          sendMessage(clean, mood);
        }
      },
    };
  }
}
