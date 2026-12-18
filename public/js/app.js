import { api, mountZineErrorAlert } from './api.js';
import { applyStaticI18n, getLang, setLang, t } from './i18n.js';
import {
  getAllReadingProgress,
  getReadingProgress,
  getSavedBooks,
  isBookSaved,
  removeReadingProgress,
  setTheme,
  toggleSavedBook,
  toggleTheme,
  updateThemeIcons,
} from './storage.js';
import { cleanupReader, mountReader } from './reader.js';
import { mountFlipbook } from './flipbook.js';
import { cleanupFilmPlayer, renderFilmCard, renderFilmCatalog, renderFilmDetail, renderFilmPlayer } from './film.js';
import { mountAdmin } from './admin.js';
import { animateHomeHero, animatePageCards, cleanupMotion, initFooterMascot, initScrollProgressBar } from './motion.js';
import { initBackgroundMusic } from './music.js';
import { initPustakawanChat } from './pustakawan.js';

const main = document.getElementById('main-content');

function syncClientMeta(description, canonicalPath) {
  if (description) {
    let descEl = document.querySelector('meta[name="description"]');
    if (!descEl) {
      descEl = document.createElement('meta');
      descEl.name = 'description';
      document.head.appendChild(descEl);
    }
    descEl.content = String(description).replace(/\s+/g, ' ').trim().slice(0, 160);
  }
  if (canonicalPath) {
    let linkEl = document.querySelector('link[rel="canonical"]');
    if (!linkEl) {
      linkEl = document.createElement('link');
      linkEl.rel = 'canonical';
      document.head.appendChild(linkEl);
    }
    linkEl.href = `${window.location.origin}${canonicalPath}`;
  }
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function langLabel(code) {
  if (code === 'id') return 'Bahasa Indonesia';
  if (code === 'en') return 'English';
  return String(code || '').toUpperCase();
}

function catLabel(bookOrCat) {
  const isEn = getLang() === 'en';
  return isEn
    ? bookOrCat.category_name_en || bookOrCat.name_en || bookOrCat.category_name || bookOrCat.name || ''
    : bookOrCat.category_name || bookOrCat.name || '';
}

function showToast(message) {
  const host = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

// Share Modal (BRD 3.6 + Film Share)
function openShareModal(item) {
  const modal = document.getElementById('share-modal');
  const body = document.getElementById('share-modal-body');
  const isFilm = Boolean(item.isFilm);
  const url = `${window.location.origin}/${isFilm ? 'film' : 'buku'}/${encodeURIComponent(item.slug)}`;
  const shareText = `${item.title} — ${item.author || ''} | ${cachedBranding?.site_name || 'Pustaka Jaringan'}`;

  const recordShare = () => (isFilm ? api.shareFilm(item.slug) : api.trackShare(item.slug)).catch(() => {});

  body.innerHTML = `
    <p style="margin:0 0 12px;color:var(--text-muted);font-size:0.9rem;">
      <strong>${esc(item.title)}</strong><br>${esc(item.author || '')}
    </p>
    <div style="display:flex;gap:8px;">
      <input type="text" id="share-url-input" class="text-input" readonly value="${esc(url)}" style="flex:1;font-family:var(--font-mono);font-size:0.8rem;">
      <button type="button" class="btn btn-primary btn-sm" id="copy-share-url-btn">${esc(t('copyUrl'))}</button>
    </div>
    <p style="margin:16px 0 6px;font-size:0.78rem;font-family:var(--font-mono);text-transform:uppercase;color:var(--text-muted);">
      ${esc(t('shareVia'))}
    </p>
    <div class="share-grid">
      <a class="btn btn-sm share-ext" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(`${shareText}\n${url}`)}">WhatsApp</a>
      <a class="btn btn-sm share-ext" target="_blank" rel="noopener noreferrer" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}">X (Twitter)</a>
      <a class="btn btn-sm share-ext" target="_blank" rel="noopener noreferrer" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}">Facebook</a>
      <a class="btn btn-sm share-ext" target="_blank" rel="noopener noreferrer" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}">Telegram</a>
    </div>
    ${
      isFilm
        ? ''
        : `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border);">
             <a href="/api/books/${encodeURIComponent(item.slug)}/download" class="btn" style="width:100%;">⬇ ${esc(t('downloadPdf'))}</a>
           </div>`
    }
  `;

  document.getElementById('copy-share-url-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const inp = document.getElementById('share-url-input');
      inp.select();
      document.execCommand('copy');
    }
    recordShare();
    showToast(t('copiedUrl'));
  });

  body.querySelectorAll('.share-ext').forEach((a) => {
    a.addEventListener('click', recordShare);
  });

  modal.classList.remove('hidden');
}

function closeShareModal() {
  document.getElementById('share-modal').classList.add('hidden');
}

document.getElementById('share-modal-close').addEventListener('click', closeShareModal);
document.getElementById('share-modal').addEventListener('click', (e) => {
  if (e.target.id === 'share-modal') closeShareModal();
});

// Shared Book Card Renderer
function renderBookCard(book) {
  const category = catLabel(book);
  const featured = Boolean(book.is_starred || book.is_collective_featured);
  return `
    <article class="book-card${featured ? ' is-starred-card' : ''}">
      <a href="/buku/${esc(book.slug)}" data-link class="book-cover-wrap" aria-label="${esc(book.title)}">
        <img src="${esc(book.cover_path)}" alt="Sampul ${esc(book.title)}" loading="lazy">
        ${featured ? `<span class="star-featured-badge" title="${getLang() === 'en' ? 'Featured Pick' : 'Pilihan Unggulan'}">★</span>` : ''}
        <span class="book-lang-badge">${esc((book.language || 'id').toUpperCase())}</span>
      </a>
      <div class="book-card-body">
        ${category ? `<span class="book-cat">${esc(category)}</span>` : ''}
        <h3 class="book-title">
          <a href="/buku/${esc(book.slug)}" data-link>${esc(book.title)}</a>
        </h3>
        <p class="book-author">${esc(book.author)}${book.year ? ` • ${book.year}` : ''}</p>
        <div class="book-meta-row" title="${esc(t('viewsLabel'))} / ${esc(t('readersLabel'))}">
          <span>👁 ${Number(book.views || 0).toLocaleString('id-ID')}</span>
          <span>📖 ${Number(book.readers || 0).toLocaleString('id-ID')}</span>
          <span>${book.page_count || 1} ${esc(t('pagesUnit'))}</span>
        </div>
      </div>
    </article>
  `;
}

