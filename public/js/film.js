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
    <article class="film-card film-card-zine${film.is_starred ? ' is-starred-card' : ''}">
      <a href="/film/${esc(film.slug)}" data-link class="film-poster-wrap film-poster-16x9" aria-label="${esc(film.title)}">
        <img src="${esc(poster)}" alt="Poster ${esc(film.title)}" loading="lazy">
        ${film.is_starred ? `<span class="star-featured-badge star-featured-badge-right" title="${FL('Film Pilihan Unggulan', 'Featured Pick')}">★</span>` : ''}
        <span class="film-play-circle" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><polygon points="8 5 20 12 8 19 8 5"/></svg>
        </span>
      </a>
      <div class="film-card-body-zine">
        <div class="film-badges-row">
          ${film.year ? `<span class="fbadge fbadge-year">${esc(film.year)}</span>` : ''}
          ${film.duration_minutes ? `<span class="fbadge fbadge-dur">${esc(film.duration_minutes)} ${FL('menit', 'min')}</span>` : ''}
          ${category ? `<span class="fbadge fbadge-genre">${esc(category)}</span>` : ''}
        </div>
        <h3 class="film-title-zine">
          <a href="/film/${esc(film.slug)}" data-link>${esc(film.title)}</a>
        </h3>
        <p class="film-director-zine">
          ${FL('Sutradara:', 'Dir:')} ${esc(film.director || FL('Independen', 'Independent'))}${film.uploaded_by ? ` • ${esc(film.uploaded_by)}` : ''}
        </p>
        <div class="film-views-footer">
          <span>👁 ${Number(film.views || 0).toLocaleString('id-ID')} ${FL('tayangan', 'views')}</span>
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
  const totalFilmsAll = catRes.categories.reduce((acc, c) => acc + Number(c.film_count || 0), 0) || Number(pagination?.total || films.length || 0);
  const totalGenres = catRes.categories.length;

  const br = getCachedBranding();
  const limitNum = Number(pagination?.limit || 12);
  const totalNum = Number(pagination?.total || 0);
  const pageNum = Number(pagination?.page || 1);
  const totalPagesNum = Math.max(1, Number(pagination?.totalPages || 1));
  const startIdx = totalNum === 0 ? 0 : (pageNum - 1) * limitNum + 1;
  const endIdx = totalNum === 0 ? 0 : Math.min(totalNum, startIdx + films.length - 1);
  const advActiveCount =
    (category ? 1 : 0) +
    (year ? 1 : 0) +
    (contributor ? 1 : 0) +
    (sort !== 'newest' ? 1 : 0);
  const hasAnyFilter = Boolean(q || advActiveCount > 0);
  const sortLabelMap = {
    newest: FL('Terbaru', 'Newest'),
    popular: FL('Terpopuler', 'Most Popular'),
    alpha: FL('Abjad (A–Z)', 'A–Z'),
  };
  const activeSortLabel = sortLabelMap[sort] || sortLabelMap.newest;
  const VISIBLE_LIMIT = 15;
  const allFilmCats = catRes.categories || [];
  let visibleFilmCats = allFilmCats.slice(0, VISIBLE_LIMIT);
  if (category && !visibleFilmCats.some((c) => c.slug === category)) {
    const activeCatObj = allFilmCats.find((c) => c.slug === category);
    if (activeCatObj) {
      visibleFilmCats = [...allFilmCats.slice(0, VISIBLE_LIMIT - 1), activeCatObj];
    }
  }
  const filmOverflowCount = Math.max(0, allFilmCats.length - visibleFilmCats.length);

  main.innerHTML = `
    <section class="film-hero-section">
      <div class="container">
        <div class="film-hero-plate">
          <!-- Linocut & Zine Cinema Illustration (Right-Aligned behind STATISTIK SINEMA) -->
          <svg class="film-hero-art" viewBox="0 0 720 220" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
            <!-- Warm Ochre Sunburst Rays (top-right edge & lower-center starburst) -->
            <g stroke="var(--art-ochre)" stroke-width="1.35" stroke-linecap="round" opacity="0.72">
              <line x1="696" y1="22" x2="646" y2="2"/>
              <line x1="696" y1="22" x2="640" y2="26"/>
              <line x1="696" y1="22" x2="652" y2="52"/>
              <line x1="696" y1="22" x2="674" y2="68"/>
              <line x1="696" y1="22" x2="704" y2="66"/>
              <line x1="696" y1="22" x2="718" y2="44"/>

              <line x1="362" y1="168" x2="328" y2="148"/>
              <line x1="362" y1="168" x2="324" y2="170"/>
              <line x1="362" y1="168" x2="334" y2="192"/>
              <line x1="362" y1="168" x2="358" y2="202"/>
              <line x1="362" y1="168" x2="384" y2="196"/>
              <line x1="362" y1="168" x2="398" y2="174"/>
              <line x1="362" y1="168" x2="390" y2="146"/>
              <line x1="362" y1="168" x2="360" y2="132"/>
            </g>

            <!-- Network Constellation Lines & Warm Nodes -->
            <g stroke="var(--art-ink)" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.52">
              <path d="M52 152 L118 112 L182 146 L248 64 L334 102 L414 34 L518 72"/>
              <path d="M118 112 L162 48 L248 64 L292 174 L182 146"/>
              <path d="M334 102 L404 166 L518 72 L614 118"/>
              <path d="M248 64 L338 22 L414 34"/>
            </g>
            <g opacity="0.92">
              <circle cx="52" cy="152" r="3" fill="var(--art-olive)"/>
              <circle cx="118" cy="112" r="3.8" fill="var(--art-terra)"/>
              <circle cx="162" cy="48" r="3.4" fill="var(--art-ochre)"/>
              <circle cx="182" cy="146" r="3.8" fill="var(--art-ink)"/>
              <circle cx="248" cy="64" r="4.5" fill="var(--art-terra)"/>
              <circle cx="292" cy="174" r="3.6" fill="var(--art-olive)"/>
              <circle cx="338" cy="22" r="3.2" fill="var(--art-ochre)"/>
              <circle cx="334" cy="102" r="4.5" fill="var(--art-ochre)"/>
              <circle cx="414" cy="34" r="4.2" fill="var(--art-terra)"/>
              <circle cx="518" cy="72" r="4.2" fill="var(--art-olive)"/>
              <circle cx="614" cy="118" r="3.5" fill="var(--art-ochre)"/>
            </g>

            <!-- Upper-Right Stamped Celuloid Filmstrip Arch (x=276..690) -->
            <g opacity="0.94">
              <g transform="translate(284 12) rotate(12)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(316 20) rotate(18)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(349 27) rotate(6)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(382 23) rotate(-14)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(415 13) rotate(-16)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(448 8) rotate(-2)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(481 12) rotate(14)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(514 22) rotate(18)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(547 32) rotate(10)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(580 32) rotate(-8)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(613 24) rotate(-14)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-terra)" fill-opacity="0.72"/>
              </g>
              <g transform="translate(646 22) rotate(6)">
                <rect x="-15" y="-10.5" width="30" height="21" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6.5" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-5" width="24" height="10" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.72"/>
              </g>
            </g>

            <!-- Middle-Left Wavy Olive Celuloid Strip (curling beside STATISTIK SINEMA) -->
            <g opacity="0.9">
              <g transform="translate(210 100) rotate(-32)">
                <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
                <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(238 88) rotate(-4)">
                <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
                <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(268 92) rotate(18)">
                <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
                <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(298 100) rotate(6)">
                <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
                <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(328 96) rotate(-22)">
                <rect x="-14" y="-9.5" width="28" height="19" rx="1" fill="var(--art-ink)"/>
                <rect x="-10.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="-7.5" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-10.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="-2" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/><rect x="6.5" y="5.7" width="4" height="1.8" fill="var(--art-paper)"/>
                <rect x="-11" y="-4.5" width="22" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
            </g>

            <!-- Bottom Sweeping Ochre/Terracotta Filmstrip Ribbon (x=250..670) -->
            <g opacity="0.92">
              <g transform="translate(262 208) rotate(-8)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(294 202) rotate(-14)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(326 196) rotate(-6)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(358 197) rotate(6)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-olive)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(390 202) rotate(10)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(422 204) rotate(0)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-terra)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(454 198) rotate(-12)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(486 188) rotate(-16)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-terra)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(518 178) rotate(-12)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(550 174) rotate(-2)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-terra)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(582 178) rotate(10)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(614 182) rotate(4)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-terra)" fill-opacity="0.75"/>
              </g>
              <g transform="translate(646 178) rotate(-14)">
                <rect x="-15" y="-10" width="30" height="20" rx="1" fill="var(--art-ink)"/>
                <rect x="-11.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="-8" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="-8" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-11.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="-2" y="6" width="4.5" height="2" fill="var(--art-paper)"/><rect x="7.5" y="6" width="4.5" height="2" fill="var(--art-paper)"/>
                <rect x="-12" y="-4.5" width="24" height="9" rx="0.5" fill="var(--art-ochre)" fill-opacity="0.75"/>
              </g>
            </g>

            <!-- Vintage Spoked Cinema Film Reel Bottom-Right -->
            <g transform="translate(690 192)" opacity="0.88">
              <circle cx="0" cy="0" r="34" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="2.6"/>
              <circle cx="0" cy="0" r="27" stroke="var(--art-ink)" stroke-width="1.3" stroke-dasharray="4 3"/>
              <circle cx="0" cy="-15" r="6.8" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.4"/>
              <circle cx="14" cy="-4.5" r="6.8" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.4"/>
              <circle cx="9" cy="12" r="6.8" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.4"/>
              <circle cx="-9" cy="12" r="6.8" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.4"/>
              <circle cx="-14" cy="-4.5" r="6.8" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.4"/>
              <circle cx="0" cy="0" r="4.5" fill="var(--art-ink)"/>
            </g>

            <!-- Second Half-Reel Peeking Right Edge -->
            <g transform="translate(712 88)" opacity="0.68">
              <circle cx="0" cy="0" r="28" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="2.2"/>
              <circle cx="0" cy="-12" r="5.5" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.2"/>
              <circle cx="11" cy="5" r="5.5" fill="var(--art-ochre)" stroke="var(--art-ink)" stroke-width="1.2"/>
              <circle cx="-11" cy="5" r="5.5" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.2"/>
              <circle cx="0" cy="0" r="3.8" fill="var(--art-ink)"/>
            </g>

            <!-- Three Woodcut Open Books -->
            <g transform="translate(184 72) rotate(-14) scale(1.22)">
              <path d="M-24 -12 L0 -8 L24 -12 L24 14 L0 18 L-24 14 Z" fill="var(--art-terra)" stroke="var(--art-ink)" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M-20 -15 L0 -10 L0 13 L-20 10 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.35" stroke-linejoin="round"/>
              <path d="M20 -15 L0 -10 L0 13 L20 10 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.35" stroke-linejoin="round"/>
              <line x1="-15" y1="-7" x2="-4" y2="-4.5" stroke="var(--art-ink)" stroke-width="1.15"/>
              <line x1="-15" y1="-1" x2="-4" y2="1.5" stroke="var(--art-ink)" stroke-width="1.15"/>
              <line x1="4" y1="-4.5" x2="15" y2="-7" stroke="var(--art-ink)" stroke-width="1.15"/>
              <line x1="4" y1="1.5" x2="15" y2="-1" stroke="var(--art-ink)" stroke-width="1.15"/>
            </g>

            <g transform="translate(242 152) rotate(-12) scale(1.18)">
              <path d="M-22 -11 L0 -7 L22 -11 L22 13 L0 16 L-22 13 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M-18 -13.5 L0 -9 L0 11 L-18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <path d="M18 -13.5 L0 -9 L0 11 L18 8.5 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.3" stroke-linejoin="round"/>
              <line x1="-13" y1="-5" x2="-4" y2="-3" stroke="var(--art-ink)" stroke-width="1.1"/>
              <line x1="4" y1="-3" x2="13" y2="-5" stroke="var(--art-ink)" stroke-width="1.1"/>
            </g>

            <g transform="translate(402 68) rotate(12) scale(1.05)">
              <path d="M-21 -10 L0 -7 L21 -10 L21 12 L0 15 L-21 12 Z" fill="var(--art-olive)" stroke="var(--art-ink)" stroke-width="1.45" stroke-linejoin="round"/>
              <path d="M-17 -12.5 L0 -8.5 L0 10 L-17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
              <path d="M17 -12.5 L0 -8.5 L0 10 L17 8 Z" fill="var(--art-paper)" stroke="var(--art-ink)" stroke-width="1.25" stroke-linejoin="round"/>
              <line x1="-12" y1="-4.5" x2="-3.5" y2="-2.5" stroke="var(--art-ink)" stroke-width="1.05"/>
              <line x1="3.5" y1="-2.5" x2="12" y2="-4.5" stroke="var(--art-ink)" stroke-width="1.05"/>
            </g>

            <!-- Olive Botanical Leaf Sprigs -->
            <g stroke="var(--art-ink)" stroke-width="1.25" stroke-linecap="round">
              <path d="M126 24 Q174 38 232 22" fill="none"/>
              <path d="M148 30 Q144 16 156 14 Q160 24 148 30 Z" fill="var(--art-olive)"/>
              <path d="M172 32 Q180 43 191 37 Q186 27 172 32 Z" fill="var(--art-olive)"/>
              <path d="M200 28 Q199 15 211 13 Q214 22 200 28 Z" fill="var(--art-olive)"/>
              <path d="M232 22 Q242 15 246 23 Q238 29 232 22 Z" fill="var(--art-olive)"/>

              <path d="M365 204 Q420 172 486 180" fill="none"/>
              <path d="M390 190 Q384 175 396 170 Q403 181 390 190 Z" fill="var(--art-olive)"/>
              <path d="M416 183 Q425 194 436 187 Q429 176 416 183 Z" fill="var(--art-olive)"/>
              <path d="M444 179 Q444 165 456 164 Q458 175 444 179 Z" fill="var(--art-olive)"/>
              <path d="M470 179 Q478 190 488 183 Q482 173 470 179 Z" fill="var(--art-olive)"/>

              <path d="M622 14 Q650 28 678 18" fill="none"/>
              <path d="M640 21 Q638 9 649 8 Q652 16 640 21 Z" fill="var(--art-olive)"/>
              <path d="M662 22 Q668 32 676 27 Q671 18 662 22 Z" fill="var(--art-olive)"/>
            </g>

            <!-- Floating Zine Paper Scraps & 4-Point Sparkle Stars -->
            <g stroke="var(--art-ink)" stroke-width="1.2" stroke-linejoin="round">
              <g transform="translate(274 36) rotate(-16)">
                <rect x="-10" y="-6.5" width="20" height="13" rx="1.5" fill="var(--art-paper)"/>
                <line x1="-6" y1="-1.5" x2="6" y2="-1.5"/>
                <line x1="-6" y1="2.5" x2="3" y2="2.5"/>
              </g>
              <g transform="translate(418 118) rotate(18)">
                <rect x="-9" y="-5.5" width="18" height="11" rx="1.5" fill="var(--art-paper)"/>
                <line x1="-5" y1="-1" x2="5" y2="-1"/>
              </g>
            </g>
            <g fill="var(--art-ochre)">
              <path d="M294 116 L296.4 122.6 L303 125 L296.4 127.4 L294 134 L291.6 127.4 L285 125 L291.6 122.6 Z"/>
              <path d="M438 66 L440 72 L446 74 L440 76 L438 82 L436 76 L430 74 L436 72 Z" fill="var(--art-terra)"/>
              <path d="M148 82 L149.6 86.4 L154 88 L149.6 89.6 L148 94 L146.4 89.6 L142 88 L146.4 86.4 Z"/>
              <path d="M548 168 L549.6 172.4 L554 174 L549.6 175.6 L548 180 L546.4 175.6 L542 174 L546.4 172.4 Z" fill="var(--art-terra)"/>
            </g>
          </svg>

          <div class="pj-hero-2col film-hero-plate-inner">
            <div class="pj-hero-2col-left">
              <span class="eyebrow">${FL('ARSIP SINEMA & AUDIO-VISUAL • AKSES TERBUKA', 'CINEMA & AUDIO-VISUAL ARCHIVE • OPEN ACCESS')}</span>
              <h1 class="hero-title">${esc(getLang() === 'id' && br?.film_hero_title ? br.film_hero_title : FL('Katalog Film Pustaka Jaringan', 'Pustaka Jaringan Film Catalog'))}</h1>
              <p class="hero-lead">
                ${esc(
                  getLang() === 'id' && br?.film_hero_lead
                    ? br.film_hero_lead
                    : FL(
                        'Tonton film dokumenter, karya independen, rekaman diskusi, dan arsip audio-visual dari jejaring kolektif secara terbuka tanpa perlu login.',
                        'Watch documentary films, independent works, recorded forums, and audio-visual archives from the collective network freely without login.'
                      )
                )}
              </p>
            </div>

            <aside class="film-hero-stats-box" aria-label="${FL('Statistik Sinema', 'Cinema Statistics')}">
              <div class="film-hero-stats-title">${FL('STATISTIK SINEMA', 'CINEMA STATS')}</div>
              <div class="film-hero-stats-grid">
                <div class="film-hero-stat-tile">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="1"/><path d="M7 4v16"/><path d="M17 4v16"/></svg>
                  <strong>${totalFilmsAll} ${FL('Film', 'Films')}</strong>
                </div>
                <div class="film-hero-stat-tile">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/></svg>
                  <strong>${totalGenres} ${FL('Genre', 'Genres')}</strong>
                </div>
                <div class="film-hero-stat-tile">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>
                  <strong>${FL('Gratis & Terbuka', 'Free & Open')}</strong>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </section>

    <section class="container" id="film-catalog-section">
      <form class="search-panel" id="film-filter-form">
        <div class="film-search-row">
          <div class="film-search-field">
            <svg class="film-search-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
            </svg>
            <input type="search" name="q" class="text-input film-search-input" value="${esc(q)}" placeholder="${FL('Cari judul film, sutradara, negara, atau sinopsis...', 'Search film title, director, country, or synopsis...')}" autocomplete="off">
          </div>
          <button type="submit" class="btn btn-primary film-search-submit">${FL('Cari Film', 'Search Film')}</button>
          <button type="button" class="btn film-filter-toggle${advActiveCount > 0 ? ' has-active' : ''}" id="film-filter-toggle" aria-expanded="false" aria-controls="film-adv-drawer">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/>
              <line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/>
              <line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/>
              <line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>
            </svg>
            <span>${FL('Filter', 'Filters')}</span>
            ${advActiveCount > 0 ? `<span class="film-filter-badge">${advActiveCount}</span>` : ''}
            <svg class="film-filter-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
        </div>

        <div class="film-adv-drawer hidden" id="film-adv-drawer">
          <div class="film-adv-head">
            <span class="film-adv-title">${FL('Filter Lanjutan & Urutan', 'Advanced Filters & Sort')}</span>
            <button type="button" class="film-adv-close" id="film-adv-close" aria-label="${FL('Tutup filter', 'Close filters')}">×</button>
          </div>
          <div class="search-filters-row">
            <div class="filter-field">
              <label for="ff-cat">${FL('Genre / Kategori', 'Genre / Category')}</label>
              <select id="ff-cat" name="category" class="select-input">
                <option value="">${FL('Semua Genre', 'All Genres')}</option>
                ${catRes.categories
                  .map(
                    (c) => `<option value="${esc(c.slug)}" ${category === c.slug ? 'selected' : ''}>${esc(catLabel(c))} (${c.film_count})</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="filter-field">
              <label for="ff-year">${FL('Tahun Rilis', 'Release Year')}</label>
              <select id="ff-year" name="year" class="select-input">
                <option value="">${FL('Semua Tahun', 'All Years')}</option>
                ${filters.years.map((y) => `<option value="${y}" ${String(year) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}
              </select>
            </div>
            <div class="filter-field">
              <label for="ff-contrib">${FL('Kontributor / Kolektif', 'Contributor / Collective')}</label>
              <select id="ff-contrib" name="contributor" class="select-input">
                <option value="">${FL('Semua Kontributor', 'All Contributors')}</option>
                ${filters.contributors
                  .map((c) => `<option value="${esc(c)}" ${contributor === c ? 'selected' : ''}>${esc(c)}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="filter-field">
              <label for="ff-sort">${FL('Urutkan', 'Sort By')}</label>
              <select id="ff-sort" name="sort" class="select-input">
                <option value="newest" ${sort === 'newest' ? 'selected' : ''}>${FL('Terbaru', 'Newest')}</option>
                <option value="popular" ${sort === 'popular' ? 'selected' : ''}>${FL('Terpopuler (Dilihat)', 'Most Popular (Views)')}</option>
                <option value="alpha" ${sort === 'alpha' ? 'selected' : ''}>${FL('Abjad (A–Z)', 'Alphabetical (A–Z)')}</option>
              </select>
            </div>
          </div>
          <div class="film-adv-actions">
            <button type="button" class="btn film-reset-btn" id="film-adv-reset">${FL('Reset Filter', 'Reset Filters')}</button>
            <button type="submit" class="btn btn-primary">${FL('Terapkan Filter', 'Apply Filters')}</button>
          </div>
        </div>
      </form>

      <div class="pill-strip film-pill-strip">
        <button type="button" class="pill ${!category ? 'active' : ''}" data-film-cat="">${FL('Semua Film', 'All Films')} <span style="opacity:0.85;">(${totalFilmsAll})</span></button>
        ${visibleFilmCats
          .map(
            (c) => `
          <button type="button" class="pill ${category === c.slug ? 'active' : ''}" data-film-cat="${esc(c.slug)}">
            ${esc(catLabel(c))} <span style="opacity:0.7;">(${c.film_count})</span>
          </button>
        `
          )
          .join('')}
        ${
          filmOverflowCount > 0
            ? `
          <div class="cat-more-wrap" id="film-cat-more-wrap">
            <button type="button" class="pill cat-more-btn" id="film-cat-more-btn" aria-expanded="false" aria-haspopup="true">
              + ${FL('Lainnya', 'More')} (${filmOverflowCount}) ▾
            </button>
            <div class="cat-popover hidden" id="film-cat-popover" role="dialog" aria-label="${FL('Pilih genre film', 'Choose film genre')}">
              <div class="cat-popover-head">
                <input type="search" id="film-cat-search" class="text-input cat-popover-search" placeholder="${FL('Cari genre film...', 'Search film genres...')}" autocomplete="off">
              </div>
              <div class="cat-popover-list" id="film-cat-popover-list"></div>
              <div class="cat-popover-footer">
                <a href="/koleksi" data-link class="cat-popover-all-link">${FL('Lihat Indeks Lengkap', 'View Full Index')} (${allFilmCats.length}) →</a>
              </div>
            </div>
          </div>
        `
            : ''
        }
      </div>

      <div class="film-meta-bar">
        <div class="film-meta-left">
          <span>${
            totalNum === 0
              ? FL('Menampilkan <strong>0</strong> film', 'Showing <strong>0</strong> films')
              : FL(
                  `Menampilkan <strong>${startIdx}–${endIdx}</strong> dari <strong>${totalNum}</strong> film`,
                  `Showing <strong>${startIdx}–${endIdx}</strong> of <strong>${totalNum}</strong> films`
                )
          }</span>
          ${hasAnyFilter ? `<button type="button" class="film-meta-reset" id="film-meta-reset">× ${FL('Reset filter', 'Reset filters')}</button>` : ''}
        </div>
        <div class="film-meta-right">
          <button type="button" class="film-meta-sort-chip" id="film-meta-sort-btn" title="${FL('Ubah urutan atau filter', 'Change sort or filters')}">
            ${FL('Urutan:', 'Sort:')} <strong>${esc(activeSortLabel)}</strong> • ${FL('Hal.', 'Pg.')} <strong>${pageNum}/${totalPagesNum}</strong>
          </button>
        </div>
      </div>

      ${
        films.length === 0
          ? `
        <div class="empty-state">
          <h3>${FL('Belum ada film yang cocok', 'No matching films found')}</h3>
          <p>${FL('Coba ubah kata kunci pencarian atau setel ulang filter genre, tahun, dan kontributor.', 'Try adjusting your search keywords or resetting the genre, year, and contributor filters.')}</p>
          ${hasAnyFilter ? `<button type="button" class="btn btn-primary" id="film-empty-reset" style="margin-top:12px;">${FL('Reset Semua Filter', 'Reset All Filters')}</button>` : ''}
        </div>
      `
          : `<div class="film-grid">${films.map(renderFilmCard).join('')}</div>
             <div class="film-catalog-summary">
               <span class="film-summary-rays" aria-hidden="true">✦</span>
               <span>${FL(`Menampilkan ${startIdx}–${endIdx} dari ${totalNum} Film`, `Showing ${startIdx}–${endIdx} of ${totalNum} Films`)}</span>
               <span class="film-summary-rays" aria-hidden="true">✦</span>
             </div>`
      }

      ${renderFilmPagination(pagination, (p) => buildUrl('/film', { q, category, year, contributor, sort, page: p }), '#film-catalog-section')}
    </section>
  `;

  const form = document.getElementById('film-filter-form');
  const advDrawer = document.getElementById('film-adv-drawer');
  const filterToggleBtn = document.getElementById('film-filter-toggle');
  const advCloseBtn = document.getElementById('film-adv-close');
  const metaSortBtn = document.getElementById('film-meta-sort-btn');

  const toggleAdvDrawer = (forceState) => {
    if (!advDrawer || !filterToggleBtn) return false;
    const isCurrentlyHidden = advDrawer.classList.contains('hidden');
    const shouldOpen = typeof forceState === 'boolean' ? forceState : isCurrentlyHidden;
    advDrawer.classList.toggle('hidden', !shouldOpen);
    filterToggleBtn.setAttribute('aria-expanded', String(shouldOpen));
    return shouldOpen;
  };

  filterToggleBtn?.addEventListener('click', () => {
    toggleAdvDrawer();
  });

  advCloseBtn?.addEventListener('click', () => {
    toggleAdvDrawer(false);
    filterToggleBtn?.focus();
  });

  metaSortBtn?.addEventListener('click', () => {
    const opened = toggleAdvDrawer(true);
    if (opened) {
      document.getElementById('ff-sort')?.focus();
    }
  });

  const resetAllFilters = () => {
    navigate('/film', { scrollTarget: '#film-catalog-section' });
  };
  document.getElementById('film-adv-reset')?.addEventListener('click', resetAllFilters);
  document.getElementById('film-meta-reset')?.addEventListener('click', resetAllFilters);
  document.getElementById('film-empty-reset')?.addEventListener('click', resetAllFilters);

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
      }),
      { scrollTarget: '#film-catalog-section' }
    );
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    applyFilters();
  });
  form.querySelectorAll('select').forEach((sel) => sel.addEventListener('change', applyFilters));

  main.querySelectorAll('.pill-strip [data-film-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(
        buildUrl('/film', { q, category: btn.getAttribute('data-film-cat'), year, contributor, sort, page: 1 }),
        { scrollTarget: '#film-catalog-section' }
      );
    });
  });

  if (typeof activeFilmPopoverCleanup === 'function') {
    activeFilmPopoverCleanup();
    activeFilmPopoverCleanup = null;
  }

  if (filmOverflowCount > 0) {
    const moreWrap = document.getElementById('film-cat-more-wrap');
    const moreBtn = document.getElementById('film-cat-more-btn');
    const popover = document.getElementById('film-cat-popover');
    const popSearch = document.getElementById('film-cat-search');
    const popList = document.getElementById('film-cat-popover-list');

    const renderFilmPopoverList = (qStr = '') => {
      if (!popList) return;
      const qLower = qStr.trim().toLowerCase();
      const matched = allFilmCats.filter(
        (c) =>
          !qLower ||
          (c.name || '').toLowerCase().includes(qLower) ||
          (c.name_en || '').toLowerCase().includes(qLower)
      );
      if (matched.length === 0) {
        popList.innerHTML = `<div class="cat-popover-empty">${FL('Genre tidak ditemukan.', 'Genre not found.')}</div>`;
        return;
      }
      popList.innerHTML = matched
        .map(
          (c) => `
        <button type="button" class="cat-popover-item ${category === c.slug ? 'active' : ''}" data-pop-film-cat="${esc(c.slug)}">
          <span>${esc(catLabel(c))}</span>
          <span class="cat-popover-count">(${c.film_count})</span>
        </button>
      `
        )
        .join('');
      popList.querySelectorAll('[data-pop-film-cat]').forEach((itemBtn) => {
        itemBtn.addEventListener('click', () => {
          navigate(
            buildUrl('/film', { q, category: itemBtn.getAttribute('data-pop-film-cat'), year, contributor, sort, page: 1 }),
            { scrollTarget: '#film-catalog-section' }
          );
        });
      });
    };

    renderFilmPopoverList('');

    const closePop = () => {
      popover?.classList.add('hidden');
      moreBtn?.setAttribute('aria-expanded', 'false');
    };

    moreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const opening = popover.classList.contains('hidden');
      popover.classList.toggle('hidden', !opening);
      moreBtn.setAttribute('aria-expanded', String(opening));
      if (opening) popSearch?.focus();
    });

    popSearch?.addEventListener('input', (e) => renderFilmPopoverList(e.target.value));

    const onDocClick = (e) => {
      if (moreWrap && !moreWrap.contains(e.target)) closePop();
    };
    const onDocKey = (e) => {
      if (e.key === 'Escape') closePop();
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onDocKey);
    activeFilmPopoverCleanup = () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
    };
  }
}

function renderFilmPagination(pagination, urlFn, scrollTarget = '') {
  if (!pagination || pagination.totalPages <= 1) return '';
  const { page, totalPages } = pagination;
  const scrollAttr = scrollTarget ? ` data-scroll-target="${esc(scrollTarget)}"` : '';
  const items = [];
  if (page > 1) items.push(`<a href="${esc(urlFn(page - 1))}" data-link${scrollAttr} class="page-btn">← Sebelumnya</a>`);
  for (let p = 1; p <= totalPages; p++) {
    items.push(`<a href="${esc(urlFn(p))}" data-link${scrollAttr} class="page-btn ${p === page ? 'active' : ''}">${p}</a>`);
  }
  if (page < totalPages) items.push(`<a href="${esc(urlFn(page + 1))}" data-link${scrollAttr} class="page-btn">Berikutnya →</a>`);
  return `<nav class="pagination" aria-label="Navigasi halaman film">${items.join('')}</nav>`;
}

// ============================================================================
// FILM DETAIL PAGE (/film/:slug)
// ============================================================================
export async function renderFilmDetail(main, slug, { openShareModal, showToast } = {}) {
  main.innerHTML = `<div class="container" style="padding:40px 20px;color:var(--text-muted);">${FL('Memuat detail film...', 'Loading film details...')}</div>`;

  let res;
  try {
    res = await api.getFilm(slug);
  } catch (err) {
    main.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="empty-state">
          <h3>${FL('Film tidak ditemukan', 'Film not found')}</h3>
          <p>${esc(err.message)}</p>
          <a href="/film" data-link class="btn btn-primary" style="margin-top:12px;">${FL('Kembali ke Katalog Film', 'Back to Film Catalog')}</a>
        </div>
      </div>
    `;
    return;
  }

  const { film, related } = res;
  const poster = film.poster_path || `https://img.youtube.com/vi/${film.youtube_id}/hqdefault.jpg`;
  const siteName = getCachedBranding()?.site_name || 'Pustaka Jaringan';
  document.title = `${film.title}${film.year ? ` (${film.year})` : ''} | ${FL('Arsip Film', 'Film Archive')} — ${siteName}`;

  const metaItems = [
    {
      label: FL('Sutradara', 'Director'),
      val: film.director || FL('Independen', 'Independent'),
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    },
    {
      label: FL('Produser', 'Producer'),
      val: film.producer || '—',
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    },
    {
      label: FL('Tahun', 'Year'),
      val: film.year ? String(film.year) : '—',
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
    },
    {
      label: FL('Durasi', 'Duration'),
      val: film.duration_minutes ? `${film.duration_minutes} ${FL('menit', 'min')}` : '—',
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>',
    },
    {
      label: FL('Negara', 'Country'),
      val: film.country || '—',
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 4 9 14 14 0 0 1-4 9 14 14 0 0 1-4-9 14 14 0 0 1 4-9z"/></svg>',
    },
    {
      label: FL('Bahasa', 'Language'),
      val: langLabel(film.language) || '—',
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    },
    {
      label: FL('Tayangan', 'Views'),
      val: `${Number(film.views || 0).toLocaleString('id-ID')} ${FL('dilihat', 'views')}`,
      ico: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    },
  ];

  main.innerHTML = `
    <section class="film-detail-hero">
      <svg class="pj-hero-wm pj-hero-wm-film" viewBox="0 0 360 180" fill="none" aria-hidden="true">
        <path d="M10 130 Q100 40 200 110 T350 40" stroke="currentColor" stroke-width="26" fill="none"/>
        <path d="M10 130 Q100 40 200 110 T350 40" stroke="var(--bg)" stroke-width="14" stroke-dasharray="16 10" fill="none"/>
        <circle cx="310" cy="128" r="34" stroke="currentColor" stroke-width="4"/>
        <circle cx="310" cy="128" r="9" fill="currentColor"/>
      </svg>

      <div class="container film-detail-hero-inner">
        <div class="breadcrumb" style="margin:0 0 20px;">
          <a href="/" data-link>${FL('Beranda', 'Home')}</a> /
          <a href="/film" data-link>${FL('Film', 'Films')}</a> /
          <span>${esc(film.title)}</span>
        </div>

        <div class="film-detail-grid-12">
          <!-- Left Column (5/12): 16:9 Framed Thumbnail with Play Trigger -->
          <div class="film-detail-col-thumb">
            <a href="/film/${esc(film.slug)}/tonton" data-link class="film-detail-thumb-frame" aria-label="${FL('Tonton Film', 'Watch Film')} ${esc(film.title)}">
              <img src="${esc(poster)}" alt="Poster ${esc(film.title)}">
              <span class="film-detail-play-btn" aria-hidden="true">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><polygon points="8 5 20 12 8 19 8 5"/></svg>
              </span>
              ${film.duration_minutes ? `<span class="film-detail-dur-badge">${esc(film.duration_minutes)} ${FL('menit', 'min')}</span>` : ''}
            </a>
          </div>

          <!-- Right Column (7/12): Badges, Title, 2-Column Metadata Grid & Actions -->
          <div class="film-detail-col-meta">
            <div class="film-detail-badges">
              ${
                film.category_slug
                  ? `<a href="/film?category=${esc(film.category_slug)}" data-link class="film-genre-badge-terra">${esc(catLabel(film))}</a>`
                  : ''
              }
              ${
                film.uploaded_by
                  ? `<a href="/kolektif/${encodeURIComponent(film.uploaded_by)}" data-link class="film-collector-badge">${FL('Koleksi dari:', 'Collection by:')} <strong>${esc(film.uploaded_by)}</strong></a>`
                  : `<span class="film-collector-badge">${FL('Koleksi dari:', 'Collection by:')} <strong>${esc(siteName)}</strong></span>`
              }
            </div>

            <h1 class="film-detail-zine-title">${esc(film.title)}</h1>
            ${film.alt_title ? `<p class="film-detail-zine-alt">${esc(film.alt_title)}</p>` : ''}

            <div class="film-meta-grid-2">
              ${metaItems
                .map(
                  (m) => `
                <div class="film-meta-cell">
                  <span class="film-meta-ico" aria-hidden="true">${m.ico}</span>
                  <div class="film-meta-kv">
                    <span class="film-meta-k">${esc(m.label)}</span>
                    <strong class="film-meta-v">${esc(m.val)}</strong>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>

            <div class="film-detail-actions">
              <a href="/film/${esc(film.slug)}/tonton" data-link class="btn film-watch-btn">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                <span>${FL('TONTON FILM', 'WATCH FILM')}</span>
              </a>
              <button type="button" class="btn film-share-copy-btn" id="film-share-btn">
                <span aria-hidden="true">↗</span>
                <span id="film-share-btn-label">${FL('BAGIKAN', 'SHARE')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Tabs: Info / Sinopsis & Kru & Produksi -->
    <section class="container" style="margin-top:28px;">
      <div class="pustaka-tabs-bar" style="margin-top:0;" role="tablist">
        <button type="button" role="tab" aria-selected="true" class="pustaka-tab-btn active" data-film-tab="synopsis">${FL('INFO / SINOPSIS', 'INFO / SYNOPSIS')}</button>
        <button type="button" role="tab" aria-selected="false" class="pustaka-tab-btn" data-film-tab="crew">${FL('KRU & PRODUKSI', 'CREW & PRODUCTION')}</button>
      </div>

      <article class="film-zine-panel" id="film-tab-synopsis">
        <h2>${FL('Sinopsis & Detail Film', 'Synopsis & Film Details')}</h2>
        <p class="detail-description" style="white-space:pre-line;margin:0;">
          ${esc(film.synopsis || FL('Belum ada sinopsis untuk film ini.', 'No synopsis available for this film yet.'))}
        </p>
      </article>

      <article class="film-zine-panel hidden" id="film-tab-crew">
        <h2>${FL('Kru & Produksi', 'Crew & Production')}</h2>
        <dl class="detail-meta-list" style="margin-bottom:16px;">
          <div class="detail-meta-item"><dt>${FL('Sutradara', 'Director')}</dt><dd>${esc(film.director || '-')}</dd></div>
          <div class="detail-meta-item"><dt>${FL('Produser', 'Producer')}</dt><dd>${esc(film.producer || '-')}</dd></div>
          <div class="detail-meta-item"><dt>${FL('Negara', 'Country')}</dt><dd>${esc(film.country || '-')}</dd></div>
          <div class="detail-meta-item"><dt>${FL('Bahasa', 'Language')}</dt><dd>${esc(langLabel(film.language))}</dd></div>
          <div class="detail-meta-item"><dt>${FL('Tahun Rilis', 'Release Year')}</dt><dd>${esc(film.year || '-')}</dd></div>
          <div class="detail-meta-item"><dt>${FL('Koleksi Dari', 'Collection By')}</dt><dd>${esc(film.uploaded_by || siteName)}</dd></div>
        </dl>
        ${
          film.crew_notes
            ? `<div class="excerpt-box" style="margin-top:0;"><h3>${FL('Catatan Kru & Kredit Tambahan', 'Crew Notes & Additional Credits')}</h3><p>${esc(film.crew_notes)}</p></div>`
            : `<p style="color:var(--text-muted);margin:0;">${FL('Tidak ada catatan kru tambahan.', 'No additional crew notes.')}</p>`
        }
      </article>

      ${
        related && related.length > 0
          ? `
        <h2 class="section-heading" style="margin-top:36px;">${FL('Film Terkait', 'Related Films')}</h2>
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
      tabBtns.forEach((b) => {
        const isAct = b === btn;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', String(isAct));
      });
      synPanel.classList.toggle('hidden', target !== 'synopsis');
      crewPanel.classList.toggle('hidden', target !== 'crew');
    });
  });

  // Copy link with instant feedback + record share
  const shareBtn = document.getElementById('film-share-btn');
  const shareLabel = document.getElementById('film-share-btn-label');
  if (shareBtn && shareLabel) {
    let resetTimer = 0;
    shareBtn.addEventListener('click', async () => {
      const url = `${window.location.origin}/film/${encodeURIComponent(film.slug)}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const tmp = document.createElement('input');
        tmp.value = url;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
      }
      api.shareFilm(film.slug).catch(() => {});
      clearTimeout(resetTimer);
      shareBtn.classList.add('is-copied');
      shareLabel.textContent = FL('✓ TAUTAN DISALIN!', '✓ LINK COPIED!');
      if (typeof showToast === 'function') {
        showToast(FL('Tautan film disalin ke papan klip!', 'Film link copied to clipboard!'));
      }
      resetTimer = setTimeout(() => {
        shareBtn.classList.remove('is-copied');
        shareLabel.textContent = FL('BAGIKAN', 'SHARE');
      }, 2000);
    });
  }
}

let activeCinemaCleanup = null;
let activeFilmPopoverCleanup = null;

export function cleanupFilmPlayer() {
  if (typeof activeCinemaCleanup === 'function') {
    activeCinemaCleanup();
    activeCinemaCleanup = null;
  }
  if (typeof activeFilmPopoverCleanup === 'function') {
    activeFilmPopoverCleanup();
    activeFilmPopoverCleanup = null;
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
