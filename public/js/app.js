import { api } from './api.js';
import { applyStaticI18n, getLang, setLang, t } from './i18n.js';
import {
  getAllReadingProgress,
  getReadingProgress,
  getSavedBooks,
  isBookSaved,
  removeReadingProgress,
  toggleSavedBook,
  toggleTheme,
  updateThemeIcons,
} from './storage.js';
import { cleanupReader, mountReader } from './reader.js';
import { mountFlipbook } from './flipbook.js';
import { cleanupFilmPlayer, renderFilmCard, renderFilmCatalog, renderFilmDetail, renderFilmPlayer } from './film.js';
import { mountAdmin } from './admin.js';
import { animateHomeHero, animatePageCards, cleanupMotion, initScrollProgressBar } from './motion.js';

const main = document.getElementById('main-content');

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
  return `
    <article class="book-card${book.is_starred ? ' is-starred-card' : ''}">
      <a href="/buku/${esc(book.slug)}" data-link class="book-cover-wrap" aria-label="${esc(book.title)}">
        <img src="${esc(book.cover_path)}" alt="Sampul ${esc(book.title)}" loading="lazy">
        ${book.is_starred ? `<span class="star-featured-badge" title="${getLang() === 'en' ? 'Featured Pick' : 'Pilihan Unggulan'}">★</span>` : ''}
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

  const [summary, catRes, booksRes] = await Promise.all([
    api.getSummary(),
    api.getCategories('book'),
    api.getBooks({ sort, category, page, limit: 12 }),
  ]);

  const progressList = getAllReadingProgress();
  const latestRead = progressList[0];
  const isEn = getLang() === 'en';
  const L = (idText, enText) => (isEn ? enText : idText);
  const b = cachedBranding || {};
  const siteName = b.site_name || 'Pustaka Jaringan';
  const heroEyebrow = !isEn && b.hero_eyebrow ? b.hero_eyebrow : L('KOLEKTIF PERPUSTAKAAN JALANAN', 'STREET LIBRARY COLLECTIVE');
  const heroSub = L('ARSIP DIGITAL & KOLEKTIF LITERASI', 'DIGITAL ARCHIVE & LITERACY COLLECTIVE');
  const heroLead =
    !isEn && b.hero_lead
      ? b.hero_lead
      : L(
          'Buku, Zine, & Film Dokumenter Independen — Terbuka & Gratis untuk Semua.',
          'Books, Zines, & Independent Documentary Films — Open & Free for Everyone.'
        );
  const heroBannerSrc = b.hero_banner || '/assets/logo-pustaka-jaringan.jpg';

  main.innerHTML = `
    <section class="pj-hero">
      <div class="container">
        <div class="pj-hero-grid">
          <div class="pj-hero-copy">
            <span class="pj-hero-eyebrow">${esc(heroEyebrow)}</span>
            <h1 class="pj-hero-display">${esc(siteName)}</h1>
            <p class="pj-hero-sub">${esc(heroSub)}</p>
            <p class="pj-hero-lead">${esc(heroLead)}</p>

            <div class="pj-hero-ctas">
              <button type="button" class="btn btn-primary pj-magnetic" id="hero-cta-books">
                ${L('Jelajahi Buku', 'Explore Books')}
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
              </button>
              <a href="/film" data-link class="btn btn-olive pj-magnetic">
                ${L('Tonton Film', 'Watch Films')}
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><polygon points="10 9 16 12 10 15 10 9" fill="currentColor"/></svg>
              </a>
            </div>

            <p class="pj-hero-footnote">${L('NO. KATALOG TERBUKA • DIKELOLA KOLEKTIF JEJARING PERPUSTAKAAN JALANAN', 'OPEN ARCHIVE LEDGER • MAINTAINED BY STREET LIBRARY NETWORKS')}</p>
          </div>

          <div class="pj-hero-visual">
            <figure class="pj-hero-art-seamless">
              <img class="pj-hero-img-light" src="${esc(heroBannerSrc)}" alt="Ilustrasi Cetak Cukil ${esc(siteName)}">
              <img class="pj-hero-img-dark" src="/assets/logo-pustaka-jaringan-dark.jpg" alt="Ilustrasi Cetak Cukil ${esc(siteName)}">
            </figure>
          </div>
        </div>

        ${
          latestRead
            ? `
          <div class="continue-banner" style="margin-top:26px;">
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

    <section class="pj-ledger-bar" aria-label="Indeks Statistik Arsip">
      <div class="container">
        <div class="pj-ledger-grid">
          <div class="pj-ledger-cell">
            <span class="pj-ledger-index">01 / ${L('INDEKS BUKU', 'BOOK INDEX')}</span>
            <span class="pj-ledger-val" data-count="${Number(summary.total_books || 0)}">${Number(summary.total_books || 0).toLocaleString('id-ID')}</span>
            <span class="pj-ledger-label">${esc(t('statBooks'))}</span>
          </div>
          <div class="pj-ledger-cell">
            <span class="pj-ledger-index">02 / ${L('INDEKS SINEMA', 'FILM INDEX')}</span>
            <span class="pj-ledger-val" data-count="${Number(summary.total_films || 0)}">${Number(summary.total_films || 0).toLocaleString('id-ID')}</span>
            <span class="pj-ledger-label">${L('Film Terarsip', 'Archived Films')}</span>
          </div>
          <div class="pj-ledger-cell">
            <span class="pj-ledger-index">03 / ${L('CATATAN BACA', 'READER LOG')}</span>
            <span class="pj-ledger-val" data-count="${Number(summary.total_readers || 0)}">${Number(summary.total_readers || 0).toLocaleString('id-ID')}</span>
            <span class="pj-ledger-label">${esc(t('statReaders'))}</span>
          </div>
          <div class="pj-ledger-cell">
            <span class="pj-ledger-index">04 / ${L('TOTAL AKSES', 'TOTAL ACCESS')}</span>
            <span class="pj-ledger-val" data-count="${Number(summary.total_views || 0)}">${Number(summary.total_views || 0).toLocaleString('id-ID')}</span>
            <span class="pj-ledger-label">${esc(t('statViews'))}</span>
          </div>
        </div>
      </div>
    </section>

    <section class="container" id="catalog-section">
      <div class="catalog-toolbar">
        <div class="pill-strip" role="group" aria-label="Filter kategori">
          <button type="button" class="pill ${!category ? 'active' : ''}" data-cat="">${esc(t('allCategories'))}</button>
          ${catRes.categories
            .map(
              (c) => `
            <button type="button" class="pill ${category === c.slug ? 'active' : ''}" data-cat="${esc(c.slug)}">
              ${esc(catLabel(c))} <span style="opacity:0.7;">(${c.book_count})</span>
            </button>
          `
            )
            .join('')}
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

      ${renderPagination(booksRes.pagination, (p) => buildUrl('/', { sort, category, page: p }))}
    </section>
  `;

  document.getElementById('hero-cta-books')?.addEventListener('click', () => {
    document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
  });

  main.querySelectorAll('[data-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(buildUrl('/', { sort, category: btn.getAttribute('data-cat'), page: 1 }));
    });
  });

  document.getElementById('home-sort-select').addEventListener('change', (e) => {
    navigate(buildUrl('/', { sort: e.target.value, category, page: 1 }));
  });

  animateHomeHero(main);
}