// ============================================================================
// PAGE 1: HOME (BERANDA) — BRD 3.1
// ============================================================================
async function renderHome() {
  const params = new URLSearchParams(window.location.search);
  const explicitSort = params.get('sort') || '';
  const sort = explicitSort || cachedBranding?.home_default_sort || 'newest';
  const category = params.get('category') || '';
  const page = Math.max(1, Number(params.get('page') || 1));

  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">Memuat katalog arsip...</div>`;

  const [summary, catRes, booksRes, filmsRes] = await Promise.all([
    api.getSummary(),
    api.getCategories('book'),
    api.getBooks({ sort, category, page, limit: 12 }),
    api.getFilms({ sort: 'popular', limit: 2 }).catch(() => ({ films: [] })),
  ]);

  const progressList = getAllReadingProgress();
  const latestRead = progressList[0];
  const isEn = getLang() === 'en';
  const L = (idText, enText) => (isEn ? enText : idText);
  const b = cachedBranding || {};
  const siteName = b.site_name || 'Pustaka Jaringan';
  const rawEyebrow = !isEn && b.hero_eyebrow ? b.hero_eyebrow.trim() : L('KOLEKTIF PERPUSTAKAAN JALANAN • AKSES TERBUKA', 'STREET LIBRARY COLLECTIVE • OPEN ACCESS');
  const heroEyebrow = /akses terbuka|open access/i.test(rawEyebrow)
    ? rawEyebrow
    : `${rawEyebrow} • ${L('AKSES TERBUKA', 'OPEN ACCESS')}`;
  const heroSub = L('ARSIP DIGITAL & KOLEKTIF LITERASI', 'DIGITAL ARCHIVE & LITERACY COLLECTIVE');
  const heroTitle = L('Semua arsip\nyang kamu cari.', 'Every archive\nyou are looking for.');
  const heroDesc = L(
    'Buku, zine, dan sinema dokumenter independen yang dirawat mandiri oleh perpustakaan jalanan, taman baca, dan kolektif akar rumput.',
    'Books, zines, and independent documentary cinema independently maintained by street libraries, reading rooms, and grassroots collectives.'
  );
  const heroBannerSrc = b.hero_banner || '/assets/logo-pustaka-jaringan.jpg';
  const isDefaultPjLogo = !b.hero_banner || heroBannerSrc.includes('logo-pustaka-jaringan');

  const featuredBook = (booksRes.books || [])[0] || null;
  const tonightBook = (booksRes.books || [])[1] || featuredBook;
  const tonightFilm = (filmsRes.films || [])[0] || null;
  const tonightFallbackBook = (booksRes.books || [])[2] || null;
  const tonightItems = [
    tonightBook
      ? {
          url: `/buku/${tonightBook.slug}`,
          cover: tonightBook.cover_path || '/assets/logo-pustaka-jaringan.jpg',
          title: tonightBook.title,
          meta: tonightBook.author || L('Arsip Buku', 'Book Archive'),
          isFilm: false,
        }
      : null,
    tonightFilm
      ? {
          url: `/film/${tonightFilm.slug}`,
          cover: tonightFilm.thumbnail_path || '/assets/logo-pustaka-jaringan.jpg',
          title: tonightFilm.title,
          meta: tonightFilm.director || L('Film Dokumenter', 'Documentary'),
          isFilm: true,
        }
      : tonightFallbackBook
        ? {
            url: `/buku/${tonightFallbackBook.slug}`,
            cover: tonightFallbackBook.cover_path || '/assets/logo-pustaka-jaringan.jpg',
            title: tonightFallbackBook.title,
            meta: tonightFallbackBook.author || L('Arsip Zine', 'Zine Archive'),
            isFilm: false,
          }
        : null,
  ].filter(Boolean);
  const totalArchiveCount = Number(summary.total_books || 0) + Number(summary.total_films || 0);

  const VISIBLE_LIMIT = 15;
  const allBookCats = catRes.categories || [];
  let visibleCats = allBookCats.slice(0, VISIBLE_LIMIT);
  if (category && !visibleCats.some((c) => c.slug === category)) {
    const activeCatObj = allBookCats.find((c) => c.slug === category);
    if (activeCatObj) {
      visibleCats = [...allBookCats.slice(0, VISIBLE_LIMIT - 1), activeCatObj];
    }
  }
  const overflowCount = Math.max(0, allBookCats.length - visibleCats.length);

  main.innerHTML = `
    <section class="pj-hero">
      <div class="container">
        <div class="pj-hero-grid">
          <div class="pj-hero-copy">
            <div class="pj-hero-banners">
              <a href="#catalog-section" class="pj-hero-pill" id="hero-pill-new">
                <span class="pj-pill-badge is-olive">${L('BARU', 'NEW')}</span>
                <span class="pj-pill-text">${L('Arsip Zine & Film Independen Terbaru', 'Latest Independent Zines & Films')}</span>
                <span class="pj-pill-arrow" aria-hidden="true">→</span>
              </a>
              <a href="/about" data-link class="pj-hero-pill">
                <span class="pj-pill-badge is-terra">${L('TERBUKA', 'OPEN')}</span>
                <span class="pj-pill-text">${L('Akses gratis tanpa akun, tanpa iklan', 'Free access, no account, no ads')}</span>
                <span class="pj-pill-star" aria-hidden="true">★</span>
              </a>
            </div>

            <span class="pj-hero-eyebrow">${esc(heroSub)}</span>
            <h1 class="pj-hero-display pj-hero-display--editorial">${esc(heroTitle).replace(/\n/g, '<br>')}</h1>
            <p class="pj-hero-desc">${esc(heroDesc)}</p>

            <form class="pj-hero-ai-box" id="hero-ai-form">
              <input
                type="text"
                id="hero-ai-input"
                class="pj-hero-ai-input"
                maxlength="400"
                autocomplete="off"
                placeholder="${L('Cari buku, zine, film, atau suasana hatimu...', 'Search books, zines, films, or your mood...')}"
              >
              <div class="pj-hero-ai-bottom">
                <button type="button" class="pj-hero-ai-mic" id="hero-ai-mic" aria-label="${L('Bicara dengan Fatima', 'Speak to Fatima')}" title="${L('Input suara', 'Voice input')}">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                    <line x1="12" y1="19" x2="12" y2="22"/>
                  </svg>
                </button>
                <button type="submit" class="pj-hero-ai-submit" id="hero-ai-submit">
                  ${L('Tanya Fatima', 'Ask Fatima')} <span aria-hidden="true">→</span>
                </button>
              </div>
            </form>

            <div class="pj-hero-ctas pj-hero-ctas--compact">
              <button type="button" class="btn btn-outline btn-sm pj-hero-cta-btn" id="hero-cta-books">
                <span>${L('Jelajahi Buku', 'Explore Books')}</span>
              </button>
              <a href="/film" data-link class="btn btn-outline btn-sm pj-hero-cta-btn">
                <span>${L('Tonton Film', 'Watch Films')}</span>
              </a>
            </div>

            <p class="pj-hero-footnote">
              <span>${L('NO. KATALOG TERBUKA • DIKELOLA KOLEKTIF JEJARING PERPUSTAKAAN JALANAN', 'OPEN ARCHIVE LEDGER • MAINTAINED BY STREET LIBRARY NETWORKS')}</span>
              <svg class="pj-hero-footnote-sprig" width="24" height="14" viewBox="0 0 24 14" fill="none" aria-hidden="true">
                <path d="M2 11c5-4 11-6 19-6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                <path d="M7 8c0-3 3-5 5-3-1 2-3 4-5 3z" fill="currentColor"/>
                <path d="M13 6c1-3 4-4 6-2-2 2-4 3-6 2z" fill="currentColor"/>
              </svg>
            </p>
          </div>

          <div class="pj-hero-visual">
            <div class="pj-hero-frame">
              <div class="pj-hero-frame-inner" aria-hidden="true"></div>
              <div class="pj-hero-frame-corners" aria-hidden="true"><span></span><span></span><span></span><span></span></div>

              <!-- Ornament 1: Rich Top-Left Ochre Sunburst, Double Terracotta Ribbon, Olive Leaf Garland & Left Botanical Stalk -->
              <svg class="pj-hero-ornament-tl pj-hero-ornament-float" viewBox="0 0 280 420" preserveAspectRatio="xMinYMin meet" fill="none" aria-hidden="true">
                <!-- Solid Ochre Corner Sunburst Wedge with Crisp Cream Negative-Space Rays -->
                <path d="M2 2H172C122 68 74 128 2 186Z" fill="var(--pj-orn-ochre)" opacity="0.72"/>
                <g stroke="var(--pj-orn-paper)" stroke-width="2.2" stroke-linecap="round">
                  <line x1="8" y1="8" x2="156" y2="12"/>
                  <line x1="8" y1="8" x2="146" y2="30"/>
                  <line x1="8" y1="8" x2="132" y2="52"/>
                  <line x1="8" y1="8" x2="118" y2="74"/>
                  <line x1="8" y1="8" x2="100" y2="96"/>
                  <line x1="8" y1="8" x2="82" y2="118"/>
                  <line x1="8" y1="8" x2="64" y2="138"/>
                  <line x1="8" y1="8" x2="44" y2="156"/>
                  <line x1="8" y1="8" x2="26" y2="172"/>
                  <line x1="8" y1="8" x2="10" y2="184"/>
                </g>

                <!-- Sweeping Arch Double Frame Lines (Terracotta + Ochre Scroll Curl) -->
                <path d="M12 198C74 146 130 82 178 10" stroke="var(--pj-orn-ochre)" stroke-width="2" stroke-linecap="round"/>
                <path d="M18 336C22 252 38 194 82 132C126 70 166 28 214 14" stroke="var(--pj-orn-terra)" stroke-width="3.2" stroke-linecap="round"/>
                <path d="M28 344C32 260 48 202 90 140C134 78 176 36 226 24" stroke="var(--pj-orn-terra)" stroke-width="1.35" stroke-linecap="round" opacity="0.75"/>
                <!-- Delicate Ochre Botanical Scrollwork Near Top Arch -->
                <path d="M196 34C212 22 232 22 242 32C248 38 242 48 232 45C225 43 226 35 232 34" stroke="var(--pj-orn-ochre)" stroke-width="1.8" stroke-linecap="round"/>
                <path d="M214 48C226 44 238 48 244 56" stroke="var(--pj-orn-ochre)" stroke-width="1.4" stroke-linecap="round"/>

                <!-- Curved Olive-Green Leaf Garland Hugging the Arch -->
                <path d="M36 186C74 142 114 96 154 38" stroke="var(--pj-orn-olive)" stroke-width="1.8" stroke-linecap="round"/>
                <g fill="var(--pj-orn-olive)">
                  <ellipse cx="48" cy="166" rx="7.5" ry="3.5" transform="rotate(-62 48 166)"/>
                  <ellipse cx="62" cy="148" rx="8" ry="3.7" transform="rotate(-55 62 148)"/>
                  <ellipse cx="78" cy="130" rx="8" ry="3.7" transform="rotate(-48 78 130)"/>
                  <ellipse cx="94" cy="112" rx="8" ry="3.7" transform="rotate(-42 94 112)"/>
                  <ellipse cx="110" cy="94" rx="7.6" ry="3.5" transform="rotate(-38 110 94)"/>
                  <ellipse cx="126" cy="74" rx="7.2" ry="3.3" transform="rotate(-34 126 74)"/>
                  <ellipse cx="142" cy="54" rx="6.6" ry="3.1" transform="rotate(-28 142 54)"/>
                  <ellipse cx="60" cy="176" rx="7.2" ry="3.4" transform="rotate(-14 60 176)"/>
                  <ellipse cx="76" cy="158" rx="7.8" ry="3.5" transform="rotate(-10 76 158)"/>
                  <ellipse cx="92" cy="140" rx="7.8" ry="3.5" transform="rotate(-6 92 140)"/>
                  <ellipse cx="109" cy="122" rx="7.5" ry="3.4" transform="rotate(-2 109 122)"/>
                  <ellipse cx="125" cy="102" rx="7.2" ry="3.3" transform="rotate(4 125 102)"/>
                  <ellipse cx="141" cy="82" rx="6.8" ry="3.1" transform="rotate(8 141 82)"/>
                  <ellipse cx="155" cy="60" rx="6.2" ry="2.9" transform="rotate(14 155 60)"/>
                </g>

                <!-- Left-Edge Botanical Wheat / Olive Stalk -->
                <path d="M40 378C34 326 36 276 46 228" stroke="var(--pj-orn-ochre)" stroke-width="1.8" stroke-linecap="round"/>
                <g fill="var(--pj-orn-ochre)" opacity="0.92">
                  <ellipse cx="29" cy="316" rx="6.5" ry="3.2" transform="rotate(-48 29 316)"/>
                  <ellipse cx="47" cy="310" rx="6.5" ry="3.2" transform="rotate(42 47 310)"/>
                  <ellipse cx="30" cy="292" rx="7" ry="3.3" transform="rotate(-44 30 292)"/>
                  <ellipse cx="48" cy="286" rx="7" ry="3.3" transform="rotate(40 48 286)"/>
                  <ellipse cx="32" cy="268" rx="6.8" ry="3.2" transform="rotate(-42 32 268)"/>
                  <ellipse cx="50" cy="262" rx="6.8" ry="3.2" transform="rotate(36 50 262)"/>
                  <ellipse cx="36" cy="244" rx="6" ry="2.9" transform="rotate(-34 36 244)"/>
                  <ellipse cx="52" cy="240" rx="6" ry="2.9" transform="rotate(32 52 240)"/>
                  <ellipse cx="46" cy="220" rx="5.5" ry="2.6" transform="rotate(-12 46 220)"/>
                </g>

                <!-- Small Bottom-Left Corner Sunburst -->
                <path d="M4 416L58 416C46 392 26 376 4 368Z" fill="var(--pj-orn-ochre)" opacity="0.45"/>
                <g stroke="var(--pj-orn-paper)" stroke-width="1.6" stroke-linecap="round">
                  <line x1="8" y1="412" x2="48" y2="404"/>
                  <line x1="8" y1="412" x2="36" y2="386"/>
                  <line x1="8" y1="412" x2="18" y2="376"/>
                </g>
              </svg>

              <!-- Ornament 2: Top-Right Network Constellation, Tilted Open Book & Vintage Film Reel -->
              <svg class="pj-hero-ornament-tr pj-hero-ornament-float" viewBox="0 0 260 220" fill="none" aria-hidden="true">
                <g stroke="var(--pj-orn-ochre)" stroke-width="1.5" opacity="0.82">
                  <line x1="18" y1="92" x2="72" y2="62"/>
                  <line x1="72" y1="62" x2="112" y2="96"/>
                  <line x1="112" y1="96" x2="162" y2="48"/>
                  <line x1="162" y1="48" x2="218" y2="28"/>
                  <line x1="162" y1="48" x2="196" y2="108"/>
                  <line x1="196" y1="108" x2="244" y2="86"/>
                  <line x1="112" y1="96" x2="156" y2="142"/>
                  <line x1="156" y1="142" x2="196" y2="108"/>
                </g>
                <g stroke="var(--pj-orn-terra)" stroke-width="1.45" opacity="0.72">
                  <line x1="58" y1="128" x2="112" y2="96"/>
                  <line x1="112" y1="96" x2="182" y2="96"/>
                  <line x1="182" y1="96" x2="226" y2="152"/>
                </g>
                <circle cx="18" cy="92" r="4" fill="var(--pj-orn-ochre)"/>
                <circle cx="72" cy="62" r="5" fill="var(--pj-orn-ochre)"/>
                <circle cx="112" cy="96" r="5.5" fill="var(--pj-orn-terra)"/>
                <circle cx="162" cy="48" r="6" fill="var(--pj-orn-ochre)"/>
                <circle cx="218" cy="28" r="4.5" fill="var(--pj-orn-ochre)"/>
                <circle cx="182" cy="96" r="8.5" fill="var(--pj-orn-terra)"/>
                <circle cx="196" cy="108" r="5.5" fill="var(--pj-orn-ochre)"/>
                <circle cx="156" cy="142" r="5" fill="var(--pj-orn-ochre)"/>
                <circle cx="226" cy="152" r="4.5" fill="var(--pj-orn-terra)"/>
                <!-- Tilted Open Book Linocut Sketch -->
                <g transform="translate(90 12) rotate(-12)">
                  <path d="M2 8c10-4 20-4 26 1v24c-6-4-16-4-26 0V8z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.5"/>
                  <path d="M28 9c6-5 16-5 26-1v25c-10-4-20-4-26 0V9z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.5"/>
                  <line x1="8" y1="15" x2="21" y2="14" stroke="var(--pj-orn-ink)" stroke-width="1.2"/>
                  <line x1="8" y1="21" x2="21" y2="20" stroke="var(--pj-orn-ink)" stroke-width="1.2"/>
                  <line x1="34" y1="14" x2="47" y2="15" stroke="var(--pj-orn-ink)" stroke-width="1.2"/>
                  <line x1="34" y1="20" x2="47" y2="21" stroke="var(--pj-orn-ink)" stroke-width="1.2"/>
                </g>
                <!-- Vintage Film Reel Accent -->
                <g transform="translate(206 54)" opacity="0.62">
                  <circle cx="22" cy="22" r="20" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.5"/>
                  <circle cx="22" cy="22" r="4.5" stroke="var(--pj-orn-ink)" stroke-width="1.3"/>
                  <circle cx="22" cy="10" r="3.4" fill="var(--pj-orn-ink)" opacity="0.65"/>
                  <circle cx="22" cy="34" r="3.4" fill="var(--pj-orn-ink)" opacity="0.65"/>
                  <circle cx="10" cy="22" r="3.4" fill="var(--pj-orn-ink)" opacity="0.65"/>
                  <circle cx="34" cy="22" r="3.4" fill="var(--pj-orn-ink)" opacity="0.65"/>
                </g>
              </svg>

              <!-- Ornament 3: Subtle Library Bookshelf Silhouette & Open Books (Bottom-Right, pointer-events: none) -->
              <svg class="pj-hero-ornament-br" viewBox="0 0 220 220" fill="none" aria-hidden="true">
                <!-- Tilted Open Book Floating Above Shelf -->
                <g transform="translate(136 10) rotate(-18)">
                  <path d="M2 7c8-3 15-3 20 1v19c-5-3-12-3-20 0V7z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.4"/>
                  <path d="M22 8c5-4 12-4 20-1v20c-8-3-15-3-20 0V8z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.4"/>
                </g>
                <!-- 3-Tier Library Bookshelf Silhouette -->
                <g stroke="var(--pj-orn-ink)" stroke-width="1.6" stroke-linejoin="round">
                  <rect x="96" y="48" width="118" height="164" rx="2"/>
                  <line x1="96" y1="102" x2="214" y2="102"/>
                  <line x1="96" y1="156" x2="214" y2="156"/>
                  <rect x="108" y="60" width="13" height="42"/>
                  <rect x="124" y="66" width="12" height="36"/>
                  <rect x="139" y="57" width="14" height="45"/>
                  <rect x="157" y="65" width="13" height="37" transform="rotate(-7 163 83)"/>
                  <rect x="180" y="62" width="12" height="40"/>
                  <rect x="110" y="112" width="15" height="44"/>
                  <rect x="128" y="118" width="12" height="38"/>
                  <rect x="144" y="111" width="14" height="45"/>
                  <rect x="162" y="120" width="16" height="36"/>
                  <rect x="112" y="166" width="14" height="46"/>
                  <rect x="130" y="171" width="12" height="41"/>
                  <rect x="146" y="166" width="15" height="46"/>
                </g>
                <!-- Small Open Book Resting Near Bottom-Right -->
                <g transform="translate(46 168) rotate(-8)">
                  <path d="M2 8c9-4 18-4 24 0v22c-6-3.5-15-3.5-24 0V8z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.4"/>
                  <path d="M26 8c6-4 15-4 24 0v22c-9-3.5-18-3.5-24 0V8z" fill="var(--pj-orn-paper)" stroke="var(--pj-orn-ink)" stroke-width="1.4"/>
                </g>
              </svg>

              <!-- Centerpiece: Original Unmodified Pustaka Jaringan Logo + Blinking Eyes Overlay -->
              <figure class="pj-hero-logo-core">
                <img class="pj-hero-img-light" src="${esc(heroBannerSrc)}" alt="Ilustrasi Cetak Cukil ${esc(siteName)}">
                <img class="pj-hero-img-dark" src="/assets/logo-pustaka-jaringan-dark.jpg" alt="Ilustrasi Cetak Cukil ${esc(siteName)}">
                ${
                  isDefaultPjLogo
                    ? `
                  <svg class="pj-hero-eye-blink" viewBox="0 0 1024 1024" aria-hidden="true">
                    <defs>
                      <clipPath id="pj-eye-clip-l">
                        <path d="M 450 423 Q 478 415 514 438 Q 511 449 484 450 Q 456 449 450 423 Z"/>
                      </clipPath>
                      <clipPath id="pj-eye-clip-r">
                        <path d="M 565 438 Q 600 415 629 423 Q 624 449 596 450 Q 569 449 565 438 Z"/>
                      </clipPath>
                    </defs>
                    <g clip-path="url(#pj-eye-clip-l)">
                      <g class="pj-eyelid pj-eyelid-l">
                        <path d="M 446 406 H 518 V 445 Q 482 454 446 440 Z" fill="var(--pj-lid-skin)"/>
                        <path d="M 446 406 H 518 V 426 Q 482 431 446 423 Z" fill="var(--pj-lid-shade)" opacity="0.35"/>
                        <path d="M 451 434 Q 482 448 513 441" fill="none" stroke="#161513" stroke-width="6.5" stroke-linecap="round"/>
                      </g>
                    </g>
                    <g clip-path="url(#pj-eye-clip-r)">
                      <g class="pj-eyelid pj-eyelid-r">
                        <path d="M 561 406 H 633 V 440 Q 597 454 561 445 Z" fill="var(--pj-lid-skin)"/>
                        <path d="M 561 406 H 633 V 423 Q 597 431 561 426 Z" fill="var(--pj-lid-shade)" opacity="0.35"/>
                        <path d="M 566 441 Q 597 448 628 434" fill="none" stroke="#161513" stroke-width="6.5" stroke-linecap="round"/>
                      </g>
                    </g>
                  </svg>
                `
                    : ''
                }
              </figure>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="pj-ledger-bar" aria-label="${L('Indeks Statistik Arsip', 'Archive Statistics Index')}">
      <div class="container">
        <div class="pj-ledger-grid">
          <div class="pj-ledger-cell">
            <div class="pj-ledger-card-top">
              <span class="pj-ledger-index">01 / ${L('INDEKS BUKU', 'BOOK INDEX')}</span>
              <span class="pj-ledger-val" data-count="${Number(summary.total_books || 0)}">${Number(summary.total_books || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="pj-ledger-card-bottom">
              <span class="pj-ledger-label">${esc(t('statBooks'))}</span>
              <svg class="pj-ledger-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
              </svg>
            </div>
          </div>
          <div class="pj-ledger-cell">
            <div class="pj-ledger-card-top">
              <span class="pj-ledger-index">02 / ${L('INDEKS SINEMA', 'FILM INDEX')}</span>
              <span class="pj-ledger-val" data-count="${Number(summary.total_films || 0)}">${Number(summary.total_films || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="pj-ledger-card-bottom">
              <span class="pj-ledger-label">${L('Film Terarsip', 'Archived Films')}</span>
              <svg class="pj-ledger-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2"/><line x1="7" y1="4" x2="7" y2="20"/><line x1="17" y1="4" x2="17" y2="20"/><line x1="2" y1="9" x2="7" y2="9"/><line x1="17" y1="9" x2="22" y2="9"/><line x1="2" y1="15" x2="7" y2="15"/><line x1="17" y1="15" x2="22" y2="15"/>
              </svg>
            </div>
          </div>
          <div class="pj-ledger-cell">
            <div class="pj-ledger-card-top">
              <span class="pj-ledger-index">03 / ${L('CATATAN BACA', 'READER LOG')}</span>
              <span class="pj-ledger-val" data-count="${Number(summary.total_readers || 0)}">${Number(summary.total_readers || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="pj-ledger-card-bottom">
              <span class="pj-ledger-label">${esc(t('statReaders'))}</span>
              <svg class="pj-ledger-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.8"/>
              </svg>
            </div>
          </div>
          <div class="pj-ledger-cell">
            <div class="pj-ledger-card-top">
              <span class="pj-ledger-index">04 / ${L('TOTAL AKSES', 'TOTAL ACCESS')}</span>
              <span class="pj-ledger-val" data-count="${Number(summary.total_views || 0)}">${Number(summary.total_views || 0).toLocaleString('id-ID')}</span>
            </div>
            <div class="pj-ledger-card-bottom">
              <span class="pj-ledger-label">${esc(t('statViews'))}</span>
              <svg class="pj-ledger-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>
              </svg>
            </div>
          </div>
        </div>

        ${
          latestRead
            ? `
          <div class="continue-banner" style="margin-top:18px;">
            <div class="continue-info">
              <small>${esc(t('continueReading'))}</small>
              <strong>${esc(latestRead.title)}</strong>
              <span>${esc(t('resumeAtPage'))} ${latestRead.page} / ${latestRead.totalPages}</span>
            </div>
            <a href="/baca/${esc(latestRead.slug)}" data-link class="btn btn-primary btn-sm">
              ${esc(t('continueReading'))} →
            </a>
          </div>
        `
            : ''
        }
      </div>
    </section>

    ${
      featuredBook || tonightItems.length > 0
        ? `
      <section class="container pj-curated-home">
        ${
          featuredBook
            ? `
          <div class="pj-spotlight-section">
            <h2 class="pj-curated-heading">${L('Buku Pilihan Hari Ini', "Today's Featured Pick")}</h2>
            <article class="pj-spotlight-card">
              <div class="pj-spotlight-main">
                <div class="pj-spotlight-copy">
                  <span class="pj-spotlight-eyebrow">${L('SOROTAN', 'SPOTLIGHT')} • ${esc((featuredBook.category_name || 'ZINE').toUpperCase())}</span>
                  <h3 class="pj-spotlight-title">
                    <a href="/buku/${esc(featuredBook.slug)}" data-link>${esc(featuredBook.title)}</a>
                  </h3>
                  <p class="pj-spotlight-meta">
                    ${esc(featuredBook.author || L('Kolektif Pustaka Jaringan', 'Pustaka Jaringan Collective'))}${featuredBook.page_count ? ` • ${featuredBook.page_count} ${L('hlm', 'pp')}` : ''}${featuredBook.year ? ` • ${featuredBook.year}` : ''}
                  </p>
                </div>
                <a href="/buku/${esc(featuredBook.slug)}" data-link class="pj-spotlight-cover" aria-label="${esc(featuredBook.title)}">
                  <img src="${esc(featuredBook.cover_path || '/assets/logo-pustaka-jaringan.jpg')}" alt="${esc(featuredBook.title)}" loading="lazy">
                </a>
              </div>
              <div class="pj-spotlight-actions">
                <a href="/baca/${esc(featuredBook.slug)}" data-link class="pj-spotlight-pill">${L('Baca Flipbook', 'Read Flipbook')}</a>
                <a href="/buku/${esc(featuredBook.slug)}" data-link class="pj-spotlight-pill">${L('Dengarkan', 'Details')}</a>
                ${featuredBook.pdf_path ? `<a href="/api/books/${encodeURIComponent(featuredBook.id)}/download" class="pj-spotlight-pill" download>PDF</a>` : ''}
              </div>
              ${
                featuredBook.category_name || featuredBook.tags
                  ? `
                <div class="pj-spotlight-tags">
                  ${[featuredBook.category_name, ...(String(featuredBook.tags || '').split(',').map((x) => x.trim()).filter(Boolean))]
                    .filter(Boolean)
                    .slice(0, 3)
                    .map((tag) => `<span>#${esc(tag.replace(/\s+/g, ''))}</span>`)
                    .join(' ')}
                </div>
              `
                  : ''
              }
            </article>
          </div>
        `
            : ''
        }

        ${
          tonightItems.length > 0
            ? `
          <div class="pj-tonight-section">
            <div class="pj-tonight-head">
              <h2 class="pj-curated-heading">${L('Rak Malam Ini', "Tonight's Shelf")}</h2>
              <a href="#catalog-section" class="pj-tonight-all" id="tonight-all-btn">
                ${L(`Semua ${totalArchiveCount}+ Arsip`, `All ${totalArchiveCount}+ Archives`)} →
              </a>
            </div>
            <div class="pj-tonight-grid">
              ${tonightItems
                .map(
                  (item) => `
                <a href="${esc(item.url)}" data-link class="pj-tonight-card">
                  <div class="pj-tonight-thumb ${item.isFilm ? 'is-film' : ''}">
                    <img src="${esc(item.cover)}" alt="${esc(item.title)}" loading="lazy">
                  </div>
                  <div class="pj-tonight-copy">
                    <strong>${esc(item.title)}</strong>
                    <span>${esc(item.meta)}</span>
                  </div>
                </a>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }
      </section>
    `
        : ''
    }

    <section class="container" id="catalog-section">
      <div class="catalog-toolbar">
        <div class="pill-strip" role="group" aria-label="Filter kategori">
          <button type="button" class="pill ${!category ? 'active' : ''}" data-cat="">${esc(t('allCategories'))}</button>
          ${visibleCats
            .map(
              (c) => `
            <button type="button" class="pill ${category === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">
              ${esc(catLabel(c))} <span style="opacity:0.7;">(${c.book_count})</span>
            </button>
          `
            )
            .join('')}
          ${
            overflowCount > 0
              ? `
            <div class="cat-more-wrap" id="home-cat-more-wrap">
              <button type="button" class="pill cat-more-btn" id="home-cat-more-btn" aria-expanded="false" aria-haspopup="true">
                + ${L('Lainnya', 'More')} (${overflowCount}) ▾
              </button>
              <div class="cat-popover hidden" id="home-cat-popover" role="dialog" aria-label="${L('Pilih kategori buku', 'Choose book category')}">
                <div class="cat-popover-head">
                  <input type="search" id="home-cat-search" class="text-input cat-popover-search" placeholder="${L('Cari kategori buku...', 'Search book categories...')}" autocomplete="off">
                </div>
                <div class="cat-popover-list" id="home-cat-popover-list"></div>
                <div class="cat-popover-footer">
                  <a href="/koleksi" data-link class="cat-popover-all-link">${L('Lihat Indeks Lengkap', 'View Full Index')} (${allBookCats.length}) →</a>
                </div>
              </div>
            </div>
          `
              : ''
          }
        </div>

        <div class="sort-group">
          <label for="home-sort-select">${esc(t('sortBy'))}</label>
          <select id="home-sort-select" class="select-input">
            <option value="newest" ${sort === 'newest' ? 'selected' : ''}>${esc(t('sortNewest'))}</option>
            <option value="popular" ${sort === 'popular' ? 'selected' : ''}>${esc(t('sortPopular'))}</option>
            <option value="alpha" ${sort === 'alpha' ? 'selected' : ''}>${esc(t('sortAlpha'))}</option>
          </select>
        </div>
      </div>

      ${
        booksRes.books.length === 0
          ? `
        <div class="empty-state">
          <h3>${esc(t('noBooksTitle'))}</h3>
          <p>${esc(t('noBooksDesc'))}</p>
        </div>
      `
          : `<div class="book-grid">${booksRes.books.map(renderBookCard).join('')}</div>`
      }

      ${renderPagination(booksRes.pagination, (p) => buildUrl('/', { sort, category, page: p }), '#catalog-section')}
    </section>
  `;

  const scrollToCatalog = () => {
    const el = document.getElementById('catalog-section');
    if (el) {
      const topbarH = document.getElementById('topbar')?.offsetHeight || 72;
      const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - topbarH - 16);
      window.scrollTo({ top, behavior: 'smooth' });
    }
  };

  document.getElementById('hero-cta-books')?.addEventListener('click', scrollToCatalog);
  document.getElementById('hero-pill-new')?.addEventListener('click', (e) => {
    e.preventDefault();
    scrollToCatalog();
  });
  document.getElementById('tonight-all-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
    scrollToCatalog();
  });

  document.getElementById('hero-ai-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('hero-ai-input');
    const q = (input?.value || '').trim();
    if (window.pjFatima?.openWithQuery) {
      window.pjFatima.openWithQuery(q || L('Rekomendasikan bacaan atau film yang menarik untuk hari ini', 'Recommend an interesting read or film for today'));
    } else if (q) {
      navigate(`/cari?q=${encodeURIComponent(q)}`);
    }
  });

  document.getElementById('hero-ai-mic')?.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const input = document.getElementById('hero-ai-input');
    const micBtn = document.getElementById('hero-ai-mic');
    if (!SpeechRec) {
      window.pjFatima?.openWithQuery('');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = isEn ? 'en-US' : 'id-ID';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      micBtn?.classList.add('is-listening');
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript || '';
        if (input && transcript) input.value = transcript;
        if (transcript && window.pjFatima?.openWithQuery) {
          window.pjFatima.openWithQuery(transcript);
        }
      };
      rec.onend = () => micBtn?.classList.remove('is-listening');
      rec.onerror = () => micBtn?.classList.remove('is-listening');
      rec.start();
    } catch {
      micBtn?.classList.remove('is-listening');
      window.pjFatima?.openWithQuery('');
    }
  });

  main.querySelectorAll('.pill-strip [data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(buildUrl('/', { sort, category: btn.getAttribute('data-cat'), page: 1 }), { scrollTarget: '#catalog-section' });
    });
  });

  if (overflowCount > 0) {
    const moreWrap = document.getElementById('home-cat-more-wrap');
    const moreBtn = document.getElementById('home-cat-more-btn');
    const popover = document.getElementById('home-cat-popover');
    const popSearch = document.getElementById('home-cat-search');
    const popList = document.getElementById('home-cat-popover-list');

    const renderHomePopoverList = (qStr = '') => {
      if (!popList) return;
      const qLower = qStr.trim().toLowerCase();
      const matched = allBookCats.filter(
        (c) =>
          !qLower ||
          (c.name || '').toLowerCase().includes(qLower) ||
          (c.name_en || '').toLowerCase().includes(qLower)
      );
      if (matched.length === 0) {
        popList.innerHTML = `<div class="cat-popover-empty">${L('Kategori tidak ditemukan.', 'Category not found.')}</div>`;
        return;
      }
      popList.innerHTML = matched
        .map(
          (c) => `
        <button type="button" class="cat-popover-item ${category === c.slug ? 'active' : ''}" data-pop-cat="${esc(c.slug)}">
          <span>${esc(catLabel(c))}</span>
          <span class="cat-popover-count">(${c.book_count})</span>
        </button>
      `
        )
        .join('');
      popList.querySelectorAll('[data-pop-cat]').forEach((itemBtn) => {
        itemBtn.addEventListener('click', () => {
          navigate(buildUrl('/', { sort, category: itemBtn.getAttribute('data-pop-cat'), page: 1 }), {
            scrollTarget: '#catalog-section',
          });
        });
      });
    };

    renderHomePopoverList('');

    const closePop = () => {
      popover?.classList.add('hidden');
      moreBtn?.setAttribute('aria-expanded', 'false');
    };

    moreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = popover.classList.contains('hidden');
      popover.classList.toggle('hidden', !opening);
      moreBtn.setAttribute('aria-expanded', String(opening));
      if (opening) {
        popSearch?.focus();
      }
    });

    popSearch?.addEventListener('input', (e) => renderHomePopoverList(e.target.value));

    const onDocClick = (e) => {
      if (moreWrap && !moreWrap.contains(e.target)) closePop();
    };
    const onDocKey = (e) => {
      if (e.key === 'Escape') closePop();
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKey);
    activePopoverCleanup = () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
    };
  }

  document.getElementById('home-sort-select').addEventListener('change', (e) => {
    navigate(buildUrl('/', { sort: e.target.value, category, page: 1 }), { scrollTarget: '#catalog-section' });
  });

  animateHomeHero(main);
}

function buildPaginationSequence(page, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  if (start > 2) pages.push('...');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push('...');
  pages.push(totalPages);
  return pages;
}

function renderPagination(pagination, urlFn, scrollTarget = '') {
  if (!pagination || pagination.totalPages <= 1) return '';
  const { page, totalPages } = pagination;
  const scrollAttr = scrollTarget ? ` data-scroll-target="${esc(scrollTarget)}"` : '';
  const items = [];
  if (page > 1) {
    items.push(`<a href="${esc(urlFn(page - 1))}" data-link${scrollAttr} class="page-btn">← ${esc(t('prevPage'))}</a>`);
  }
  for (const p of buildPaginationSequence(page, totalPages)) {
    if (p === '...') {
      items.push(`<span class="page-ellipsis" aria-hidden="true">…</span>`);
    } else {
      items.push(`<a href="${esc(urlFn(p))}" data-link${scrollAttr} class="page-btn ${p === page ? 'active' : ''}">${p}</a>`);
    }
  }
  if (page < totalPages) {
    items.push(`<a href="${esc(urlFn(page + 1))}" data-link${scrollAttr} class="page-btn">${esc(t('nextPage'))} →</a>`);
  }
  return `<nav class="pagination" aria-label="Navigasi halaman">${items.join('')}</nav>`;
}

function renderClientPagination(page, totalPages, dataAttr, ariaLabel) {
  if (totalPages <= 1) return '';
  const items = [];
  if (page > 1) {
    items.push(`<button type="button" ${dataAttr}="${page - 1}" class="page-btn">← ${esc(t('prevPage'))}</button>`);
  }
  for (const p of buildPaginationSequence(page, totalPages)) {
    if (p === '...') {
      items.push(`<span class="page-ellipsis" aria-hidden="true">…</span>`);
    } else {
      items.push(
        `<button type="button" ${dataAttr}="${p}" class="page-btn ${p === page ? 'active' : ''}"${p === page ? ' aria-current="page"' : ''}>${p}</button>`
      );
    }
  }
  if (page < totalPages) {
    items.push(`<button type="button" ${dataAttr}="${page + 1}" class="page-btn">${esc(t('nextPage'))} →</button>`);
  }
  return `<nav class="pagination" aria-label="${esc(ariaLabel)}">${items.join('')}</nav>`;
}

