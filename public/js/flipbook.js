import { api } from './api.js';
import { getLang, t } from './i18n.js';
import {
  getReaderPrefs,
  getReadingProgress,
  getTheme,
  saveReaderPrefs,
  saveReadingProgress,
  toggleTheme,
} from './storage.js';
import { isFlipSoundMuted, playPageFlipSound, toggleFlipSoundMute } from './sound.js';

let activeFlipbookCleanup = null;

export function cleanupFlipbook() {
  if (typeof activeFlipbookCleanup === 'function') {
    activeFlipbookCleanup();
    activeFlipbookCleanup = null;
  }
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ICONS = {
  back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
  zoomIn: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  zoomOut: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
  play: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor"/></svg>',
  pause: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><line x1="10" y1="15" x2="10" y2="9"/><line x1="14" y1="15" x2="14" y2="9"/></svg>',
  first: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="12 17 7 12 12 7"/><polyline points="18 17 13 12 18 7"/><line x1="5" y1="6" x2="5" y2="18"/></svg>',
  prev: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
  next: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
  last: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="12 17 17 12 12 7"/><polyline points="6 17 11 12 6 7"/><line x1="19" y1="6" x2="19" y2="18"/></svg>',
  soundOn: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  soundOff: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
  spread: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/></svg>',
  single: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/></svg>',
  grid: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/></svg>',
  tts: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
  share: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
  download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  fullscreen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  exitFullscreen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  openFull: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v2.5"/><path d="M12 19.5V22"/><path d="m4.93 4.93 1.77 1.77"/><path d="m17.3 17.3 1.77 1.77"/><path d="M2 12h2.5"/><path d="M19.5 12H22"/><path d="m6.7 17.3-1.77 1.77"/><path d="m19.07 4.93-1.77 1.77"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6.5 6.5 0 0 0 9 9 9 9 0 1 1-9-9Z" fill="currentColor"/></svg>',
};

/**
 * Interactive 3D Flipbook PDF Reader (AnyFlip-inspired)
 * Strictly renders original PDF pages via pdfjs-dist canvas -> high-DPI DataURL
 * inside StPageFlip (page-flip) with true ±2 lazy loading, 80-85vh open-book
 * sizing, Spread/Single mode toggle, cover effect, and Web Audio paper-flip sound.
 */
export async function mountFlipbook(container, book, { mode = 'embedded', navigate, openShareModal, showToast }) {
  cleanupFlipbook();

  const isFullpage = mode === 'fullpage';
  const prefs = getReaderPrefs();
  const savedProgress = getReadingProgress(book.slug);
  const initialIsMobile = window.innerWidth < 768;

  const state = {
    pdfDoc: null,
    pageFlip: null,
    PageFlipCtor: null,
    totalPages: Math.max(1, Number(book.page_count) || 1),
    currentIndex: Math.max(0, (savedProgress?.page || 1) - 1), // 0-based
    layoutMode: initialIsMobile ? 'single' : 'spread', // 'spread' (2 pages) | 'single' (1 page)
    pageRatio: 0.707, // updated accurately from PDF page 1
    zoom: 1.0,
    muted: isFlipSoundMuted(),
    autoPlaying: false,
    autoplaySec: Math.max(1, Math.min(600, Number(prefs.autoplaySec) || 15)),
    autoPlayDeadline: 0,
    autoPlayRaf: 0,
    autoFlipGuardTimer: null,
    isAutoFlipping: false,
    speaking: false,
    ttsRate: Number(prefs.ttsRate) || 1.0,
    showThumbs: false,
    hasTrackedRead: false,
    readyForSound: false,
    destroyed: false,
    // Lazy-loading cache: pageIndex (0-based) -> DataURL string
    pageCache: new Map(),
    renderingPages: new Set(),
    renderQueue: [],
    isProcessingQueue: false,
    pageNodes: [],
    thumbObserver: null,
    resizeTimer: null,
  };

  if (state.currentIndex >= state.totalPages) state.currentIndex = 0;

  container.innerHTML = `
    <div class="fb-shell ${isFullpage ? 'fb-fullpage' : 'fb-embedded'}" id="fb-shell" tabindex="0" aria-label="Pembaca Flipbook 3D ${esc(book.title)}">
      <!-- Top Floating Navigation Bar -->
      <div class="fb-topbar">
        <div class="fb-topbar-left">
          ${
            isFullpage
              ? `<button type="button" class="fb-pill-btn fb-back-pill" id="fb-back-btn" aria-label="Kembali ke detail buku">${ICONS.back}<span>${esc(t('readerBack'))}</span></button>`
              : `<span class="fb-badge-live">3D FLIPBOOK</span>`
          }
          <span class="fb-topbar-title" title="${esc(book.title)}">${esc(book.title)}</span>
        </div>

        <div class="fb-capsule" role="toolbar" aria-label="Kontrol Flipbook">
          <button type="button" class="fb-tool-btn" id="fb-zoom-in" data-tip="Perbesar (+)" aria-label="Perbesar">${ICONS.zoomIn}</button>
          <button type="button" class="fb-tool-btn" id="fb-zoom-out" data-tip="Perkecil (−)" aria-label="Perkecil">${ICONS.zoomOut}</button>
          <span class="fb-zoom-readout" id="fb-zoom-label">100%</span>
          <span class="fb-divider"></span>
          <button type="button" class="fb-tool-btn fb-layout-btn" id="fb-layout-toggle" data-tip="Ubah Tampilan 1 / 2 Halaman">
            ${state.layoutMode === 'spread' ? ICONS.spread : ICONS.single}
            <span class="fb-layout-text">${state.layoutMode === 'spread' ? '2 Hal' : '1 Hal'}</span>
          </button>
          <div class="fb-autoplay-group" id="fb-autoplay-group">
            <button type="button" class="fb-tool-btn fb-autoplay-playbtn" id="fb-autoplay" data-tip="${getLang() === 'en' ? `Auto-Play (${state.autoplaySec}s)` : `Putar Otomatis (${state.autoplaySec}d)`}" aria-label="Auto-Play">${ICONS.play}<span class="fb-ap-sec-badge" id="fb-ap-sec-badge">${state.autoplaySec}s</span></button>
            <button type="button" class="fb-tool-btn fb-autoplay-cfgbtn" id="fb-autoplay-cfg" data-tip="${getLang() === 'en' ? 'Set Autoplay Interval' : 'Atur Durasi Autoplay'}" aria-expanded="false" aria-controls="fb-autoplay-popover">▾</button>
            <div class="fb-autoplay-popover hidden" id="fb-autoplay-popover" role="dialog" aria-label="${getLang() === 'en' ? 'Flipbook Autoplay Interval' : 'Durasi Autoplay Flipbook'}">
              <div class="fb-ap-pop-title">${getLang() === 'en' ? 'Autoplay Interval' : 'Interval Autoplay'}</div>
              <div class="fb-ap-presets">
                ${[1, 15, 30, 45, 60]
                  .map(
                    (sec) =>
                      `<button type="button" class="fb-ap-preset ${state.autoplaySec === sec ? 'active' : ''}" data-ap-sec="${sec}">${sec}s</button>`
                  )
                  .join('')}
              </div>
              <div class="fb-ap-custom-row">
                <input type="number" id="fb-ap-custom" class="fb-ap-custom-input" min="1" max="600" value="${state.autoplaySec}" aria-label="${getLang() === 'en' ? 'Custom interval (seconds)' : 'Durasi custom (detik)'}">
                <span class="fb-ap-custom-unit">${getLang() === 'en' ? 'sec' : 'detik'}</span>
                <button type="button" class="fb-ap-apply-btn" id="fb-ap-apply">${getLang() === 'en' ? 'Apply' : 'Atur'}</button>
              </div>
            </div>
          </div>
          <button type="button" class="fb-tool-btn" id="fb-first" data-tip="Halaman Pertama" aria-label="Halaman Pertama">${ICONS.first}</button>
          <button type="button" class="fb-tool-btn" id="fb-prev" data-tip="${esc(t('readerPrev'))} (←)" aria-label="${esc(t('readerPrev'))}">${ICONS.prev}</button>
          <button type="button" class="fb-tool-btn" id="fb-next" data-tip="${esc(t('readerNext'))} (→)" aria-label="${esc(t('readerNext'))}">${ICONS.next}</button>
          <button type="button" class="fb-tool-btn" id="fb-last" data-tip="Halaman Terakhir" aria-label="Halaman Terakhir">${ICONS.last}</button>
          <span class="fb-divider"></span>
          <button type="button" class="fb-tool-btn ${state.muted ? 'muted' : ''}" id="fb-mute" data-tip="Suara Kertas (M)" aria-label="Suara Kertas">${state.muted ? ICONS.soundOff : ICONS.soundOn}</button>
          <button type="button" class="fb-tool-btn" id="fb-thumb" data-tip="Daftar Halaman" aria-label="Daftar Halaman">${ICONS.grid}</button>
          <button type="button" class="fb-tool-btn" id="fb-tts" data-tip="${esc(t('readerReadAloud'))}" aria-label="${esc(t('readerReadAloud'))}">${ICONS.tts}</button>
          <button type="button" class="fb-tool-btn" id="fb-share" data-tip="${esc(t('shareBook'))}" aria-label="${esc(t('shareBook'))}">${ICONS.share}</button>
          <a href="/api/books/${encodeURIComponent(book.slug)}/download" class="fb-tool-btn" data-tip="${esc(t('downloadPdf'))}" aria-label="${esc(t('downloadPdf'))}">${ICONS.download}</a>
          ${
            !isFullpage
              ? `<a href="/baca/${encodeURIComponent(book.slug)}" data-link class="fb-tool-btn" data-tip="Mode Baca Penuh" aria-label="Mode Baca Penuh">${ICONS.openFull}</a>`
              : `<button type="button" class="fb-tool-btn" id="fb-theme" data-tip="Mode Terang / Malam" aria-label="Mode Terang / Malam">${getTheme() === 'dark' ? ICONS.sun : ICONS.moon}</button>`
          }
          <button type="button" class="fb-tool-btn" id="fb-fullscreen" data-tip="${esc(t('readerFullscreen'))} (F)" aria-label="${esc(t('readerFullscreen'))}">${ICONS.fullscreen}</button>
        </div>

        <form class="fb-goto-pill" id="fb-goto-form" aria-label="Lompat ke halaman">
          <span class="fb-page-indicator" id="fb-page-indicator">1 / ${state.totalPages}</span>
          <input type="number" id="fb-goto-input" class="fb-goto-input" min="1" max="${state.totalPages}" value="${state.currentIndex + 1}" aria-label="Nomor halaman tujuan">
          <button type="submit" class="fb-goto-btn">GO</button>
        </form>
      </div>

      <!-- Main 3D Reading Desk Stage (80-85% viewport height) -->
      <div class="fb-stage" id="fb-stage">
        <button type="button" class="fb-side-arrow fb-side-prev" id="fb-side-prev" aria-label="${esc(t('readerPrev'))}">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>

        <div class="fb-viewport" id="fb-viewport">
          <div class="fb-loading-overlay" id="fb-loading">
            <div class="fb-spinner"></div>
            <p id="fb-loading-text">Memuat halaman PDF asli...</p>
          </div>
          <div class="fb-book-zoom-wrap" id="fb-book-zoom-wrap"></div>
          <div class="fb-alt-view hidden" id="fb-alt-view"></div>
        </div>

        <button type="button" class="fb-side-arrow fb-side-next" id="fb-side-next" aria-label="${esc(t('readerNext'))}">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>

      <!-- Floating Autoplay Progress & Countdown Strip -->
      <div class="fb-autoplay-status hidden" id="fb-autoplay-status">
        <div class="fb-ap-status-row">
          <span class="fb-ap-status-text" id="fb-ap-status-text">Autoplay • ${state.autoplaySec}s</span>
          <button type="button" class="fb-pill-btn fb-ap-pause-pill" id="fb-ap-status-pause">⏸ ${getLang() === 'en' ? 'Pause' : 'Jeda'}</button>
        </div>
        <div class="fb-ap-progress-track">
          <div class="fb-ap-progress-fill" id="fb-ap-progress-fill"></div>
        </div>
      </div>

      <!-- Floating Read Aloud Status Pill -->
      <div class="fb-tts-pill hidden" id="fb-tts-pill">
        <span id="fb-tts-status">Membacakan...</span>
        <button type="button" class="fb-pill-btn" id="fb-tts-rate">${state.ttsRate}x</button>
        <button type="button" class="fb-pill-btn" id="fb-tts-stop">⏹ ${esc(t('readerStopAloud'))}</button>
      </div>

      <!-- Bottom Scrubber Bar & Page Badges -->
      <div class="fb-bottombar">
        <span class="fb-page-badge" id="fb-badge-left">1</span>
        <div class="fb-scrubber-wrap">
          <input type="range" id="fb-slider" class="fb-slider" min="1" max="${state.totalPages}" value="${state.currentIndex + 1}" aria-label="Slider halaman">
          <div class="fb-dots" id="fb-dots" aria-hidden="true"></div>
        </div>
        <span class="fb-page-badge" id="fb-badge-right">${state.totalPages}</span>
      </div>
    </div>
  `;

  const shell = document.getElementById('fb-shell');
  const stageEl = document.getElementById('fb-stage');
  const zoomWrap = document.getElementById('fb-book-zoom-wrap');
  const altView = document.getElementById('fb-alt-view');
  const loadingEl = document.getElementById('fb-loading');
  const loadingText = document.getElementById('fb-loading-text');
  const pageIndicator = document.getElementById('fb-page-indicator');
  const gotoInput = document.getElementById('fb-goto-input');
  const badgeLeft = document.getElementById('fb-badge-left');
  const badgeRight = document.getElementById('fb-badge-right');
  const sliderEl = document.getElementById('fb-slider');
  const dotsEl = document.getElementById('fb-dots');
  const zoomLabel = document.getElementById('fb-zoom-label');
  const layoutBtn = document.getElementById('fb-layout-toggle');
  const muteBtn = document.getElementById('fb-mute');
  const autoPlayBtn = document.getElementById('fb-autoplay');
  const autoPlayCfgBtn = document.getElementById('fb-autoplay-cfg');
  const autoPlayPopover = document.getElementById('fb-autoplay-popover');
  const autoPlaySecBadge = document.getElementById('fb-ap-sec-badge');
  const autoPlayCustomInput = document.getElementById('fb-ap-custom');
  const autoPlayStatus = document.getElementById('fb-autoplay-status');
  const autoPlayStatusText = document.getElementById('fb-ap-status-text');
  const autoPlayProgressFill = document.getElementById('fb-ap-progress-fill');
  const fsBtn = document.getElementById('fb-fullscreen');
  const ttsBtn = document.getElementById('fb-tts');
  const ttsPill = document.getElementById('fb-tts-pill');
  const ttsStatus = document.getElementById('fb-tts-status');
  const thumbBtn = document.getElementById('fb-thumb');
  const sidePrev = document.getElementById('fb-side-prev');
  const sideNext = document.getElementById('fb-side-next');

  function trackReaderOnce() {
    if (state.hasTrackedRead) return;
    state.hasTrackedRead = true;
    api.trackRead(book.slug).catch(() => {});
  }

  function updateLayoutButton() {
    const isSpread = state.layoutMode === 'spread';
    layoutBtn.innerHTML = `${isSpread ? ICONS.spread : ICONS.single}<span class="fb-layout-text">${isSpread ? '2 Hal' : '1 Hal'}</span>`;
    layoutBtn.title = isSpread
      ? 'Sedang dalam Mode 2 Halaman (Spread) — klik untuk 1 Halaman'
      : 'Sedang dalam Mode 1 Halaman (Single) — klik untuk 2 Halaman';
  }

  function getSpreadInfo() {
    const idx = state.currentIndex;
    const total = state.totalPages;
    const isSingle = state.layoutMode === 'single' || total === 1;

    if (isSingle) {
      const p = idx + 1;
      return { label: `${p} / ${total}`, left: String(p), right: String(total), firstPage: p };
    }

    // Spread mode with showCover: true -> Page 1 (idx 0) is closed front cover
    if (idx === 0) {
      return { label: `1 / ${total}`, left: '1', right: String(total), firstPage: 1 };
    }

    // Open book spreads: (1,2) -> "2-3", (3,4) -> "4-5", ...
    const leftIdx = idx % 2 === 1 ? idx : Math.max(0, idx - 1);
    const leftPage = leftIdx + 1;
    const rightPage = leftIdx + 2 <= total ? leftIdx + 2 : null;

    if (rightPage) {
      return {
        label: `${leftPage}-${rightPage} / ${total}`,
        left: String(leftPage),
        right: String(rightPage),
        firstPage: leftPage,
      };
    }
    return { label: `${leftPage} / ${total}`, left: String(leftPage), right: String(total), firstPage: leftPage };
  }

  function renderDots() {
    // AnyFlip circular dots for books <= 36 pages, sleek continuous slider for thick books (e.g. 106+ pages)
    if (state.totalPages <= 1 || state.totalPages > 36) {
      dotsEl.classList.add('hidden');
      sliderEl.classList.remove('fb-slider-over-dots');
      return;
    }
    dotsEl.classList.remove('hidden');
    sliderEl.classList.add('fb-slider-over-dots');
    dotsEl.innerHTML = Array.from({ length: state.totalPages }, (_, i) => {
      return `<button type="button" class="fb-dot ${i === state.currentIndex ? 'active' : ''}" data-page-dot="${i}" title="Halaman ${i + 1}"></button>`;
    }).join('');

    dotsEl.querySelectorAll('[data-page-dot]').forEach((dot) => {
      dot.addEventListener('click', () => {
        stopAutoPlay();
        goToPageIndex(Number(dot.getAttribute('data-page-dot')));
      });
    });
  }

  function updateIndicators() {
    const info = getSpreadInfo();
    pageIndicator.textContent = info.label;
    gotoInput.value = String(info.firstPage);
    gotoInput.max = String(state.totalPages);
    sliderEl.max = String(state.totalPages);
    sliderEl.value = String(info.firstPage);
    badgeLeft.textContent = info.left;
    badgeRight.textContent = info.right;
    zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;

    // Sync active dots if shown
    const dots = dotsEl.querySelectorAll('.fb-dot');
    if (dots.length) {
      const isSpreadOpen = state.layoutMode === 'spread' && state.currentIndex > 0;
      const leftIdx = isSpreadOpen ? (state.currentIndex % 2 === 1 ? state.currentIndex : state.currentIndex - 1) : state.currentIndex;
      const rightIdx = isSpreadOpen && leftIdx + 1 < state.totalPages ? leftIdx + 1 : leftIdx;
      dots.forEach((d, i) => d.classList.toggle('active', i === leftIdx || i === rightIdx));
    }

    const atStart = state.currentIndex <= 0;
    const atEnd =
      state.layoutMode === 'spread' && state.totalPages > 1
        ? state.currentIndex >= state.totalPages - 2 && (state.currentIndex % 2 === 1 || state.currentIndex === state.totalPages - 1)
        : state.currentIndex >= state.totalPages - 1;

    sidePrev.disabled = atStart;
    sideNext.disabled = atEnd;
    document.getElementById('fb-prev').disabled = atStart;
    document.getElementById('fb-first').disabled = atStart;
    document.getElementById('fb-next').disabled = atEnd;
    document.getElementById('fb-last').disabled = atEnd;

    // Show closed-cover visual class when on page 1 in spread mode
    zoomWrap.classList.toggle('is-front-cover', state.layoutMode === 'spread' && state.currentIndex === 0 && state.totalPages > 1);
    zoomWrap.classList.toggle('is-open-spread', state.layoutMode === 'spread' && state.currentIndex > 0 && state.totalPages > 1);

    saveReadingProgress(book, info.firstPage, state.totalPages);
  }

  function setAutoPlayPopover(open) {
    if (!autoPlayPopover || !autoPlayCfgBtn) return;
    autoPlayPopover.classList.toggle('hidden', !open);
    autoPlayCfgBtn.setAttribute('aria-expanded', String(open));
    autoPlayCfgBtn.closest('.fb-capsule')?.classList.toggle('is-popover-open', open);
    if (open && gotoInput && document.activeElement === gotoInput) {
      gotoInput.blur();
    }
    const g = window.gsap;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (open && g && !reduce) {
      g.fromTo(autoPlayPopover, { y: -6, opacity: 0 }, { y: 0, opacity: 1, duration: 0.18, ease: 'power2.out', clearProps: 'transform,opacity' });
    }
  }

  function updateAutoPlayInterval(sec) {
    const clean = Math.max(1, Math.min(600, Math.round(Number(sec) || 15)));
    state.autoplaySec = clean;
    saveReaderPrefs({ autoplaySec: clean });
    if (autoPlaySecBadge) autoPlaySecBadge.textContent = `${clean}s`;
    if (autoPlayCustomInput) autoPlayCustomInput.value = String(clean);
    autoPlayBtn.dataset.tip = getLang() === 'en' ? `Auto-Play (${clean}s)` : `Putar Otomatis (${clean}d)`;
    autoPlayPopover?.querySelectorAll('[data-ap-sec]').forEach((b) => {
      b.classList.toggle('active', Number(b.getAttribute('data-ap-sec')) === clean);
    });
    if (state.autoPlaying) {
      state.autoPlayDeadline = performance.now() + clean * 1000;
    }
  }

  function stopAutoPlay(silent = false) {
    const wasPlaying = state.autoPlaying;
    state.autoPlaying = false;
    state.isAutoFlipping = false;
    if (state.autoPlayRaf) {
      cancelAnimationFrame(state.autoPlayRaf);
      state.autoPlayRaf = 0;
    }
    clearTimeout(state.autoFlipGuardTimer);
    autoPlayBtn.classList.remove('active');
    autoPlayBtn.innerHTML = `${ICONS.play}<span class="fb-ap-sec-badge" id="fb-ap-sec-badge">${state.autoplaySec}s</span>`;
    autoPlayBtn.title = `Auto-Play (${state.autoplaySec}s)`;
    autoPlayStatus?.classList.add('hidden');
    if (autoPlayProgressFill) autoPlayProgressFill.style.width = '0%';
    if (wasPlaying && !silent) {
      // keep clean non-noisy UX
    }
  }

  function runAutoPlayFrame(now) {
    if (state.destroyed || !state.autoPlaying) return;
    const totalMs = state.autoplaySec * 1000;
    const remainMs = Math.max(0, state.autoPlayDeadline - now);
    const pct = Math.min(100, Math.max(0, ((totalMs - remainMs) / totalMs) * 100));
    const remSec = Math.max(1, Math.ceil(remainMs / 1000));

    if (autoPlayProgressFill) autoPlayProgressFill.style.width = `${pct.toFixed(1)}%`;
    if (autoPlayStatusText) {
      const info = getSpreadInfo();
      autoPlayStatusText.textContent =
        getLang() === 'en'
          ? `Autoplay (${state.autoplaySec}s) • Page ${info.firstPage}/${state.totalPages} • Next in ${remSec}s`
          : `Autoplay (${state.autoplaySec}s) • Hal. ${info.firstPage}/${state.totalPages} • Lanjut dlm ${remSec}s`;
    }

    if (remainMs <= 0) {
      if (document.getElementById('fb-next')?.disabled) {
        stopAutoPlay();
        showToast(getLang() === 'en' ? 'Auto-Play finished on the last page.' : 'Auto-Play selesai di halaman terakhir.');
        return;
      }
      state.isAutoFlipping = true;
      clearTimeout(state.autoFlipGuardTimer);
      flipNextPage();
      state.autoFlipGuardTimer = setTimeout(() => {
        state.isAutoFlipping = false;
      }, 950);
      state.autoPlayDeadline = performance.now() + state.autoplaySec * 1000;
    }

    state.autoPlayRaf = requestAnimationFrame(runAutoPlayFrame);
  }

  function toggleAutoPlay() {
    if (state.autoPlaying) {
      stopAutoPlay();
      return;
    }
    if (document.getElementById('fb-next')?.disabled) {
      showToast(getLang() === 'en' ? 'Already on the last page.' : 'Sudah berada di halaman terakhir.');
      return;
    }
    setAutoPlayPopover(false);
    if (state.showThumbs) toggleThumbnails(false);
    state.autoPlaying = true;
    state.autoPlayDeadline = performance.now() + state.autoplaySec * 1000;
    autoPlayBtn.classList.add('active');
    autoPlayBtn.innerHTML = `${ICONS.pause}<span class="fb-ap-sec-badge" id="fb-ap-sec-badge">${state.autoplaySec}s</span>`;
    autoPlayBtn.title = getLang() === 'en' ? 'Stop Auto-Play' : 'Hentikan Auto-Play';
    autoPlayStatus?.classList.remove('hidden');
    showToast(
      getLang() === 'en'
        ? `Auto-Play active (${state.autoplaySec} sec/page).`
        : `Auto-Play aktif (${state.autoplaySec} detik/halaman).`
    );
    state.autoPlayRaf = requestAnimationFrame(runAutoPlayFrame);
  }

  // Read Aloud (Web Speech API — Chrome, Google App & Safari safe)
  let speechStartTimer = 0;
  function stopSpeech() {
    clearTimeout(speechStartTimer);
    state.speaking = false;
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    ttsPill.classList.add('hidden');
    ttsBtn.classList.remove('active');
  }

  function startSpeech() {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      showToast(t('readerTtsUnsupported'));
      return;
    }
    const text = (book.pages && book.pages[state.currentIndex]) || book.description || book.title;
    if (!text || !text.trim()) {
      showToast('Halaman bergambar ini tidak memiliki teks untuk dibacakan.');
      return;
    }
    clearTimeout(speechStartTimer);
    try {
      window.speechSynthesis.cancel();
    } catch {}
    state.speaking = true;
    ttsPill.classList.remove('hidden');
    ttsBtn.classList.add('active');
    ttsStatus.textContent = `Hal. ${state.currentIndex + 1} / ${state.totalPages}`;

    speechStartTimer = setTimeout(() => {
      if (state.destroyed || !state.speaking) return;
      try {
        const u = new SpeechSynthesisUtterance(text);
        const targetLang = book.language === 'en' ? 'en-US' : 'id-ID';
        u.lang = targetLang;
        u.rate = state.ttsRate;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const matchedVoice = voices.find((v) => v.lang?.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()));
        if (matchedVoice) u.voice = matchedVoice;
        u.onstart = () => {
          if (state.destroyed) return;
          state.speaking = true;
          ttsPill.classList.remove('hidden');
          ttsBtn.classList.add('active');
          ttsStatus.textContent = `Hal. ${state.currentIndex + 1} / ${state.totalPages}`;
        };
        u.onend = () => {
          if (state.destroyed) return;
          if (state.speaking && state.currentIndex < state.totalPages - 1) {
            flipNextPage();
            setTimeout(() => {
              if (state.speaking && !state.destroyed) startSpeech();
            }, 780);
          } else {
            stopSpeech();
          }
        };
        u.onerror = () => stopSpeech();
        window.speechSynthesis.speak(u);
      } catch {
        stopSpeech();
      }
    }, 60);
  }

  // =========================================================================
  // STRICT PDF CANVAS RENDERER + PRIORITY LAZY LOADING (±2 pages around active)
  // =========================================================================

  function applyCachedImageToNode(pageIndex, dataUrl) {
    const node = state.pageNodes[pageIndex];
    if (!node) return;
    const img = node.querySelector('img.fb-page-img');
    if (img && img.src !== dataUrl) {
      img.src = dataUrl;
      img.classList.add('loaded');
    }
    const ph = node.querySelector('.fb-page-placeholder');
    if (ph) ph.remove();
  }

  async function renderSinglePdfPage(pageIndex, targetScale = null) {
    if (state.destroyed || !state.pdfDoc) return null;
    if (state.pageCache.has(pageIndex)) {
      const cached = state.pageCache.get(pageIndex);
      applyCachedImageToNode(pageIndex, cached);
      return cached;
    }
    if (state.renderingPages.has(pageIndex)) return null;
    state.renderingPages.add(pageIndex);

    try {
      const page = await state.pdfDoc.getPage(pageIndex + 1);
      if (state.destroyed) return null;

      const baseVp = page.getViewport({ scale: 1 });
      // High-DPI crisp canvas rendering (scale 1.5 - 2.0) for sharp photos, illustrations, and typography
      const scale = targetScale || Math.min(2.0, Math.max(1.5, 1150 / Math.max(300, baseVp.width)));
      const vp = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });

      // Crisp white paper background before rendering PDF page
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      if (state.destroyed) return null;

      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      // Free canvas memory immediately
      canvas.width = 0;
      canvas.height = 0;

      // Simple LRU cap (keep up to 40 high-DPI pages in RAM so 100+ page zines stay light & fast)
      if (state.pageCache.size >= 40) {
        const oldestKey = state.pageCache.keys().next().value;
        if (Math.abs(oldestKey - state.currentIndex) > 4) {
          state.pageCache.delete(oldestKey);
        }
      }

      state.pageCache.set(pageIndex, dataUrl);
      applyCachedImageToNode(pageIndex, dataUrl);
      return dataUrl;
    } catch (err) {
      console.error(`[Flipbook] Gagal render halaman ${pageIndex + 1}:`, err);
      return null;
    } finally {
      state.renderingPages.delete(pageIndex);
    }
  }

  /**
   * True Lazy Loader: Enqueues ONLY active page + 2 pages before & 2 pages after
   * (plus +3 so spread flips are always pre-warmed). Never renders all 100+ pages eagerly.
   */
  function scheduleLazyWindow(centerIdx) {
    if (!state.pdfDoc || state.destroyed) return;
    const offsets = [0, 1, 2, -1, -2, 3];
    const priority = [];
    for (const off of offsets) {
      const idx = centerIdx + off;
      if (idx >= 0 && idx < state.totalPages && !state.pageCache.has(idx)) {
        priority.push(idx);
      } else if (idx >= 0 && idx < state.totalPages && state.pageCache.has(idx)) {
        applyCachedImageToNode(idx, state.pageCache.get(idx));
      }
    }
    // Replace queue with freshly prioritized window so fast jumping renders the destination immediately
    state.renderQueue = priority;
    processRenderQueue();
  }

  async function processRenderQueue() {
    if (state.isProcessingQueue || state.destroyed) return;
    state.isProcessingQueue = true;
    try {
      while (state.renderQueue.length > 0 && !state.destroyed) {
        const nextIdx = state.renderQueue.shift();
        await renderSinglePdfPage(nextIdx);
      }
    } finally {
      state.isProcessingQueue = false;
    }
  }

  // =========================================================================
  // BOOK PROPORTIONS (80-85% VIEWPORT HEIGHT) & STPAGEFLIP LIFECYCLE
  // =========================================================================

  function computeBookGeometry() {
    const isNarrow = window.innerWidth < 768;
    const isSingle = state.layoutMode === 'single' || state.totalPages === 1 || isNarrow;
    const sidePad = isNarrow ? 24 : 112;
    const vertPad = 18;

    const availW = Math.max(200, stageEl.clientWidth - sidePad);
    const availH = Math.max(240, Math.min(stageEl.clientHeight - vertPad, Math.round(window.innerHeight * 0.84)));

    let pageH = availH;
    let pageW = Math.round(pageH * state.pageRatio);

    if (isSingle) {
      if (pageW > availW) {
        pageW = Math.floor(availW);
        pageH = Math.round(pageW / state.pageRatio);
      }
    } else {
      // Spread mode: 2 pages side-by-side guaranteed to fit inside availW & availH
      if (pageW * 2 > availW) {
        pageW = Math.floor(availW / 2);
        pageH = Math.round(pageW / state.pageRatio);
      }
      if (pageH > availH) {
        pageH = availH;
        pageW = Math.round(pageH * state.pageRatio);
      }
    }

    pageW = Math.max(150, Math.round(pageW * state.zoom));
    pageH = Math.max(210, Math.round(pageH * state.zoom));

    return {
      isSingle,
      pageW,
      pageH,
      totalW: isSingle ? pageW : pageW * 2,
    };
  }

  async function buildPageFlip() {
    if (state.destroyed || !state.pdfDoc || !state.PageFlipCtor) return;

    state.readyForSound = false;
    const geom = computeBookGeometry();

    if (state.pageFlip) {
      try {
        state.pageFlip.destroy();
      } catch {}
      state.pageFlip = null;
    }

    zoomWrap.innerHTML = '';
    zoomWrap.style.width = `${geom.totalW}px`;
    zoomWrap.style.height = `${geom.pageH}px`;
    stageEl.classList.toggle('fb-zoomed', state.zoom > 1.02);

    const mountEl = document.createElement('div');
    mountEl.className = 'fb-mount-host';
    mountEl.style.width = `${geom.totalW}px`;
    mountEl.style.height = `${geom.pageH}px`;
    zoomWrap.appendChild(mountEl);

    // Create page elements; inject any already-cached DataURLs instantly
    state.pageNodes = [];
    for (let i = 0; i < state.totalPages; i++) {
      const pageEl = document.createElement('div');
      pageEl.className = 'fb-page';
      // Front & back cover density = hard in spread mode for authentic closed-cover feel
      const isCover = !geom.isSingle && (i === 0 || (i === state.totalPages - 1 && state.totalPages > 1));
      pageEl.dataset.density = isCover ? 'hard' : 'soft';

      const cached = state.pageCache.get(i);
      pageEl.innerHTML = cached
        ? `<div class="fb-page-inner"><img class="fb-page-img loaded" src="${cached}" alt="Halaman ${i + 1}" draggable="false"></div>`
        : `<div class="fb-page-inner">
             <div class="fb-page-placeholder">
               <div class="fb-page-mini-spin"></div>
               <span>Hal. ${i + 1}</span>
             </div>
             <img class="fb-page-img" alt="Halaman ${i + 1}" draggable="false">
           </div>`;
      state.pageNodes.push(pageEl);
    }

    const isZoomed = state.zoom > 1.02;
    const pageFlip = new state.PageFlipCtor(mountEl, {
      width: geom.pageW,
      height: geom.pageH,
      size: 'fixed',
      minWidth: geom.pageW,
      maxWidth: geom.pageW,
      minHeight: geom.pageH,
      maxHeight: geom.pageH,
      showCover: !geom.isSingle && state.totalPages > 1,
      usePortrait: geom.isSingle,
      autoSize: false,
      drawShadow: true,
      maxShadowOpacity: 0.48,
      flippingTime: 680,
      startPage: state.currentIndex,
      showPageCorners: !isZoomed,
      mobileScrollSupport: false,
      swipeDistance: 25,
      clickEventForward: false,
      // Disable PageFlip drag interception while zoomed so touch & mouse pan freely across top/middle/bottom
      useMouseEvents: !isZoomed,
    });

    pageFlip.on('init', (e) => {
      if (state.destroyed) return;
      state.currentIndex = Number(e.data?.page ?? state.currentIndex);
      updateIndicators();
      setTimeout(() => {
        state.readyForSound = true;
      }, 250);
    });

    pageFlip.on('flip', (e) => {
      if (state.destroyed) return;
      state.currentIndex = Number(e.data) || 0;
      if (state.autoPlaying && !state.isAutoFlipping) {
        stopAutoPlay();
        showToast('Auto-Play dijeda karena halaman dipindah manual.');
      }
      if (state.readyForSound) {
        playPageFlipSound();
        trackReaderOnce();
      }
      updateIndicators();
      scheduleLazyWindow(state.currentIndex);
    });

    pageFlip.loadFromHTML(state.pageNodes);
    state.pageFlip = pageFlip;

    // Immediately render active page/spread so user sees crisp PDF immediately
    let initialNeeded;
    if (geom.isSingle || state.currentIndex === 0) {
      initialNeeded = [state.currentIndex];
    } else {
      const leftIdx = state.currentIndex % 2 === 1 ? state.currentIndex : Math.max(0, state.currentIndex - 1);
      initialNeeded = leftIdx + 1 < state.totalPages ? [leftIdx, leftIdx + 1] : [leftIdx];
    }

    await Promise.all(initialNeeded.map((idx) => renderSinglePdfPage(idx)));
    loadingEl.classList.add('hidden');
    updateIndicators();
    scheduleLazyWindow(initialNeeded[0]);
  }

  function flipPrevPage() {
    if (state.showThumbs) toggleThumbnails(false);
    if (!state.pageFlip) return;
    trackReaderOnce();
    state.pageFlip.flipPrev('top');
  }

  function flipNextPage() {
    if (state.showThumbs) toggleThumbnails(false);
    if (!state.pageFlip) return;
    trackReaderOnce();
    state.pageFlip.flipNext('top');
  }

  function goToPageIndex(targetIdx) {
    const clamped = Math.max(0, Math.min(state.totalPages - 1, targetIdx));
    if (state.showThumbs) toggleThumbnails(false);
    if (!state.pageFlip) return;

    trackReaderOnce();
    scheduleLazyWindow(clamped);

    if (clamped === state.currentIndex) return;
    if (Math.abs(clamped - state.currentIndex) <= 2) {
      state.pageFlip.flip(clamped, 'top');
    } else {
      state.pageFlip.turnToPage(clamped);
    }
  }

  async function adjustZoom(delta) {
    const nextZoom = Math.max(0.75, Math.min(1.85, Number((state.zoom + delta * 0.15).toFixed(2))));
    if (nextZoom === state.zoom) return;
    const maxScrollX = Math.max(1, stageEl.scrollWidth - stageEl.clientWidth);
    const maxScrollY = Math.max(1, stageEl.scrollHeight - stageEl.clientHeight);
    const ratioX = state.zoom > 1.02 ? stageEl.scrollLeft / maxScrollX : 0.5;
    const ratioY = state.zoom > 1.02 ? stageEl.scrollTop / maxScrollY : 0;

    state.zoom = nextZoom;
    zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    await buildPageFlip();

    if (state.zoom > 1.02) {
      requestAnimationFrame(() => {
        const nextMaxX = Math.max(0, stageEl.scrollWidth - stageEl.clientWidth);
        const nextMaxY = Math.max(0, stageEl.scrollHeight - stageEl.clientHeight);
        stageEl.scrollLeft = Math.round(nextMaxX * ratioX);
        stageEl.scrollTop = Math.round(nextMaxY * ratioY);
      });
    } else {
      stageEl.scrollLeft = 0;
      stageEl.scrollTop = 0;
    }
  }

  // Lazy-loaded Thumbnail Grid (uses IntersectionObserver so 100+ page books stay snappy)
  function toggleThumbnails(forceState = null) {
    const next = forceState !== null ? forceState : !state.showThumbs;
    state.showThumbs = next;
    thumbBtn.classList.toggle('active', next);

    if (state.thumbObserver) {
      state.thumbObserver.disconnect();
      state.thumbObserver = null;
    }

    if (!next) {
      altView.classList.add('hidden');
      zoomWrap.classList.remove('hidden');
      sidePrev.classList.remove('hidden');
      sideNext.classList.remove('hidden');
      return;
    }

    stopAutoPlay();
    zoomWrap.classList.add('hidden');
    sidePrev.classList.add('hidden');
    sideNext.classList.add('hidden');
    altView.classList.remove('hidden');
    altView.innerHTML = `<div class="reader-thumb-grid" id="fb-thumb-grid"></div>`;
    const grid = document.getElementById('fb-thumb-grid');

    state.thumbObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const card = entry.target;
          const idx = Number(card.getAttribute('data-thumb-idx'));
          state.thumbObserver.unobserve(card);
          renderSinglePdfPage(idx).then((dataUrl) => {
            if (!dataUrl || state.destroyed || !state.showThumbs) return;
            const img = card.querySelector('img');
            if (img) {
              img.src = dataUrl;
              img.style.opacity = '1';
            }
          });
        }
      },
      { root: altView, rootMargin: '200px' }
    );

    for (let i = 0; i < state.totalPages; i++) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `thumb-item ${i === state.currentIndex ? 'current' : ''}`;
      card.setAttribute('data-thumb-idx', String(i));
      const cached = state.pageCache.get(i);
      card.innerHTML = `
        <div class="fb-thumb-frame">
          <img ${cached ? `src="${cached}" style="opacity:1;"` : 'style="opacity:0;"'} alt="Halaman ${i + 1}">
        </div>
        <span>Hal. ${i + 1}</span>
      `;
      card.addEventListener('click', () => {
        toggleThumbnails(false);
        goToPageIndex(i);
      });
      grid.appendChild(card);
      if (!cached) state.thumbObserver.observe(card);
    }
  }

  function showLoadError(message) {
    loadingEl.classList.remove('hidden');
    loadingEl.innerHTML = `
      <div class="fb-error-card">
        <h3>Gagal Memuat Dokumen PDF</h3>
        <p>${esc(message)}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px;">
          <button type="button" class="btn btn-primary btn-sm" id="fb-retry-btn">Coba Lagi</button>
          <a href="/api/books/${encodeURIComponent(book.slug)}/download" class="btn btn-sm">⬇ Unduh PDF</a>
        </div>
      </div>
    `;
    document.getElementById('fb-retry-btn')?.addEventListener('click', () => {
      mountFlipbook(container, book, { mode, navigate, openShareModal, showToast });
    });
  }

  // Bind Toolbar & Navigation Events
  document.getElementById('fb-zoom-in').addEventListener('click', () => adjustZoom(1));
  document.getElementById('fb-zoom-out').addEventListener('click', () => adjustZoom(-1));

  layoutBtn.addEventListener('click', () => {
    stopAutoPlay();
    if (window.innerWidth < 768) {
      state.layoutMode = 'single';
      updateLayoutButton();
      showToast(
        getLang() === 'en'
          ? '2-page spread view is available on tablet/desktop screens.'
          : 'Tampilan 2 halaman tersedia pada layar tablet/desktop.'
      );
      return;
    }
    state.layoutMode = state.layoutMode === 'spread' ? 'single' : 'spread';
    updateLayoutButton();
    if (state.showThumbs) toggleThumbnails(false);
    buildPageFlip();
    showToast(state.layoutMode === 'spread' ? 'Mode 2 Halaman (Spread) aktif.' : 'Mode 1 Halaman (Single) aktif.');
  });

  autoPlayBtn.addEventListener('click', toggleAutoPlay);
  autoPlayCfgBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = autoPlayPopover?.classList.contains('hidden');
    setAutoPlayPopover(Boolean(isHidden));
  });
  autoPlayPopover?.addEventListener('click', (e) => e.stopPropagation());
  autoPlayPopover?.querySelectorAll('[data-ap-sec]').forEach((presetBtn) => {
    presetBtn.addEventListener('click', () => {
      updateAutoPlayInterval(Number(presetBtn.getAttribute('data-ap-sec')));
      setAutoPlayPopover(false);
      showToast(
        getLang() === 'en'
          ? `Auto-Play interval set to ${state.autoplaySec} sec.`
          : `Interval Auto-Play diatur ke ${state.autoplaySec} detik.`
      );
    });
  });
  document.getElementById('fb-ap-apply')?.addEventListener('click', () => {
    updateAutoPlayInterval(Number(autoPlayCustomInput?.value || 15));
    setAutoPlayPopover(false);
    showToast(
      getLang() === 'en'
        ? `Custom Auto-Play interval set to ${state.autoplaySec} sec.`
        : `Interval Auto-Play custom diatur ke ${state.autoplaySec} detik.`
    );
  });
  autoPlayCustomInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      updateAutoPlayInterval(Number(autoPlayCustomInput.value || 15));
      setAutoPlayPopover(false);
      showToast(
        getLang() === 'en'
          ? `Custom Auto-Play interval set to ${state.autoplaySec} sec.`
          : `Interval Auto-Play custom diatur ke ${state.autoplaySec} detik.`
      );
    }
  });
  document.getElementById('fb-ap-status-pause')?.addEventListener('click', () => stopAutoPlay());
  const onDocClickCloseAp = () => setAutoPlayPopover(false);
  const onVisChangeAp = () => {
    if (document.hidden && state.autoPlaying) stopAutoPlay();
  };
  document.addEventListener('click', onDocClickCloseAp);
  document.addEventListener('visibilitychange', onVisChangeAp);
  document.getElementById('fb-first').addEventListener('click', () => {
    stopAutoPlay();
    goToPageIndex(0);
  });
  document.getElementById('fb-prev').addEventListener('click', () => {
    stopAutoPlay();
    flipPrevPage();
  });
  document.getElementById('fb-next').addEventListener('click', () => {
    stopAutoPlay();
    flipNextPage();
  });
  document.getElementById('fb-last').addEventListener('click', () => {
    stopAutoPlay();
    goToPageIndex(state.totalPages - 1);
  });
  sidePrev.addEventListener('click', () => {
    stopAutoPlay();
    flipPrevPage();
  });
  sideNext.addEventListener('click', () => {
    stopAutoPlay();
    flipNextPage();
  });

  muteBtn.addEventListener('click', () => {
    state.muted = toggleFlipSoundMute();
    muteBtn.innerHTML = state.muted ? ICONS.soundOff : ICONS.soundOn;
    muteBtn.classList.toggle('muted', state.muted);
    showToast(state.muted ? 'Suara membalik kertas dibisukan.' : 'Suara membalik kertas aktif.');
    if (!state.muted) playPageFlipSound();
  });

  thumbBtn.addEventListener('click', () => toggleThumbnails());
  ttsBtn.addEventListener('click', () => (state.speaking ? stopSpeech() : startSpeech()));
  document.getElementById('fb-tts-stop').addEventListener('click', stopSpeech);
  document.getElementById('fb-tts-rate').addEventListener('click', (e) => {
    const rates = [0.85, 1.0, 1.25, 1.5];
    state.ttsRate = rates[(rates.indexOf(state.ttsRate) + 1) % rates.length];
    saveReaderPrefs({ ttsRate: state.ttsRate });
    e.currentTarget.textContent = `${state.ttsRate}x`;
    if (state.speaking) startSpeech();
  });

  document.getElementById('fb-share').addEventListener('click', () => openShareModal(book));

  const backBtn = document.getElementById('fb-back-btn');
  if (backBtn) {
    backBtn.addEventListener('click', () => navigate(`/buku/${encodeURIComponent(book.slug)}`));
  }

  const themeBtn = document.getElementById('fb-theme');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = toggleTheme();
      themeBtn.innerHTML = next === 'dark' ? ICONS.sun : ICONS.moon;
    });
  }

  document.getElementById('fb-goto-form').addEventListener('submit', (e) => {
    e.preventDefault();
    stopAutoPlay();
    const num = Number(gotoInput.value);
    if (!Number.isNaN(num)) goToPageIndex(num - 1);
  });

  sliderEl.addEventListener('input', () => {
    badgeLeft.textContent = String(sliderEl.value);
  });
  sliderEl.addEventListener('change', () => {
    stopAutoPlay();
    const val = Number(sliderEl.value);
    if (!Number.isNaN(val)) goToPageIndex(val - 1);
  });

  function syncFullscreenButton(isFs) {
    fsBtn.classList.toggle('active', isFs);
    fsBtn.innerHTML = isFs ? ICONS.exitFullscreen : ICONS.fullscreen;
    fsBtn.title = isFs ? t('readerExitFullscreen') : t('readerFullscreen');
  }

  function setExpandedOverlay(open) {
    shell.classList.toggle('fb-expanded-overlay', open);
    document.body.classList.toggle('fb-overlay-open', open);
    syncFullscreenButton(open);
    setTimeout(() => {
      if (!state.destroyed && !state.showThumbs) buildPageFlip();
    }, 150);
  }

  async function toggleFullscreen() {
    const nativeFsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (shell.classList.contains('fb-expanded-overlay')) {
      setExpandedOverlay(false);
      return;
    }
    if (nativeFsEl) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen();
      } catch {
        setExpandedOverlay(false);
      }
      return;
    }

    const reqFs = shell.requestFullscreen || shell.webkitRequestFullscreen;
    if (typeof reqFs === 'function') {
      try {
        await reqFs.call(shell);
        return;
      } catch {
        // Fallback for Safari / iOS when native fullscreen is disallowed
      }
    }
    setExpandedOverlay(true);
  }
  fsBtn.addEventListener('click', toggleFullscreen);

  const onFullscreenChange = () => {
    const isFs = (document.fullscreenElement || document.webkitFullscreenElement) === shell || shell.classList.contains('fb-expanded-overlay');
    syncFullscreenButton(isFs);
    setTimeout(() => {
      if (!state.destroyed && !state.showThumbs) buildPageFlip();
    }, 150);
  };

  const onKeyDown = (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape' && shell.classList.contains('fb-expanded-overlay')) {
      e.preventDefault();
      setExpandedOverlay(false);
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      stopAutoPlay();
      flipNextPage();
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      stopAutoPlay();
      flipPrevPage();
    } else if (e.key === 'Home') {
      e.preventDefault();
      stopAutoPlay();
      goToPageIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      stopAutoPlay();
      goToPageIndex(state.totalPages - 1);
    } else if (e.key === '+' || e.key === '=') {
      adjustZoom(1);
    } else if (e.key === '-') {
      adjustZoom(-1);
    } else if (e.key.toLowerCase() === 'm') {
      muteBtn.click();
    } else if (e.key.toLowerCase() === 'f') {
      toggleFullscreen();
    }
  };

  let lastWindowWidth = window.innerWidth;
  const onWindowResize = () => {
    clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(() => {
      if (state.destroyed || state.showThumbs || !state.pdfDoc) return;
      const crossedBreakpoint = (lastWindowWidth < 768) !== (window.innerWidth < 768);
      lastWindowWidth = window.innerWidth;
      if (crossedBreakpoint) {
        state.layoutMode = window.innerWidth < 768 ? 'single' : 'spread';
        updateLayoutButton();
      }
      buildPageFlip();
    }, 200);
  };

  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onWindowResize);

  // Desktop mouse drag-to-pan across top/middle/bottom when zoomed > 100%
  let dragPanActive = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartScrollLeft = 0;
  let dragStartScrollTop = 0;

  const onStageMouseDown = (e) => {
    if (state.zoom <= 1.02 || e.button !== 0) return;
    if (e.target.closest('button, a, input')) return;
    dragPanActive = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartScrollLeft = stageEl.scrollLeft;
    dragStartScrollTop = stageEl.scrollTop;
    stageEl.classList.add('is-dragging');
  };

  const onStageMouseMove = (e) => {
    if (!dragPanActive) return;
    stageEl.scrollLeft = dragStartScrollLeft - (e.clientX - dragStartX);
    stageEl.scrollTop = dragStartScrollTop - (e.clientY - dragStartY);
  };

  const onStageMouseUp = () => {
    if (!dragPanActive) return;
    dragPanActive = false;
    stageEl.classList.remove('is-dragging');
  };

  stageEl.addEventListener('mousedown', onStageMouseDown);
  window.addEventListener('mousemove', onStageMouseMove);
  window.addEventListener('mouseup', onStageMouseUp);

  activeFlipbookCleanup = () => {
    state.destroyed = true;
    stopAutoPlay();
    stopSpeech();
    clearTimeout(state.resizeTimer);
    document.body.classList.remove('fb-overlay-open');
    if (state.thumbObserver) state.thumbObserver.disconnect();
    document.removeEventListener('fullscreenchange', onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    document.removeEventListener('click', onDocClickCloseAp);
    document.removeEventListener('visibilitychange', onVisChangeAp);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onWindowResize);
    stageEl.removeEventListener('mousedown', onStageMouseDown);
    window.removeEventListener('mousemove', onStageMouseMove);
    window.removeEventListener('mouseup', onStageMouseUp);
    if (document.fullscreenElement === shell) {
      document.exitFullscreen().catch(() => {});
    }
    if (state.pageFlip) {
      try {
        state.pageFlip.destroy();
      } catch {}
    }
    if (state.pdfDoc) {
      state.pdfDoc.destroy().catch(() => {});
    }
    state.pageCache.clear();
  };

  // =========================================================================
  // INITIALIZE PDF.JS + STPAGEFLIP (STRICT CANVAS MODE, NO TEXT FALLBACK)
  // =========================================================================
  try {
    loadingText.textContent = 'Memuat mesin pembaca PDF...';
    const [pdfjsLib, pageFlipMod] = await Promise.all([
      import('/vendor/pdfjs/pdf.min.mjs'),
      import('/vendor/page-flip/page-flip.module.js'),
    ]);
    if (state.destroyed) return;

    pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    state.PageFlipCtor = pageFlipMod.PageFlip;

    loadingText.textContent = 'Membuka berkas PDF asli...';
    const loadingTask = pdfjsLib.getDocument({
      url: book.file_path,
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    });

    state.pdfDoc = await loadingTask.promise;
    if (state.destroyed) return;

    state.totalPages = state.pdfDoc.numPages || state.totalPages;
    if (state.currentIndex >= state.totalPages) state.currentIndex = 0;

    // Read real aspect ratio from page 1 so vertical magazines/zines keep exact proportions
    const page1 = await state.pdfDoc.getPage(1);
    const vp1 = page1.getViewport({ scale: 1 });
    if (vp1.width > 0 && vp1.height > 0) {
      state.pageRatio = vp1.width / vp1.height;
    }

    renderDots();
    updateLayoutButton();
    loadingText.textContent = 'Merender halaman pembuka...';
    await buildPageFlip();
  } catch (err) {
    console.error('[Flipbook] Error memuat PDF:', err);
    showLoadError(err?.message || 'Berkas PDF tidak dapat dirender pada browser ini.');
  }
}