function renderPagination(pagination, urlFn) {
  if (!pagination || pagination.totalPages <= 1) return '';
  const { page, totalPages } = pagination;
  const items = [];
  if (page > 1) {
    items.push(`<a href="${esc(urlFn(page - 1))}" data-link class="page-btn">← ${esc(t('prevPage'))}</a>`);
  }
  for (let p = 1; p <= totalPages; p++) {
    items.push(`<a href="${esc(urlFn(p))}" data-link class="page-btn ${p === page ? 'active' : ''}">${p}</a>`);
  }
  if (page < totalPages) {
    items.push(`<a href="${esc(urlFn(page + 1))}" data-link class="page-btn">${esc(t('nextPage'))} →</a>`);
  }
  return `<nav class="pagination" aria-label="Navigasi halaman">${items.join('')}</nav>`;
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
    const current = catRes.categories.find((c) => c.slug === slug);
    const isFilmCat = current?.type === 'film';
    const itemsRes = isFilmCat
      ? await api.getFilms({ category: slug, limit: 48 })
      : await api.getBooks({ category: slug, limit: 48 });

    main.innerHTML = `
      <div class="container">
        <div class="breadcrumb">
          <a href="/" data-link>${esc(t('navHome'))}</a> /
          <a href="/koleksi" data-link>${esc(t('navCollections'))}</a> /
          <span>${esc(current ? catLabel(current) : slug)}</span>
        </div>
        <div class="page-header" style="padding-top:8px;">
          <h1>${esc(current ? catLabel(current) : slug)}</h1>
          <p>${esc(current ? (isEn ? current.description_en || current.description : current.description) : '')}</p>
        </div>

        ${
          isFilmCat
            ? itemsRes.films.length === 0
              ? `<div class="empty-state"><h3>Belum ada film di kategori ini</h3></div>`
              : `<div class="film-grid">${itemsRes.films.map(renderFilmCard).join('')}</div>`
            : itemsRes.books.length === 0
            ? `<div class="empty-state"><h3>${esc(t('noBooksTitle'))}</h3><p>${esc(t('noBooksDesc'))}</p></div>`
            : `<div class="book-grid">${itemsRes.books.map(renderBookCard).join('')}</div>`
        }
      </div>
    `;
    return;
  }

  const bookCats = catRes.categories.filter((c) => c.type !== 'film');
  const filmCats = catRes.categories.filter((c) => c.type === 'film');

  main.innerHTML = `
    <div class="container">
      <div class="page-header">
        <h1>${esc(t('collectionsHeading'))}</h1>
        <p>${esc(t('collectionsSubtitle'))}</p>
      </div>

      <h2 class="section-heading" style="margin-top:8px;">Kategori Buku (E-Book)</h2>
      <div class="category-grid">
        ${bookCats
          .map(
            (c) => `
          <a href="/koleksi/${esc(c.slug)}" data-link class="category-card">
            <div class="category-card-head">
              <h2>${esc(catLabel(c))}</h2>
              <span class="category-count">${c.book_count} ${esc(t('booksCount'))}</span>
            </div>
            <p>${esc(isEn ? c.description_en || c.description : c.description)}</p>
          </a>
        `
          )
          .join('')}
      </div>

      ${
        filmCats.length > 0
          ? `
        <h2 class="section-heading">Genre / Kategori Film</h2>
        <div class="category-grid">
          ${filmCats
            .map(
              (c) => `
            <a href="/koleksi/${esc(c.slug)}" data-link class="category-card">
              <div class="category-card-head">
                <h2>${esc(catLabel(c))}</h2>
                <span class="category-count">${c.film_count} film</span>
              </div>
              <p>${esc(isEn ? c.description_en || c.description : c.description)}</p>
            </a>
          `
            )
            .join('')}
        </div>
      `
          : ''
      }
    </div>
  `;
}