// ============================================================================
// PAGE 2: GLOBAL FULL-TEXT SEARCH (BUKU + FILM) — BRD 3.2 & Film Integration
// ============================================================================
async function renderSearch() {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') || '';
  const type = params.get('type') || 'all'; // all | book | film
  const category = params.get('category') || '';
  const year = params.get('year') || '';
  const language = params.get('language') || '';
  const contributor = params.get('contributor') || '';
  const sort = params.get('sort') || 'newest';
  const page = Math.max(1, Number(params.get('page') || 1));

  const globalInput = document.getElementById('global-search-input');
  if (globalInput) globalInput.value = q;

  const [catRes, booksRes, filmsRes] = await Promise.all([
    api.getCategories(type === 'book' ? 'book' : type === 'film' ? 'film' : ''),
    type !== 'film' ? api.getBooks({ q, category, year, language, contributor, sort, page, limit: 12 }) : Promise.resolve({ books: [], pagination: { total: 0, page: 1, totalPages: 1 }, filters: { years: [], languages: [], contributors: [] } }),
    type !== 'book' ? api.getFilms({ q, category, year, language, contributor, sort, page, limit: 12 }) : Promise.resolve({ films: [], pagination: { total: 0, page: 1, totalPages: 1 }, filters: { years: [], languages: [], contributors: [] } }),
  ]);

  const allYears = Array.from(new Set([...(booksRes.filters.years || []), ...(filmsRes.filters.years || [])])).sort((a, b) => b - a);
  const allContribs = Array.from(new Set([...(booksRes.filters.contributors || []), ...(filmsRes.filters.contributors || [])])).sort();
  const totalMatches = (booksRes.pagination.total || 0) + (filmsRes.pagination.total || 0);

  main.innerHTML = `
    <div class="container">
      <div class="page-header">
        <h1>${esc(t('searchHeading'))}</h1>
        <p>Cari judul buku, penulis, isi buku (full-text), maupun judul film, sutradara, dan kontributor secara bersamaan.</p>
      </div>

      <form class="search-panel" id="search-page-form">
        <div class="search-bar-row">
          <input type="search" name="q" class="text-input" value="${esc(q)}" placeholder="${esc(t('searchPlaceholder'))}" aria-label="${esc(t('searchPlaceholder'))}">
          <button type="submit" class="btn btn-primary">${esc(t('searchButton'))}</button>
        </div>
        <div class="search-filters-row">
          <div class="filter-field">
            <label for="sf-type">Tipe Koleksi</label>
            <select id="sf-type" name="type" class="select-input">
              <option value="all" ${type === 'all' ? 'selected' : ''}>Semua (Buku & Film)</option>
              <option value="book" ${type === 'book' ? 'selected' : ''}>Buku (E-Book)</option>
              <option value="film" ${type === 'film' ? 'selected' : ''}>Film (Video)</option>
            </select>
          </div>
          <div class="filter-field">
            <label for="sf-cat">${esc(t('filterCategory'))}</label>
            <select id="sf-cat" name="category" class="select-input">
              <option value="">${esc(t('filterAll'))}</option>
              ${catRes.categories
                .map((c) => `<option value="${esc(c.slug)}" ${category === c.slug ? 'selected' : ''}>${esc(catLabel(c))} (${c.type === 'film' ? 'Film' : 'Buku'})</option>`)
                .join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="sf-year">${esc(t('filterYear'))}</label>
            <select id="sf-year" name="year" class="select-input">
              <option value="">${esc(t('filterAll'))}</option>
              ${allYears.map((y) => `<option value="${y}" ${String(year) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="sf-contrib">Kontributor</label>
            <select id="sf-contrib" name="contributor" class="select-input">
              <option value="">${esc(t('filterAll'))}</option>
              ${allContribs.map((c) => `<option value="${esc(c)}" ${contributor === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
        </div>
      </form>

      <p style="font-family:var(--font-mono);font-size:0.82rem;color:var(--text-muted);margin-bottom:16px;">
        Ditemukan ${totalMatches} koleksi (${booksRes.pagination.total} buku, ${filmsRes.pagination.total} film)${q ? ` • "${esc(q)}"` : ''}
      </p>

      ${
        totalMatches === 0
          ? `
        <div class="empty-state">
          <h3>${esc(t('noBooksTitle'))}</h3>
          <p>${esc(t('noBooksDesc'))}</p>
        </div>
      `
          : ''
      }

      ${
        filmsRes.films.length > 0
          ? `
        <h2 class="section-heading" style="margin-top:8px;">Film (${filmsRes.pagination.total})</h2>
        <div class="film-grid" style="margin-bottom:28px;">
          ${filmsRes.films.map(renderFilmCard).join('')}
        </div>
      `
          : ''
      }

      ${
        booksRes.books.length > 0
          ? `
        <h2 class="section-heading" style="margin-top:8px;">Buku (${booksRes.pagination.total})</h2>
        <div class="search-results-list">
          ${booksRes.books
            .map((b) => {
              const badge =
                b.matchSource === 'content'
                  ? t('matchContent')
                  : b.matchSource === 'description'
                  ? t('matchDesc')
                  : q
                  ? t('matchMeta')
                  : '';
              return `
                <article class="search-result-card">
                  <a href="/buku/${esc(b.slug)}" data-link class="search-result-cover">
                    <img src="${esc(b.cover_path)}" alt="${esc(b.title)}" loading="lazy">
                  </a>
                  <div>
                    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
                      <span class="book-cat">${esc(catLabel(b))}</span>
                      ${badge ? `<span class="match-badge">${esc(badge)}</span>` : ''}
                    </div>
                    <h2 style="font-family:var(--font-serif);font-size:1.25rem;margin:4px 0;">
                      <a href="/buku/${esc(b.slug)}" data-link>${esc(b.title)}</a>
                    </h2>
                    <div style="font-size:0.86rem;color:var(--text-muted);">
                      ${esc(b.author)} • ${b.year || '-'} • ${esc(langLabel(b.language))} • 👁 ${b.views} • 📖 ${b.readers}
                      ${b.uploaded_by ? ` • Koleksi dari: ${esc(b.uploaded_by)}` : ''}
                    </div>
                    ${
                      b.snippetHtml
                        ? `<p class="search-snippet">${b.snippetHtml}</p>`
                        : b.description
                        ? `<p style="margin:8px 0 0;font-size:0.9rem;color:var(--text-muted);">${esc(b.description.slice(0, 190))}…</p>`
                        : ''
                    }
                    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
                      <a href="/baca/${esc(b.slug)}" data-link class="btn btn-primary btn-sm">${esc(t('readOnline'))}</a>
                      <a href="/buku/${esc(b.slug)}" data-link class="btn btn-sm">Detail</a>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
          : ''
      }

      ${renderPagination(
        type === 'film' ? filmsRes.pagination : booksRes.pagination,
        (p) => buildUrl('/cari', { q, type, category, year, language, contributor, sort, page: p })
      )}
    </div>
  `;

  const form = document.getElementById('search-page-form');
  const submitSearch = () => {
    const fd = new FormData(form);
    navigate(
      buildUrl('/cari', {
        q: String(fd.get('q') || '').trim(),
        type: fd.get('type'),
        category: fd.get('category'),
        year: fd.get('year'),
        contributor: fd.get('contributor'),
        page: 1,
      })
    );
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submitSearch();
  });

  form.querySelectorAll('select').forEach((sel) => {
    sel.addEventListener('change', submitSearch);
  });
}

// ============================================================================
// PAGE 3: COLLECTIONS / CATEGORIES (KOLEKSI) — BRD 3.3
// ============================================================================
async function renderCollections(slug = '') {
  const isEn = getLang() === 'en';
  const catRes = await api.getCategories('');

  if (slug) {
    const params = new URLSearchParams(window.location.search);
    const page = Math.max(1, Number(params.get('page') || 1));
    const current = catRes.categories.find((c) => c.slug === slug);
    const isFilmCat = current?.type === 'film';
    const isSketchCat = current?.type === 'sketch';
    const itemsRes = isFilmCat
      ? await api.getFilms({ category: slug, page, limit: 12 })
      : isSketchCat
      ? await api.getSketches({ category: slug, page, limit: 12 })
      : await api.getBooks({ category: slug, page, limit: 12 });

    main.innerHTML = `
      <div class="container">
        <div class="breadcrumb">
          <a href="/" data-link>${esc(t('navHome'))}</a> /
          <a href="/koleksi" data-link>${esc(t('navCollections'))}</a> /
          <span>${esc(current ? catLabel(current) : slug)}</span>
        </div>
        <div class="page-header" style="padding-top:8px;">
          ${isSketchCat ? `<span class="pj-tag-box" style="margin-bottom:8px;">${isEn ? 'COLORING SKETCHES (JPG)' : 'SKETSA MEWARNAI ANAK (JPG)'}</span>` : ''}
          <h1>${esc(current ? catLabel(current) : slug)}</h1>
          <p>${esc(current ? (isEn ? current.description_en || current.description : current.description) : '')}</p>
        </div>

        <section id="koleksi-detail-section">
          ${
            isFilmCat
              ? itemsRes.films.length === 0
                ? `<div class="empty-state"><h3>${isEn ? 'No films in this category yet' : 'Belum ada film di kategori ini'}</h3></div>`
                : `<div class="film-grid">${itemsRes.films.map(renderFilmCard).join('')}</div>`
              : isSketchCat
              ? itemsRes.sketches.length === 0
                ? `<div class="empty-state"><h3>${isEn ? 'No coloring sketches in this category yet' : 'Belum ada sketsa mewarnai di kategori ini'}</h3></div>`
                : `<div class="sketch-grid">${itemsRes.sketches.map(renderSketchCard).join('')}</div>`
              : itemsRes.books.length === 0
              ? `<div class="empty-state"><h3>${esc(t('noBooksTitle'))}</h3><p>${esc(t('noBooksDesc'))}</p></div>`
              : `<div class="book-grid">${itemsRes.books.map(renderBookCard).join('')}</div>`
          }
          ${renderPagination(itemsRes.pagination, (p) => buildUrl('/koleksi/' + encodeURIComponent(slug), { page: p }), '#koleksi-detail-section')}
        </section>
      </div>
    `;
    if (isSketchCat) attachSketchGridListeners(main);
    return;
  }

  const bookCats = catRes.categories.filter((c) => c.type === 'book');
  const filmCats = catRes.categories.filter((c) => c.type === 'film');
  const sketchCats = catRes.categories.filter((c) => c.type === 'sketch');
  const KL = (idText, enText) => (isEn ? enText : idText);

  main.innerHTML = `
    <div class="container" style="padding-top:26px;">
      <section class="koleksi-hero-frame">
        <!-- Linocut & Zine Illustration -->
        <svg class="koleksi-hero-art" viewBox="0 0 580 190" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
          <!-- Bottom-Right Warm Ochre Sunburst Rays -->
          <g stroke="var(--art-ochre)" stroke-width="1.35" stroke-linecap="round" opacity="0.68">
            <line x1="572" y1="188" x2="518" y2="164"/>
            <line x1="572" y1="188" x2="510" y2="184"/>
            <line x1="572" y1="188" x2="524" y2="144"/>
            <line x1="572" y1="188" x2="540" y2="128"/>
            <line x1="572" y1="188" x2="562" y2="120"/>
            <line x1="572" y1="188" x2="578" y2="122"/>
            <circle cx="572" cy="188" r="24" fill="var(--art-ochre)" fill-opacity="0.32" stroke="var(--art-ink)" stroke-width="1.4"/>
          </g>

          <!-- Network Constellation Lines & Nodes -->
          <g stroke="var(--art-ink)" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.46">
            <path d="M24 22 L92 64 L162 28 L234 74 L318 32 L404 68 L496 22"/>
            <path d="M92 64 L64 134 L164 152 L234 74 L288 148 L404 68 L452 142 L538 106"/>
            <path d="M164 152 L212 182 L288 148 L366 172"/>
          </g>
          <g opacity="0.88">
            <circle cx="24" cy="22" r="2.8" fill="var(--art-olive)"/>
            <circle cx="92" cy="64" r="3.6" fill="var(--art-terra)"/>
            <circle cx="162" cy="28" r="3.2" fill="var(--art-ochre)"/>
            <circle cx="234" cy="74" r="4" fill="var(--art-terra)"/>
            <circle cx="318" cy="32" r="3.4" fill="var(--art-olive)"/>
            <circle cx="404" cy="68" r="3.8" fill="var(--art-ochre)"/>
            <circle cx="496" cy="22" r="3" fill="var(--art-terra)"/>
            <circle cx="64" cy="134" r="3.2" fill="var(--art-ochre)"/>
            <circle cx="164" cy="152" r="3.6" fill="var(--art-ink)"/>
            <circle cx="288" cy="148" r="3.5" fill="var(--art-olive)"/>
            <circle cx="452" cy="142" r="3.2" fill="var(--art-terra)"/>
          </g>

          <!-- Upper-Right Stamped Celuloid Filmstrip Ribbon -->
          <g opacity="0.92">
            <g transform="translate(308 14) rotate(14)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(340 22) rotate(16)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(373 27) rotate(2)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(406 23) rotate(-14)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(439 14) rotate(-16)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(472 9) rotate(0)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(505 14) rotate(16)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(538 25) rotate(22)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(569 40) rotate(26)">
              <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
              <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
              <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
            </g>
          </g>

          <!-- Lower-Left to Center Stamped Celuloid Filmstrip Ribbon -->
          <g opacity="0.88">
            <g transform="translate(40 175) rotate(12)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(70 180) rotate(6)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(101 180) rotate(-6)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(131 173) rotate(-14)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(162 165) rotate(-10)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(193 163) rotate(4)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(224 168) rotate(16)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
            <g transform="translate(254 179) rotate(22)">
              <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
              <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
              <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.72"/>
            </g>
          </g>

          <!-- Woodcut Open Books -->
          <g transform="translate(124 126) rotate(-14)">
            <path d="M-20 -10 L0 -7 L20 -10 L20 12 L0 15 L-20 12 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M-17 -12 L0 -8 L0 10 L-17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M17 -12 L0 -8 L0 10 L17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
            <line x1="-12" y1="-5" x2="-3.5" y2="-3" stroke="var(--art-ink)" stroke-width="1.1"/>
            <line x1="3.5" y1="-3" x2="12" y2="-5" stroke="var(--art-ink)" stroke-width="1.1"/>
          </g>

          <g transform="translate(462 72) rotate(10)">
            <path d="M-19 -9 L0 -6 L19 -9 L19 11 L0 14 L-19 11 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M-16 -11 L0 -7.5 L0 9.5 L-16 7.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M16 -11 L0 -7.5 L0 9.5 L16 7.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2" stroke-linejoin="round"/>
            <line x1="-11" y1="-4" x2="-3" y2="-2.5" stroke="var(--art-ink)" stroke-width="1"/>
            <line x1="3" y1="-2.5" x2="11" y2="-4" stroke="var(--art-ink)" stroke-width="1"/>
          </g>

          <g transform="translate(454 158) rotate(-8)">
            <path d="M-18 -8.5 L0 -6 L18 -8.5 L18 10.5 L0 13 L-18 10.5 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M-15 -10.5 L0 -7 L0 9 L-15 7 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2" stroke-linejoin="round"/>
            <path d="M15 -10.5 L0 -7 L0 9 L15 7 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2" stroke-linejoin="round"/>
          </g>

          <g transform="translate(154 34) rotate(12)" opacity="0.88">
            <path d="M-15 -7 L0 -5 L15 -7 L15 8.5 L0 10.5 L-15 8.5 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
            <path d="M-12.5 -8.5 L0 -6 L0 7 L-12.5 5.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.1"/>
            <path d="M12.5 -8.5 L0 -6 L0 7 L12.5 5.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.1"/>
          </g>

          <!-- Olive Botanical Sprigs -->
          <g stroke="var(--art-ink)" stroke-width="1.25" stroke-linecap="round">
            <path d="M238 176 Q268 148 308 144" fill="none"/>
            <path d="M254 162 Q250 148 260 144 Q265 153 254 162 Z" fill="var(--art-olive)"/>
            <path d="M272 152 Q279 162 288 156 Q283 146 272 152 Z" fill="var(--art-olive)"/>
            <path d="M292 146 Q291 133 301 132 Q304 142 292 146 Z" fill="var(--art-olive)"/>
            <path d="M308 144 Q318 138 322 146 Q314 151 308 144 Z" fill="var(--art-olive)"/>

            <path d="M362 182 Q390 156 420 158" fill="none"/>
            <path d="M378 168 Q376 156 386 153 Q389 162 378 168 Z" fill="var(--art-olive)"/>
            <path d="M396 162 Q402 171 411 165 Q406 156 396 162 Z" fill="var(--art-olive)"/>
          </g>

          <!-- Linocut 4-Point Light Sparkles -->
          <g fill="var(--art-ochre)">
            <path d="M204 128 L206.5 135.5 L214 138 L206.5 140.5 L204 148 L201.5 140.5 L194 138 L201.5 135.5 Z"/>
            <path d="M342 74 L344 80 L350 82 L344 84 L342 90 L340 84 L334 82 L340 80 Z" fill="var(--art-terra)"/>
            <path d="M482 120 L483.8 125.2 L489 127 L483.8 128.8 L482 134 L480.2 128.8 L475 127 L480.2 125.2 Z"/>
          </g>
        </svg>
        <div class="koleksi-hero-inner">
          <div class="koleksi-hero-left">
            <span class="pj-tag-box">${KL('INDEKS TEMATIK • AKSES TERBUKA', 'THEMATIC INDEX • OPEN ACCESS')}</span>
            <h1 class="koleksi-hero-title">${esc(t('collectionsHeading'))}</h1>
            <p class="koleksi-hero-sub">${esc(t('collectionsSubtitle'))}</p>
          </div>
          <div class="koleksi-jump-pill" role="navigation" aria-label="${KL('Lompat cepat kategori', 'Quick jump')}">
            <button type="button" class="koleksi-jump-btn active" data-jump="#koleksi-books">
              E-Book (${bookCats.length})
            </button>
            ${
              filmCats.length > 0
                ? `<button type="button" class="koleksi-jump-btn" data-jump="#koleksi-films">
                    Film (${filmCats.length})
                  </button>`
                : ''
            }
            <button type="button" class="koleksi-jump-btn" data-jump="#koleksi-sketches">
              ${KL('Sketsa Mewarnai', 'Coloring Sketches')} (${sketchCats.length})
            </button>
          </div>
        </div>
      </section>

      <div class="koleksi-search-bar">
        <div class="koleksi-search-field">
          <svg class="koleksi-search-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"/>
            <path d="M20 20l-3.5-3.5"/>
          </svg>
          <input
            type="search"
            id="koleksi-search-input"
            class="text-input koleksi-search-input"
            placeholder="${KL('Cari kategori buku, genre film, atau sketsa mewarnai...', 'Search book categories, film genres, or coloring sketches...')}"
            autocomplete="off"
          >
        </div>
        <span id="koleksi-search-count" class="koleksi-search-count"></span>
      </div>

      <div id="koleksi-grids-host"></div>
    </div>
  `;

  const CATS_PER_PAGE = 16;
  let bookCatPage = 1;
  let filmCatPage = 1;
  let sketchCatPage = 1;
  let currentFilterQ = '';

  const renderKoleksiGrids = (filterQ = '') => {
    currentFilterQ = filterQ;
    const gridsHost = document.getElementById('koleksi-grids-host');
    const countEl = document.getElementById('koleksi-search-count');
    if (!gridsHost) return;
    const qLower = filterQ.trim().toLowerCase();
    const matchesQuery = (c) =>
      !qLower ||
      (c.name || '').toLowerCase().includes(qLower) ||
      (c.name_en || '').toLowerCase().includes(qLower) ||
      (c.description || '').toLowerCase().includes(qLower) ||
      (c.description_en || '').toLowerCase().includes(qLower);

    const filteredBooks = bookCats
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => matchesQuery(c));
    const filteredFilms = filmCats
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => matchesQuery(c));
    const filteredSketches = sketchCats
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => matchesQuery(c));

    if (countEl) {
      const totalMatched = filteredBooks.length + filteredFilms.length + filteredSketches.length;
      countEl.textContent = qLower
        ? KL(`Menampilkan ${totalMatched} kategori`, `Showing ${totalMatched} categories`)
        : '';
    }

    if (filteredBooks.length === 0 && filteredFilms.length === 0 && filteredSketches.length === 0) {
      gridsHost.innerHTML = `
        <div class="empty-state" style="margin-top:24px;">
          <h3>${KL('Kategori tidak ditemukan', 'No matching categories')}</h3>
          <p>${KL('Coba gunakan kata kunci pencarian lain.', 'Try a different search keyword.')}</p>
        </div>
      `;
      return;
    }

    const bookTotalPages = Math.max(1, Math.ceil(filteredBooks.length / CATS_PER_PAGE));
    bookCatPage = Math.min(Math.max(1, bookCatPage), bookTotalPages);
    const pagedBooks = filteredBooks.slice((bookCatPage - 1) * CATS_PER_PAGE, bookCatPage * CATS_PER_PAGE);

    const filmTotalPages = Math.max(1, Math.ceil(filteredFilms.length / CATS_PER_PAGE));
    filmCatPage = Math.min(Math.max(1, filmCatPage), filmTotalPages);
    const pagedFilms = filteredFilms.slice((filmCatPage - 1) * CATS_PER_PAGE, filmCatPage * CATS_PER_PAGE);

    const sketchTotalPages = Math.max(1, Math.ceil(filteredSketches.length / CATS_PER_PAGE));
    sketchCatPage = Math.min(Math.max(1, sketchCatPage), sketchTotalPages);
    const pagedSketches = filteredSketches.slice((sketchCatPage - 1) * CATS_PER_PAGE, sketchCatPage * CATS_PER_PAGE);

    gridsHost.innerHTML = `
      ${
        filteredBooks.length > 0
          ? `
        <h2 class="section-heading koleksi-section-heading" id="koleksi-books">
          <span>${KL('Kategori Buku (E-Book)', 'Book Categories (E-Books)')}</span>
          <span class="koleksi-title-spark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.2 9.2L21 12L14.2 14.8L12 22L9.8 14.8L3 12L9.8 9.2Z"/></svg>
          </span>
        </h2>
        <div class="category-grid category-grid-zine">
          ${pagedBooks
            .map(
              ({ c, idx }) => `
            <a href="/koleksi/${esc(c.slug)}" data-link class="category-card cat-card-zine">
              <div class="cat-card-top">
                <div class="cat-card-index-row">
                  <span class="cat-card-idx">[${String(idx + 1).padStart(2, '0')}]</span>
                  <span class="cat-count-terra">${c.book_count} ${esc(t('booksCount'))}</span>
                </div>
                <h3 class="cat-card-title">${esc(catLabel(c))}</h3>
                <p class="cat-card-desc">${esc(isEn ? c.description_en || c.description : c.description)}</p>
              </div>
              <div class="cat-card-footer">
                <span class="cat-card-cta">${KL('Lihat', 'View')} →</span>
              </div>
            </a>
          `
            )
            .join('')}
        </div>
        ${renderClientPagination(bookCatPage, bookTotalPages, 'data-koleksi-book-page', KL('Navigasi halaman kategori buku', 'Book category pagination'))}
      `
          : ''
      }

      ${
        filteredFilms.length > 0
          ? `
        <h2 class="section-heading koleksi-section-heading" id="koleksi-films">
          <span class="koleksi-sec-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16"/><path d="M17 4v16"/><path d="M2 9h5"/><path d="M17 9h5"/><path d="M2 15h5"/><path d="M17 15h5"/></svg>
          </span>
          <span>${KL('Genre / Kategori Film', 'Film Genres / Categories')}</span>
          <span class="koleksi-title-spark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.2 9.2L21 12L14.2 14.8L12 22L9.8 14.8L3 12L9.8 9.2Z"/></svg>
          </span>
        </h2>
        <div class="category-grid category-grid-zine">
          ${pagedFilms
            .map(
              ({ c, idx }) => `
            <a href="/koleksi/${esc(c.slug)}" data-link class="category-card cat-card-zine">
              <div class="cat-card-top">
                <div class="cat-card-index-row">
                  <span class="cat-card-idx">[${String(idx + 1).padStart(2, '0')}]</span>
                  <span class="cat-count-terra">${c.film_count} ${KL('film', 'films')}</span>
                </div>
                <h3 class="cat-card-title">${esc(catLabel(c))}</h3>
                <p class="cat-card-desc">${esc(isEn ? c.description_en || c.description : c.description)}</p>
              </div>
              <div class="cat-card-footer">
                <span class="cat-card-cta">${KL('Lihat', 'View')} →</span>
              </div>
            </a>
          `
            )
            .join('')}
        </div>
        ${renderClientPagination(filmCatPage, filmTotalPages, 'data-koleksi-film-page', KL('Navigasi halaman genre film', 'Film genre pagination'))}
      `
          : ''
      }

      ${
        filteredSketches.length > 0
          ? `
        <h2 class="section-heading koleksi-section-heading" id="koleksi-sketches">
          <span class="koleksi-sec-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>
          </span>
          <span>${KL('Sketsa Mewarnai (Gambar JPG Anak)', 'Coloring Sketches (Printable JPG)')}</span>
          <span class="koleksi-title-spark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L14.2 9.2L21 12L14.2 14.8L12 22L9.8 14.8L3 12L9.8 9.2Z"/></svg>
          </span>
        </h2>
        <div class="category-grid category-grid-zine">
          ${pagedSketches
            .map(
              ({ c, idx }) => `
            <a href="/koleksi/${esc(c.slug)}" data-link class="category-card cat-card-zine cat-card-sketch">
              <div class="cat-card-top">
                <div class="cat-card-index-row">
                  <span class="cat-card-idx">[${String(idx + 1).padStart(2, '0')}]</span>
                  <span class="cat-count-terra">${c.sketch_count || 0} ${KL('sketsa', 'sketches')}</span>
                </div>
                <h3 class="cat-card-title">${esc(catLabel(c))}</h3>
                <p class="cat-card-desc">${esc(isEn ? c.description_en || c.description : c.description)}</p>
              </div>
              <div class="cat-card-footer">
                <span class="cat-card-cta">${KL('Lihat', 'View')} →</span>
              </div>
            </a>
          `
            )
            .join('')}
        </div>
        ${renderClientPagination(sketchCatPage, sketchTotalPages, 'data-koleksi-sketch-page', KL('Navigasi halaman sketsa mewarnai', 'Coloring sketch pagination'))}
      `
          : ''
      }
    `;

    gridsHost.querySelectorAll('[data-koleksi-book-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bookCatPage = Number(btn.getAttribute('data-koleksi-book-page'));
        renderKoleksiGrids(currentFilterQ);
        scrollToTargetSection('#koleksi-books');
      });
    });

    gridsHost.querySelectorAll('[data-koleksi-film-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filmCatPage = Number(btn.getAttribute('data-koleksi-film-page'));
        renderKoleksiGrids(currentFilterQ);
        scrollToTargetSection('#koleksi-films');
      });
    });

    gridsHost.querySelectorAll('[data-koleksi-sketch-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sketchCatPage = Number(btn.getAttribute('data-koleksi-sketch-page'));
        renderKoleksiGrids(currentFilterQ);
        scrollToTargetSection('#koleksi-sketches');
      });
    });
  };

  renderKoleksiGrids('');

  document.getElementById('koleksi-search-input')?.addEventListener('input', (e) => {
    bookCatPage = 1;
    filmCatPage = 1;
    sketchCatPage = 1;
    renderKoleksiGrids(e.target.value);
  });

  main.querySelectorAll('.koleksi-jump-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      main.querySelectorAll('.koleksi-jump-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      scrollToTargetSection(btn.getAttribute('data-jump'));
    });
  });
}

