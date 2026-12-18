import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { db, getSetting } from '../db.js';
import { CONFIG, resolveUploadPath } from '../config.js';
import { createAnonymousVisitorHash, getSession } from '../auth.js';
import { copyrightReportSchema, formatZodError, sanitizePlainText } from '../security.js';

const router = express.Router();

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSafeSnippet(text, query) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  if (!source) return '';
  const terms = String(query || '')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (terms.length === 0) return escapeHtml(source.slice(0, 180));

  const lower = source.toLowerCase();
  let matchIdx = -1;
  for (const t of terms) {
    const idx = lower.indexOf(t.toLowerCase());
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }

  const start = matchIdx === -1 ? 0 : Math.max(0, matchIdx - 70);
  const end = Math.min(source.length, start + 210);
  let slice = source.slice(start, end);
  if (start > 0) slice = '…' + slice;
  if (end < source.length) slice = slice + '…';

  let safe = escapeHtml(slice);
  for (const t of terms) {
    const escapedTerm = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escapedTerm})`, 'gi');
    safe = safe.replace(re, '<mark>$1</mark>');
  }
  return safe;
}

function toFtsQuery(raw) {
  const tokens = String(raw || '')
    .trim()
    .replace(/["'*()[\]{}:^~]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

function safeJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

// GET /api/branding (Public Website Header, Footer & Branding Settings)
router.get('/branding', (_req, res) => {
  res.json({
    site_name: getSetting('site_name', 'Pustaka Jaringan'),
    site_tagline: getSetting('site_tagline', 'Arsip Digital Jejaring Perpustakaan Jalanan'),
    site_tagline_en: getSetting('site_tagline_en', 'Street Library Network Digital Archive'),
    site_logo: getSetting('site_logo', '/assets/logo-pustaka-jaringan.jpg') || '/assets/logo-pustaka-jaringan.jpg',
    hero_banner: getSetting('hero_banner', '/assets/logo-pustaka-jaringan.jpg') || '/assets/logo-pustaka-jaringan.jpg',
    accent_color: getSetting('accent_color', ''),
    header_announcement: getSetting('header_announcement', ''),
    header_announcement_en: getSetting('header_announcement_en', ''),
    header_show_search: getSetting('header_show_search', '1') !== '0',
    header_show_portal: getSetting('header_show_portal', '1') !== '0',
    header_nav: safeJson(
      getSetting('header_nav_json', '["home","films","collections","collectives","about","library"]'),
      ['home', 'films', 'collections', 'collectives', 'about', 'library']
    ),
    footer_brand: getSetting('footer_brand', getSetting('site_name', 'Pustaka Jaringan')),
    footer_subbrand: getSetting('footer_subbrand', 'Ruang Arsip Digital & Kolektif Literasi Terbuka'),
    footer_subbrand_en: getSetting('footer_subbrand_en', 'Open Digital Archive & Literacy Collective'),
    footer_desc: getSetting(
      'footer_desc',
      'Dirawat mandiri oleh jejaring perpustakaan jalanan, taman baca swadaya, dan pegiat literasi untuk melestarikan bacaan dan sinema independen secara terbuka. Tanpa sekat komersial, tanpa batas akses.'
    ),
    footer_desc_en: getSetting(
      'footer_desc_en',
      'Independently maintained by street library networks, grassroots reading spaces, and literacy activists to preserve independent reading and cinema openly. Non-commercial, unrestricted access.'
    ),
    footer_stamp: getSetting('footer_stamp', 'Dirawat dengan cinta, bukan milik negara'),
    footer_stamp_en: getSetting('footer_stamp_en', 'Cared for with love, not state-owned'),
    footer_copyright: getSetting(
      'footer_copyright',
      '© Pustaka Jaringan — Dari Jalanan untuk Pengetahuan Publik. Bebas digandakan dan disebarluaskan untuk kepentingan non-komersial.'
    ),
    footer_copyright_en: getSetting(
      'footer_copyright_en',
      '© Pustaka Jaringan — From the Streets for Public Knowledge. Free to copy and share for non-commercial purposes.'
    ),
    footer_show_ribbon: getSetting('footer_show_ribbon', '1') !== '0',
    footer_show_stats: getSetting('footer_show_stats', '1') !== '0',
    footer_links: safeJson(getSetting('footer_links_json', '[]'), []),
    hero_eyebrow: getSetting('hero_eyebrow', 'ARSIP TERBUKA • TANPA BATAS KOMERSIAL'),
    hero_title: getSetting('hero_title', 'Ruang baca kolektif untuk literatur yang tak boleh hilang.'),
    hero_lead: getSetting(
      'hero_lead',
      'Jelajahi, baca daring, dengarkan, dan unduh buku, zine, serta dokumentasi lapangan dari perpustakaan jalanan dan kolektif arsip.'
    ),
    film_hero_title: getSetting('film_hero_title', 'Katalog Film Pustaka Jaringan'),
    film_hero_lead: getSetting(
      'film_hero_lead',
      'Tonton dokumenter lapangan, film independen, rekaman diskusi, dan arsip sejarah audio-visual dari kolektif tanpa perlu login.'
    ),
    seo_description: getSetting(
      'seo_description',
      'Pustaka Jaringan — Ruang arsip digital bersama dari jejaring perpustakaan jalanan untuk koleksi e-book, zine, dan film dokumenter/independen secara terbuka.'
    ),
    contact_email: getSetting('contact_email', process.env.CONTACT_EMAIL || 'redaksi@pustakajaringan.id'),
    about_eyebrow: getSetting('about_eyebrow', 'TENTANG PLATFORM • OPEN ACCESS'),
    about_title: getSetting('about_title', 'Tentang Pustaka Jaringan'),
    about_lead: getSetting(
      'about_lead',
      'Ruang arsip digital bersama yang dikelola oleh jejaring teman-teman perpustakaan jalanan dan pegiat literasi untuk merawat bacaan dan sinema independen secara terbuka.'
    ),
    about_body: getSetting(
      'about_body',
      'Pustaka Jaringan adalah inisiatif arsip digital kolaboratif yang lahir dan dikelola bersama oleh jejaring teman-teman perpustakaan jalanan, taman baca swadaya, serta pegiat literasi lintas kota. Platform ini hadir untuk menghubungkan rak-rak buku jalanan, zine fotokopian, catatan lapangan, dan dokumentasi audio-visual agar tidak hilang ditelan waktu maupun terbatasi oleh sekat ruang geografis.\n\nTujuan utama kami adalah menyediakan akses terbuka (open access) bagi siapa saja—tanpa akun wajib dan tanpa pagar komersial—untuk membaca berbagai koleksi buku, zine, dan arsip dalam pembaca 3D Flipbook responsif, serta menonton film dokumenter dan sinema independen. Di saat yang sama, platform ini menjadi wadah pendokumentasian kolektif tempat setiap komunitas dapat menerbitkan dan merawat koleksinya secara mandiri.'
    ),
    about_copyright_title: getSetting('about_copyright_title', 'Hak Cipta & Koreksi'),
    about_copyright_box: getSetting(
      'about_copyright_box',
      'Kami menyadari bahwa kekeliruan terkait status lisensi maupun hak cipta bisa saja terjadi pada konten yang termuat di situs kami. Jika Anda menemukan hal tersebut, kami sangat terbuka dan berkomitmen penuh untuk segera menangani setiap laporan yang kami terima.'
    ),
    about_colophon_title: getSetting('about_colophon_title', 'Pustaka Jaringan — ruang arsip digital bersama non-komersial.'),
    about_colophon_text: getSetting(
      'about_colophon_text',
      'Hak cipta (termasuk hak moral) atas pengelolaan, penyuntingan, tata letak, hasil digitalisasi, dan desain situs ini, kecuali dinyatakan sebaliknya, kami tiadakan. Semua publikasi yang ditampilkan di sini tetap menjadi milik pencipta, penerbit, dan kontributor masing-masing. Jika terdapat kekeliruan atau keberatan mengenai hak atas karya, hubungi kami di'
    ),
    about_join_title: getSetting('about_join_title', 'Gabung Jejaring'),
    about_join_text: getSetting(
      'about_join_text',
      'Punya koleksi perpustakaan jalanan atau film independen yang ingin didigitalisasi? Kirim pesan ke email kami untuk mulai mengelola arsip bersama.'
    ),
    home_featured_enabled: getSetting('home_featured_enabled', '1') !== '0',
    home_featured_title: getSetting('home_featured_title', 'Buku Pilihan & Terpopuler'),
    home_featured_mode: getSetting('home_featured_mode', 'hybrid'),
    home_featured_limit: Number(getSetting('home_featured_limit', '8')) || 8,
    home_featured_book_ids: safeJson(getSetting('home_featured_book_ids', '[]'), []),
    home_films_enabled: getSetting('home_films_enabled', '1') !== '0',
    home_films_title: getSetting('home_films_title', 'Film Pilihan & Terpopuler'),
    home_films_mode: getSetting('home_films_mode', 'popular'),
    home_films_limit: Number(getSetting('home_films_limit', '4')) || 4,
    home_featured_film_ids: safeJson(getSetting('home_featured_film_ids', '[]'), []),
    home_default_sort: getSetting('home_default_sort', 'newest'),
  });
});

// GET /api/home-showcase (Curated / Popular Books & Films shelves for Homepage)
router.get('/home-showcase', (_req, res) => {
  const featuredEnabled = getSetting('home_featured_enabled', '1') !== '0';
  const featuredTitle = getSetting('home_featured_title', 'Buku Pilihan & Terpopuler');
  const featuredMode = getSetting('home_featured_mode', 'hybrid'); // hybrid | curated | popular
  const featuredLimit = Math.min(16, Math.max(4, Number(getSetting('home_featured_limit', '8')) || 8));
  const curatedBookIds = safeJson(getSetting('home_featured_book_ids', '[]'), [])
    .map(Number)
    .filter((n) => !Number.isNaN(n) && n > 0);

  let featuredBooks = [];
  if (featuredEnabled) {
    const bookSelect = `
      SELECT b.id, b.slug, b.title, b.author, b.year, b.language, b.cover_path,
             b.file_type, b.page_count, b.views, b.readers, b.downloads, b.shares,
             b.source_collective, b.uploaded_by, b.created_at,
             c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
      FROM books b
      LEFT JOIN categories c ON c.id = b.category_id
      WHERE b.status = 'publik'
    `;

    const picked = [];
    const seenIds = new Set();

    if ((featuredMode === 'curated' || featuredMode === 'hybrid') && curatedBookIds.length > 0) {
      const placeholders = curatedBookIds.map(() => '?').join(',');
      const rows = db.prepare(`${bookSelect} AND b.id IN (${placeholders})`).all(...curatedBookIds);
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const id of curatedBookIds) {
        if (picked.length >= featuredLimit) break;
        const row = byId.get(id);
        if (row && !seenIds.has(row.id)) {
          picked.push({ ...row, is_curated: true });
          seenIds.add(row.id);
        }
      }
    }

    if (featuredMode === 'popular' || featuredMode === 'hybrid' || (featuredMode === 'curated' && picked.length === 0)) {
      const remaining = featuredLimit - picked.length;
      if (remaining > 0) {
        const popRows = db.prepare(`${bookSelect} ORDER BY b.views DESC, b.readers DESC, b.id DESC LIMIT ?`).all(featuredLimit + picked.length);
        for (const row of popRows) {
          if (picked.length >= featuredLimit) break;
          if (!seenIds.has(row.id)) {
            picked.push({ ...row, is_curated: false });
            seenIds.add(row.id);
          }
        }
      }
    }
    featuredBooks = picked;
  }

  const filmsEnabled = getSetting('home_films_enabled', '1') !== '0';
  const filmsTitle = getSetting('home_films_title', 'Film Pilihan & Terpopuler');
  const filmsMode = getSetting('home_films_mode', 'popular'); // popular | newest | curated | hybrid
  const filmsLimit = Math.min(12, Math.max(2, Number(getSetting('home_films_limit', '4')) || 4));
  const curatedFilmIds = safeJson(getSetting('home_featured_film_ids', '[]'), [])
    .map(Number)
    .filter((n) => !Number.isNaN(n) && n > 0);

  let featuredFilms = [];
  if (filmsEnabled) {
    const filmSelect = `
      SELECT f.*, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
      FROM films f
      LEFT JOIN categories c ON c.id = f.category_id
      WHERE f.status = 'publik'
    `;
    const pickedFilms = [];
    const seenFilmIds = new Set();

    if ((filmsMode === 'curated' || filmsMode === 'hybrid') && curatedFilmIds.length > 0) {
      const placeholders = curatedFilmIds.map(() => '?').join(',');
      const rows = db.prepare(`${filmSelect} AND f.id IN (${placeholders})`).all(...curatedFilmIds);
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const id of curatedFilmIds) {
        if (pickedFilms.length >= filmsLimit) break;
        const row = byId.get(id);
        if (row && !seenFilmIds.has(row.id)) {
          pickedFilms.push({ ...row, is_curated: true });
          seenFilmIds.add(row.id);
        }
      }
    }

    if (pickedFilms.length < filmsLimit) {
      const orderSql = filmsMode === 'newest' ? 'f.created_at DESC, f.id DESC' : 'f.views DESC, f.id DESC';
      const rows = db.prepare(`${filmSelect} ORDER BY ${orderSql} LIMIT ?`).all(filmsLimit + pickedFilms.length);
      for (const row of rows) {
        if (pickedFilms.length >= filmsLimit) break;
        if (!seenFilmIds.has(row.id)) {
          pickedFilms.push({ ...row, is_curated: false });
          seenFilmIds.add(row.id);
        }
      }
    }
    featuredFilms = pickedFilms;
  }

  res.json({
    books_shelf: {
      enabled: featuredEnabled,
      title: featuredTitle,
      mode: featuredMode,
      limit: featuredLimit,
      items: featuredBooks,
    },
    films_shelf: {
      enabled: filmsEnabled,
      title: filmsTitle,
      mode: filmsMode,
      limit: filmsLimit,
      items: featuredFilms,
    },
    default_sort: getSetting('home_default_sort', 'newest'),
  });
});

// POST /api/reports/copyright (Public copyright correction / takedown request form)
router.post('/reports/copyright', (req, res) => {
  const parsed = copyrightReportSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  const reporterName = sanitizePlainText(parsed.data.reporter_name, 120);
  const reporterEmail = sanitizePlainText(parsed.data.reporter_email, 160);
  const contentTitle = sanitizePlainText(parsed.data.content_title, 200);
  const contentUrl = sanitizePlainText(parsed.data.content_url || '', 300);
  const reason = sanitizePlainText(parsed.data.reason, 2000);

  db.prepare(`
    INSERT INTO copyright_reports (reporter_name, reporter_email, content_url, content_title, reason)
    VALUES (?, ?, ?, ?, ?)
  `).run(reporterName, reporterEmail, contentUrl, contentTitle, reason);

  res.status(201).json({
    ok: true,
    message: 'Terima kasih. Laporan koreksi hak cipta Anda telah kami terima dan akan segera ditindaklanjuti oleh tim redaksi Pustaka Jaringan.',
  });
});

// GET /api/collectives (Public directory of Master & Child collectives — no private info exposed)
router.get('/collectives', (_req, res) => {
  const rows = db.prepare(`
    WITH all_names AS (
      SELECT name FROM admins WHERE is_active = 1
      UNION
      SELECT uploaded_by AS name FROM books WHERE status = 'publik' AND uploaded_by != ''
      UNION
      SELECT uploaded_by AS name FROM films WHERE status = 'publik' AND uploaded_by != ''
    )
    SELECT
      n.name,
      COALESCE((SELECT a.avatar_path FROM admins a WHERE a.name = n.name LIMIT 1), '') AS avatar_path,
      COALESCE((SELECT a.bio FROM admins a WHERE a.name = n.name LIMIT 1), '') AS bio,
      COALESCE((SELECT a.instagram_url FROM admins a WHERE a.name = n.name LIMIT 1), '') AS instagram_url,
      COALESCE((SELECT a.threads_url FROM admins a WHERE a.name = n.name LIMIT 1), '') AS threads_url,
      COALESCE((SELECT a.role FROM admins a WHERE a.name = n.name LIMIT 1), 'child') AS role,
      (SELECT COUNT(*) FROM books b WHERE b.status = 'publik' AND b.uploaded_by = n.name) AS book_count,
      (SELECT COUNT(*) FROM films f WHERE f.status = 'publik' AND f.uploaded_by = n.name) AS film_count,
      (SELECT COUNT(*) FROM sketches s WHERE s.status = 'publik' AND s.uploaded_by = n.name) AS sketch_count,
      (SELECT COALESCE(SUM(views), 0) FROM books b WHERE b.status = 'publik' AND b.uploaded_by = n.name) +
      (SELECT COALESCE(SUM(views), 0) FROM films f WHERE f.status = 'publik' AND f.uploaded_by = n.name) AS total_views
    FROM all_names n
    WHERE n.name IS NOT NULL AND TRIM(n.name) != ''
    ORDER BY
      CASE WHEN role = 'master' THEN 0 ELSE 1 END ASC,
      total_views DESC,
      (book_count + film_count + sketch_count) DESC,
      LOWER(n.name) ASC
  `).all();

  const collectives = rows.map((r) => ({
    ...r,
    total_items: Number(r.book_count || 0) + Number(r.film_count || 0) + Number(r.sketch_count || 0),
  }));

  res.json({ collectives });
});

// GET /api/collectives/:name (All public Books, Films & Sketches published by a specific collective)
router.get('/collectives/:name', (req, res) => {
  const name = decodeURIComponent(String(req.params.name || '')).trim();
  if (!name) return res.status(400).json({ error: 'Nama kolektif tidak valid.' });

  const adminInfo = db
    .prepare('SELECT id, name, avatar_path, bio, instagram_url, threads_url, role, featured_order_json FROM admins WHERE LOWER(name) = LOWER(?) LIMIT 1')
    .get(name);
  const canonicalName = adminInfo?.name || name;

  const rawBooks = db.prepare(`
    SELECT
      b.id, b.slug, b.title, b.author, b.year, b.language, b.description,
      b.cover_path, b.file_type, b.page_count, b.views, b.readers, b.uploaded_by, b.created_at,
      c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
    FROM books b
    LEFT JOIN categories c ON c.id = b.category_id
    WHERE b.status = 'publik' AND LOWER(b.uploaded_by) = LOWER(?)
    ORDER BY b.created_at DESC, b.id DESC
  `).all(canonicalName);

  const rawFilms = db.prepare(`
    SELECT
      f.id, f.slug, f.title, f.director, f.year, f.duration_minutes, f.country,
      f.poster_path, f.youtube_id, f.views, f.uploaded_by, f.created_at,
      c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
    FROM films f
    LEFT JOIN categories c ON c.id = f.category_id
    WHERE f.status = 'publik' AND LOWER(f.uploaded_by) = LOWER(?)
    ORDER BY f.created_at DESC, f.id DESC
  `).all(canonicalName);

  const rawSketches = db.prepare(`
    SELECT
      s.id, s.slug, s.title, s.artist, s.image_path, s.description, s.views, s.downloads, s.uploaded_by, s.created_at,
      c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
    FROM sketches s
    LEFT JOIN categories c ON c.id = s.category_id
    WHERE s.status = 'publik' AND LOWER(s.uploaded_by) = LOWER(?)
    ORDER BY s.created_at DESC, s.id DESC
  `).all(canonicalName);

  if (!adminInfo && rawBooks.length === 0 && rawFilms.length === 0 && rawSketches.length === 0) {
    return res.status(404).json({ error: 'Kolektif tidak ditemukan.' });
  }

  const featuredList = safeJson(adminInfo?.featured_order_json || '[]', []);
  const rankMap = new Map();
  if (Array.isArray(featuredList)) {
    featuredList.forEach((entry, idx) => {
      if (entry && ['book', 'film', 'sketch'].includes(entry.type) && Number(entry.id) > 0) {
        rankMap.set(`${entry.type}:${Number(entry.id)}`, idx);
      }
    });
  }

  const sortByCollectiveOrder = (items, type) => {
    const tagged = items.map((item) => {
      const rank = rankMap.get(`${type}:${item.id}`);
      return {
        ...item,
        item_type: type,
        collective_rank: rank !== undefined ? rank : null,
        is_collective_featured: rank !== undefined,
      };
    });
    return tagged.sort((a, b) => {
      if (a.collective_rank !== null && b.collective_rank !== null) return a.collective_rank - b.collective_rank;
      if (a.collective_rank !== null) return -1;
      if (b.collective_rank !== null) return 1;
      return 0; // preserve SQL ORDER BY created_at DESC, id DESC
    });
  };

  const books = sortByCollectiveOrder(rawBooks, 'book');
  const films = sortByCollectiveOrder(rawFilms, 'film');
  const sketches = sortByCollectiveOrder(rawSketches, 'sketch');

  const totalViews =
    books.reduce((sum, b) => sum + Number(b.views || 0), 0) +
    films.reduce((sum, f) => sum + Number(f.views || 0), 0) +
    sketches.reduce((sum, s) => sum + Number(s.views || 0), 0);

  const gallery = adminInfo?.id
    ? db
        .prepare(
          `SELECT id, image_path, caption, event_date, sort_order, created_at
           FROM collective_photos
           WHERE admin_id = ? AND is_archived = 0
           ORDER BY sort_order ASC, id DESC
           LIMIT 10`
        )
        .all(adminInfo.id)
    : [];

  res.json({
    collective: {
      name: canonicalName,
      avatar_path: adminInfo?.avatar_path || '',
      bio: adminInfo?.bio || '',
      instagram_url: adminInfo?.instagram_url || '',
      threads_url: adminInfo?.threads_url || '',
      role: adminInfo?.role || 'child',
      book_count: books.length,
      film_count: films.length,
      sketch_count: sketches.length,
      gallery_count: gallery.length,
      total_items: books.length + films.length + sketches.length,
      total_views: totalViews,
    },
    books,
    films,
    sketches,
    gallery,
  });
});

// GET /api/stats/summary
router.get('/stats/summary', (_req, res) => {
  const summary = db.prepare(`
    SELECT
      COUNT(*) AS total_books,
      COALESCE(SUM(views), 0) AS total_views,
      COALESCE(SUM(readers), 0) AS total_readers,
      COALESCE(SUM(downloads), 0) AS total_downloads,
      COALESCE(SUM(shares), 0) AS total_shares
    FROM books
    WHERE status = 'publik'
  `).get();

  const filmSummary = db.prepare(`
    SELECT
      COUNT(*) AS total_films,
      COALESCE(SUM(views), 0) AS total_film_views
    FROM films
    WHERE status = 'publik'
  `).get();

  const catCount = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get().cnt;
  const collectives = db.prepare(`
    SELECT COUNT(DISTINCT name) AS cnt FROM (
      SELECT uploaded_by AS name FROM books WHERE status = 'publik' AND uploaded_by != ''
      UNION
      SELECT uploaded_by AS name FROM films WHERE status = 'publik' AND uploaded_by != ''
    )
  `).get().cnt;

  const totalCollectives = db.prepare(`
    SELECT COUNT(DISTINCT name) AS cnt FROM (
      SELECT name FROM admins WHERE is_active = 1
      UNION
      SELECT uploaded_by AS name FROM books WHERE status = 'publik' AND uploaded_by != ''
      UNION
      SELECT uploaded_by AS name FROM films WHERE status = 'publik' AND uploaded_by != ''
    )
    WHERE name IS NOT NULL AND TRIM(name) != ''
  `).get().cnt;

  const activeAdmins = db.prepare('SELECT COUNT(*) AS cnt FROM admins WHERE is_active = 1').get().cnt;

  res.json({
    ...summary,
    ...filmSummary,
    total_categories: catCount,
    total_collectives: totalCollectives,
    active_collectives: collectives,
    active_admins: activeAdmins,
  });
});

// GET /api/categories (?type=book|film|sketch)
router.get('/categories', (req, res) => {
  const type = String(req.query.type || '').trim();
  const whereType = ['book', 'film', 'sketch'].includes(type) ? `WHERE c.type = ?` : '';
  const params = ['book', 'film', 'sketch'].includes(type) ? [type] : [];

  const categories = db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM books b WHERE b.category_id = c.id AND b.status = 'publik') AS book_count,
      (SELECT COUNT(*) FROM films f WHERE f.category_id = c.id AND f.status = 'publik') AS film_count,
      (SELECT COUNT(*) FROM sketches s WHERE s.category_id = c.id AND s.status = 'publik') AS sketch_count
    FROM categories c
    ${whereType}
    ORDER BY c.type ASC, c.sort_order ASC, c.name ASC
  `).all(...params);

  res.json({ categories });
});

