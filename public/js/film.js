import { api } from './api.js';
import { getLang, t } from './i18n.js';
import { getCachedBranding } from './app.js';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function langLabel(code) {
  if (code === 'id') return 'Bahasa Indonesia';
  if (code === 'en') return 'English';
  return String(code || '').toUpperCase();
}

function catLabel(item) {
  const isEn = getLang() === 'en';
  return isEn
    ? item.category_name_en || item.name_en || item.category_name || item.name || ''
    : item.category_name || item.name || '';
}

const FL = (idText, enText) => (getLang() === 'en' ? enText : idText);

function buildUrl(base, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}

export function renderFilmCard(film) {
  const category = catLabel(film);
  const poster = film.poster_path || `https://img.youtube.com/vi/${film.youtube_id}/hqdefault.jpg`;
  return `
    <article class="film-card${film.is_starred ? ' is-starred-card' : ''}">
      <a href="/film/${esc(film.slug)}" data-link class="film-poster-wrap" aria-label="${esc(film.title)}">
        <img src="${esc(poster)}" alt="Poster ${esc(film.title)}" loading="lazy">
        ${film.year ? `<span class="film-badge-year">${esc(film.year)}</span>` : ''}
        ${film.is_starred ? `<span class="star-featured-badge star-featured-badge-right" title="${FL('Film Pilihan Unggulan', 'Featured Pick')}">★</span>` : ''}
        ${film.duration_minutes ? `<span class="film-badge-duration">${esc(film.duration_minutes)} menit</span>` : ''}
        <span class="film-play-hover" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><polygon points="7 5 20 12 7 19 7 5"/></svg>
        </span>
      </a>
      <div class="book-card-body">
        ${category ? `<span class="book-cat">${esc(category)}</span>` : ''}
        <h3 class="book-title">
          <a href="/film/${esc(film.slug)}" data-link>${esc(film.title)}</a>
        </h3>
        <p class="book-author">
          ${esc(film.director || 'Sutradara Independen')}${film.country ? ` • ${esc(film.country)}` : ''}
        </p>
        <div class="book-meta-row">
          <span>👁 ${Number(film.views || 0).toLocaleString('id-ID')} dilihat</span>
          ${film.uploaded_by ? `<span title="Koleksi dari ${esc(film.uploaded_by)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:55%;">${esc(film.uploaded_by)}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

// ============================================================================
// FILM CATALOG PAGE (/film)
// ============================================================================
export async function renderFilmCatalog(main, { navigate }) {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const year = params.get('year') || '';
  const contributor = params.get('contributor') || '';
  const sort = params.get('sort') || 'newest';
  const page = Math.max(1, Number(params.get('page') || 1));

  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">Memuat katalog film arsip...</div>`;

  const [catRes, filmsRes] = await Promise.all([
    api.getCategories('film'),
    api.getFilms({ q, category, year, contributor, sort, page, limit: 12 }),
  ]);

  const { films, pagination, filters } = filmsRes;

  const br = getCachedBranding();
  main.innerHTML = `
    <section class="hero-strip">
      <div class="container">
        <span class="eyebrow">${FL('ARSIP SINEMA & AUDIO-VISUAL • AKSES TERBUKA', 'CINEMA & AUDIO-VISUAL ARCHIVE • OPEN ACCESS')}</span>
        <h1 class="hero-title">${esc(getLang() === 'id' && br?.film_hero_title ? br.film_hero_title : FL('Katalog Film Arsip Bawah Tanah', 'Underground Film Archive Catalog'))}</h1>
        <p class="hero-lead">
          ${esc(
            getLang() === 'id' && br?.film_hero_lead
              ? br.film_hero_lead
              : FL(
                  'Tonton dokumenter lapangan, film independen, rekaman diskusi, dan arsip sejarah audio-visual dari kolektif tanpa perlu login.',
                  'Watch field documentaries, independent films, recorded forums, and historical audio-visual archives freely without login.'
                )
          )}
        </p>
      </div>
    </section>

    <section class="container">
      <form class="search-panel" id="film-filter-form" style="margin-top:24px;">
        <div class="search-bar-row">
          <input type="search" name="q" class="text-input" value="${esc(q)}" placeholder="Cari judul film, sutradara, negara, atau sinopsis...">
          <button type="submit" class="btn btn-primary">Cari Film</button>
        </div>
        <div class="search-filters-row">
          <div class="filter-field">
            <label for="ff-cat">Genre / Kategori</label>
            <select id="ff-cat" name="category" class="select-input">
              <option value="">Semua Genre</option>
              ${catRes.categories
                .map(
                  (c) => `<option value="${esc(c.slug)}" ${category === c.slug ? 'selected' : ''}>${esc(catLabel(c))} (${c.film_count})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="ff-year">Tahun Rilis</label>
            <select id="ff-year" name="year" class="select-input">
              <option value="">Semua Tahun</option>
              ${filters.years.map((y) => `<option value="${y}" ${String(year) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="ff-contrib">Kontributor / Kolektif</label>
            <select id="ff-contrib" name="contributor" class="select-input">
              <option value="">Semua Kontributor</option>
              ${filters.contributors
                .map((c) => `<option value="${esc(c)}" ${contributor === c ? 'selected' : ''}>${esc(c)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="ff-sort">Urutkan</label>
            <select id="ff-sort" name="sort" class="select-input">
              <option value="newest" ${sort === 'newest' ? 'selected' : ''}>Terbaru</option>
              <option value="popular" ${sort === 'popular' ? 'selected' : ''}>Terpopuler (Dilihat)</option>
              <option value="alpha" ${sort === 'alpha' ? 'selected' : ''}>Abjad (A–Z)</option>
            </select>
          </div>
        </div>
      </form>

      <div class="pill-strip" style="margin-bottom:20px;">
        <button type="button" class="pill ${!category ? 'active' : ''}" data-film-cat="">Semua Film</button>
        ${catRes.categories
          .map(
            (c) => `
          <button type="button" class="pill ${category === c.slug ? 'active' : ''}" data-film-cat="${esc(c.slug)}">
            ${esc(catLabel(c))} <span style="opacity:0.7;">(${c.film_count})</span>
          </button>
        `
          )
          .join('')}
      </div>

      ${
        films.length === 0
          ? `
        <div class="empty-state">
          <h3>Belum ada film yang cocok</h3>
          <p>Coba ubah kata kunci pencarian atau setel ulang filter genre, tahun, dan kontributor.</p>
        </div>
      `
          : `<div class="film-grid">${films.map(renderFilmCard).join('')}</div>`
      }

      ${renderFilmPagination(pagination, (p) => buildUrl('/film', { q, category, year, contributor, sort, page: p }))}
    </section>
  `;

  const form = document.getElementById('film-filter-form');
  const applyFilters = () => {
    const fd = new FormData(form);
    navigate(
      buildUrl('/film', {
        q: String(fd.get('q') || '').trim(),
        category: fd.get('category'),
        year: fd.get('year'),
        contributor: fd.get('contributor'),
        sort: fd.get('sort'),
        page: 1,
      })
    );
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    applyFilters();
  });
  form.querySelectorAll('select').forEach((sel) => sel.addEventListener('change', applyFilters));

  main.querySelectorAll('[data-film-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(buildUrl('/film', { q, category: btn.getAttribute('data-film-cat'), year, contributor, sort, page: 1 }));
    });
  });
}

function renderFilmPagination(pagination, urlFn) {
  if (!pagination || pagination.totalPages <= 1) return '';
  const { page, totalPages } = pagination;
  const items = [];
  if (page > 1) items.push(`<a href="${esc(urlFn(page - 1))}" data-link class="page-btn">← Sebelumnya</a>`);
  for (let p = 1; p <= totalPages; p++) {
    items.push(`<a href="${esc(urlFn(p))}" data-link class="page-btn ${p === page ? 'active' : ''}">${p}</a>`);
  }
  if (page < totalPages) items.push(`<a href="${esc(urlFn(page + 1))}" data-link class="page-btn">Berikutnya →</a>`);
  return `<nav class="pagination" aria-label="Navigasi halaman film">${items.join('')}</nav>`;
}

// ============================================================================
// FILM DETAIL PAGE (/film/:slug)
// ============================================================================
export async function renderFilmDetail(main, slug, { openShareModal }) {
  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">Memuat detail film...</div>`;

  let res;
  try {
    res = await api.getFilm(slug);
  } catch (err) {
    main.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="empty-state">
          <h3>Film tidak ditemukan</h3>
          <p>${esc(err.message)}</p>
          <a href="/film" data-link class="btn btn-primary" style="margin-top:12px;">Kembali ke Katalog Film</a>
        </div>
      </div>
    `;
    return;
  }

  const { film, related } = res;
  const poster = film.poster_path || `https://img.youtube.com/vi/${film.youtube_id}/hqdefault.jpg`;
  const siteName = getCachedBranding()?.site_name || 'Pustaka Jaringan';
  document.title = `${film.title}${film.year ? ` (${film.year})` : ''} | Arsip Film — ${siteName}`;

  main.innerHTML = `
    <!-- Atmospheric Poster Backdrop Header -->
    <section class="film-hero-banner" style="--film-bg: url('${esc(poster)}');">
      <div class="film-hero-scrim"></div>
      <div class="container film-hero-inner">
        <div class="breadcrumb" style="margin:0 0 20px;color:rgba(244,241,234,0.75);">
          <a href="/" data-link>Beranda</a> /
          <a href="/film" data-link>Film</a> /
          <span>${esc(film.title)}</span>
        </div>

        <div class="film-detail-grid">
          <div class="film-detail-poster">
            <img src="${esc(poster)}" alt="Poster ${esc(film.title)}">
            ${film.duration_minutes ? `<span class="film-badge-duration">${esc(film.duration_minutes)} menit</span>` : ''}
          </div>

          <div class="film-detail-info">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              ${film.category_slug ? `<a href="/film?category=${esc(film.category_slug)}" data-link class="film-cat-pill">${esc(catLabel(film))}</a>` : ''}
              ${
                film.uploaded_by
                  ? `<a href="/kolektif/${encodeURIComponent(film.uploaded_by)}" data-link class="film-credit-pill" style="text-decoration:none;">${FL('Koleksi dari:', 'Collection by:')} <strong>${esc(film.uploaded_by)}</strong></a>`
                  : `<span class="film-credit-pill">${FL('Koleksi dari:', 'Collection by:')} <strong>Arsip Bawah Tanah</strong></span>`
              }
            </div>

            <h1 class="film-detail-title">${esc(film.title)}</h1>
            ${film.alt_title ? `<p class="film-alt-title">${esc(film.alt_title)}</p>` : ''}

            <p class="film-people-line">
              ${film.director ? `<span><strong>Sutradara:</strong> ${esc(film.director)}</span>` : ''}
              ${film.producer ? `<span><strong>Produser:</strong> ${esc(film.producer)}</span>` : ''}
            </p>

            <div class="film-meta-icons">
              ${film.year ? `<span>📅 ${esc(film.year)}</span>` : ''}
              ${film.duration_minutes ? `<span>⏱ ${esc(film.duration_minutes)} menit</span>` : ''}
              ${film.country ? `<span>🌍 ${esc(film.country)}</span>` : ''}
              ${film.language ? `<span>🗣 ${esc(langLabel(film.language))}</span>` : ''}
              <span>👁 ${Number(film.views || 0).toLocaleString('id-ID')} dilihat</span>
            </div>

            <div class="detail-actions" style="margin-top:22px;margin-bottom:0;">
              <a href="/film/${esc(film.slug)}/tonton" data-link class="btn btn-primary btn-watch-lg">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                ${FL('Tonton Film', 'Watch Film')}
              </a>
              <button type="button" class="btn" id="film-share-btn" style="background:rgba(24,21,19,0.75);color:#f4f1ea;border-color:rgba(255,255,255,0.22);">
                ↗ ${FL('Bagikan', 'Share')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Tabs: Info / Sinopsis & Kru & Produksi -->
    <section class="container" style="margin-top:28px;">
      <div class="film-tabs" role="tablist">
        <button type="button" class="pill active" data-film-tab="synopsis">${FL('Info / Sinopsis', 'Info / Synopsis')}</button>
        <button type="button" class="pill" data-film-tab="crew">${FL('Kru & Produksi', 'Crew & Production')}</button>
      </div>

      <div class="panel-card" id="film-tab-synopsis">
        <h2>Sinopsis & Detail Film</h2>
        <p class="detail-description" style="white-space:pre-line;margin:0;">
          ${esc(film.synopsis || 'Belum ada sinopsis untuk film ini.')}
        </p>
      </div>

      <div class="panel-card hidden" id="film-tab-crew">
        <h2>Kru & Produksi</h2>
        <dl class="detail-meta-list" style="margin-bottom:16px;">
          <div class="detail-meta-item"><dt>Sutradara</dt><dd>${esc(film.director || '-')}</dd></div>
          <div class="detail-meta-item"><dt>Produser</dt><dd>${esc(film.producer || '-')}</dd></div>
          <div class="detail-meta-item"><dt>Negara</dt><dd>${esc(film.country || '-')}</dd></div>
          <div class="detail-meta-item"><dt>Bahasa</dt><dd>${esc(langLabel(film.language))}</dd></div>
          <div class="detail-meta-item"><dt>Tahun Rilis</dt><dd>${esc(film.year || '-')}</dd></div>
          <div class="detail-meta-item"><dt>Koleksi Dari</dt><dd>${esc(film.uploaded_by || 'Arsip Bawah Tanah')}</dd></div>
        </dl>
        ${
          film.crew_notes
            ? `<div class="excerpt-box" style="margin-top:0;"><h3>Catatan Kru & Kredit Tambahan</h3><p>${esc(film.crew_notes)}</p></div>`
            : `<p style="color:var(--text-muted);margin:0;">Tidak ada catatan kru tambahan.</p>`
        }
      </div>

      ${
        related && related.length > 0
          ? `
        <h2 class="section-heading">Film Terkait</h2>
        <div class="film-grid">${related.map(renderFilmCard).join('')}</div>
      `
          : ''
      }
    </section>
  `;

  // Tab switching
  const tabBtns = main.querySelectorAll('[data-film-tab]');
  const synPanel = document.getElementById('film-tab-synopsis');
  const crewPanel = document.getElementById('film-tab-crew');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-film-tab');
      tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
      synPanel.classList.toggle('hidden', target !== 'synopsis');
      crewPanel.classList.toggle('hidden', target !== 'crew');
    });
  });

  document.getElementById('film-share-btn').addEventListener('click', () => {
    openShareModal(
      {
        slug: film.slug,
        title: film.title,
        author: film.director || film.uploaded_by || 'Arsip Film',
        isFilm: true,
      }
    );
  });
}

let activeCinemaCleanup = null;

export function cleanupFilmPlayer() {
  if (typeof activeCinemaCleanup === 'function') {
    activeCinemaCleanup();
    activeCinemaCleanup = null;
  }
}

let ytApiPromise = null;
function loadYouTubeIframeApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve(window.YT);
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    tag.onerror = () => reject(new Error('Gagal memuat YouTube IFrame API'));
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

function formatTime(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

const CINEMA_ICONS = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
  play: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  pause: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.5" height="16" rx="1"/><rect x="13.5" y="4" width="4.5" height="16" rx="1"/></svg>',
  rew10: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">10</text></svg>',
  fwd10: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15.5" text-anchor="middle" font-size="7.5" font-weight="700" fill="currentColor" stroke="none" font-family="sans-serif">10</text></svg>',
  volOn: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  volOff: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
  fs: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  exitFs: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
};

// ============================================================================
// FULL-VIEWPORT DARK FILM PLAYER (/film/:slug/tonton) — CUSTOM CINEMA HUD
// ============================================================================
export async function renderFilmPlayer(main, slug, { navigate, openShareModal }) {
  cleanupFilmPlayer();
  document.body.classList.add('reader-active');

  main.innerHTML = `
    <div class="cinema-shell">
      <div style="margin:auto;color:#a8a49c;">Memuat pemutar film...</div>
    </div>
  `;

  let film;
  try {
    const res = await api.getFilm(slug);
    film = res.film;
    api.watchFilm(slug).catch(() => {});
  } catch (err) {
    document.body.classList.remove('reader-active');
    main.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="empty-state">
          <h3>Film tidak ditemukan</h3>
          <p>${esc(err.message)}</p>
          <a href="/film" data-link class="btn btn-primary" style="margin-top:12px;">Kembali ke Katalog Film</a>
        </div>
      </div>
    `;
    return;
  }

  document.title = `Menonton: ${film.title} | ${getCachedBranding()?.site_name || 'Pustaka Jaringan'}`;

  const state = {
    player: null,
    playing: false,
    muted: false,
    volume: 100,
    rateIndex: 2, // 1x
    rates: [0.5, 0.75, 1, 1.25, 1.5, 2],
    duration: (film.duration_minutes || 0) * 60,
    seeking: false,
    destroyed: false,
    tickTimer: null,
    idleTimer: null,
  };

  main.innerHTML = `
    <div class="cinema-shell cinema-hud-visible" id="cinema-shell">
      <!-- Video Layer -->
      <div class="cinema-video-layer">
        <div id="yt-player-mount"></div>
        <div class="cinema-click-catcher" id="cinema-click-catcher" title="Klik untuk Play/Pause, klik ganda untuk Layar Penuh"></div>
      </div>

      <!-- Top Floating HUD -->
      <div class="cinema-hud-top">
        <div class="cinema-hud-top-left">
          <button type="button" class="cinema-icon-btn" id="cinema-back-btn" aria-label="Kembali ke detail film" title="Kembali">
            ${CINEMA_ICONS.back}
          </button>
          <div class="cinema-hud-titles">
            <div class="cinema-title">${esc(film.title)}</div>
            <div class="cinema-sub">${esc(film.year || '')}${film.director ? ` • ${esc(film.director)}` : ''}</div>
          </div>
        </div>
        <button type="button" class="fb-pill-btn" id="cinema-share-btn">↗ Bagikan</button>
      </div>

      <!-- Bottom Floating Cinema Controls (Masa Silam / Netflix style) -->
      <div class="cinema-hud-bottom">
        <div class="cinema-time-row">
          <span id="cinema-curr-time">0:00</span>
          <span id="cinema-total-time">${formatTime(state.duration)}</span>
        </div>

        <div class="cinema-progress-wrap">
          <input type="range" id="cinema-progress" class="cinema-progress" min="0" max="1000" value="0" aria-label="Posisi waktu video">
        </div>

        <div class="cinema-controls-row">
          <div class="cinema-controls-left">
            <button type="button" class="cinema-icon-btn" id="cinema-play-btn" title="Play / Pause (Spasi)" aria-label="Play atau Pause">
              ${CINEMA_ICONS.play}
            </button>
            <button type="button" class="cinema-icon-btn" id="cinema-rew-btn" title="Mundur 10 detik (←)" aria-label="Mundur 10 detik">
              ${CINEMA_ICONS.rew10}
            </button>
            <button type="button" class="cinema-icon-btn" id="cinema-fwd-btn" title="Maju 10 detik (→)" aria-label="Maju 10 detik">
              ${CINEMA_ICONS.fwd10}
            </button>
            <div class="cinema-vol-group">
              <button type="button" class="cinema-icon-btn" id="cinema-vol-btn" title="Bisu / Suara (M)" aria-label="Volume">
                ${CINEMA_ICONS.volOn}
              </button>
              <input type="range" id="cinema-vol-slider" class="cinema-vol-slider" min="0" max="100" value="100" aria-label="Pengatur volume">
            </div>
          </div>

          <div class="cinema-controls-right">
            <button type="button" class="cinema-speed-btn" id="cinema-speed-btn" title="Kecepatan Putar">1x</button>
            <button type="button" class="cinema-icon-btn" id="cinema-fs-btn" title="Layar Penuh (F)" aria-label="Layar Penuh">
              ${CINEMA_ICONS.fs}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const shell = document.getElementById('cinema-shell');
  const playBtn = document.getElementById('cinema-play-btn');
  const rewBtn = document.getElementById('cinema-rew-btn');
  const fwdBtn = document.getElementById('cinema-fwd-btn');
  const volBtn = document.getElementById('cinema-vol-btn');
  const volSlider = document.getElementById('cinema-vol-slider');
  const speedBtn = document.getElementById('cinema-speed-btn');
  const fsBtn = document.getElementById('cinema-fs-btn');
  const progressEl = document.getElementById('cinema-progress');
  const currTimeEl = document.getElementById('cinema-curr-time');
  const totalTimeEl = document.getElementById('cinema-total-time');
  const clickCatcher = document.getElementById('cinema-click-catcher');

  function updateProgressFill(val) {
    const pct = Math.max(0, Math.min(100, (Number(val) / 1000) * 100));
    progressEl.style.background = `linear-gradient(to right, var(--accent) ${pct}%, rgba(255,255,255,0.24) ${pct}%)`;
  }
  updateProgressFill(0);

  function showHudTemporarily() {
    shell.classList.add('cinema-hud-visible');
    clearTimeout(state.idleTimer);
    if (state.playing) {
      state.idleTimer = setTimeout(() => {
        if (!state.destroyed && state.playing && !state.seeking) {
          shell.classList.remove('cinema-hud-visible');
        }
      }, 3200);
    }
  }

  function syncPlayIcon() {
    playBtn.innerHTML = state.playing ? CINEMA_ICONS.pause : CINEMA_ICONS.play;
  }

  function syncVolumeIcon() {
    const isMuted = state.muted || state.volume === 0;
    volBtn.innerHTML = isMuted ? CINEMA_ICONS.volOff : CINEMA_ICONS.volOn;
    volSlider.value = String(isMuted ? 0 : state.volume);
  }

  function togglePlay() {
    if (!state.player || typeof state.player.playVideo !== 'function') return;
    if (state.playing) state.player.pauseVideo();
    else state.player.playVideo();
    showHudTemporarily();
  }

  function seekBy(deltaSec) {
    if (!state.player || typeof state.player.getCurrentTime !== 'function') return;
    const dur = state.player.getDuration() || state.duration || 0;
    const next = Math.max(0, Math.min(dur || 99999, state.player.getCurrentTime() + deltaSec));
    state.player.seekTo(next, true);
    currTimeEl.textContent = formatTime(next);
    if (dur > 0) {
      const sliderVal = Math.round((next / dur) * 1000);
      progressEl.value = String(sliderVal);
      updateProgressFill(sliderVal);
    }
    showHudTemporarily();
  }

  function toggleMute() {
    if (!state.player || typeof state.player.mute !== 'function') return;
    if (state.muted || state.volume === 0) {
      state.muted = false;
      if (state.volume === 0) state.volume = 80;
      state.player.unMute();
      state.player.setVolume(state.volume);
    } else {
      state.muted = true;
      state.player.mute();
    }
    syncVolumeIcon();
    showHudTemporarily();
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await shell.requestFullscreen();
      else await document.exitFullscreen();
    } catch {}
  }

  // Bind UI Controls
  document.getElementById('cinema-back-btn').addEventListener('click', () => {
    navigate(`/film/${encodeURIComponent(film.slug)}`);
  });
  document.getElementById('cinema-share-btn').addEventListener('click', () => {
    openShareModal({ slug: film.slug, title: film.title, author: film.director || film.uploaded_by || 'Arsip Film', isFilm: true });
  });

  playBtn.addEventListener('click', togglePlay);
  clickCatcher.addEventListener('click', togglePlay);
  clickCatcher.addEventListener('dblclick', toggleFullscreen);
  rewBtn.addEventListener('click', () => seekBy(-10));
  fwdBtn.addEventListener('click', () => seekBy(10));
  volBtn.addEventListener('click', toggleMute);

  volSlider.addEventListener('input', () => {
    const v = Number(volSlider.value);
    state.volume = v;
    state.muted = v === 0;
    if (state.player && typeof state.player.setVolume === 'function') {
      if (v === 0) state.player.mute();
      else {
        state.player.unMute();
        state.player.setVolume(v);
      }
    }
    syncVolumeIcon();
    showHudTemporarily();
  });

  speedBtn.addEventListener('click', () => {
    state.rateIndex = (state.rateIndex + 1) % state.rates.length;
    const rate = state.rates[state.rateIndex];
    speedBtn.textContent = `${rate}x`;
    if (state.player && typeof state.player.setPlaybackRate === 'function') {
      state.player.setPlaybackRate(rate);
    }
    showHudTemporarily();
  });

  progressEl.addEventListener('input', () => {
    state.seeking = true;
    const dur = (state.player && state.player.getDuration?.()) || state.duration || 0;
    const targetSec = (Number(progressEl.value) / 1000) * dur;
    currTimeEl.textContent = formatTime(targetSec);
    updateProgressFill(progressEl.value);
    showHudTemporarily();
  });

  progressEl.addEventListener('change', () => {
    state.seeking = false;
    const dur = (state.player && state.player.getDuration?.()) || state.duration || 0;
    const targetSec = (Number(progressEl.value) / 1000) * dur;
    if (state.player && typeof state.player.seekTo === 'function' && dur > 0) {
      state.player.seekTo(targetSec, true);
    }
    showHudTemporarily();
  });

  fsBtn.addEventListener('click', toggleFullscreen);

  const onMouseMove = () => showHudTemporarily();
  const onFsChange = () => {
    fsBtn.innerHTML = document.fullscreenElement === shell ? CINEMA_ICONS.exitFs : CINEMA_ICONS.fs;
  };
  const onKeyDown = (e) => {
    if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
    if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekBy(-10);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekBy(10);
    } else if (e.key.toLowerCase() === 'm') {
      toggleMute();
    } else if (e.key.toLowerCase() === 'f') {
      toggleFullscreen();
    }
  };

  shell.addEventListener('mousemove', onMouseMove);
  shell.addEventListener('touchstart', onMouseMove, { passive: true });
  document.addEventListener('fullscreenchange', onFsChange);
  window.addEventListener('keydown', onKeyDown);

  activeCinemaCleanup = () => {
    state.destroyed = true;
    clearInterval(state.tickTimer);
    clearTimeout(state.idleTimer);
    shell.removeEventListener('mousemove', onMouseMove);
    shell.removeEventListener('touchstart', onMouseMove);
    document.removeEventListener('fullscreenchange', onFsChange);
    window.removeEventListener('keydown', onKeyDown);
    if (document.fullscreenElement === shell) document.exitFullscreen().catch(() => {});
    if (state.player && typeof state.player.destroy === 'function') {
      try {
        state.player.destroy();
      } catch {}
    }
  };

  // Mount YouTube IFrame Player API with controls: 0 so our custom cinema bar drives playback cleanly
  try {
    const YT = await loadYouTubeIframeApi();
    if (state.destroyed) return;

    state.player = new YT.Player('yt-player-mount', {
      host: 'https://www.youtube-nocookie.com',
      videoId: film.youtube_id,
      width: '100%',
      height: '100%',
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        rel: 0,
        modestbranding: 1,
        iv_load_policy: 3,
        playsinline: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: (ev) => {
          if (state.destroyed) return;
          const iframe = ev.target.getIframe();
          if (iframe) iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
          const dur = ev.target.getDuration();
          if (dur > 0) {
            state.duration = dur;
            totalTimeEl.textContent = formatTime(dur);
          }
          ev.target.playVideo();
        },
        onStateChange: (ev) => {
          if (state.destroyed) return;
          state.playing = ev.data === YT.PlayerState.PLAYING;
          syncPlayIcon();
          if (state.playing) showHudTemporarily();
          else shell.classList.add('cinema-hud-visible');
        },
      },
    });

    state.tickTimer = setInterval(() => {
      if (state.destroyed || state.seeking || !state.player || typeof state.player.getCurrentTime !== 'function') return;
      const curr = state.player.getCurrentTime() || 0;
      const dur = state.player.getDuration() || state.duration || 0;
      if (dur > 0) {
        state.duration = dur;
        totalTimeEl.textContent = formatTime(dur);
        const val = Math.round((curr / dur) * 1000);
        progressEl.value = String(val);
        updateProgressFill(val);
      }
      currTimeEl.textContent = formatTime(curr);
    }, 250);
  } catch {
    // Fallback standard iframe if YT API script fails to load
    const mount = document.getElementById('yt-player-mount');
    if (mount) {
      mount.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(film.youtube_id)}?autoplay=1&rel=0&origin=${encodeURIComponent(window.location.origin)}" frameborder="0" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen style="width:100%;height:100%;border:none;"></iframe>`;
    }
  }
}