// ============================================================================
// PAGE 4: MY LIBRARY (PUSTAKA SAYA) — BRD 3.5 & 6
// ============================================================================
let activeLibraryTab = 'reading'; // 'reading' | 'saved'

function renderMyLibrary() {
  const isEn = getLang() === 'en';
  const LL = (idText, enText) => (isEn ? enText : idText);
  const history = getAllReadingProgress();
  const saved = getSavedBooks();

  if (activeLibraryTab === 'reading' && history.length === 0 && saved.length > 0) {
    activeLibraryTab = 'saved';
  } else if (activeLibraryTab === 'saved' && saved.length === 0 && history.length > 0) {
    activeLibraryTab = 'reading';
  }

  const renderEmptyIllustration = () => `
    <svg class="pustaka-empty-art" viewBox="0 0 180 120" fill="none" aria-hidden="true">
      <!-- Warm Ochre Sparkle Stars -->
      <g fill="var(--art-ochre)">
        <path d="M26 24 L28 29.5 L33.5 31.5 L28 33.5 L26 39 L24 33.5 L18.5 31.5 L24 29.5 Z"/>
        <path d="M98 10 L99.5 14 L103.5 15.5 L99.5 17 L98 21 L96.5 17 L92.5 15.5 L96.5 14 Z"/>
        <path d="M164 62 L165.4 65.8 L169.2 67.2 L165.4 68.6 L164 72.4 L162.6 68.6 L158.8 67.2 L162.6 65.8 Z"/>
      </g>
      <!-- Open Book -->
      <g transform="translate(66 56) rotate(-10)">
        <path d="M-38 -18 L0 -12 L38 -18 L38 18 L0 24 L-38 18 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="2" stroke-linejoin="round"/>
        <path d="M-33 -22 L0 -15 L0 15 L-33 12 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M33 -22 L0 -15 L0 15 L33 12 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.8" stroke-linejoin="round"/>
        <line x1="-25" y1="-11" x2="-6" y2="-7" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="-25" y1="-3" x2="-6" y2="1" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="-25" y1="5" x2="-9" y2="8" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="6" y1="-7" x2="25" y2="-11" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="6" y1="1" x2="25" y2="-3" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="9" y1="8" x2="25" y2="5" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
      </g>
      <!-- Steaming Mug -->
      <g transform="translate(132 54)">
        <path d="M-8 -28 Q-11 -33 -8 -38" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M0 -30 Q-3 -35 0 -40" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M8 -27 Q5 -32 8 -37" stroke="var(--art-ink)" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M12 -14 C21 -14, 21 3, 12 3" stroke="var(--art-ink)" stroke-width="2" fill="none" stroke-linecap="round"/>
        <path d="M-13 -18 H13 V5 C13 12, 7 15, 0 15 C-7 15, -13 12, -13 5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="2" stroke-linejoin="round"/>
        <ellipse cx="0" cy="-18" rx="13" ry="3.8" fill="var(--art-ochre)" fill-opacity="0.7" stroke="var(--art-ink)" stroke-width="1.8"/>
        <path d="M0 -18 L2 -6 L7 -6 L7 2 L1 2 L1 -6" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
      </g>
      <!-- Round Reading Glasses -->
      <g transform="translate(96 96) rotate(-4)" stroke="var(--art-ink)" stroke-width="2" stroke-linecap="round">
        <circle cx="-15" cy="0" r="10.5" fill="var(--art-paper)" fill-opacity="0.7"/>
        <circle cx="15" cy="0" r="10.5" fill="var(--art-paper)" fill-opacity="0.7"/>
        <path d="M-4.5 -1 Q0 -4.5 4.5 -1" fill="none"/>
        <path d="M-25 -2 L-31 -8" fill="none"/>
        <path d="M25 -2 L31 -8" fill="none"/>
      </g>
    </svg>
  `;

  main.innerHTML = `
    <div class="container" style="padding-top:26px;">
      <section class="pustaka-hero-frame">
        <!-- Linocut Cozy Library Illustration -->
        <svg class="pustaka-hero-art" viewBox="0 0 580 200" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
          <!-- Network Constellation Lines & Warm Nodes -->
          <g stroke="var(--art-ink)" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.46">
            <path d="M180 154 L264 106 L346 138 L428 66 L524 108"/>
            <path d="M264 106 L308 44 L428 66 L468 172 L346 138"/>
            <path d="M346 138 L404 182 L468 172"/>
          </g>
          <g opacity="0.9">
            <circle cx="180" cy="154" r="3" fill="var(--art-olive)"/>
            <circle cx="264" cy="106" r="3.8" fill="var(--art-terra)"/>
            <circle cx="308" cy="44" r="3.2" fill="var(--art-ochre)"/>
            <circle cx="346" cy="138" r="4" fill="var(--art-ink)"/>
            <circle cx="428" cy="66" r="4.2" fill="var(--art-terra)"/>
            <circle cx="468" cy="172" r="3.5" fill="var(--art-olive)"/>
            <circle cx="524" cy="108" r="3.6" fill="var(--art-ochre)"/>
          </g>

          <!-- Stacked Vintage Hardcovers (Left-Center) -->
          <g transform="translate(154 62) rotate(-14)">
            <rect x="-34" y="-32" width="68" height="17" rx="2.5" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.6"/>
            <rect x="-30" y="-15" width="66" height="14" rx="2.5" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.6"/>
            <rect x="-36" y="-1" width="70" height="15" rx="2.5" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.6"/>
            <line x1="-22" y1="-23.5" x2="18" y2="-23.5" stroke="var(--art-paper)" stroke-width="1.5"/>
          </g>

          <!-- Stacked Vintage Hardcovers (Top-Right) -->
          <g transform="translate(384 18) rotate(-10)">
            <rect x="-34" y="-12" width="68" height="15" rx="2" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.5"/>
            <rect x="-31" y="3" width="64" height="14" rx="2" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.5"/>
          </g>

          <!-- Stacked Vintage Hardcovers (Bottom-Right Corner) -->
          <g transform="translate(534 176) rotate(-12)">
            <rect x="-42" y="-26" width="84" height="15" rx="2" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.6"/>
            <rect x="-38" y="-11" width="80" height="14" rx="2" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.6"/>
            <rect x="-40" y="3" width="82" height="14" rx="2" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.6"/>
          </g>

          <!-- Open Books Spread Across Artwork -->
          <g transform="translate(242 26) rotate(-14)">
            <path d="M-24 -12 L0 -8 L24 -12 L24 14 L0 18 L-24 14 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
            <path d="M-20 -14.5 L0 -10 L0 12 L-20 9.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
            <path d="M20 -14.5 L0 -10 L0 12 L20 9.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
            <line x1="-15" y1="-6" x2="-4" y2="-4" stroke="var(--art-ink)" stroke-width="1.1"/>
            <line x1="4" y1="-4" x2="15" y2="-6" stroke="var(--art-ink)" stroke-width="1.1"/>
          </g>

          <g transform="translate(226 128) rotate(-16) scale(1.12)">
            <path d="M-24 -12 L0 -8 L24 -12 L24 14 L0 18 L-24 14 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.5" stroke-linejoin="round"/>
            <path d="M-20 -14.5 L0 -10 L0 12 L-20 9.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
            <path d="M20 -14.5 L0 -10 L0 12 L20 9.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
            <line x1="-15" y1="-6" x2="-4" y2="-4" stroke="var(--art-ink)" stroke-width="1.15"/>
            <line x1="4" y1="-4" x2="15" y2="-6" stroke="var(--art-ink)" stroke-width="1.15"/>
          </g>

          <g transform="translate(116 178) rotate(-10)">
            <path d="M-20 -10 L0 -6.5 L20 -10 L20 12 L0 15 L-20 12 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M-16.5 -12 L0 -8 L0 10 L-16.5 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2"/>
            <path d="M16.5 -12 L0 -8 L0 10 L16.5 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.2"/>
          </g>

          <g transform="translate(384 156) rotate(-12) scale(1.1)">
            <path d="M-22 -11 L0 -7 L22 -11 L22 13 L0 16 L-22 13 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
            <path d="M-18 -13.5 L0 -9 L0 11 L-18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
            <path d="M18 -13.5 L0 -9 L0 11 L18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3"/>
          </g>

          <g transform="translate(494 34) rotate(-8) scale(1.06)">
            <path d="M-21 -10 L0 -7 L21 -10 L21 12 L0 15 L-21 12 Z" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.4" stroke-linejoin="round"/>
            <path d="M-17 -12.5 L0 -8.5 L0 10 L-17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25"/>
            <path d="M17 -12.5 L0 -8.5 L0 10 L17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25"/>
          </g>

          <!-- Round Reading Glasses -->
          <g transform="translate(290 74) rotate(-10)" stroke="var(--art-terra)" stroke-width="2" stroke-linecap="round">
            <circle cx="-14" cy="0" r="9.5" fill="var(--art-paper)" fill-opacity="0.65"/>
            <circle cx="14" cy="0" r="9.5" fill="var(--art-paper)" fill-opacity="0.65"/>
            <path d="M-4.5 -1 Q0 -4 4.5 -1" fill="none"/>
            <path d="M-23.5 -2 L-29 -8" fill="none"/>
            <path d="M23.5 -2 L29 -8" fill="none"/>
          </g>

          <!-- Olive Botanical Leaf Sprigs -->
          <g stroke="var(--art-ink)" stroke-width="1.2" stroke-linecap="round">
            <path d="M62 24 Q74 44 82 64" fill="none"/>
            <path d="M68 38 Q56 34 55 44 Q64 48 68 38 Z" fill="var(--art-olive)"/>
            <path d="M75 50 Q86 44 88 54 Q79 58 75 50 Z" fill="var(--art-olive)"/>

            <path d="M418 192 Q452 174 488 182" fill="none"/>
            <path d="M438 183 Q434 170 445 168 Q448 178 438 183 Z" fill="var(--art-olive)"/>
            <path d="M460 179 Q467 189 476 183 Q471 174 460 179 Z" fill="var(--art-olive)"/>
          </g>

          <!-- Warm Ochre Sparkle Stars & Bookmarks -->
          <g fill="var(--art-ochre)">
            <path d="M188 14 L190 19.5 L195.5 21.5 L190 23.5 L188 29 L186 23.5 L180.5 21.5 L186 19.5 Z"/>
            <path d="M336 164 L338 169.5 L343.5 171.5 L338 173.5 L336 179 L334 173.5 L328.5 171.5 L334 169.5 Z" fill="var(--art-terra)"/>
            <path d="M558 56 L559.6 60.4 L564 62 L559.6 63.6 L558 68 L556.4 63.6 L552 62 L556.4 60.4 Z"/>
          </g>
        </svg>

        <div class="pustaka-hero-inner">
          <div class="pustaka-hero-left">
            <span class="pj-tag-box pj-tag-terra">★ ${LL('ARSIP LOKAL PERANGKAT • TANPA AKUN', 'LOCAL DEVICE ARCHIVE • NO ACCOUNT REQUIRED')} ★</span>
            <h1 class="koleksi-hero-title">${esc(t('libraryHeading'))}</h1>
            <p class="koleksi-hero-sub">${esc(t('librarySubtitle'))}</p>
          </div>
          <div class="pustaka-hero-right">
            <div class="pustaka-stat-pair">
              <div class="pustaka-stat-box">
                <strong>${history.length}</strong>
                <span class="pustaka-stat-label">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                  <span>${LL('Sedang Dibaca', 'Reading')}</span>
                </span>
              </div>
              <div class="pustaka-stat-box">
                <strong>${saved.length}</strong>
                <span class="pustaka-stat-label">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
                  <span>${LL('Tersimpan', 'Saved')}</span>
                </span>
              </div>
            </div>
            ${
              history.length > 0
                ? `<button type="button" class="btn btn-sm pustaka-clear-btn" id="clear-history-btn">
                    ${LL('Bersihkan Riwayat', 'Clear History')} 🗑
                  </button>`
                : ''
            }
          </div>
        </div>
      </section>

      <div class="pustaka-tabs-bar" role="tablist">
        <button type="button" role="tab" aria-selected="${activeLibraryTab === 'reading'}" class="pustaka-tab-btn ${activeLibraryTab === 'reading' ? 'active' : ''}" data-lib-tab="reading">
          ${LL('SEDANG DIBACA', 'CONTINUE READING')} (${history.length})
        </button>
        <button type="button" role="tab" aria-selected="${activeLibraryTab === 'saved'}" class="pustaka-tab-btn ${activeLibraryTab === 'saved' ? 'active' : ''}" data-lib-tab="saved">
          ${LL('BUKU TERSIMPAN', 'SAVED BOOKS')} (${saved.length})
        </button>
      </div>

      ${
        activeLibraryTab === 'reading'
          ? history.length === 0
            ? `
          <div class="pustaka-empty-plate">
            ${renderEmptyIllustration()}
            <h3>${LL('Belum ada riwayat bacaan', 'No reading history yet')}</h3>
            <p>${esc(t('emptyLibraryDesc'))}</p>
            <div class="pustaka-empty-actions">
              <a href="/" data-link data-scroll-target="#catalog-section" class="btn pustaka-cta-primary">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span>${LL('JELAJAHI BUKU', 'EXPLORE BOOKS')}</span>
              </a>
              <a href="/" data-link class="btn pustaka-cta-secondary">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                <span>${LL('KEMBALI KE BERANDA', 'BACK TO HOME')}</span>
              </a>
            </div>
          </div>
        `
            : `
          <div class="book-grid pustaka-grid">
            ${history
              .map((item) => {
                const pct = Math.min(100, Math.round((item.page / Math.max(1, item.totalPages)) * 100));
                return `
                  <article class="book-card pustaka-card">
                    <a href="/baca/${esc(item.slug)}" data-link class="book-cover-wrap">
                      <img src="${esc(item.cover_path)}" alt="${esc(item.title)}" loading="lazy">
                      <button type="button" class="pustaka-card-del remove-prog-btn" data-slug="${esc(item.slug)}" title="${LL('Hapus riwayat', 'Remove history')}" aria-label="${LL('Hapus riwayat', 'Remove history')}">×</button>
                    </a>
                    <div class="book-card-body">
                      <h3 class="book-title"><a href="/baca/${esc(item.slug)}" data-link>${esc(item.title)}</a></h3>
                      <p class="book-author">${esc(item.author)}</p>
                      <div class="pustaka-progress-wrap">
                        <div class="progress-bar-track pustaka-progress-track"><div class="progress-bar-fill pustaka-progress-fill" style="width:${pct}%;"></div></div>
                        <div class="pustaka-progress-meta">
                          <span>${LL('Hal.', 'Pg.')} ${item.page} / ${item.totalPages}</span>
                          <strong>${pct}%</strong>
                        </div>
                      </div>
                      <a href="/baca/${esc(item.slug)}" data-link class="btn btn-sm pustaka-continue-btn">
                        <span>${LL('Lanjut Baca', 'Continue Reading')}</span> <span class="pustaka-btn-arrow" aria-hidden="true">→</span>
                      </a>
                    </div>
                  </article>
                `;
              })
              .join('')}
          </div>
        `
          : saved.length === 0
          ? `
        <div class="pustaka-empty-plate">
          ${renderEmptyIllustration()}
          <h3>${LL('Belum ada buku tersimpan', 'No saved books yet')}</h3>
          <p>${LL('Tekan tombol Simpan pada halaman detail buku untuk menambahkannya ke sini.', 'Click Save on any book detail page to bookmark it here.')}</p>
          <div class="pustaka-empty-actions">
            <a href="/" data-link data-scroll-target="#catalog-section" class="btn pustaka-cta-primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
              <span>${LL('JELAJAHI BUKU', 'EXPLORE BOOKS')}</span>
            </a>
            <a href="/" data-link class="btn pustaka-cta-secondary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
              <span>${LL('KEMBALI KE BERANDA', 'BACK TO HOME')}</span>
            </a>
          </div>
        </div>
      `
          : `
        <div class="book-grid pustaka-grid">
          ${saved
            .map(
              (b) => `
            <article class="book-card pustaka-card">
              <a href="/buku/${esc(b.slug)}" data-link class="book-cover-wrap">
                <img src="${esc(b.cover_path)}" alt="${esc(b.title)}" loading="lazy">
                <button type="button" class="pustaka-card-del unsave-btn" data-slug="${esc(b.slug)}" title="${LL('Hapus dari tersimpan', 'Remove bookmark')}" aria-label="${LL('Hapus dari tersimpan', 'Remove bookmark')}">×</button>
              </a>
              <div class="book-card-body">
                ${b.category_name ? `<span class="book-cat">${esc(b.category_name)}</span>` : ''}
                <h3 class="book-title"><a href="/buku/${esc(b.slug)}" data-link>${esc(b.title)}</a></h3>
                <p class="book-author">${esc(b.author)}${b.year ? ` • ${b.year}` : ''}</p>
                <a href="/baca/${esc(b.slug)}" data-link class="btn btn-sm pustaka-continue-btn" style="margin-top:auto;">
                  ${esc(t('readOnline'))} →
                </a>
              </div>
            </article>
          `
            )
            .join('')}
        </div>
      `
      }
    </div>
  `;

  main.querySelectorAll('[data-lib-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLibraryTab = btn.getAttribute('data-lib-tab');
      renderMyLibrary();
    });
  });

  const clearBtn = document.getElementById('clear-history-btn');
  if (clearBtn) {
    let armed = false;
    let armTimer = 0;
    clearBtn.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        clearBtn.classList.add('is-armed');
        clearBtn.textContent = LL('Klik lagi untuk hapus semua?', 'Click again to clear all?');
        armTimer = setTimeout(() => {
          armed = false;
          clearBtn.classList.remove('is-armed');
          clearBtn.textContent = `${LL('Bersihkan Riwayat', 'Clear History')} 🗑`;
        }, 3500);
        return;
      }
      clearTimeout(armTimer);
      history.forEach((h) => removeReadingProgress(h.slug));
      showToast(LL('Riwayat bacaan dibersihkan.', 'Reading history cleared.'));
      renderMyLibrary();
    });
  }

  main.querySelectorAll('.remove-prog-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      removeReadingProgress(btn.getAttribute('data-slug'));
      renderMyLibrary();
    });
  });

  main.querySelectorAll('.unsave-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleSavedBook({ slug: btn.getAttribute('data-slug') });
      renderMyLibrary();
    });
  });
}