// ==========================================
// BOOKS PUBLIC API
// ==========================================

router.get('/books', (req, res) => {
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const year = req.query.year ? Number(req.query.year) : null;
  const language = String(req.query.language || '').trim().toLowerCase();
  const contributor = String(req.query.contributor || '').trim();
  const sort = String(req.query.sort || 'newest');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
  const offset = (page - 1) * limit;

  const conditions = [`b.status = 'publik'`];
  const params = [];

  if (category) {
    if (/^\d+$/.test(category)) {
      conditions.push('b.category_id = ?');
      params.push(Number(category));
    } else {
      conditions.push('c.slug = ?');
      params.push(category);
    }
  }
  if (year && !Number.isNaN(year)) {
    conditions.push('b.year = ?');
    params.push(year);
  }
  if (language) {
    conditions.push('LOWER(b.language) = ?');
    params.push(language);
  }
  if (contributor) {
    conditions.push('(b.uploaded_by = ? OR b.source_collective = ?)');
    params.push(contributor, contributor);
  }

  const starredBookIds = safeJson(getSetting('home_featured_book_ids', '[]'), [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const starredBookSet = new Set(starredBookIds);
  const bookStarOrder =
    starredBookIds.length > 0
      ? `CASE b.id ${starredBookIds.map((id, idx) => `WHEN ${id} THEN ${idx}`).join(' ')} ELSE 999999 END ASC, `
      : '';

  let orderBy = `${bookStarOrder}b.created_at DESC, b.id DESC`;
  if (sort === 'popular') orderBy = `${bookStarOrder}b.views DESC, b.readers DESC, b.id DESC`;
  else if (sort === 'alpha') orderBy = `${bookStarOrder}LOWER(b.title) ASC`;

  let rows = [];
  let total = 0;

  if (q) {
    const ftsQuery = toFtsQuery(q);
    let usedFts = false;
    if (ftsQuery) {
      try {
        const whereSql = conditions.join(' AND ');
        total = db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM books_fts f
          JOIN books b ON b.id = f.rowid
          LEFT JOIN categories c ON c.id = b.category_id
          WHERE books_fts MATCH ? AND ${whereSql}
        `).get(ftsQuery, ...params).cnt;

        if (total > 0) {
          usedFts = true;
          const rankOrder = sort === 'newest' ? 'bm25(books_fts), b.created_at DESC' : orderBy;
          rows = db.prepare(`
            SELECT
              b.id, b.slug, b.title, b.author, b.year, b.language, b.description,
              b.cover_path, b.file_type, b.file_size, b.page_count,
              b.views, b.readers, b.downloads, b.shares, b.source_collective, b.uploaded_by, b.created_at,
              b.full_text,
              c.id AS category_id, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
            FROM books_fts f
            JOIN books b ON b.id = f.rowid
            LEFT JOIN categories c ON c.id = b.category_id
            WHERE books_fts MATCH ? AND ${whereSql}
            ORDER BY ${rankOrder}
            LIMIT ? OFFSET ?
          `).all(ftsQuery, ...params, limit, offset);
        }
      } catch {
        usedFts = false;
      }
    }

    if (!usedFts) {
      const like = `%${q}%`;
      const likeWhere = [
        ...conditions,
        '(b.title LIKE ? OR b.author LIKE ? OR b.description LIKE ? OR b.full_text LIKE ? OR b.uploaded_by LIKE ?)',
      ].join(' AND ');
      const likeParams = [...params, like, like, like, like, like];
      total = db
        .prepare(`SELECT COUNT(*) AS cnt FROM books b LEFT JOIN categories c ON c.id = b.category_id WHERE ${likeWhere}`)
        .get(...likeParams).cnt;
      rows = db
        .prepare(`
          SELECT
            b.id, b.slug, b.title, b.author, b.year, b.language, b.description,
            b.cover_path, b.file_type, b.file_size, b.page_count,
            b.views, b.readers, b.downloads, b.shares, b.source_collective, b.uploaded_by, b.created_at,
            b.full_text,
            c.id AS category_id, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
          FROM books b
          LEFT JOIN categories c ON c.id = b.category_id
          WHERE ${likeWhere}
          ORDER BY ${orderBy}
          LIMIT ? OFFSET ?
        `)
        .all(...likeParams, limit, offset);
    }
  } else {
    const whereSql = conditions.join(' AND ');
    total = db
      .prepare(`SELECT COUNT(*) AS cnt FROM books b LEFT JOIN categories c ON c.id = b.category_id WHERE ${whereSql}`)
      .get(...params).cnt;
    rows = db
      .prepare(`
        SELECT
          b.id, b.slug, b.title, b.author, b.year, b.language, b.description,
          b.cover_path, b.file_type, b.file_size, b.page_count,
          b.views, b.readers, b.downloads, b.shares, b.source_collective, b.uploaded_by, b.created_at,
          c.id AS category_id, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
        FROM books b
        LEFT JOIN categories c ON c.id = b.category_id
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
      `)
      .all(...params, limit, offset);
  }

  const books = rows.map((row) => {
    let snippetHtml = '';
    let matchSource = '';
    if (q) {
      const qLower = q.toLowerCase();
      if (row.full_text && row.full_text.toLowerCase().includes(qLower)) {
        snippetHtml = buildSafeSnippet(row.full_text, q);
        matchSource = 'content';
      } else if (row.description && row.description.toLowerCase().includes(qLower)) {
        snippetHtml = buildSafeSnippet(row.description, q);
        matchSource = 'description';
      } else {
        snippetHtml = buildSafeSnippet(row.full_text || row.description || '', q);
        matchSource = 'metadata';
      }
    }
    const { full_text, ...cleanBook } = row;
    return { ...cleanBook, is_starred: starredBookSet.has(row.id), snippetHtml, matchSource };
  });

  const years = db
    .prepare(`SELECT DISTINCT year FROM books WHERE status = 'publik' AND year IS NOT NULL ORDER BY year DESC`)
    .all()
    .map((r) => r.year);
  const languages = db
    .prepare(`SELECT DISTINCT LOWER(language) AS language FROM books WHERE status = 'publik' ORDER BY language ASC`)
    .all()
    .map((r) => r.language);
  const contributors = db
    .prepare(`SELECT DISTINCT uploaded_by FROM books WHERE status = 'publik' AND uploaded_by != '' ORDER BY uploaded_by ASC`)
    .all()
    .map((r) => r.uploaded_by);

  res.json({
    books,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    filters: { years, languages, contributors },
  });
});

function findBook(slugOrId, allowNonPublic = false) {
  const isNum = /^\d+$/.test(String(slugOrId));
  return db
    .prepare(`
      SELECT b.*, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
      FROM books b
      LEFT JOIN categories c ON c.id = b.category_id
      WHERE ${isNum ? 'b.id = ?' : 'b.slug = ?'}
      ${allowNonPublic ? '' : "AND b.status = 'publik'"}
    `)
    .get(isNum ? Number(slugOrId) : String(slugOrId));
}

router.get('/books/:slugOrId', (req, res) => {
  const session = getSession(req.cookies?.[CONFIG.COOKIE_NAME]);
  const isAdmin = Boolean(session && !session.pending_2fa);
  const book = findBook(req.params.slugOrId, isAdmin);
  if (!book) return res.status(404).json({ error: 'Buku tidak ditemukan.' });

  if (req.query.noTrack !== '1' && book.status === 'publik') {
    db.prepare('UPDATE books SET views = views + 1 WHERE id = ?').run(book.id);
    book.views += 1;
  }

  let pages = [];
  try {
    pages = JSON.parse(book.pages_json || '[]');
  } catch {}

  const related = db.prepare(`
    SELECT b.id, b.slug, b.title, b.author, b.year, b.language, b.cover_path,
           b.page_count, b.views, b.readers, b.uploaded_by, c.name AS category_name, c.name_en AS category_name_en
    FROM books b
    LEFT JOIN categories c ON c.id = b.category_id
    WHERE b.status = 'publik' AND b.id != ? AND (b.category_id = ? OR ? IS NULL)
    ORDER BY b.views DESC
    LIMIT 4
  `).all(book.id, book.category_id, book.category_id);

  const { full_text, pages_json, ...cleanBook } = book;
  res.json({ book: { ...cleanBook, pages }, related });
});

router.post('/books/:slugOrId/read', (req, res) => {
  const book = findBook(req.params.slugOrId, false);
  if (!book) return res.status(404).json({ error: 'Buku tidak ditemukan.' });

  const { dayKey, visitorHash } = createAnonymousVisitorHash(req);
  try {
    const info = db
      .prepare(`INSERT OR IGNORE INTO anonymous_stats_dedupe (book_id, event_type, visitor_hash, day_key) VALUES (?, 'read', ?, ?)`)
      .run(book.id, visitorHash, dayKey);
    if (info.changes > 0) {
      db.prepare('UPDATE books SET readers = readers + 1 WHERE id = ?').run(book.id);
      book.readers += 1;
    }
  } catch {}

  res.json({ readers: book.readers, views: book.views });
});

router.post('/books/:slugOrId/share', (req, res) => {
  const book = findBook(req.params.slugOrId, false);
  if (!book) return res.status(404).json({ error: 'Buku tidak ditemukan.' });
  db.prepare('UPDATE books SET shares = shares + 1 WHERE id = ?').run(book.id);
  res.json({ shares: book.shares + 1 });
});

router.get('/books/:slugOrId/download', (req, res) => {
  const session = getSession(req.cookies?.[CONFIG.COOKIE_NAME]);
  const isAdmin = Boolean(session && !session.pending_2fa);
  const book = findBook(req.params.slugOrId, isAdmin);
  if (!book) return res.status(404).json({ error: 'Buku tidak ditemukan.' });

  const fullPath = resolveUploadPath(book.file_path);
  if (!fullPath || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Berkas dokumen tidak ditemukan di penyimpanan.' });
  }

  db.prepare('UPDATE books SET downloads = downloads + 1 WHERE id = ?').run(book.id);
  const ext = book.file_type === 'epub' ? 'epub' : 'pdf';
  res.download(fullPath, `${book.slug}.${ext}`);
});

// ==========================================
// FILMS PUBLIC API (YouTube Embed Collection)
// ==========================================

router.get('/films', (req, res) => {
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const year = req.query.year ? Number(req.query.year) : null;
  const language = String(req.query.language || '').trim().toLowerCase();
  const contributor = String(req.query.contributor || '').trim();
  const sort = String(req.query.sort || 'newest');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
  const offset = (page - 1) * limit;

  const conditions = [`f.status = 'publik'`];
  const params = [];

  if (category) {
    if (/^\d+$/.test(category)) {
      conditions.push('f.category_id = ?');
      params.push(Number(category));
    } else {
      conditions.push('c.slug = ?');
      params.push(category);
    }
  }
  if (year && !Number.isNaN(year)) {
    conditions.push('f.year = ?');
    params.push(year);
  }
  if (language) {
    conditions.push('LOWER(f.language) = ?');
    params.push(language);
  }
  if (contributor) {
    conditions.push('f.uploaded_by = ?');
    params.push(contributor);
  }

  const starredFilmIds = safeJson(getSetting('home_featured_film_ids', '[]'), [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const starredFilmSet = new Set(starredFilmIds);
  const filmStarOrder =
    starredFilmIds.length > 0
      ? `CASE f.id ${starredFilmIds.map((id, idx) => `WHEN ${id} THEN ${idx}`).join(' ')} ELSE 999999 END ASC, `
      : '';

  let orderBy = `${filmStarOrder}f.created_at DESC, f.id DESC`;
  if (sort === 'popular') orderBy = `${filmStarOrder}f.views DESC, f.id DESC`;
  else if (sort === 'alpha') orderBy = `${filmStarOrder}LOWER(f.title) ASC`;

  let rows = [];
  let total = 0;

  if (q) {
    const ftsQuery = toFtsQuery(q);
    let usedFts = false;
    if (ftsQuery) {
      try {
        const whereSql = conditions.join(' AND ');
        total = db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM films_fts ft
          JOIN films f ON f.id = ft.rowid
          LEFT JOIN categories c ON c.id = f.category_id
          WHERE films_fts MATCH ? AND ${whereSql}
        `).get(ftsQuery, ...params).cnt;

        if (total > 0) {
          usedFts = true;
          const rankOrder = sort === 'newest' ? 'bm25(films_fts), f.created_at DESC' : orderBy;
          rows = db.prepare(`
            SELECT f.*,
              c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
            FROM films_fts ft
            JOIN films f ON f.id = ft.rowid
            LEFT JOIN categories c ON c.id = f.category_id
            WHERE films_fts MATCH ? AND ${whereSql}
            ORDER BY ${rankOrder}
            LIMIT ? OFFSET ?
          `).all(ftsQuery, ...params, limit, offset);
        }
      } catch {
        usedFts = false;
      }
    }

    if (!usedFts) {
      const like = `%${q}%`;
      const likeWhere = [
        ...conditions,
        '(f.title LIKE ? OR f.alt_title LIKE ? OR f.director LIKE ? OR f.producer LIKE ? OR f.synopsis LIKE ? OR f.country LIKE ? OR f.uploaded_by LIKE ?)',
      ].join(' AND ');
      const likeParams = [...params, like, like, like, like, like, like, like];
      total = db
        .prepare(`SELECT COUNT(*) AS cnt FROM films f LEFT JOIN categories c ON c.id = f.category_id WHERE ${likeWhere}`)
        .get(...likeParams).cnt;
      rows = db
        .prepare(`
          SELECT f.*,
            c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
          FROM films f
          LEFT JOIN categories c ON c.id = f.category_id
          WHERE ${likeWhere}
          ORDER BY ${orderBy}
          LIMIT ? OFFSET ?
        `)
        .all(...likeParams, limit, offset);
    }
  } else {
    const whereSql = conditions.join(' AND ');
    total = db
      .prepare(`SELECT COUNT(*) AS cnt FROM films f LEFT JOIN categories c ON c.id = f.category_id WHERE ${whereSql}`)
      .get(...params).cnt;
    rows = db
      .prepare(`
        SELECT f.*,
          c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
        FROM films f
        LEFT JOIN categories c ON c.id = f.category_id
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT ? OFFSET ?
      `)
      .all(...params, limit, offset);
  }

  const films = rows.map((f) => ({
    ...f,
    is_starred: starredFilmSet.has(f.id),
    snippetHtml: q ? buildSafeSnippet(f.synopsis || `${f.title} ${f.director}`, q) : '',
  }));

  const years = db
    .prepare(`SELECT DISTINCT year FROM films WHERE status = 'publik' AND year IS NOT NULL ORDER BY year DESC`)
    .all()
    .map((r) => r.year);
  const languages = db
    .prepare(`SELECT DISTINCT LOWER(language) AS language FROM films WHERE status = 'publik' ORDER BY language ASC`)
    .all()
    .map((r) => r.language);
  const contributors = db
    .prepare(`SELECT DISTINCT uploaded_by FROM films WHERE status = 'publik' AND uploaded_by != '' ORDER BY uploaded_by ASC`)
    .all()
    .map((r) => r.uploaded_by);

  res.json({
    films,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    filters: { years, languages, contributors },
  });
});

function findFilm(slugOrId, allowNonPublic = false) {
  const isNum = /^\d+$/.test(String(slugOrId));
  return db
    .prepare(`
      SELECT f.*, c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
      FROM films f
      LEFT JOIN categories c ON c.id = f.category_id
      WHERE ${isNum ? 'f.id = ?' : 'f.slug = ?'}
      ${allowNonPublic ? '' : "AND f.status = 'publik'"}
    `)
    .get(isNum ? Number(slugOrId) : String(slugOrId));
}

router.get('/films/:slugOrId', (req, res) => {
  const session = getSession(req.cookies?.[CONFIG.COOKIE_NAME]);
  const isAdmin = Boolean(session && !session.pending_2fa);
  const film = findFilm(req.params.slugOrId, isAdmin);
  if (!film) return res.status(404).json({ error: 'Film tidak ditemukan.' });

  const related = db.prepare(`
    SELECT f.id, f.slug, f.title, f.director, f.year, f.duration_minutes, f.country,
           f.poster_path, f.views, f.uploaded_by, c.name AS category_name, c.name_en AS category_name_en
    FROM films f
    LEFT JOIN categories c ON c.id = f.category_id
    WHERE f.status = 'publik' AND f.id != ? AND (f.category_id = ? OR ? IS NULL)
    ORDER BY f.views DESC
    LIMIT 4
  `).all(film.id, film.category_id, film.category_id);

  res.json({ film, related });
});

// POST /api/films/:slugOrId/watch (Auto +1 view each time watch page opens)
router.post('/films/:slugOrId/watch', (req, res) => {
  const film = findFilm(req.params.slugOrId, false);
  if (!film) return res.status(404).json({ error: 'Film tidak ditemukan.' });
  db.prepare('UPDATE films SET views = views + 1 WHERE id = ?').run(film.id);
  res.json({ views: film.views + 1 });
});

router.post('/films/:slugOrId/share', (req, res) => {
  const film = findFilm(req.params.slugOrId, false);
  if (!film) return res.status(404).json({ error: 'Film tidak ditemukan.' });
  db.prepare('UPDATE films SET shares = shares + 1 WHERE id = ?').run(film.id);
  res.json({ shares: film.shares + 1 });
});

// ==========================================
// SKETSA MEWARNAI (COLORING SKETCHES) PUBLIC API
// ==========================================

router.get('/sketches', (req, res) => {
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || '').trim();
  const contributor = String(req.query.contributor || '').trim();
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
  const offset = (page - 1) * limit;

  const conditions = [`s.status = 'publik'`];
  const params = [];

  if (category) {
    if (/^\d+$/.test(category)) {
      conditions.push('s.category_id = ?');
      params.push(Number(category));
    } else {
      conditions.push('c.slug = ?');
      params.push(category);
    }
  }
  if (contributor) {
    conditions.push('s.uploaded_by = ?');
    params.push(contributor);
  }
  if (q) {
    conditions.push('(s.title LIKE ? OR s.artist LIKE ? OR s.description LIKE ? OR s.uploaded_by LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const total = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sketches s LEFT JOIN categories c ON c.id = s.category_id ${whereClause}`)
    .get(...params).cnt;

  const sketches = db
    .prepare(`
      SELECT s.id, s.slug, s.title, s.artist, s.category_id, s.image_path, s.description,
             s.views, s.downloads, s.uploaded_by, s.created_at,
             c.slug AS category_slug, c.name AS category_name, c.name_en AS category_name_en
      FROM sketches s
      LEFT JOIN categories c ON c.id = s.category_id
      ${whereClause}
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, limit, offset);

  res.json({
    sketches,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

router.post('/sketches/:slugOrId/view', (req, res) => {
  const isNum = /^\d+$/.test(String(req.params.slugOrId));
  const row = db
    .prepare(`SELECT id, views FROM sketches WHERE status = 'publik' AND ${isNum ? 'id = ?' : 'slug = ?'}`)
    .get(isNum ? Number(req.params.slugOrId) : String(req.params.slugOrId));
  if (!row) return res.status(404).json({ error: 'Sketsa tidak ditemukan.' });
  db.prepare('UPDATE sketches SET views = views + 1 WHERE id = ?').run(row.id);
  res.json({ views: row.views + 1 });
});

router.get('/sketches/:slugOrId/download', (req, res) => {
  const isNum = /^\d+$/.test(String(req.params.slugOrId));
  const row = db
    .prepare(`SELECT id, slug, title, image_path FROM sketches WHERE status = 'publik' AND ${isNum ? 'id = ?' : 'slug = ?'}`)
    .get(isNum ? Number(req.params.slugOrId) : String(req.params.slugOrId));
  if (!row) return res.status(404).json({ error: 'Sketsa tidak ditemukan.' });

  const filePath = resolveUploadPath(row.image_path);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Berkas gambar tidak ditemukan di server.' });
  }
  db.prepare('UPDATE sketches SET downloads = downloads + 1 WHERE id = ?').run(row.id);
  res.download(filePath, `${row.slug || 'sketsa-mewarnai'}.jpg`);
});

// ==========================================
// PUBLIC DONATE / QRIS & TRANSPARENCY LEDGER
// ==========================================

router.get('/donations', (_req, res) => {
  const donations = db
    .prepare('SELECT id, donor_name, amount, donation_date, note, created_at FROM donations ORDER BY donation_date DESC, id DESC')
    .all();
  const totalAmount = donations.reduce((sum, d) => sum + Number(d.amount || 0), 0);

  res.json({
    title: getSetting('donate_title', 'Dukung Pustaka Jaringan'),
    title_en: getSetting('donate_title_en', 'Support Pustaka Jaringan'),
    description: getSetting(
      'donate_desc',
      'Donasi kolektif digunakan secara transparan untuk biaya server, digitalisasi arsip perpustakaan jalanan, dan pengadaan bahan bacaan terbuka.'
    ),
    description_en: getSetting(
      'donate_desc_en',
      'Collective donations transparently fund server infrastructure, street library digitization, and open-access reading materials.'
    ),
    qris_image: getSetting('donate_qris_image', ''),
    qris_note: getSetting(
      'donate_qris_note',
      'Pindai kode QRIS di atas melalui aplikasi e-wallet atau mobile banking pilihan Anda.'
    ),
    qris_note_en: getSetting(
      'donate_qris_note_en',
      'Scan the QRIS code above using any Indonesian mobile banking or e-wallet app, or download the QRIS image.'
    ),
    total_amount: totalAmount,
    donor_count: donations.length,
    donations,
  });
});

// ==========================================
// PUBLIC BACKGROUND MUSIC CURRENT TRACK
// ==========================================

router.get('/music/current', (_req, res) => {
  const enabled = getSetting('music_enabled', '1') !== '0';
  const autoplay = getSetting('music_autoplay', '0') === '1';
  const rawMode = getSetting('music_play_mode', 'shuffle');
  const play_mode = ['shuffle', 'sequential', 'single'].includes(rawMode) ? rawMode : 'shuffle';
  const tracks = db
    .prepare('SELECT id, title, artist, file_path, is_active FROM music_tracks ORDER BY sort_order ASC, is_active DESC, id DESC')
    .all();
  const track = tracks.find((t) => t.is_active) || tracks[0] || null;
  res.json({ enabled, autoplay, play_mode, track, tracks });
});

export default router;