// ============================================================================
// PAGE 4: MY LIBRARY (PUSTAKA SAYA) — BRD 3.5 & 6
// ============================================================================
function renderMyLibrary() {
  const history = getAllReadingProgress();
  const saved = getSavedBooks();

  main.innerHTML = `
    <div class="container">
      <div class="page-header">
        <h1>${esc(t('libraryHeading'))}</h1>
        <p>${esc(t('librarySubtitle'))}</p>
      </div>

      ${
        history.length === 0 && saved.length === 0
          ? `
        <div class="empty-state">
          <h3>${esc(t('emptyLibraryTitle'))}</h3>
          <p>${esc(t('emptyLibraryDesc'))}</p>
          <a href="/" data-link class="btn btn-primary" style="margin-top:14px;">${esc(t('navHome'))}</a>
        </div>
      `
          : ''
      }

      ${
        history.length > 0
          ? `
        <h2 class="section-heading" style="margin-top:12px;">${esc(t('readingHistory'))}</h2>
        <div class="book-grid">
          ${history
            .map((item) => {
              const pct = Math.min(100, Math.round((item.page / Math.max(1, item.totalPages)) * 100));
              return `
                <article class="book-card">
                  <a href="/baca/${esc(item.slug)}" data-link class="book-cover-wrap">
                    <img src="${esc(item.cover_path)}" alt="${esc(item.title)}" loading="lazy">
                  </a>
                  <div class="book-card-body">
                    <h3 class="book-title"><a href="/baca/${esc(item.slug)}" data-link>${esc(item.title)}</a></h3>
                    <p class="book-author">${esc(item.author)}</p>
                    <div style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-muted);margin-top:6px;">
                      Hal. ${item.page} / ${item.totalPages} (${pct}%)
                    </div>
                    <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${pct}%;"></div></div>
                    <div style="display:flex;gap:6px;margin-top:12px;">
                      <a href="/baca/${esc(item.slug)}" data-link class="btn btn-primary btn-sm" style="flex:1;">Lanjut</a>
                      <button type="button" class="btn btn-sm remove-prog-btn" data-slug="${esc(item.slug)}" title="Hapus riwayat">×</button>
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

      ${
        saved.length > 0
          ? `
        <h2 class="section-heading">${esc(t('savedBooks'))}</h2>
        <div class="book-grid">
          ${saved
            .map(
              (b) => `
            <article class="book-card">
              <a href="/buku/${esc(b.slug)}" data-link class="book-cover-wrap">
                <img src="${esc(b.cover_path)}" alt="${esc(b.title)}" loading="lazy">
              </a>
              <div class="book-card-body">
                <span class="book-cat">${esc(b.category_name || '')}</span>
                <h3 class="book-title"><a href="/buku/${esc(b.slug)}" data-link>${esc(b.title)}</a></h3>
                <p class="book-author">${esc(b.author)}${b.year ? ` • ${b.year}` : ''}</p>
                <div style="display:flex;gap:6px;margin-top:auto;padding-top:10px;">
                  <a href="/baca/${esc(b.slug)}" data-link class="btn btn-primary btn-sm" style="flex:1;">${esc(t('readOnline'))}</a>
                  <button type="button" class="btn btn-sm unsave-btn" data-slug="${esc(b.slug)}">×</button>
                </div>
              </div>
            </article>
          `
            )
            .join('')}
        </div>
      `
          : ''
      }
    </div>
  `;

  main.querySelectorAll('.remove-prog-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      removeReadingProgress(btn.getAttribute('data-slug'));
      renderMyLibrary();
    });
  });

  main.querySelectorAll('.unsave-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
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

  document.title = `${book.title} — ${book.author} | Arsip Bawah Tanah`;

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
    let collective, books, films;
    try {
      const res = await api.getCollective(name);
      if (res && res.collective) {
        collective = res.collective;
        books = res.books || [];
        films = res.films || [];
      } else {
        const all = await loadCollectivesFallback();
        const found = all.find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (!found) throw new Error(L('Kolektif tidak ditemukan.', 'Collective not found.'));
        collective = found;
        books = found.books;
        films = found.films;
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
    const activeTab = params.get('tab') || 'all'; // all | books | films
    document.title = `${collective.name} | ${L('Kolektif', 'Collectives')} — ${cachedBranding?.site_name || 'Pustaka Jaringan'}`;

    main.innerHTML = `
      <section class="hero-strip">
        <div class="container">
          <div class="breadcrumb" style="margin:0 0 18px;">
            <a href="/" data-link>${esc(t('navBooks'))}</a> /
            <a href="/kolektif" data-link>${L('Kolektif', 'Collectives')}</a> /
            <span>${esc(collective.name)}</span>
          </div>

          <div class="collective-profile-head">
            ${
              collective.avatar_path
                ? `<img src="${esc(collective.avatar_path)}" alt="${esc(collective.name)}" class="collective-profile-avatar">`
                : `<div class="collective-profile-avatar collective-avatar-fallback">${esc((collective.name || 'K')[0].toUpperCase())}</div>`
            }
            <div style="flex:1;min-width:0;">
              <span class="eyebrow">${L('KOLEKSI TERBITAN KOLEKTIF • AKSES TERBUKA', 'COLLECTIVE PUBLICATIONS • OPEN ACCESS')}</span>
              <h1 class="hero-title" style="margin-bottom:6px;">${esc(collective.name)}</h1>
              <div class="collective-profile-stats">
                <span>📚 <strong>${collective.book_count}</strong> ${L('Buku', 'Books')}</span>
                <span>🎬 <strong>${collective.film_count}</strong> ${L('Film', 'Films')}</span>
                <span>👁 <strong>${Number(collective.total_views || 0).toLocaleString('id-ID')}</strong> ${L('Total Dilihat', 'Total Views')}</span>
              </div>
              ${
                collective.bio
                  ? `<div class="collective-profile-bio">${esc(collective.bio).replace(/\n/g, '<br>')}</div>`
                  : ''
              }
            </div>
          </div>
        </div>
      </section>

      <section class="container" style="margin-top:24px;">
        <div class="pill-strip" style="margin-bottom:22px;">
          <button type="button" class="pill ${activeTab === 'all' ? 'active' : ''}" data-col-tab="all">${L('Semua', 'All')} (${collective.total_items})</button>
          <button type="button" class="pill ${activeTab === 'books' ? 'active' : ''}" data-col-tab="books">${L('Buku', 'Books')} (${collective.book_count})</button>
          <button type="button" class="pill ${activeTab === 'films' ? 'active' : ''}" data-col-tab="films">${L('Film', 'Films')} (${collective.film_count})</button>
        </div>

        ${
          collective.total_items === 0
            ? `<div class="empty-state"><h3>${L('Belum ada koleksi publik', 'No public items yet')}</h3><p>${L('Kolektif ini belum menerbitkan buku atau film publik.', 'This collective has not published any public books or films yet.')}</p></div>`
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
      </section>
    `;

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

  main.innerHTML = `
    <div class="container">
      <div class="page-header">
        <h1>${L('Kolektif & Penerbit Arsip', 'Archive Collectives & Publishers')}</h1>
        <p>${L(
          'Jelajahi koleksi buku dan film berdasarkan perpustakaan jalanan, taman baca, atau kolektif yang menerbitkannya — terbuka tanpa perlu login.',
          'Explore books and films curated by each street library, reading room, or collective — open without login.'
        )}</p>
      </div>

      ${
        collectives.length === 0
          ? `<div class="empty-state"><h3>${L('Belum ada kolektif terdaftar', 'No collectives yet')}</h3></div>`
          : `
        <div class="collective-grid">
          ${collectives
            .map(
              (c) => `
            <a href="/kolektif/${encodeURIComponent(c.name)}" data-link class="collective-card">
              <div class="collective-card-top">
                ${
                  c.avatar_path
                    ? `<img src="${esc(c.avatar_path)}" alt="${esc(c.name)}" class="collective-card-avatar">`
                    : `<div class="collective-card-avatar collective-avatar-fallback">${esc((c.name || 'K')[0].toUpperCase())}</div>`
                }
                <div style="min-width:0;flex:1;">
                  <h2 class="collective-card-name">${esc(c.name)}</h2>
                  <span class="collective-card-role">${c.role === 'master' ? L('Pengelola Utama', 'Main Archive') : L('Kolektif Kontributor', 'Contributor Collective')}</span>
                </div>
              </div>
              ${c.bio ? `<p class="collective-card-bio">${esc(c.bio)}</p>` : ''}
              <div class="collective-card-stats">
                <span>📚 ${c.book_count} ${L('Buku', 'Books')}</span>
                <span>🎬 ${c.film_count} ${L('Film', 'Films')}</span>
                <span>👁 ${Number(c.total_views || 0).toLocaleString('id-ID')}</span>
              </div>
            </a>
          `
            )
            .join('')}
        </div>
      `
      }
    </div>
  `;
}

// ============================================================================
// PAGE 7: ABOUT PUSTAKA JARINGAN & COPYRIGHT CORRECTION (/about)
// ============================================================================
function renderAbout() {
  const isEn = getLang() === 'en';
  const L = (idText, enText) => (isEn ? enText : idText);
  const b = cachedBranding || {};
  const siteName = b.site_name || 'Pustaka Jaringan';
  const contactEmail = b.contact_email || 'redaksi@pustakajaringan.id';
  const aboutEyebrow = b.about_eyebrow || L('TENTANG PLATFORM • OPEN ACCESS', 'ABOUT THE PLATFORM • OPEN ACCESS');
  const aboutTitle = b.about_title || L(`Tentang ${siteName}`, `About ${siteName}`);
  const aboutLead =
    b.about_lead ||
    L(
      'Ruang arsip digital bersama yang dikelola oleh jejaring teman-teman perpustakaan jalanan dan pegiat literasi untuk merawat bacaan dan sinema independen secara terbuka.',
      'A collaborative open-access digital archive maintained by street library networks and literacy collectives to preserve independent literature and documentary cinema.'
    );
  const aboutBodyRaw =
    b.about_body ||
    L(
      `${siteName} adalah inisiatif arsip digital kolaboratif yang lahir dan dikelola bersama oleh jejaring teman-teman perpustakaan jalanan, taman baca swadaya, serta pegiat literasi lintas kota. Platform ini hadir untuk menghubungkan rak-rak buku jalanan, zine fotokopian, catatan lapangan, dan dokumentasi audio-visual agar tidak hilang ditelan waktu maupun terbatasi oleh sekat ruang geografis.\n\nTujuan utama kami adalah menyediakan akses terbuka (open access) bagi siapa saja—tanpa akun wajib dan tanpa pagar komersial—untuk membaca berbagai koleksi buku, zine, dan arsip dalam pembaca 3D Flipbook responsif, serta menonton film dokumenter dan sinema independen. Di saat yang sama, platform ini menjadi wadah pendokumentasian kolektif tempat setiap komunitas dapat menerbitkan dan merawat koleksinya secara mandiri.`,
      `${siteName} is a collaborative digital archive initiative built and maintained by street library networks, independent reading rooms, and literacy organizers.\n\nOur primary goal is to provide open access for everyone—without mandatory accounts or paywalls—to read books, zines, and archival texts as well as watch documentary and independent films.`
    );
  const bodyParagraphs = aboutBodyRaw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const copyrightTitle = b.about_copyright_title || L('Hak Cipta & Koreksi', 'Copyright & Corrections');
  const copyrightBox =
    b.about_copyright_box ||
    'Kami menyadari bahwa kekeliruan terkait status lisensi maupun hak cipta bisa saja terjadi pada konten yang termuat di situs kami. Jika Anda menemukan hal tersebut, kami sangat terbuka dan berkomitmen penuh untuk segera menangani setiap laporan yang kami terima.';
  const colophonTitle =
    b.about_colophon_title ||
    `${siteName} — ${L('ruang arsip digital bersama non-komersial.', 'non-commercial collaborative digital archive.')}`;
  const colophonText =
    b.about_colophon_text ||
    L(
      'Hak cipta (termasuk hak moral) atas pengelolaan, penyuntingan, tata letak, hasil digitalisasi, dan desain situs ini, kecuali dinyatakan sebaliknya, kami tiadakan. Semua publikasi yang ditampilkan di sini tetap menjadi milik pencipta, penerbit, dan kontributor masing-masing. Jika terdapat kekeliruan atau keberatan mengenai hak atas karya, hubungi kami di',
      'Copyright (including moral rights) over the curation, editing, layout, digitization, and design of this site, unless otherwise stated, is waived. All publications displayed here remain the property of their respective authors, publishers, and contributors. If there is any error or objection regarding rights to a work, please contact us at'
    );

  document.title = `${aboutTitle} | ${siteName}`;

  main.innerHTML = `
    <section class="hero-strip">
      <div class="container">
        ${aboutEyebrow ? `<span class="eyebrow">${esc(aboutEyebrow)}</span>` : ''}
        <h1 class="hero-title">${esc(aboutTitle)}</h1>
        ${aboutLead ? `<p class="hero-lead">${esc(aboutLead)}</p>` : ''}
      </div>
    </section>

    <section class="container about-container">
      <!-- Bagian 1: Tentang Pustaka Jaringan -->
      ${
        bodyParagraphs.length > 0
          ? `
        <article class="about-editorial-card">
          <h2>${esc(aboutTitle)}</h2>
          ${bodyParagraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
        </article>
      `
          : ''
      }

      <!-- Bagian 2: Hak Cipta & Koreksi -->
      <section class="about-copyright-section" id="hak-cipta">
        <h2 class="about-section-title">${esc(copyrightTitle)}</h2>

        <div class="about-copyright-box">
          <p>${esc(copyrightBox).replace(/\n/g, '<br>')}</p>
        </div>

        <div class="about-back-wrap">
          <a href="/" data-link class="about-back-link">← ${L('Kembali ke beranda', 'Back to home')}</a>
        </div>

        <div class="about-colophon">
          ${colophonTitle ? `<p class="about-colophon-brand">${esc(colophonTitle)}</p>` : ''}
          <p>
            ${esc(colophonText)}
            <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Laporan Hak Cipta / Koreksi — ${siteName}`)}" class="about-email-link">${esc(contactEmail)}</a>.
          </p>
        </div>
      </section>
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

function navigate(url, replace = false) {
  if (replace) window.history.replaceState({}, '', url);
  else window.history.pushState({}, '', url);
  route();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function route() {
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
      await renderFilmDetail(main, decodeURIComponent(path.slice('/film/'.length)), { openShareModal });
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
      renderAbout();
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
    main.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="alert-box alert-error">Terjadi kesalahan memuat halaman: ${esc(err.message)}</div>
      </div>
    `;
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
  navigate(href);
});

// Permanent Top Bar Search Form
document.getElementById('global-search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = document.getElementById('global-search-input').value.trim();
  navigate(buildUrl('/cari', { q }));
});

// Theme toggle
document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = toggleTheme();
  showToast(next === 'dark' ? 'Mode Malam aktif' : 'Mode Terang aktif');
});

// Language toggle (ID / EN)
document.getElementById('lang-toggle').addEventListener('click', () => {
  const next = setLang(getLang() === 'id' ? 'en' : 'id');
  applyStaticI18n();
  if (cachedBranding) applySiteBranding(cachedBranding);
  route();
  showToast(next === 'en' ? 'Language switched to English' : 'Bahasa diubah ke Indonesia');
});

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

  // 2. Top announcement bar (optional)
  const topbar = document.getElementById('topbar');
  let annBar = document.getElementById('site-announcement-bar');
  if (branding.header_announcement && branding.header_announcement.trim()) {
    if (!annBar && topbar) {
      annBar = document.createElement('div');
      annBar.id = 'site-announcement-bar';
      annBar.className = 'site-announcement-bar';
      topbar.parentNode.insertBefore(annBar, topbar);
    }
    if (annBar) annBar.textContent = branding.header_announcement.trim();
  } else if (annBar) {
    annBar.remove();
  }

  // 3. Header brand name, tagline, logo, search & nav items
  const brandLink = document.querySelector('.brand');
  const brandStrong = document.querySelector('.brand-text strong');
  const brandSmall = document.querySelector('.brand-text small');
  if (brandStrong && branding.site_name) brandStrong.textContent = branding.site_name;
  if (brandSmall && branding.site_tagline !== undefined) brandSmall.textContent = branding.site_tagline;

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

  if (Array.isArray(branding.header_nav)) {
    const allowed = new Set(branding.header_nav);
    document.querySelectorAll('.topbar-nav a[data-nav]').forEach((a) => {
      const key = a.getAttribute('data-nav');
      a.classList.toggle('hidden', !allowed.has(key));
    });
  }

  // 4. Footer brand, description, copyright & custom links
  const footerBrand = document.querySelector('.footer-brand');
  const footerDesc = document.querySelector('.footer-desc');
  const footerLinksEl = document.querySelector('.footer-links');
  if (footerBrand) footerBrand.textContent = branding.footer_brand || branding.site_name || 'Pustaka Jaringan';
  if (footerDesc) {
    const descText = isEn ? branding.footer_desc_en || branding.footer_desc : branding.footer_desc;
    if (descText !== undefined) footerDesc.textContent = descText;
  }

  let copyEl = document.getElementById('footer-copyright-line');
  if (branding.footer_copyright && branding.footer_copyright.trim()) {
    if (!copyEl && footerDesc) {
      copyEl = document.createElement('p');
      copyEl.id = 'footer-copyright-line';
      copyEl.className = 'footer-copyright';
      footerDesc.insertAdjacentElement('afterend', copyEl);
    }
    if (copyEl) copyEl.textContent = branding.footer_copyright.trim();
  } else if (copyEl) {
    copyEl.remove();
  }

  if (footerLinksEl && Array.isArray(branding.footer_links) && branding.footer_links.length > 0) {
    footerLinksEl.innerHTML = branding.footer_links
      .map((item) => {
        const isExt = /^https?:\/\//i.test(item.url) || /^mailto:/i.test(item.url);
        return isExt
          ? `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.label)}</a>`
          : `<a href="${esc(item.url)}" data-link>${esc(item.label)}</a>`;
      })
      .join('');
  }
}

initScrollProgressBar();
api.getBranding().then(applySiteBranding).catch(() => {});

window.addEventListener('popstate', route);
route();