// ============================================================================
// PAGE 5: BOOK DETAIL (HALAMAN DETAIL BUKU) — BRD 3.4 & 3.6
// ============================================================================
async function renderBookDetail(slug) {
  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">Memuat detail buku...</div>`;

  let res;
  try {
    res = await api.getBook(slug);
  } catch (err) {
    main.innerHTML = `
      <div class="container" style="padding-top:36px;">
        <div class="empty-state">
          <h3>Buku tidak ditemukan</h3>
          <p>${esc(err.message)}</p>
          <a href="/" data-link class="btn btn-primary" style="margin-top:12px;">${esc(t('navHome'))}</a>
        </div>
      </div>
    `;
    return;
  }

  const { book, related } = res;
  const saved = isBookSaved(book.slug);
  const progress = getReadingProgress(book.slug);
  const excerpt = (book.pages && book.pages.find((p, i) => i > 0 && p.trim().length > 40)) || (book.pages && book.pages[0]) || '';

  const siteName = cachedBranding?.site_name || 'Pustaka Jaringan';
  document.title = `${book.title} — ${book.author} | ${siteName}`;
  syncClientMeta(
    book.description || `Baca online dan unduh ${book.title} karya ${book.author} secara gratis di ${siteName}.`,
    `/buku/${encodeURIComponent(book.slug)}`
  );

  main.innerHTML = `
    <div class="container">
      <div class="breadcrumb">
        <a href="/" data-link>${esc(t('navHome'))}</a> /
        ${
          book.category_slug
            ? `<a href="/koleksi/${esc(book.category_slug)}" data-link>${esc(catLabel(book))}</a> /`
            : ''
        }
        <span>${esc(book.title)}</span>
      </div>

      <!-- Interactive 3D Flipbook Reader (Auto-renders any admin-uploaded PDF) -->
      <section class="detail-flipbook-section" aria-label="Pembaca Flipbook 3D Interaktif">
        <div id="detail-flipbook-host"></div>
        <p class="fb-hint-bar">
          Tips: Klik ujung halaman, geser (drag/swipe), atau gunakan tombol panah <strong>← / →</strong> untuk membalik halaman.
        </p>
      </section>

      <div class="detail-layout">
        <div class="detail-cover-box">
          <img src="${esc(book.cover_path)}" alt="Sampul ${esc(book.title)}">
        </div>

        <div>
          ${book.category_slug ? `<a href="/koleksi/${esc(book.category_slug)}" data-link class="book-cat">${esc(catLabel(book))}</a>` : ''}
          <h1 class="detail-title">${esc(book.title)}</h1>
          <p class="detail-author">${esc(book.author)}</p>

          <div class="detail-actions">
            <a href="/baca/${esc(book.slug)}" data-link class="btn btn-primary">
              📖 ${progress ? `${esc(t('continueReading'))} (Hal. ${progress.page})` : esc(t('readOnline'))}
            </a>
            <a href="/api/books/${encodeURIComponent(book.slug)}/download" class="btn">
              ⬇ ${esc(t('downloadPdf'))}
            </a>
            <button type="button" class="btn" id="detail-share-btn">
              ↗ ${esc(t('shareBook'))}
            </button>
            <button type="button" class="btn" id="detail-save-btn">
              ${saved ? `★ ${esc(t('savedLibrary'))}` : `☆ ${esc(t('saveLibrary'))}`}
            </button>
          </div>

          <div class="detail-stats" aria-label="Statistik buku">
            <div class="detail-stat-box">
              <strong>${Number(book.views).toLocaleString('id-ID')}</strong>
              <span>${esc(t('viewsLabel'))}</span>
            </div>
            <div class="detail-stat-box">
              <strong>${Number(book.readers).toLocaleString('id-ID')}</strong>
              <span>${esc(t('readersLabel'))}</span>
            </div>
            <div class="detail-stat-box">
              <strong>${Number(book.downloads).toLocaleString('id-ID')}</strong>
              <span>${esc(t('downloadsLabel'))}</span>
            </div>
            <div class="detail-stat-box">
              <strong>${Number(book.shares).toLocaleString('id-ID')}</strong>
              <span>${esc(t('sharesLabel'))}</span>
            </div>
          </div>

          <dl class="detail-meta-list">
            <div class="detail-meta-item">
              <dt>${esc(t('metaCategory'))}</dt>
              <dd>${esc(catLabel(book) || '-')}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>${esc(t('metaYear'))}</dt>
              <dd>${esc(book.year || '-')}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>${esc(t('metaLanguage'))}</dt>
              <dd>${esc(langLabel(book.language))}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>${esc(t('metaPages'))}</dt>
              <dd>${book.page_count} ${esc(t('pagesUnit'))}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>${esc(t('metaFormat'))}</dt>
              <dd>${esc((book.file_type || 'pdf').toUpperCase())} • ${formatBytes(book.file_size)}</dd>
            </div>
            <div class="detail-meta-item">
              <dt>${getLang() === 'en' ? 'Collection By' : 'Koleksi Dari'}</dt>
              <dd>
                ${
                  book.uploaded_by
                    ? `<a href="/kolektif/${encodeURIComponent(book.uploaded_by)}" data-link style="color:var(--accent);text-decoration:underline;font-weight:600;">${esc(book.uploaded_by)}</a>`
                    : esc(book.source_collective || 'Kolektif Arsip Bawah Tanah')
                }
              </dd>
            </div>
          </dl>

          <div class="detail-description">${esc(book.description || '')}</div>

          ${
            excerpt
              ? `
            <div class="excerpt-box">
              <h3>${esc(t('excerptHeading'))}</h3>
              <p>${esc(excerpt.slice(0, 620))}${excerpt.length > 620 ? '…' : ''}</p>
            </div>
          `
              : ''
          }
        </div>
      </div>

      ${
        related && related.length > 0
          ? `
        <h2 class="section-heading">${esc(t('relatedHeading'))}</h2>
        <div class="book-grid">${related.map(renderBookCard).join('')}</div>
      `
          : ''
      }
    </div>
  `;

  document.getElementById('detail-share-btn').addEventListener('click', () => openShareModal(book));

  document.getElementById('detail-save-btn').addEventListener('click', (e) => {
    const nowSaved = toggleSavedBook(book);
    e.currentTarget.textContent = nowSaved ? `★ ${t('savedLibrary')}` : `☆ ${t('saveLibrary')}`;
    showToast(nowSaved ? t('savedLibrary') : 'Dihapus dari Pustaka Saya.');
  });

  // Automatically mount the Interactive 3D Flipbook for this book
  const flipbookHost = document.getElementById('detail-flipbook-host');
  if (flipbookHost) {
    mountFlipbook(flipbookHost, book, {
      mode: 'embedded',
      navigate,
      openShareModal,
      showToast,
    });
  }
}

// ============================================================================
// PAGE 6: COLLECTIVES / CONTRIBUTORS DIRECTORY & PROFILE (/kolektif & /kolektif/:name)
// ============================================================================
async function renderCollectives(name = '') {
  const isEn = getLang() === 'en';
  const L = (id, en) => (isEn ? en : id);

  // Resilient fallback if an older node server.js process is still running on port 3000
  async function loadCollectivesFallback() {
    const [bRes, fRes] = await Promise.all([api.getBooks({ limit: 48 }), api.getFilms({ limit: 48 })]);
    const map = new Map();
    const ensure = (n) => {
      const key = String(n || '').trim();
      if (!key) return null;
      if (!map.has(key)) {
        map.set(key, { name: key, avatar_path: '', role: 'child', book_count: 0, film_count: 0, total_items: 0, total_views: 0, books: [], films: [] });
      }
      return map.get(key);
    };
    for (const b of bRes.books || []) {
      const c = ensure(b.uploaded_by || b.source_collective);
      if (c) {
        c.books.push(b);
        c.book_count += 1;
        c.total_items += 1;
        c.total_views += Number(b.views || 0);
      }
    }
    for (const f of fRes.films || []) {
      const c = ensure(f.uploaded_by);
      if (c) {
        c.films.push(f);
        c.film_count += 1;
        c.total_items += 1;
        c.total_views += Number(f.views || 0);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        (a.role === 'master' ? 0 : 1) - (b.role === 'master' ? 0 : 1) ||
        b.total_views - a.total_views ||
        b.total_items - a.total_items ||
        a.name.localeCompare(b.name)
    );
  }

  if (name) {
    main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">${L('Memuat koleksi kolektif...', 'Loading collective archive...')}</div>`;
    let collective, books, films, sketches, gallery;
    try {
      const res = await api.getCollective(name);
      if (res && res.collective) {
        collective = res.collective;
        books = res.books || [];
        films = (res.films || []).map((f) => ({ ...f, is_starred: f.is_starred || f.is_collective_featured }));
        sketches = res.sketches || [];
        gallery = Array.isArray(res.gallery) ? res.gallery : [];
      } else {
        const all = await loadCollectivesFallback();
        const found = all.find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (!found) throw new Error(L('Kolektif tidak ditemukan.', 'Collective not found.'));
        collective = found;
        books = found.books;
        films = found.films;
        sketches = [];
        gallery = [];
      }
    } catch (err) {
      main.innerHTML = `
        <div class="container" style="padding-top:40px;">
          <div class="empty-state">
            <h3>${L('Kolektif tidak ditemukan', 'Collective not found')}</h3>
            <p>${esc(err.message)}</p>
            <a href="/kolektif" data-link class="btn btn-primary" style="margin-top:12px;">${L('Lihat Semua Kolektif', 'View All Collectives')}</a>
          </div>
        </div>
      `;
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const activeTab = params.get('tab') || 'all'; // all | books | films | sketches | gallery
    const totalAllItems = books.length + films.length + sketches.length + gallery.length;
    document.title = `${collective.name} | ${L('Kolektif', 'Collectives')} — ${cachedBranding?.site_name || 'Pustaka Jaringan'}`;

    const roleBadge =
      collective.role === 'master'
        ? L('PENGELOLA UTAMA • OPEN ACCESS', 'MAIN ARCHIVE • OPEN ACCESS')
        : L('KOLEKTIF KONTRIBUTOR • OPEN ACCESS', 'CONTRIBUTOR COLLECTIVE • OPEN ACCESS');
    const bioText = String(collective.bio || '').trim();

    main.innerHTML = `
      <section class="col-detail-hero">
        <!-- Subtle Network Node Watermarks -->
        <svg class="col-hero-wm col-hero-wm-tr" viewBox="0 0 280 220" fill="none" aria-hidden="true">
          <g stroke="currentColor" stroke-width="1.4">
            <path d="M20 40 L105 22 L175 78 L255 34"/>
            <path d="M105 22 L140 135 L230 168 L175 78"/>
            <path d="M140 135 L48 165 L20 40"/>
            <path d="M230 168 L268 112 L255 34"/>
          </g>
          <g fill="currentColor">
            <circle cx="20" cy="40" r="5"/><circle cx="105" cy="22" r="6"/><circle cx="175" cy="78" r="7"/>
            <circle cx="255" cy="34" r="5"/><circle cx="140" cy="135" r="6"/><circle cx="230" cy="168" r="5"/>
            <circle cx="48" cy="165" r="4"/><circle cx="268" cy="112" r="4"/>
          </g>
        </svg>
        <svg class="col-hero-wm col-hero-wm-bl" viewBox="0 0 260 200" fill="none" aria-hidden="true">
          <g stroke="currentColor" stroke-width="1.4">
            <path d="M15 160 L82 110 L158 148 L235 96"/>
            <path d="M82 110 L55 38 L148 52 L158 148"/>
            <path d="M15 160 L110 185 L158 148"/>
          </g>
          <g fill="currentColor">
            <circle cx="15" cy="160" r="5"/><circle cx="82" cy="110" r="6"/><circle cx="158" cy="148" r="6"/>
            <circle cx="235" cy="96" r="4"/><circle cx="55" cy="38" r="5"/><circle cx="148" cy="52" r="5"/>
            <circle cx="110" cy="185" r="4"/>
          </g>
        </svg>

        <div class="container col-detail-hero-inner">
          <div class="breadcrumb" style="margin:0 0 20px;">
            <a href="/" data-link>${esc(t('navBooks'))}</a> /
            <a href="/kolektif" data-link>${L('Kolektif', 'Collectives')}</a> /
            <span>${esc(collective.name)}</span>
          </div>

          <div class="col-detail-grid">
            <!-- Left Column (8/12): Identity & Bio -->
            <div class="col-detail-left">
              <div class="col-detail-id-row">
                ${
                  collective.avatar_path
                    ? `<img src="${esc(collective.avatar_path)}" alt="${esc(collective.name)}" class="col-detail-avatar">`
                    : `<div class="col-detail-avatar collective-avatar-fallback">${esc((collective.name || 'K')[0].toUpperCase())}</div>`
                }
                <div class="col-detail-id-text">
                  <span class="col-role-badge">
                    <span class="col-role-star" aria-hidden="true">★</span>
                    <span>${esc(roleBadge)}</span>
                  </span>
                  <h1 class="col-detail-title">${esc(collective.name)}</h1>
                </div>
              </div>

              ${
                bioText
                  ? `<div class="col-detail-bio-card">${esc(bioText).replace(/\n/g, '<br>')}</div>`
                  : ''
              }
              ${(() => {
                const igUrl = /^https?:\/\//i.test(collective.instagram_url || '') ? collective.instagram_url : '';
                const thUrl = /^https?:\/\//i.test(collective.threads_url || '') ? collective.threads_url : '';
                if (!igUrl && !thUrl) return '';
                return `
                  <div class="col-social-links">
                    ${
                      igUrl
                        ? `<a href="${esc(igUrl)}" target="_blank" rel="noopener noreferrer" class="btn col-social-btn col-social-ig">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>
                            <span>Instagram</span>
                            <span aria-hidden="true">↗</span>
                          </a>`
                        : ''
                    }
                    ${
                      thUrl
                        ? `<a href="${esc(thUrl)}" target="_blank" rel="noopener noreferrer" class="btn col-social-btn col-social-threads">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.92 7.94"/></svg>
                            <span>Threads</span>
                            <span aria-hidden="true">↗</span>
                          </a>`
                        : ''
                    }
                  </div>
                `;
              })()}
            </div>

            <!-- Right Column (4/12): Stats Card & Copy Link Button -->
            <aside class="col-detail-right" aria-label="${L('Statistik Kolektif', 'Collective Statistics')}">
              <div class="col-stats-card">
                <div class="col-stats-head">
                  <span class="col-stats-spark" aria-hidden="true">✦</span>
                  <span>${L('STATISTIK KOLEKTIF', 'COLLECTIVE STATS')}</span>
                  <span class="col-stats-spark" aria-hidden="true">✦</span>
                </div>
                <div class="col-stats-rows">
                  <div class="col-stat-row">
                    <span class="col-stat-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                    </span>
                    <div class="col-stat-meta">
                      <strong>${Number(collective.book_count || 0).toLocaleString('id-ID')}</strong>
                      <span>${L('Buku & Zine', 'Books & Zines')}</span>
                    </div>
                  </div>
                  <div class="col-stat-row">
                    <span class="col-stat-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16"/><path d="M17 4v16"/><path d="M2 9h5"/><path d="M17 9h5"/><path d="M2 15h5"/><path d="M17 15h5"/></svg>
                    </span>
                    <div class="col-stat-meta">
                      <strong>${Number(collective.film_count || 0).toLocaleString('id-ID')}</strong>
                      <span>${L('Film', 'Films')}</span>
                    </div>
                  </div>
                  <div class="col-stat-row">
                    <span class="col-stat-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                    </span>
                    <div class="col-stat-meta">
                      <strong>${Number(collective.total_views || 0).toLocaleString('id-ID')}</strong>
                      <span>${L('Tayangan / Dibaca', 'Views / Reads')}</span>
                    </div>
                  </div>
                </div>
              </div>

              <button type="button" class="btn col-copy-link-btn" id="copy-collective-link-btn">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                <span id="copy-collective-link-label">${L('Salin Tautan Kolektif', 'Copy Collective Link')}</span>
              </button>
            </aside>
          </div>
        </div>
      </section>

      <section class="container" style="margin-top:26px;">
        <div class="pill-strip" style="margin-bottom:22px;">
          <button type="button" class="pill ${activeTab === 'all' ? 'active' : ''}" data-col-tab="all">${L('Semua', 'All')} (${totalAllItems})</button>
          <button type="button" class="pill ${activeTab === 'books' ? 'active' : ''}" data-col-tab="books">${L('Buku', 'Books')} (${books.length})</button>
          <button type="button" class="pill ${activeTab === 'films' ? 'active' : ''}" data-col-tab="films">${L('Film', 'Films')} (${films.length})</button>
          ${sketches.length > 0 ? `<button type="button" class="pill ${activeTab === 'sketches' ? 'active' : ''}" data-col-tab="sketches">${L('Sketsa Mewarnai', 'Coloring Sketches')} (${sketches.length})</button>` : ''}
          <button type="button" class="pill ${activeTab === 'gallery' ? 'active' : ''}" data-col-tab="gallery">${L('Galeri', 'Gallery')} (${gallery.length})</button>
        </div>

        ${
          activeTab !== 'gallery' && totalAllItems === 0
            ? `<div class="empty-state"><h3>${L('Belum ada koleksi publik', 'No public items yet')}</h3><p>${L('Kolektif ini belum menerbitkan buku, film, sketsa, atau foto kegiatan publik.', 'This collective has not published any public books, films, sketches, or gallery photos yet.')}</p></div>`
            : ''
        }

        ${
          (activeTab === 'all' || activeTab === 'books') && books.length > 0
            ? `
          <h2 class="section-heading" style="margin-top:8px;">${L('Buku Terbitan', 'Published Books')} (${books.length})</h2>
          <div class="book-grid">${books.map(renderBookCard).join('')}</div>
        `
            : ''
        }

        ${
          (activeTab === 'all' || activeTab === 'films') && films.length > 0
            ? `
          <h2 class="section-heading">${L('Film Terbitan', 'Published Films')} (${films.length})</h2>
          <div class="film-grid">${films.map(renderFilmCard).join('')}</div>
        `
            : ''
        }

        ${
          (activeTab === 'all' || activeTab === 'sketches') && sketches.length > 0
            ? `
          <h2 class="section-heading">${L('Sketsa Mewarnai Terbitan', 'Published Coloring Sketches')} (${sketches.length})</h2>
          <div class="sketch-grid">${sketches.map(renderSketchCard).join('')}</div>
        `
            : ''
        }

        ${
          (activeTab === 'all' || activeTab === 'gallery') && gallery.length > 0
            ? renderCollectivePhotoboothGallery(gallery, collective.name, L)
            : activeTab === 'gallery'
              ? `<div class="empty-state"><h3>${L('Galeri kegiatan masih kosong', 'Activity gallery is empty')}</h3><p>${L('Kolektif ini belum mengunggah foto dokumentasi kegiatan ke sub-galeri.', 'This collective has not uploaded any activity documentation photos yet.')}</p></div>`
              : ''
        }
      </section>
    `;
    if (sketches.length > 0) attachSketchGridListeners(main);
    if (gallery.length > 0) {
      attachGalleryLightbox(main, gallery, L);
      animatePageCards(main, '.col-photo-frame');
    }

    const copyColBtn = document.getElementById('copy-collective-link-btn');
    const copyColLabel = document.getElementById('copy-collective-link-label');
    if (copyColBtn && copyColLabel) {
      let resetTimer = 0;
      copyColBtn.addEventListener('click', async () => {
        const shareUrl = window.location.href;
        try {
          await navigator.clipboard.writeText(shareUrl);
        } catch {
          const tmp = document.createElement('input');
          tmp.value = shareUrl;
          document.body.appendChild(tmp);
          tmp.select();
          document.execCommand('copy');
          tmp.remove();
        }
        clearTimeout(resetTimer);
        copyColBtn.classList.add('is-copied');
        copyColLabel.textContent = L('✓ Tautan disalin!', '✓ Link copied!');
        showToast(L('Tautan kolektif disalin!', 'Collective link copied!'));
        resetTimer = setTimeout(() => {
          copyColBtn.classList.remove('is-copied');
          copyColLabel.textContent = L('Salin Tautan Kolektif', 'Copy Collective Link');
        }, 2000);
      });
    }

    main.querySelectorAll('[data-col-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-col-tab');
        navigate(buildUrl(`/kolektif/${encodeURIComponent(collective.name)}`, nextTab === 'all' ? {} : { tab: nextTab }));
      });
    });
    return;
  }

  // Collectives Directory (/kolektif)
  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">${L('Memuat daftar kolektif...', 'Loading collectives...')}</div>`;
  let collectives = [];
  try {
    const res = await api.getCollectives();
    collectives = Array.isArray(res?.collectives) ? res.collectives : await loadCollectivesFallback();
  } catch {
    collectives = await loadCollectivesFallback();
  }

  let colQuery = '';
  let colSort = 'default'; // default (master pinned + views/items) | items | alpha

  const renderCollectivesCards = () => {
    const gridHost = document.getElementById('collectives-grid-host');
    if (!gridHost) return;
    const qLower = colQuery.trim().toLowerCase();
    let list = collectives.filter(
      (c) => !qLower || (c.name || '').toLowerCase().includes(qLower) || (c.bio || '').toLowerCase().includes(qLower)
    );
    if (colSort === 'alpha') {
      list = [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (colSort === 'items') {
      list = [...list].sort(
        (a, b) =>
          (Number(b.book_count || 0) + Number(b.film_count || 0)) -
            (Number(a.book_count || 0) + Number(a.film_count || 0)) ||
          Number(b.total_views || 0) - Number(a.total_views || 0)
      );
    }

    if (list.length === 0) {
      gridHost.innerHTML = `<div class="empty-state"><h3>${L('Kolektif tidak ditemukan', 'No matching collectives')}</h3><p>${L('Coba kata kunci pencarian lain.', 'Try a different search keyword.')}</p></div>`;
      return;
    }

    gridHost.innerHTML = `
      <div class="collective-grid collective-grid-zine">
        ${list
          .map(
            (c) => `
          <a href="/kolektif/${encodeURIComponent(c.name)}" data-link class="collective-card collective-card-zine">
            <div class="collective-card-main">
              <div class="collective-card-top">
                ${
                  c.avatar_path
                    ? `<img src="${esc(c.avatar_path)}" alt="${esc(c.name)}" class="collective-card-avatar">`
                    : `<div class="collective-card-avatar collective-avatar-fallback">${esc((c.name || 'K')[0].toUpperCase())}</div>`
                }
                <div style="min-width:0;flex:1;">
                  <h2 class="collective-card-name">${esc(c.name)}</h2>
                  <span class="collective-card-role ${c.role === 'master' ? 'is-master-role' : ''}">${c.role === 'master' ? L('Pengelola Utama', 'Main Archive') : L('Kolektif Kontributor', 'Contributor Collective')}</span>
                </div>
              </div>
              <p class="collective-card-bio collective-bio-clamp">
                ${esc(c.bio || L('Kolektif literasi dan pengarsipan mandiri dalam jejaring Pustaka Jaringan.', 'Independent literacy and archiving collective in the Pustaka Jaringan network.'))}
              </p>
            </div>
            <div class="collective-card-stats collective-stats-locked">
              <span class="collective-stat-item">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span>${c.book_count} ${L('Buku', c.book_count === 1 ? 'Book' : 'Books')}</span>
              </span>
              <span class="collective-stat-item">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16"/><path d="M17 4v16"/><path d="M2 9h5"/><path d="M17 9h5"/><path d="M2 15h5"/><path d="M17 15h5"/></svg>
                <span>${c.film_count} ${L('Film', c.film_count === 1 ? 'Film' : 'Films')}</span>
              </span>
              <span class="collective-stat-item">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                <span>${Number(c.total_views || 0).toLocaleString('id-ID')} Views</span>
              </span>
            </div>
          </a>
        `
          )
          .join('')}
      </div>
    `;
  };

  main.innerHTML = `
    <section class="kolektif-hero-section">
      <div class="container">
        <div class="kolektif-hero-plate">
          <!-- Linocut & Zine Network Illustration -->
          <svg class="kolektif-hero-art" viewBox="0 0 640 200" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
            <!-- Warm Ochre Sunburst & Sparkles -->
            <g stroke="var(--art-ochre)" stroke-width="1.3" stroke-linecap="round" opacity="0.65">
              <line x1="612" y1="22" x2="574" y2="6"/>
              <line x1="612" y1="22" x2="568" y2="26"/>
              <line x1="612" y1="22" x2="578" y2="48"/>
              <line x1="612" y1="22" x2="598" y2="60"/>
              <line x1="612" y1="22" x2="626" y2="56"/>
              <line x1="612" y1="22" x2="636" y2="36"/>

              <line x1="418" y1="158" x2="386" y2="140"/>
              <line x1="418" y1="158" x2="382" y2="160"/>
              <line x1="418" y1="158" x2="392" y2="182"/>
              <line x1="418" y1="158" x2="416" y2="190"/>
              <line x1="418" y1="158" x2="442" y2="182"/>
              <line x1="418" y1="158" x2="450" y2="160"/>
              <line x1="418" y1="158" x2="442" y2="138"/>
            </g>

            <!-- Network Constellation Lines & Warm Nodes -->
            <g stroke="var(--art-ink)" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.52">
              <path d="M24 148 L96 102 L166 138 L244 54 L334 94 L426 32 L528 74 L608 42"/>
              <path d="M96 102 L148 36 L244 54 L296 168 L166 138"/>
              <path d="M334 94 L394 164 L528 74 L584 142"/>
              <path d="M244 54 L344 18 L426 32"/>
            </g>
            <g opacity="0.9">
              <circle cx="24" cy="148" r="3" fill="var(--art-olive)"/>
              <circle cx="96" cy="102" r="3.8" fill="var(--art-terra)"/>
              <circle cx="148" cy="36" r="3.4" fill="var(--art-ochre)"/>
              <circle cx="166" cy="138" r="3.6" fill="var(--art-ink)"/>
              <circle cx="244" cy="54" r="4.4" fill="var(--art-terra)"/>
              <circle cx="296" cy="168" r="3.6" fill="var(--art-olive)"/>
              <circle cx="344" cy="18" r="3.2" fill="var(--art-ochre)"/>
              <circle cx="334" cy="94" r="4.4" fill="var(--art-ochre)"/>
              <circle cx="426" cy="32" r="4.2" fill="var(--art-terra)"/>
              <circle cx="528" cy="74" r="4.2" fill="var(--art-olive)"/>
              <circle cx="584" cy="142" r="3.6" fill="var(--art-ochre)"/>
              <circle cx="608" cy="42" r="3.4" fill="var(--art-terra)"/>
            </g>

            <!-- Three Woodcut Open Books -->
            <g transform="translate(154 62) rotate(-14) scale(1.12)">
              <path d="M-22 -11 L0 -7 L22 -11 L22 13 L0 16 L-22 13 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
              <path d="M-18 -13.5 L0 -9 L0 11 L-18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <path d="M18 -13.5 L0 -9 L0 11 L18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <line x1="-13" y1="-5" x2="-4" y2="-3" stroke="var(--art-ink)" stroke-width="1.1"/>
              <line x1="4" y1="-3" x2="13" y2="-5" stroke="var(--art-ink)" stroke-width="1.1"/>
            </g>

            <g transform="translate(492 52) rotate(14) scale(1.18)">
              <path d="M-23 -11 L0 -7.5 L23 -11 L23 13 L0 16.5 L-23 13 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
              <path d="M-19 -14 L0 -9.5 L0 11.5 L-19 9 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <path d="M19 -14 L0 -9.5 L0 11.5 L19 9 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <line x1="-14" y1="-5.5" x2="-4" y2="-3.5" stroke="var(--art-ink)" stroke-width="1.1"/>
              <line x1="4" y1="-3.5" x2="14" y2="-5.5" stroke="var(--art-ink)" stroke-width="1.1"/>
            </g>

            <g transform="translate(248 164) rotate(-8) scale(1.06)">
              <path d="M-20 -9.5 L0 -6.5 L20 -9.5 L20 11.5 L0 14.5 L-20 11.5 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.4" stroke-linejoin="round"/>
              <path d="M-16.5 -12 L0 -8 L0 10 L-16.5 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
              <path d="M16.5 -12 L0 -8 L0 10 L16.5 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
              <line x1="-11.5" y1="-4.5" x2="-3.5" y2="-2.5" stroke="var(--art-ink)" stroke-width="1.05"/>
              <line x1="3.5" y1="-2.5" x2="11.5" y2="-4.5" stroke="var(--art-ink)" stroke-width="1.05"/>
            </g>

            <!-- Olive Botanical Leaf Sprigs -->
            <g stroke="var(--art-ink)" stroke-width="1.25" stroke-linecap="round">
              <path d="M294 26 Q336 42 384 26" fill="none"/>
              <path d="M312 32 Q308 19 319 17 Q323 27 312 32 Z" fill="var(--art-olive)"/>
              <path d="M336 35 Q344 46 354 40 Q349 30 336 35 Z" fill="var(--art-olive)"/>
              <path d="M362 32 Q362 19 373 18 Q376 28 362 32 Z" fill="var(--art-olive)"/>

              <path d="M474 188 Q514 156 562 152" fill="none"/>
              <path d="M492 174 Q487 160 498 156 Q503 166 492 174 Z" fill="var(--art-olive)"/>
              <path d="M514 164 Q522 174 532 167 Q526 157 514 164 Z" fill="var(--art-olive)"/>
              <path d="M538 156 Q538 143 549 142 Q551 152 538 156 Z" fill="var(--art-olive)"/>
              <path d="M562 152 Q572 146 576 154 Q568 160 562 152 Z" fill="var(--art-olive)"/>
            </g>

            <!-- Bottom-Right Stamped Celuloid Filmstrip Corner Snippet -->
            <g opacity="0.9">
              <g transform="translate(572 184) rotate(-18)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.78"/>
              </g>
              <g transform="translate(604 172) rotate(-22)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-terra)" fill-opacity="0.78"/>
              </g>
              <g transform="translate(634 156) rotate(-26)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.78"/>
              </g>
            </g>

            <!-- Linocut 4-Point Sparkle Stars -->
            <g fill="var(--art-ochre)">
              <path d="M276 82 L278.4 88.6 L285 91 L278.4 93.4 L276 100 L273.6 93.4 L267 91 L273.6 88.6 Z"/>
              <path d="M564 114 L566 119.5 L571.5 121.5 L566 123.5 L564 129 L562 123.5 L556.5 121.5 L562 119.5 Z" fill="var(--art-terra)"/>
              <path d="M124 148 L125.6 152.4 L130 154 L125.6 155.6 L124 160 L122.4 155.6 L118 154 L122.4 152.4 Z"/>
            </g>
          </svg>

          <div class="pj-hero-2col kolektif-dir-2col kolektif-hero-plate-inner">
            <div class="pj-hero-2col-left">
              <span class="pj-tag-box pj-tag-terra">${L('JEJARING KOMUNITAS', 'COMMUNITY NETWORK')} • ${collectives.length} ${L('KOLEKTIF', 'COLLECTIVES')}</span>
              <h1 class="hero-title">${L('Kolektif & Penerbit Arsip', 'Archive Collectives & Publishers')}</h1>
              <p class="hero-lead">${L(
                'Jelajahi koleksi buku dan film berdasarkan perpustakaan jalanan, taman baca, atau kolektif yang menerbitkannya — terbuka tanpa perlu login.',
                'Explore books and films curated by each street library, reading room, or collective — open without login.'
              )}</p>
            </div>
            <div class="kolektif-dir-controls">
              <div class="kolektif-dir-search-field">
                <svg class="kolektif-dir-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7"/>
                  <path d="M20 20l-3.5-3.5"/>
                </svg>
                <input id="collectives-search-input" type="search" class="text-input kolektif-dir-search" placeholder="${L('Cari nama kolektif...', 'Search collective name...')}">
              </div>
              <select id="collectives-sort-select" class="select-input kolektif-dir-sort" aria-label="${L('Urutkan kolektif', 'Sort collectives')}">
                <option value="default">${L('Terbanyak Arsip', 'Most Archives')}</option>
                <option value="items">${L('Jumlah Koleksi', 'Collection Count')}</option>
                <option value="alpha">${L('Abjad (A–Z)', 'Alphabetical (A–Z)')}</option>
              </select>
            </div>
          </div>
        </div>
      </div>
    </section>

    <div class="container" style="padding-top:22px;" id="collectives-grid-host"></div>
  `;

  renderCollectivesCards();

  document.getElementById('collectives-search-input')?.addEventListener('input', (e) => {
    colQuery = e.target.value;
    renderCollectivesCards();
  });
  document.getElementById('collectives-sort-select')?.addEventListener('change', (e) => {
    colSort = e.target.value;
    renderCollectivesCards();
  });
}

// ============================================================================
// PAGE 7: ABOUT PUSTAKA JARINGAN & COPYRIGHT CORRECTION (/about)
// ============================================================================
async function renderAbout() {
  const isEn = getLang() === 'en';
  const L = (idText, enText) => (isEn ? enText : idText);

  let stats = { total_books: 0, total_films: 0, active_admins: 0, active_collectives: 0 };
  let freshBranding = cachedBranding;
  try {
    const [sumRes, brRes] = await Promise.all([
      api.getSummary().catch(() => null),
      api.getBranding().catch(() => null),
    ]);
    if (sumRes) stats = sumRes;
    if (brRes) {
      freshBranding = brRes;
      applySiteBranding(brRes);
    }
  } catch {}

  const b = freshBranding || {};
  const siteName = b.site_name || 'Pustaka Jaringan';
  const contactEmail = b.contact_email || 'redaksi@pustakajaringan.id';

  const aboutEyebrow = isEn
    ? 'ABOUT THE PLATFORM • OPEN ACCESS'
    : b.about_eyebrow || 'TENTANG PLATFORM • OPEN ACCESS';
  const aboutTitle = isEn ? `About ${siteName}` : b.about_title || `Tentang ${siteName}`;
  const aboutLead = isEn
    ? 'A collaborative open-access digital archive maintained by street library networks and literacy collectives to preserve independent literature and documentary cinema.'
    : b.about_lead ||
      'Ruang arsip digital bersama yang dikelola oleh jejaring teman-teman perpustakaan jalanan dan pegiat literasi untuk merawat bacaan dan sinema independen secara terbuka.';
  const aboutBodyRaw = isEn
    ? `${siteName} is a collaborative digital archive initiative built and maintained by street library networks, independent reading rooms, and literacy organizers across cities. This platform connects street bookshelves, photocopied zines, field notes, and audio-visual documentation so grassroots knowledge is never lost to time or limited by geographic distance.\n\nOur primary goal is to provide open access for everyone—without mandatory accounts or commercial paywalls—to read books, zines, and archival texts in a responsive 3D Flipbook reader, as well as watch documentary and independent films. At the same time, it serves as a shared collective publishing space where communities can independently curate and preserve their own archives.`
    : b.about_body ||
      `${siteName} adalah inisiatif arsip digital kolaboratif yang lahir dan dikelola bersama oleh jejaring teman-teman perpustakaan jalanan, taman baca swadaya, serta pegiat literasi lintas kota. Platform ini hadir untuk menghubungkan rak-rak buku jalanan, zine fotokopian, catatan lapangan, dan dokumentasi audio-visual agar tidak hilang ditelan waktu maupun terbatasi oleh sekat ruang geografis.\n\nTujuan utama kami adalah menyediakan akses terbuka (open access) bagi siapa saja—tanpa akun wajib dan tanpa pagar komersial—untuk membaca berbagai koleksi buku, zine, dan arsip dalam pembaca 3D Flipbook responsif, serta menonton film dokumenter dan sinema independen. Di saat yang sama, platform ini menjadi wadah pendokumentasian kolektif tempat setiap komunitas dapat menerbitkan dan merawat koleksinya secara mandiri.`;
  const bodyParagraphs = aboutBodyRaw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const copyrightTitle = isEn ? 'Copyright & Corrections' : b.about_copyright_title || 'Hak Cipta & Koreksi';
  const copyrightBox = isEn
    ? 'We acknowledge that errors regarding licensing or copyright status may occur in the content hosted on our site. If you discover any such issue, we are fully open and committed to promptly addressing every report we receive.'
    : b.about_copyright_box ||
      'Kami menyadari bahwa kekeliruan terkait status lisensi maupun hak cipta bisa saja terjadi pada konten yang termuat di situs kami. Jika Anda menemukan hal tersebut, kami sangat terbuka dan berkomitmen penuh untuk segera menangani setiap laporan yang kami terima.';
  const colophonTitle = isEn
    ? `${siteName} — non-commercial collaborative digital archive.`
    : b.about_colophon_title || `${siteName} — ruang arsip digital bersama non-komersial.`;
  const colophonText = isEn
    ? 'Copyright (including moral rights) over the curation, editing, layout, digitization, and design of this site, unless otherwise stated, is waived. All publications displayed here remain the property of their respective authors, publishers, and contributors. If there is any error or objection regarding rights to a work, please contact us at'
    : b.about_colophon_text ||
      'Hak cipta (termasuk hak moral) atas pengelolaan, penyuntingan, tata letak, hasil digitalisasi, dan desain situs ini, kecuali dinyatakan sebaliknya, kami tiadakan. Semua publikasi yang ditampilkan di sini tetap menjadi milik pencipta, penerbit, dan kontributor masing-masing. Jika terdapat kekeliruan atau keberatan mengenai hak atas karya, hubungi kami di';

  const joinTitle = isEn ? 'Join the Network' : b.about_join_title || 'Gabung Jejaring';
  const joinText = isEn
    ? 'Have a street library collection or independent film you would like to digitize? Send a message to our editorial email to start curating the archive together.'
    : b.about_join_text ||
      'Punya koleksi perpustakaan jalanan atau film independen yang ingin didigitalisasi? Kirim pesan ke email kami untuk mulai mengelola arsip bersama.';

  const totalBooks = Number(stats.total_books || 0).toLocaleString('id-ID');
  const totalFilms = Number(stats.total_films || 0).toLocaleString('id-ID');
  const totalCollectives = Number(
    stats.total_collectives ?? stats.active_admins ?? stats.active_collectives ?? 0
  ).toLocaleString('id-ID');

  document.title = `${aboutTitle} | ${siteName}`;

  main.innerHTML = `
    <section class="pj-page-hero about-hero-banner">
      <!-- Linocut & Zine Network Illustration -->
      <svg class="about-hero-art" viewBox="0 0 580 210" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
        <!-- Warm Ochre 8-Point Starburst Rays -->
        <g stroke="var(--art-ochre)" stroke-width="1.3" stroke-linecap="round" opacity="0.65">
          <line x1="258" y1="32" x2="232" y2="16"/>
          <line x1="258" y1="32" x2="226" y2="34"/>
          <line x1="258" y1="32" x2="234" y2="54"/>
          <line x1="258" y1="32" x2="256" y2="62"/>
          <line x1="258" y1="32" x2="282" y2="54"/>
          <line x1="258" y1="32" x2="290" y2="32"/>
          <line x1="258" y1="32" x2="280" y2="12"/>
          <line x1="258" y1="32" x2="258" y2="4"/>
        </g>

        <!-- Network Constellation Lines & Nodes -->
        <g stroke="var(--art-ink)" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.52">
          <path d="M40 165 L125 95 L220 140 L315 55 L420 110 L510 38 L568 84"/>
          <path d="M125 95 L180 25 L315 55 L368 180 L220 140 L145 192"/>
          <path d="M315 55 L445 24 L510 38 L495 150 L420 110 L368 180 L495 150 L566 188"/>
          <path d="M220 140 L290 190 L368 180"/>
        </g>
        <g opacity="0.92">
          <circle cx="40" cy="165" r="3" fill="var(--art-olive)"/>
          <circle cx="125" cy="95" r="3.8" fill="var(--art-terra)"/>
          <circle cx="180" cy="25" r="3.4" fill="var(--art-ochre)"/>
          <circle cx="220" cy="140" r="4.2" fill="var(--art-ink)"/>
          <circle cx="315" cy="55" r="4.5" fill="var(--art-terra)"/>
          <circle cx="368" cy="180" r="4" fill="var(--art-olive)"/>
          <circle cx="420" cy="110" r="4" fill="var(--art-ochre)"/>
          <circle cx="445" cy="24" r="3.2" fill="var(--art-ochre)"/>
          <circle cx="510" cy="38" r="4.5" fill="var(--art-terra)"/>
          <circle cx="495" cy="150" r="4.2" fill="var(--art-olive)"/>
          <circle cx="568" cy="84" r="3.6" fill="var(--art-ochre)"/>
          <circle cx="566" cy="188" r="3.4" fill="var(--art-terra)"/>
        </g>

        <!-- Woodcut Open Books -->
        <g transform="translate(332 58) rotate(-14) scale(1.06)">
          <path d="M-21 -10 L0 -7 L21 -10 L21 12 L0 15 L-21 12 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
          <path d="M-17 -12.5 L0 -8.5 L0 10 L-17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
          <path d="M17 -12.5 L0 -8.5 L0 10 L17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
          <line x1="-12" y1="-4.5" x2="-3.5" y2="-2.5" stroke="var(--art-ink)" stroke-width="1.05"/>
          <line x1="3.5" y1="-2.5" x2="12" y2="-4.5" stroke="var(--art-ink)" stroke-width="1.05"/>
        </g>

        <g transform="translate(466 36) rotate(-12) scale(1.14)">
          <path d="M-22 -11 L0 -7 L22 -11 L22 13 L0 16 L-22 13 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
          <path d="M-18 -13.5 L0 -9 L0 11 L-18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
          <path d="M18 -13.5 L0 -9 L0 11 L18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
          <line x1="-13" y1="-5" x2="-4" y2="-3" stroke="var(--art-ink)" stroke-width="1.1"/>
          <line x1="4" y1="-3" x2="13" y2="-5" stroke="var(--art-ink)" stroke-width="1.1"/>
        </g>

        <!-- Tilted Zine Paper Sheet -->
        <g transform="translate(284 128) rotate(-20)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round">
          <rect x="-12" y="-8.5" width="24" height="17" rx="1.5" fill="var(--art-paper)"/>
          <line x1="-7.5" y1="-2.5" x2="7.5" y2="-2.5"/>
          <line x1="-7.5" y1="2.5" x2="4.5" y2="2.5"/>
        </g>

        <!-- Olive Botanical Leaf Sprigs -->
        <g stroke="var(--art-ink)" stroke-width="1.25" stroke-linecap="round">
          <path d="M210 52 Q230 62 246 78" fill="none"/>
          <path d="M222 58 Q220 46 230 45 Q233 54 222 58 Z" fill="var(--art-olive)"/>
          <path d="M234 68 Q242 78 250 70 Q246 62 234 68 Z" fill="var(--art-olive)"/>

          <path d="M300 184 Q330 162 362 164" fill="none"/>
          <path d="M315 174 Q311 162 321 158 Q325 167 315 174 Z" fill="var(--art-olive)"/>
          <path d="M332 167 Q338 176 347 170 Q342 161 332 167 Z" fill="var(--art-olive)"/>
          <path d="M350 163 Q352 152 361 152 Q363 160 350 163 Z" fill="var(--art-olive)"/>
        </g>

        <!-- Small Tilted Celuloid Filmstrip Piece Below Stamp -->
        <g transform="translate(466 164) rotate(14)" opacity="0.9">
          <rect x="-18" y="-12" width="36" height="24" rx="1.5" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.4"/>
          <rect x="-13.5" y="-9.5" width="5" height="2.2" fill="var(--art-paper)"/><rect x="-2.5" y="-9.5" width="5" height="2.2" fill="var(--art-paper)"/><rect x="8.5" y="-9.5" width="5" height="2.2" fill="var(--art-paper)"/>
          <rect x="-13.5" y="7.3" width="5" height="2.2" fill="var(--art-paper)"/><rect x="-2.5" y="7.3" width="5" height="2.2" fill="var(--art-paper)"/><rect x="8.5" y="7.3" width="5" height="2.2" fill="var(--art-paper)"/>
          <rect x="-13" y="-5" width="26" height="10" rx="0.5" fill="var(--art-paper)" fill-opacity="0.28" stroke="var(--art-ink)" stroke-width="1"/>
        </g>

        <!-- 4-Point Linocut Sparkle Stars -->
        <g fill="var(--art-ochre)">
          <path d="M524 150 L526.4 156.6 L533 159 L526.4 161.4 L524 168 L521.6 161.4 L515 159 L521.6 156.6 Z"/>
          <path d="M402 44 L403.8 48.8 L408.5 50.5 L403.8 52.2 L402 57 L400.2 52.2 L395.5 50.5 L400.2 48.8 Z" fill="var(--art-terra)"/>
          <path d="M214 114 L215.6 118.4 L220 120 L215.6 121.6 L214 126 L212.4 121.6 L208 120 L212.4 118.4 Z"/>
        </g>
      </svg>
      <div class="container pj-page-hero-inner">
        <div class="pj-hero-2col">
          <div class="pj-hero-2col-left">
            ${aboutEyebrow ? `<span class="eyebrow">${esc(aboutEyebrow)}</span>` : ''}
            <h1 class="hero-title">${esc(aboutTitle)}</h1>
            ${aboutLead ? `<p class="hero-lead">${esc(aboutLead)}</p>` : ''}
          </div>
          <div class="about-hero-stamp-wrap">
            <div class="about-hero-stamp">
              <span class="stamp-star" aria-hidden="true">★</span>
              <span>${L('NON-KOMERSIAL • TANPA LOGIN', 'NON-COMMERCIAL • NO LOGIN')}</span>
              <span class="stamp-star" aria-hidden="true">★</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="container about-page-wrap">
      <div class="about-layout-grid">
        <!-- KOLOM KIRI (8/12): Konten Utama -->
        <div class="about-main-col">
          <!-- 1. Kartu Profil -->
          ${
            bodyParagraphs.length > 0
              ? `
            <article class="about-editorial-card about-profile-accent">
              <h2>${esc(aboutTitle)}</h2>
              ${bodyParagraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
            </article>
          `
              : ''
          }

          <!-- 2. Grid 3 Kartu Pilar Utama -->
          <div class="about-pillars-grid">
            <article class="about-pillar-card">
              <span class="about-pillar-index">[01] ${L('AKSES TERBUKA', 'OPEN ACCESS')}</span>
              <h3>${L('Akses Terbuka', 'Open Access')}</h3>
              <p>${L('Gratis, tanpa registrasi, tanpa iklan. Semua koleksi dapat dibaca bebas oleh siapa saja.', 'Free, no sign-up, no ads. Every collection is open to read and download freely.')}</p>
            </article>
            <article class="about-pillar-card">
              <span class="about-pillar-index">[02] ${L('DIKELOLA KOLEKTIF', 'COLLECTIVELY RUN')}</span>
              <h3>${L('Dikelola Kolektif', 'Collectively Run')}</h3>
              <p>${L('Dikelola mandiri oleh jejaring perpustakaan jalanan dan komunitas literasi akar rumput.', 'Independently maintained by street library networks and grassroots literacy collectives.')}</p>
            </article>
            <article class="about-pillar-card">
              <span class="about-pillar-index">[03] ${L('BUKU & FILM', 'BOOKS & FILMS')}</span>
              <h3>${L('Buku & Film', 'Books & Films')}</h3>
              <p>${L('Menampung e-book, zine, arsip sejarah, serta film dokumenter dan sinema independen.', 'Hosting e-books, zines, historical archives, plus documentary and independent films.')}</p>
            </article>
          </div>

          <!-- 3. Kartu Hak Cipta & Koreksi (Tanpa Tombol CTA/Form) -->
          <article class="about-copyright-card" id="hak-cipta">
            <h2>${esc(copyrightTitle)}</h2>
            <p class="about-copyright-statement">${esc(copyrightBox).replace(/\n/g, '<br>')}</p>

            <div class="about-colophon-inline">
              ${colophonTitle ? `<p class="about-colophon-brand">${esc(colophonTitle)}</p>` : ''}
              <p>
                ${esc(colophonText)}
                <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Laporan Hak Cipta / Koreksi — ${siteName}`)}" class="about-email-link">${esc(contactEmail)}</a>.
              </p>
            </div>

            <div class="about-contact-line">
              <span>${L('Hubungi kami via email:', 'Contact us via email:')}</span>
              <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Laporan Hak Cipta / Koreksi — ${siteName}`)}" class="about-email-link"><strong>${esc(contactEmail)}</strong></a>
            </div>

            <div class="about-back-wrap">
              <a href="/" data-link class="about-back-link">← ${L('Kembali ke beranda', 'Back to home')}</a>
            </div>
          </article>
        </div>

        <!-- KOLOM KANAN (4/12): Sticky Sidebar -->
        <aside class="about-sidebar-col">
          <!-- 1. Kartu Identitas Visual (Emblem Cetak Cukil) -->
          <div class="about-side-card about-emblem-card">
            <img class="about-emblem-light" src="/assets/logo-pustaka-jaringan.jpg" alt="Emblem ${esc(siteName)}">
            <img class="about-emblem-dark" src="/assets/logo-pustaka-jaringan-dark.jpg" alt="Emblem ${esc(siteName)}">
          </div>

          <!-- 2. Kartu Statistik Arsip (Live SQLite) -->
          <div class="about-side-card about-stats-card">
            <h3>${L('Statistik Arsip', 'Archive Statistics')}</h3>
            <div class="about-stats-row">
              <div class="about-stat-item">
                <span class="about-stat-ico" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                </span>
                <div class="about-stat-text">
                  <span class="about-stat-num">${totalBooks}</span>
                  <span class="about-stat-lbl">${L('Buku & Zine', 'Books & Zines')}</span>
                </div>
              </div>
              <div class="about-stat-item">
                <span class="about-stat-ico" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16"/><path d="M17 4v16"/><path d="M2 9h5"/><path d="M17 9h5"/><path d="M2 15h5"/><path d="M17 15h5"/></svg>
                </span>
                <div class="about-stat-text">
                  <span class="about-stat-num">${totalFilms}</span>
                  <span class="about-stat-lbl">${L('Film Dokumenter', 'Films')}</span>
                </div>
              </div>
              <div class="about-stat-item">
                <span class="about-stat-ico" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8 7.5 11 15.8"/><path d="M16 7.5 13 15.8"/></svg>
                </span>
                <div class="about-stat-text">
                  <span class="about-stat-num">${totalCollectives}</span>
                  <span class="about-stat-lbl">${L('Kolektif', 'Collectives')}</span>
                </div>
              </div>
            </div>
            <p class="about-stats-note">${L('Terus bertambah dari kontribusi mandiri.', 'Continuously growing from independent contributions.')}</p>
          </div>

          <!-- 3. Kartu Gabung Jejaring (Tanpa Tombol CTA) -->
          <div class="about-side-card about-join-card">
            <h3>${esc(joinTitle)}</h3>
            <p class="about-join-body">${esc(joinText)}</p>
            <p class="about-join-contact">
              <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Gabung Jejaring — ${siteName}`)}" class="about-email-link"><strong>${esc(contactEmail)}</strong></a>
            </p>
          </div>
        </aside>
      </div>
    </section>
  `;
}

// ============================================================================
// ROUTER & GLOBAL INTERACTIONS
// ============================================================================
function buildUrl(base, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}

function setActiveNav(key) {
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('data-nav') === key);
  });
}

function closeMobileDrawers() {
  const navDrawer = document.getElementById('mobile-nav-drawer');
  const searchDrawer = document.getElementById('mobile-search-drawer');
  const navBtn = document.getElementById('mobile-menu-toggle');
  const searchBtn = document.getElementById('mobile-search-toggle');
  if (navDrawer) navDrawer.classList.add('hidden');
  if (searchDrawer) searchDrawer.classList.add('hidden');
  if (navBtn) navBtn.setAttribute('aria-expanded', 'false');
  if (searchBtn) searchBtn.setAttribute('aria-expanded', 'false');
}

let pendingScrollTarget = '';

function scrollToTargetSection(selector) {
  if (!selector) return false;
  const el = document.querySelector(selector);
  if (!el) return false;
  const topbarH = document.getElementById('topbar')?.offsetHeight || 72;
  const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - topbarH - 16);
  window.scrollTo({ top, behavior: 'smooth' });
  return true;
}

function navigate(url, replaceOrOpts = false) {
  closeMobileDrawers();
  const isOpts = replaceOrOpts && typeof replaceOrOpts === 'object';
  const replace = isOpts ? Boolean(replaceOrOpts.replace) : Boolean(replaceOrOpts);
  const scrollTarget = isOpts && replaceOrOpts.scrollTarget ? String(replaceOrOpts.scrollTarget) : '';
  pendingScrollTarget = scrollTarget;

  if (replace) window.history.replaceState({}, '', url);
  else window.history.pushState({}, '', url);

  route().finally(() => {
    if (pendingScrollTarget) {
      const target = pendingScrollTarget;
      pendingScrollTarget = '';
      requestAnimationFrame(() => scrollToTargetSection(target));
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  });
}

let activePopoverCleanup = null;

async function route() {
  if (typeof activePopoverCleanup === 'function') {
    activePopoverCleanup();
    activePopoverCleanup = null;
  }
  cleanupReader();
  cleanupFilmPlayer();
  cleanupMotion();
  applyStaticI18n();
  updateThemeIcons();

  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  try {
    const siteTitle = cachedBranding?.site_name || 'Pustaka Jaringan';
    if (path === '/') {
      setActiveNav('home');
      document.title = `${siteTitle} — Arsip Digital Jejaring Perpustakaan Jalanan`;
      await renderHome();
    } else if (path === '/film') {
      setActiveNav('films');
      document.title = `Katalog Film | ${siteTitle}`;
      await renderFilmCatalog(main, { navigate, showToast });
    } else if (path.match(/^\/film\/[^/]+\/tonton$/)) {
      setActiveNav('films');
      const slug = decodeURIComponent(path.replace(/^\/film\//, '').replace(/\/tonton$/, ''));
      await renderFilmPlayer(main, slug, { navigate, openShareModal });
    } else if (path.startsWith('/film/')) {
      setActiveNav('films');
      await renderFilmDetail(main, decodeURIComponent(path.slice('/film/'.length)), { openShareModal, showToast });
    } else if (path === '/cari') {
      setActiveNav('search');
      document.title = `${t('searchHeading')} | ${siteTitle}`;
      await renderSearch();
    } else if (path === '/koleksi') {
      setActiveNav('collections');
      document.title = `${t('collectionsHeading')} | ${siteTitle}`;
      await renderCollections('');
    } else if (path.startsWith('/koleksi/')) {
      setActiveNav('collections');
      await renderCollections(decodeURIComponent(path.slice('/koleksi/'.length)));
    } else if (path === '/kolektif') {
      setActiveNav('collectives');
      document.title = `${getLang() === 'en' ? 'Collectives' : 'Kolektif'} | ${siteTitle}`;
      await renderCollectives('');
    } else if (path.startsWith('/kolektif/')) {
      setActiveNav('collectives');
      await renderCollectives(decodeURIComponent(path.slice('/kolektif/'.length)));
    } else if (path === '/about') {
      setActiveNav('about');
      await renderAbout();
    } else if (path === '/donate') {
      setActiveNav('');
      await renderDonate();
    } else if (path === '/pustaka') {
      setActiveNav('library');
      document.title = `${t('libraryHeading')} | ${siteTitle}`;
      renderMyLibrary();
    } else if (path.startsWith('/buku/')) {
      setActiveNav('home');
      await renderBookDetail(decodeURIComponent(path.slice('/buku/'.length)));
    } else if (path.startsWith('/baca/')) {
      setActiveNav('');
      await mountReader(main, decodeURIComponent(path.slice('/baca/'.length)), {
        navigate,
        openShareModal,
        showToast,
      });
    } else if (path === '/admin' || path === '/admin/login' || path.startsWith('/admin/')) {
      setActiveNav('admin');
      document.title = `Portal Pengelola CMS | ${siteTitle}`;
      await mountAdmin(main, { navigate, showToast });
    } else {
      setActiveNav('');
      main.innerHTML = `
        <div class="container" style="padding-top:48px;">
          <div class="empty-state">
            <h3>404 — Halaman tidak ditemukan</h3>
            <p>Halaman yang Anda tuju tidak tersedia di arsip ini.</p>
            <a href="/" data-link class="btn btn-primary" style="margin-top:12px;">${esc(t('navHome'))}</a>
          </div>
        </div>
      `;
    }
    animatePageCards(main);
  } catch (err) {
    mountZineErrorAlert(main, {
      error: err,
      wrapContainer: true,
      dismissible: true,
      onRetry: () => renderRoute(),
    });
  }
}

// Intercept SPA links
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-link]');
  if (!link) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const href = link.getAttribute('href');
  if (!href || href.startsWith('http') || href.startsWith('mailto:')) return;
  e.preventDefault();
  const scrollTarget = link.getAttribute('data-scroll-target') || '';
  navigate(href, scrollTarget ? { scrollTarget } : false);
});

// Permanent Top Bar Search Form
document.getElementById('global-search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('global-search-input').value.trim();
  navigate(buildUrl('/cari', { q }));
});

// Mobile Hamburger & Search Drawers (< 1024px)
document.getElementById('mobile-menu-toggle')?.addEventListener('click', () => {
  const navDrawer = document.getElementById('mobile-nav-drawer');
  const searchDrawer = document.getElementById('mobile-search-drawer');
  const navBtn = document.getElementById('mobile-menu-toggle');
  const searchBtn = document.getElementById('mobile-search-toggle');
  if (!navDrawer) return;
  const opening = navDrawer.classList.contains('hidden');
  navDrawer.classList.toggle('hidden', !opening);
  if (opening && searchDrawer) searchDrawer.classList.add('hidden');
  if (navBtn) navBtn.setAttribute('aria-expanded', String(opening));
  if (searchBtn) searchBtn.setAttribute('aria-expanded', 'false');
});

document.getElementById('mobile-search-toggle')?.addEventListener('click', () => {
  const navDrawer = document.getElementById('mobile-nav-drawer');
  const searchDrawer = document.getElementById('mobile-search-drawer');
  const navBtn = document.getElementById('mobile-menu-toggle');
  const searchBtn = document.getElementById('mobile-search-toggle');
  if (!searchDrawer) return;
  const opening = searchDrawer.classList.contains('hidden');
  searchDrawer.classList.toggle('hidden', !opening);
  if (opening && navDrawer) navDrawer.classList.add('hidden');
  if (searchBtn) searchBtn.setAttribute('aria-expanded', String(opening));
  if (navBtn) navBtn.setAttribute('aria-expanded', 'false');
  if (opening) document.getElementById('mobile-search-input')?.focus();
});

document.getElementById('mobile-search-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('mobile-search-input').value.trim();
  const desktopInput = document.getElementById('global-search-input');
  if (desktopInput) desktopInput.value = q;
  navigate(buildUrl('/cari', { q }));
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMobileDrawers();
});

// Theme toggle (Header + Mobile Drawer + Footer 2-way switch)
function handleToggleTheme() {
  const next = toggleTheme();
  showToast(next === 'dark' ? 'Mode Malam aktif' : 'Mode Terang aktif');
}
document.getElementById('theme-toggle').addEventListener('click', handleToggleTheme);
document.getElementById('mobile-theme-toggle')?.addEventListener('click', handleToggleTheme);
document.getElementById('footer-theme-light')?.addEventListener('click', () => {
  setTheme('light');
  showToast('Mode Terang aktif');
});
document.getElementById('footer-theme-dark')?.addEventListener('click', () => {
  setTheme('dark');
  showToast('Mode Gelap aktif');
});

// Language toggle (ID / EN)
function handleToggleLang() {
  const next = setLang(getLang() === 'id' ? 'en' : 'id');
  applyStaticI18n();
  if (cachedBranding) applySiteBranding(cachedBranding);
  route();
  showToast(next === 'en' ? 'Language switched to English' : 'Bahasa diubah ke Indonesia');
}
document.getElementById('lang-toggle').addEventListener('click', handleToggleLang);
document.getElementById('mobile-lang-toggle')?.addEventListener('click', handleToggleLang);

// Populate Footer Live Stats from SQLite
async function hydrateFooterStats() {
  try {
    const summary = await api.getSummary();
    const colEl = document.getElementById('footer-stat-collectives');
    const bookEl = document.getElementById('footer-stat-books');
    const filmEl = document.getElementById('footer-stat-films');
    const colCount = summary.total_collectives ?? summary.active_admins ?? summary.active_collectives ?? 0;
    if (colEl) colEl.textContent = Number(colCount).toLocaleString('id-ID');
    if (bookEl) bookEl.textContent = Number(summary.total_books || 0).toLocaleString('id-ID');
    if (filmEl) filmEl.textContent = Number(summary.total_films || 0).toLocaleString('id-ID');
  } catch {}
}

let cachedBranding = null;

export function getCachedBranding() {
  return cachedBranding;
}

export function applySiteBranding(branding) {
  if (!branding) return;
  cachedBranding = branding;
  const isEn = getLang() === 'en';

  // 1. Accent color (optional custom override)
  if (branding.accent_color && /^#[0-9a-fA-F]{6}$/.test(branding.accent_color)) {
    document.documentElement.style.setProperty('--accent', branding.accent_color);
    document.documentElement.style.setProperty('--accent-hover', branding.accent_color);
  } else {
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-hover');
  }

  // 2. Top announcement bar (optional, bilingual ID/EN)
  const topbar = document.getElementById('topbar');
  let annBar = document.getElementById('site-announcement-bar');
  const annText = (isEn ? branding.header_announcement_en || branding.header_announcement : branding.header_announcement) || '';
  if (annText.trim()) {
    if (!annBar && topbar) {
      annBar = document.createElement('div');
      annBar.id = 'site-announcement-bar';
      annBar.className = 'site-announcement-bar';
      topbar.parentNode.insertBefore(annBar, topbar);
    }
    if (annBar) annBar.textContent = annText.trim();
  } else if (annBar) {
    annBar.remove();
  }

  // 3. Header brand name, tagline (ID/EN), logo, search & nav items
  const brandLink = document.querySelector('.brand');
  const brandStrong = document.querySelector('.brand-text strong');
  const brandSmall = document.querySelector('.brand-text small');
  if (brandStrong && branding.site_name) brandStrong.textContent = branding.site_name;
  if (brandSmall && branding.site_tagline !== undefined) {
    const idTag = branding.site_tagline;
    const enTag = branding.site_tagline_en && branding.site_tagline_en.trim() ? branding.site_tagline_en.trim() : t('brandTagline');
    brandSmall.textContent = isEn ? enTag : idTag;
  }

  if (brandLink) {
    const existingImg = brandLink.querySelector('.brand-logo-img');
    const mark = brandLink.querySelector('.brand-mark');
    const isDefaultLogo = !branding.site_logo || branding.site_logo === '/assets/logo-pustaka-jaringan.jpg';
    if (!isDefaultLogo) {
      if (mark) mark.classList.add('hidden');
      if (existingImg) {
        existingImg.src = branding.site_logo;
      } else {
        const img = document.createElement('img');
        img.className = 'brand-logo-img';
        img.src = branding.site_logo;
        img.alt = branding.site_name || 'Logo';
        brandLink.prepend(img);
      }
    } else {
      if (existingImg) existingImg.remove();
      if (mark) mark.classList.remove('hidden');
    }
  }

  const searchForm = document.getElementById('global-search-form');
  if (searchForm && branding.header_show_search !== undefined) {
    searchForm.classList.toggle('hidden', !branding.header_show_search);
  }

  const portalPill = document.querySelector('.topbar-portal-pill');
  const mobilePortal = document.querySelector('.mobile-nav-portal');
  if (branding.header_show_portal !== undefined) {
    if (portalPill) portalPill.classList.toggle('hidden', !branding.header_show_portal);
    if (mobilePortal) mobilePortal.classList.toggle('hidden', !branding.header_show_portal);
  }

  if (Array.isArray(branding.header_nav)) {
    const allowed = new Set(branding.header_nav);
    document.querySelectorAll('.topbar-nav a[data-nav], .mobile-nav-links a[data-nav]').forEach((a) => {
      const key = a.getAttribute('data-nav');
      if (key === 'admin') return;
      a.classList.toggle('hidden', !allowed.has(key));
    });
  }

  // 4. Footer brand, subbrand, description, stamp, ribbon, stats, copyright & custom links
  const footerBrand = document.querySelector('.footer-brand');
  const footerSubbrand = document.querySelector('.footer-subbrand');
  const footerDesc = document.querySelector('.footer-desc');
  const footerStampText = document.querySelector('.footer-stamp-centered [data-i18n="footerStamp"]');
  const footerRibbon = document.querySelector('.pj-footer-ribbon');
  const footerStatGrid = document.querySelector('.footer-stat-grid');
  const footerLinksEl = document.getElementById('footer-custom-links');

  if (footerBrand) footerBrand.textContent = branding.footer_brand || branding.site_name || 'PUSTAKA JARINGAN';
  if (footerSubbrand) {
    const subText = isEn ? branding.footer_subbrand_en || branding.footer_subbrand : branding.footer_subbrand;
    if (subText && subText.trim()) footerSubbrand.textContent = subText.trim();
  }
  if (footerDesc) {
    const descText = isEn ? branding.footer_desc_en || branding.footer_desc : branding.footer_desc;
    if (descText && descText.trim()) footerDesc.textContent = descText.trim();
  }
  if (footerStampText) {
    const stampText = isEn ? branding.footer_stamp_en || branding.footer_stamp : branding.footer_stamp;
    if (stampText && stampText.trim()) footerStampText.textContent = stampText.trim();
  }
  if (footerRibbon && branding.footer_show_ribbon !== undefined) {
    footerRibbon.classList.toggle('hidden', !branding.footer_show_ribbon);
  }
  if (footerStatGrid && branding.footer_show_stats !== undefined) {
    footerStatGrid.classList.toggle('hidden', !branding.footer_show_stats);
  }

  const copyEl = document.getElementById('footer-copyright-line');
  if (copyEl) {
    const copyText = isEn ? branding.footer_copyright_en || branding.footer_copyright : branding.footer_copyright;
    if (copyText && copyText.trim()) copyEl.textContent = copyText.trim();
  }

  if (footerLinksEl && Array.isArray(branding.footer_links)) {
    const builtInPaths = new Set(['/', '/film', '/koleksi', '/kolektif', '/about', '/pustaka', '/admin/login']);
    const extraLinks = branding.footer_links.filter(
      (item) => item.url && !builtInPaths.has(String(item.url).trim())
    );
    footerLinksEl.innerHTML = extraLinks
      .map((item) => {
        const isExt = /^https?:\/\//i.test(item.url) || /^mailto:/i.test(item.url);
        return isExt
          ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.label)}</a>`
          : `<a href="${esc(item.url)}" data-link>${esc(item.label)}</a>`;
      })
      .join('');
  }
}

// ============================================================================
// SKETSA MEWARNAI CARD, PREVIEW & PRINT HELPERS + /donate PAGE
// ============================================================================
function renderCollectivePhotoboothGallery(gallery, collectiveName, L) {
  const tilts = [-1.4, 1.1, -0.8, 1.5, -1.2, 0.9, -1.5, 1.2, -0.7, 1.3];
  return `
    <div class="col-gallery-section">
      <div class="col-gallery-header">
        <div>
          <span class="pj-tag-box">${L('DOKUMENTASI KEGIATAN • PHOTOBOOTH ZINE', 'ACTIVITY LOG • PHOTOBOOTH ZINE')}</span>
          <h2 class="section-heading" style="margin:10px 0 4px;">${L('Galeri Lapak & Kegiatan', 'Collective Activity Gallery')} (${gallery.length}/10)</h2>
          <p style="margin:0;color:var(--text-muted);font-size:0.86rem;">
            ${L(`Potret arsip lapak baca dan kegiatan dari ${collectiveName}. Klik foto untuk memperbesar.`, `Field snapshots and reading street activities from ${collectiveName}. Click any photo to enlarge.`)}
          </p>
        </div>
      </div>

      <div class="col-photobooth-grid">
        ${gallery
          .map((photo, idx) => {
            const deg = tilts[idx % tilts.length];
            const num = String(idx + 1).padStart(2, '0');
            return `
              <button
                type="button"
                class="col-photo-frame"
                style="--pb-rot:${deg}deg;"
                data-gallery-idx="${idx}"
                aria-label="${esc(photo.caption || `${collectiveName} #${num}`)}"
              >
                <span class="col-photo-sprockets" aria-hidden="true">
                  <span></span><span></span><span></span><span></span><span></span><span></span>
                </span>
                <div class="col-photo-img-wrap">
                  <img src="${esc(photo.image_path)}" alt="${esc(photo.caption || `${collectiveName} #${num}`)}" loading="lazy">
                </div>
                <div class="col-photo-footer">
                  <div class="col-photo-meta-row">
                    <span class="col-photo-num">#${num}</span>
                    ${photo.event_date ? `<span class="col-photo-date">${esc(photo.event_date)}</span>` : ''}
                  </div>
                  <p class="col-photo-caption">${esc(photo.caption || L('Dokumentasi kegiatan kolektif', 'Collective activity documentation'))}</p>
                </div>
              </button>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function attachGalleryLightbox(root, gallery, L) {
  if (!root || !Array.isArray(gallery) || gallery.length === 0) return;

  function openLightbox(startIdx) {
    let idx = Math.max(0, Math.min(gallery.length - 1, startIdx));
    const existing = document.getElementById('col-gallery-lightbox');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'col-gallery-lightbox';
    modal.className = 'modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const renderModalBody = () => {
      const p = gallery[idx];
      const num = String(idx + 1).padStart(2, '0');
      modal.innerHTML = `
        <div class="modal-card col-gallery-lb-card">
          <div class="modal-header">
            <span class="mono" style="font-size:0.8rem;font-weight:700;">#${num} / ${String(gallery.length).padStart(2, '0')} ${p.event_date ? `• ${esc(p.event_date)}` : ''}</span>
            <button type="button" class="icon-btn" id="col-lb-close" aria-label="${L('Tutup', 'Close')}">&times;</button>
          </div>
          <div class="modal-body" style="padding:16px;">
            <div class="col-gallery-lb-stage">
              <img src="${esc(p.image_path)}" alt="${esc(p.caption || `Foto #${num}`)}">
            </div>
            <p class="col-gallery-lb-caption">${esc(p.caption || L('Dokumentasi kegiatan kolektif', 'Collective activity documentation'))}</p>
            <div class="col-gallery-lb-nav">
              <button type="button" class="btn btn-sm" id="col-lb-prev" ${gallery.length <= 1 ? 'disabled' : ''}>← ${L('Sebelumnya', 'Prev')}</button>
              <button type="button" class="btn btn-sm" id="col-lb-next" ${gallery.length <= 1 ? 'disabled' : ''}>${L('Berikutnya', 'Next')} →</button>
            </div>
          </div>
        </div>
      `;

      modal.querySelector('#col-lb-close')?.addEventListener('click', closeLightbox);
      modal.querySelector('#col-lb-prev')?.addEventListener('click', () => {
        idx = (idx - 1 + gallery.length) % gallery.length;
        renderModalBody();
      });
      modal.querySelector('#col-lb-next')?.addEventListener('click', () => {
        idx = (idx + 1) % gallery.length;
        renderModalBody();
      });
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft' && gallery.length > 1) {
        idx = (idx - 1 + gallery.length) % gallery.length;
        renderModalBody();
      } else if (e.key === 'ArrowRight' && gallery.length > 1) {
        idx = (idx + 1) % gallery.length;
        renderModalBody();
      }
    };

    const closeLightbox = () => {
      window.removeEventListener('keydown', onKeyDown);
      modal.remove();
    };

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeLightbox();
    });
    window.addEventListener('keydown', onKeyDown);
    document.body.appendChild(modal);
    renderModalBody();

    const card = modal.querySelector('.col-gallery-lb-card');
    if (card && window.gsap && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      window.gsap.fromTo(
        card,
        { scale: 0.94, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    }
  }

  root.querySelectorAll('.col-photo-frame[data-gallery-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openLightbox(Number(btn.getAttribute('data-gallery-idx')) || 0);
    });
  });
}

function renderSketchCard(sketch) {
  const isEn = getLang() === 'en';
  const featured = Boolean(sketch.is_collective_featured);
  const category = catLabel(sketch);
  return `
    <article class="sketch-card${featured ? ' is-starred-card' : ''}">
      <button type="button" class="sketch-thumb-btn" data-sketch-preview="${esc(sketch.slug)}" aria-label="${esc(sketch.title)}">
        <img src="${esc(sketch.image_path)}" alt="${esc(sketch.title)}" loading="lazy">
        ${featured ? `<span class="star-featured-badge" title="${isEn ? 'Featured Pick' : 'Pilihan Unggulan'}">★</span>` : ''}
        <span class="sketch-format-badge">JPG</span>
      </button>
      <div class="sketch-card-body">
        ${category ? `<span class="book-cat">${esc(category)}</span>` : ''}
        <h3 class="sketch-card-title">${esc(sketch.title)}</h3>
        <p class="sketch-card-meta">${esc(sketch.artist || sketch.uploaded_by || 'Pustaka Jaringan')} • ⬇ ${Number(sketch.downloads || 0)}</p>
        ${sketch.description ? `<p class="sketch-card-desc">${esc(sketch.description)}</p>` : ''}
        <div class="sketch-card-actions">
          <button type="button" class="btn btn-sm" data-sketch-preview="${esc(sketch.slug)}">${isEn ? 'Preview' : 'Pratinjau'}</button>
          <a href="/api/sketches/${encodeURIComponent(sketch.slug)}/download" class="btn btn-primary btn-sm">⬇ ${isEn ? 'Download JPG' : 'Unduh JPG'}</a>
        </div>
      </div>
    </article>
  `;
}

function attachSketchGridListeners(root) {
  root.querySelectorAll('[data-sketch-preview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slug = btn.getAttribute('data-sketch-preview');
      const card = btn.closest('.sketch-card');
      const img = card?.querySelector('img');
      const title = card?.querySelector('.sketch-card-title')?.textContent || 'Sketsa Mewarnai';
      const meta = card?.querySelector('.sketch-card-meta')?.textContent || '';
      if (!img) return;
      api.viewSketch(slug).catch(() => {});

      const existing = document.getElementById('sketch-lightbox-modal');
      if (existing) existing.remove();
      const isEn = getLang() === 'en';
      const modal = document.createElement('div');
      modal.id = 'sketch-lightbox-modal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-card sketch-lightbox-card">
          <div class="modal-header">
            <h2 style="margin:0;font-family:var(--font-serif);">${esc(title)}</h2>
            <button type="button" class="icon-btn" id="sketch-lb-close" aria-label="Tutup">&times;</button>
          </div>
          <div class="modal-body" style="padding:18px;">
            <div class="sketch-lightbox-plate">
              <img src="${esc(img.src)}" alt="${esc(title)}">
            </div>
            <p style="margin:12px 0 14px;color:var(--text-muted);font-family:var(--font-mono);font-size:0.78rem;">${esc(meta)}</p>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <a href="/api/sketches/${encodeURIComponent(slug)}/download" class="btn btn-primary btn-sm">⬇ ${isEn ? 'Download High-Res JPG' : 'Unduh JPG Siap Cetak'}</a>
              <button type="button" class="btn btn-sm" id="sketch-lb-print">🖨 ${isEn ? 'Print Coloring Sheet' : 'Cetak Lembar Mewarnai'}</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('sketch-lb-close')?.addEventListener('click', () => modal.remove());
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
      });
      document.getElementById('sketch-lb-print')?.addEventListener('click', () => {
        const w = window.open('', '_blank', 'width=900,height=700');
        if (!w) return;
        w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;}img{max-width:95vw;max-height:95vh;object-fit:contain;}</style></head><body><img src="${esc(img.src)}" onload="window.print()"></body></html>`);
        w.document.close();
      });
    });
  });
}

async function renderDonate() {
  const isEn = getLang() === 'en';
  const DL = (idText, enText) => (isEn ? enText : idText);
  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">${DL('Memuat halaman donasi...', 'Loading donation page...')}</div>`;

  let data;
  try {
    data = await api.getDonations();
  } catch (err) {
    mountZineErrorAlert(main, {
      error: err,
      wrapContainer: true,
      dismissible: true,
      onRetry: () => renderDonate(),
    });
    return;
  }

  document.title = `${DL('Donasi', 'Donate')} — ${cachedBranding?.site_name || 'Pustaka Jaringan'}`;
  const donations = Array.isArray(data?.donations) ? data.donations : [];
  const totalAmount = Number(data?.total_amount || 0);
  const formatRp = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;
  const isDefaultDonateTitle = !data.title || data.title === 'Dukung Pustaka Jaringan';
  const isDefaultDonateDesc =
    !data.description ||
    data.description.startsWith('Donasi kolektif digunakan secara transparan untuk biaya server');
  const isDefaultQrisNote =
    !data.qris_note ||
    data.qris_note.startsWith('Pindai kode QRIS di atas melalui aplikasi');

  const heroTitle = isEn
    ? data.title_en || (isDefaultDonateTitle ? 'Support Pustaka Jaringan' : data.title)
    : data.title || 'Dukung Pustaka Jaringan';
  const heroDesc = isEn
    ? data.description_en ||
      (isDefaultDonateDesc
        ? 'Collective donations transparently fund server infrastructure, street library digitization, and open-access reading materials.'
        : data.description)
    : data.description ||
      'Donasi kolektif digunakan secara transparan untuk biaya server, digitalisasi arsip perpustakaan jalanan, dan pengadaan bahan bacaan terbuka.';
  const qrisNote = isEn
    ? data.qris_note_en ||
      (isDefaultQrisNote
        ? 'Scan the QRIS code above using any Indonesian mobile banking or e-wallet app, or download the QRIS image.'
        : data.qris_note)
    : data.qris_note ||
      'Pindai kode QRIS di atas melalui aplikasi e-wallet atau mobile banking pilihan Anda.';

  main.innerHTML = `
    <div class="container" style="padding-top:26px;">
      <section class="donate-hero-frame">
        <div class="donate-hero-inner">
          <div class="donate-hero-eyebrow-row">
            <span class="pj-tag-box">${DL('DUKUNGAN KOLEKTIF • TRANSPARANSI', 'COLLECTIVE SUPPORT • TRANSPARENCY')}</span>
            <span class="donate-eyebrow-spark" aria-hidden="true">✦</span>
          </div>
          <h1 class="koleksi-hero-title">${esc(heroTitle)}</h1>
          <p class="koleksi-hero-sub">${esc(heroDesc)}</p>
        </div>

        <!-- Woodcut Zine Illustration: Network Nodes, Open Books & Hands Planting a Sprout -->
        <svg class="donate-hero-art" viewBox="0 0 420 190" fill="none" aria-hidden="true">
          <g class="donate-art-net" stroke="currentColor" stroke-width="1.4" opacity="0.55">
            <path d="M40 42 L115 24 L185 72 L265 36 L345 64 L398 32"/>
            <path d="M115 24 L152 130 L248 158 L185 72"/>
            <path d="M265 36 L295 118 L385 138 L345 64"/>
            <path d="M35 128 L98 92 L152 130"/>
          </g>
          <g class="donate-art-nodes">
            <circle cx="40" cy="42" r="4" fill="#4A5D3B"/>
            <circle cx="115" cy="24" r="5" fill="#DDA142"/>
            <circle cx="185" cy="72" r="4.5" fill="#4A5D3B"/>
            <circle cx="265" cy="36" r="5" fill="#C94F36"/>
            <circle cx="345" cy="64" r="4.5" fill="#4A5D3B"/>
            <circle cx="398" cy="32" r="4" fill="#DDA142"/>
            <circle cx="152" cy="130" r="4" fill="#4A5D3B"/>
            <circle cx="385" cy="138" r="4.5" fill="#DDA142"/>
          </g>
          <!-- Open Book Top-Left -->
          <g transform="translate(88 22) rotate(-14)">
            <path d="M0 10 C12 4, 24 4, 34 12 L34 52 C24 46, 12 46, 0 52 Z" fill="#FAF7F2" stroke="currentColor" stroke-width="2"/>
            <path d="M68 10 C56 4, 44 4, 34 12 L34 52 C44 46, 56 46, 68 52 Z" fill="#F4EFE6" stroke="currentColor" stroke-width="2"/>
            <path d="M8 20 H26 M8 28 H26 M8 36 H22 M42 20 H60 M42 28 H60 M42 36 H56" stroke="currentColor" stroke-width="1.3" opacity="0.65"/>
          </g>
          <!-- Open Book Bottom-Right -->
          <g transform="translate(306 96) rotate(-10)">
            <path d="M0 8 C11 3, 21 3, 30 10 L30 44 C21 39, 11 39, 0 44 Z" fill="#FAF7F2" stroke="currentColor" stroke-width="2"/>
            <path d="M60 8 C49 3, 39 3, 30 10 L30 44 C39 39, 49 39, 60 44 Z" fill="#F4EFE6" stroke="currentColor" stroke-width="2"/>
            <path d="M7 17 H23 M7 25 H23 M37 17 H53 M37 25 H53" stroke="currentColor" stroke-width="1.3" opacity="0.65"/>
          </g>
          <!-- Sprouting Seedling Held by Hands -->
          <g>
            <!-- Lower Receiving Hand & Soil Mound -->
            <path d="M214 148 Q242 134 270 148 Q254 160 226 160 Z" fill="#4A5D3B" stroke="currentColor" stroke-width="1.6"/>
            <path d="M168 158 C192 158, 206 168, 224 168 L266 168 C280 168, 286 156, 272 152 L248 156 L220 156 C204 150, 190 144, 168 144 Z" fill="#FAF7F2" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
            <!-- Seedling Stem & Olive Leaves -->
            <path d="M242 144 Q241 118 242 96" stroke="#4A5D3B" stroke-width="2.6" stroke-linecap="round"/>
            <path d="M242 114 C224 112, 212 100, 216 86 C230 88, 240 98, 242 114 Z" fill="#7F9669" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M242 104 C260 100, 270 86, 265 74 C252 78, 244 88, 242 104 Z" fill="#4A5D3B" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
            <!-- Upper Nurturing Hand -->
            <path d="M312 18 C286 30, 268 42, 250 56 C244 61, 249 69, 257 65 L276 54 L264 72 C260 77, 268 82, 274 75 L292 56 L326 36 Z" fill="#FAF7F2" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
          </g>
          <!-- Woodcut Starbursts -->
          <g stroke="#DDA142" stroke-width="1.8" stroke-linecap="round">
            <path d="M62 154 V168 M55 161 H69 M57 156 L67 166 M67 156 L57 166"/>
            <path d="M366 36 V48 M360 42 H372"/>
          </g>
          <circle cx="294" cy="22" r="3" fill="#C94F36"/>
        </svg>
      </section>

      <div class="donate-layout">
        <!-- Left Column: QRIS Scan Plate -->
        <aside class="panel-card donate-qris-card">
          <h2 class="donate-card-title donate-qris-heading">
            <span class="donate-heart-ico" aria-hidden="true">♥</span>
            <span>${DL('Donasi Cepat via QRIS', 'Quick Donate via QRIS')}</span>
            <span class="donate-spark-ico" aria-hidden="true">✦</span>
          </h2>
          ${(() => {
            if (!data.qris_image) {
              return `<div class="empty-state" style="padding:28px 16px;">
                   <p style="margin:0;">${DL('Gambar QRIS belum diunggah oleh Master Admin.', 'QRIS image has not been uploaded by Master Admin yet.')}</p>
                 </div>`;
            }
            const extMatch = String(data.qris_image).match(/\.(png|jpe?g|webp)(?:[?#].*)?$/i);
            const qrisExt = extMatch ? `.${extMatch[1].toLowerCase()}` : '.png';
            return `
              <div class="donate-qris-plate">
                <img src="${esc(data.qris_image)}" alt="Kode QRIS Donasi Pustaka Jaringan">
              </div>
              <a href="${esc(data.qris_image)}" download="QRIS-Pustaka-Jaringan${qrisExt}" class="btn btn-primary btn-sm donate-qris-download-btn">
                ⬇ ${DL('UNDUH GAMBAR QRIS', 'DOWNLOAD QRIS IMAGE')}
              </a>
            `;
          })()}
          <p class="donate-qris-note">${esc(qrisNote)}</p>
          <p class="donate-qris-subnote">${DL('Semua sumbangan langsung masuk kas kolektif untuk keberlanjutan arsip publik.', 'All contributions go directly into our collective fund to keep the public archive free and open.')}</p>
        </aside>

        <!-- Right Column: Totals & Transparent Donation Ledger -->
        <div class="panel-card donate-ledger-card">
          <div class="donate-kpi-row">
            <div class="donate-kpi-box">
              <div class="donate-kpi-text">
                <span class="donate-kpi-lbl">${DL('TOTAL DONASI TERKUMPUL', 'TOTAL DONATIONS RECEIVED')}</span>
                <strong class="donate-kpi-val">${formatRp(totalAmount)}</strong>
              </div>
              <span class="donate-kpi-icon" aria-hidden="true">
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                  <rect x="4" y="8" width="26" height="17" rx="2" fill="#4A5D3B" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8"/>
                  <circle cx="17" cy="16.5" r="4.2" fill="#DDA142" fill-opacity="0.4" stroke="currentColor" stroke-width="1.5"/>
                  <path d="M27.5 23 C25.5 21.2 24 22.8 25.2 25 L28 28.2 L30.8 25 C32 22.8 30.5 21.2 28.5 23 Z" fill="#C94F36" stroke="currentColor" stroke-width="1.3"/>
                </svg>
              </span>
            </div>
            <div class="donate-kpi-box">
              <div class="donate-kpi-text">
                <span class="donate-kpi-lbl">${DL('JUMLAH TRANSAKSI TERCATAT', 'RECORDED CONTRIBUTIONS')}</span>
                <strong class="donate-kpi-val donate-kpi-count">${donations.length}</strong>
              </div>
              <span class="donate-kpi-icon" aria-hidden="true">
                <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
                  <rect x="6" y="5" width="18" height="24" rx="2" fill="#FAF7F2" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
                  <path d="M10 11 H20 M10 16 H18 M10 21 H16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                  <circle cx="25" cy="21" r="3.2" fill="#DDA142" stroke="currentColor" stroke-width="1.5"/>
                  <path d="M20.5 29 C20.5 26 29.5 26 29.5 29" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
              </span>
            </div>
          </div>

          <div class="donate-ledger-head">
            <h2 class="donate-card-title" style="margin:0;">${DL('Rincian Donasi Masuk', 'Incoming Donation Ledger')}</h2>
            <span class="donate-update-badge">${DL('UPDATE BERKALA', 'UPDATED REGULARLY')}</span>
          </div>
          ${
            donations.length === 0
              ? `<p style="color:var(--text-muted);margin:10px 0;">${DL('Belum ada catatan donasi masuk yang ditampilkan.', 'No recorded donations displayed yet.')}</p>`
              : `<div class="table-wrap donate-table-wrap">
                   <table class="data-table donate-table">
                     <thead>
                       <tr>
                         <th>${DL('TANGGAL', 'DATE')}</th>
                         <th>${DL('DONATUR', 'DONOR')}</th>
                         <th>${DL('NOMINAL', 'AMOUNT')}</th>
                         <th>${DL('KETERANGAN', 'NOTE')}</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${donations
                         .map(
                           (d) => `
                         <tr>
                           <td data-label="${DL('Tanggal', 'Date')}" style="font-family:var(--font-mono);">${esc(d.donation_date)}</td>
                           <td data-label="${DL('Donatur', 'Donor')}"><strong>${esc(d.donor_name)}</strong></td>
                           <td data-label="${DL('Nominal', 'Amount')}" style="font-family:var(--font-mono);font-weight:700;color:var(--accent);">${formatRp(d.amount)}</td>
                           <td data-label="${DL('Keterangan', 'Note')}">${esc(d.note || '—')}</td>
                         </tr>
                       `
                         )
                         .join('')}
                     </tbody>
                   </table>
                   <div class="donate-table-footnote">
                     ${DL('Menampilkan seluruh donasi masuk. Pembaruan oleh Admin Master.', 'Showing all incoming donations. Maintained transparently by Master Admin.')}
                   </div>
                 </div>`
          }
          <p class="donate-closing-note">
            ${DL('Satu rupiah pun sangat berarti untuk menjaga rak-rak buku jalanan tetap terbuka dan gratis.', 'Every single contribution helps keep our street library shelves open, independent, and free.')}
          </p>
        </div>
      </div>
    </div>
  `;

  animatePageCards(main, '.donate-hero-frame, .donate-qris-card, .donate-ledger-card, .donate-kpi-box');
}

initScrollProgressBar();
initFooterMascot();
updateThemeIcons();
api.getBranding().then(applySiteBranding).catch(() => {});
hydrateFooterStats();
initBackgroundMusic();
initPustakawanChat();

window.addEventListener('popstate', route);
route();
