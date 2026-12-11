import { CONFIG } from './config.js';
import { db, getSetting } from './db.js';

export function getPublicOrigin(req) {
  const configured = String(CONFIG.SITE_URL || '').replace(/\/$/, '');
  const isLocalConfigured = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured);
  if (CONFIG.NODE_ENV === 'production' && configured && !isLocalConfigured) {
    return configured;
  }
  return `${req.protocol}://${req.get('host')}`;
}

export function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escAttr(str) {
  return escHtml(str);
}

export function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateMeta(str, max = 160) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function absUrl(origin, p) {
  const raw = String(p || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

function safeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildRobotsTxt(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/admin',
    'Disallow: /pustaka',
    'Disallow: /cari',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapXml(origin) {
  const books = db
    .prepare(`SELECT slug, title, cover_path, updated_at FROM books WHERE status = 'publik' ORDER BY updated_at DESC`)
    .all();
  const films = db
    .prepare(`SELECT slug, title, poster_path, updated_at FROM films WHERE status = 'publik' ORDER BY updated_at DESC`)
    .all();
  const categories = db.prepare('SELECT slug, name FROM categories ORDER BY name ASC').all();
  const collectives = db
    .prepare(`
      SELECT DISTINCT name FROM (
        SELECT name FROM admins WHERE is_active = 1
        UNION
        SELECT uploaded_by AS name FROM books WHERE status = 'publik' AND uploaded_by != ''
        UNION
        SELECT uploaded_by AS name FROM films WHERE status = 'publik' AND uploaded_by != ''
      )
      WHERE name IS NOT NULL AND TRIM(name) != ''
      ORDER BY name ASC
    `)
    .all();

  const urls = [
    { loc: `${origin}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${origin}/film`, changefreq: 'daily', priority: '0.9' },
    { loc: `${origin}/koleksi`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/kolektif`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${origin}/about`, changefreq: 'monthly', priority: '0.7' },
    { loc: `${origin}/donate`, changefreq: 'monthly', priority: '0.6' },
    ...categories.map((c) => ({
      loc: `${origin}/koleksi/${encodeURIComponent(c.slug)}`,
      changefreq: 'weekly',
      priority: '0.7',
    })),
    ...collectives.map((c) => ({
      loc: `${origin}/kolektif/${encodeURIComponent(c.name)}`,
      changefreq: 'weekly',
      priority: '0.7',
    })),
    ...books.map((b) => ({
      loc: `${origin}/buku/${encodeURIComponent(b.slug)}`,
      lastmod: (b.updated_at || '').slice(0, 10),
      changefreq: 'weekly',
      priority: '0.9',
      image: b.cover_path ? absUrl(origin, b.cover_path) : '',
      imageTitle: b.title || '',
    })),
    ...films.map((f) => ({
      loc: `${origin}/film/${encodeURIComponent(f.slug)}`,
      lastmod: (f.updated_at || '').slice(0, 10),
      changefreq: 'weekly',
      priority: '0.9',
      image: f.poster_path ? absUrl(origin, f.poster_path) : '',
      imageTitle: f.title || '',
    })),
  ];

  const entries = urls
    .map((u) => {
      const lines = ['  <url>', `    <loc>${escXml(u.loc)}</loc>`];
      if (u.lastmod) lines.push(`    <lastmod>${escXml(u.lastmod)}</lastmod>`);
      if (u.changefreq) lines.push(`    <changefreq>${escXml(u.changefreq)}</changefreq>`);
      if (u.priority) lines.push(`    <priority>${escXml(u.priority)}</priority>`);
      if (u.image) {
        lines.push('    <image:image>');
        lines.push(`      <image:loc>${escXml(u.image)}</image:loc>`);
        if (u.imageTitle) lines.push(`      <image:title>${escXml(u.imageTitle)}</image:title>`);
        lines.push('    </image:image>');
      }
      lines.push('  </url>');
      return lines.join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    entries,
    '</urlset>',
  ].join('\n');
}

function buildBreadcrumb(origin, items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url ? absUrl(origin, item.url) : undefined,
    })),
  };
}

function renderListLinks(items, basePrefix) {
  if (!items.length) return '';
  return `<ul>${items
    .map((item) => `<li><a href="${escAttr(`${basePrefix}${item.slug}`)}">${escHtml(item.label)}</a></li>`)
    .join('')}</ul>`;
}

export function buildPageSeo(req) {
  const origin = getPublicOrigin(req);
  const siteName = getSetting('site_name', 'Pustaka Jaringan');
  const siteTagline = getSetting('site_tagline', 'Arsip Digital Jejaring Perpustakaan Jalanan');
  const siteLogo = getSetting('site_logo', '/assets/logo-pustaka-jaringan.jpg') || '/assets/logo-pustaka-jaringan.jpg';
  const defaultDesc = truncateMeta(
    getSetting(
      'seo_description',
      'Pustaka Jaringan — Ruang arsip digital bersama dari jejaring perpustakaan jalanan untuk koleksi e-book, zine, dan film dokumenter/independen secara terbuka.'
    )
  );
  const googleVerification = String(
    process.env.GOOGLE_SITE_VERIFICATION || getSetting('google_site_verification', '') || ''
  ).trim();

  let status = 200;
  let robots = 'index, follow, max-image-preview:large, max-snippet:-1';
  let ogType = 'website';
  let canonicalPath = req.path || '/';
  let metaTitle = `${siteName}${siteTagline ? ` — ${siteTagline}` : ''}`;
  let metaDesc = defaultDesc;
  let metaImage = absUrl(origin, siteLogo);
  let keywords = `${siteName}, perpustakaan jalanan, arsip digital, buku gratis, e-book, zine, film dokumenter, literasi kolektif`;
  let jsonLdGraph = null;
  let ssrHtml = '';

  const reqPath = req.path || '/';
  const bookMatch = reqPath.match(/^\/(?:buku|baca)\/([^/]+)\/?$/);
  const filmMatch = reqPath.match(/^\/film\/([^/]+?)(?:\/tonton)?\/?$/);
  const collectionMatch = reqPath.match(/^\/koleksi\/([^/]+)\/?$/);
  const collectiveMatch = reqPath.match(/^\/kolektif\/([^/]+)\/?$/);

  if (reqPath === '/' || reqPath === '') {
    const latestBooks = db
      .prepare(`SELECT slug, title, author FROM books WHERE status = 'publik' ORDER BY created_at DESC LIMIT 12`)
      .all();
    const latestFilms = db
      .prepare(`SELECT slug, title FROM films WHERE status = 'publik' ORDER BY created_at DESC LIMIT 6`)
      .all();
    const categories = db.prepare('SELECT slug, name FROM categories ORDER BY sort_order ASC, name ASC LIMIT 12').all();

    jsonLdGraph = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: siteName,
          description: defaultDesc,
          url: `${origin}/`,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${origin}/cari?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
        {
          '@type': 'Organization',
          name: siteName,
          url: `${origin}/`,
          logo: absUrl(origin, siteLogo),
          description: defaultDesc,
        },
        latestBooks.length > 0
          ? {
              '@type': 'ItemList',
              name: `Koleksi Buku Terbaru — ${siteName}`,
              itemListElement: latestBooks.map((b, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                url: `${origin}/buku/${encodeURIComponent(b.slug)}`,
                name: b.title,
              })),
            }
          : null,
      ].filter(Boolean),
    };

    ssrHtml = `<section class="container" style="padding:32px 24px">
      <h1>${escHtml(siteName)} — ${escHtml(siteTagline)}</h1>
      <p>${escHtml(defaultDesc)}</p>
      <nav aria-label="Katalog Publik">
        <h2>Buku &amp; Zine Terbaru</h2>
        ${renderListLinks(
          latestBooks.map((b) => ({ slug: encodeURIComponent(b.slug), label: `${b.title} — ${b.author}` })),
          '/buku/'
        )}
        <h2>Film Dokumenter &amp; Independen</h2>
        ${renderListLinks(
          latestFilms.map((f) => ({ slug: encodeURIComponent(f.slug), label: f.title })),
          '/film/'
        )}
        <h2>Kategori &amp; Koleksi</h2>
        ${renderListLinks(
          categories.map((c) => ({ slug: encodeURIComponent(c.slug), label: c.name })),
          '/koleksi/'
        )}
        <p><a href="/kolektif">Direktori Kolektif Kontributor</a> · <a href="/about">Tentang ${escHtml(siteName)}</a></p>
      </nav>
    </section>`;
  } else if (bookMatch) {
    let slug = bookMatch[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {}
    const isReader = reqPath.startsWith('/baca/');
    const book = db
      .prepare(
        `SELECT b.slug, b.title, b.author, b.year, b.language, b.description, b.cover_path,
                b.page_count, b.file_type, b.source_collective, b.uploaded_by, b.created_at, b.updated_at,
                c.name AS category_name, c.slug AS category_slug
         FROM books b
         LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.slug = ? AND b.status = 'publik'`
      )
      .get(slug);

    if (!book) {
      status = 404;
      robots = 'noindex, follow';
      metaTitle = `Buku Tidak Ditemukan | ${siteName}`;
      metaDesc = `Halaman buku yang Anda cari tidak tersedia di ${siteName}.`;
      ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Buku Tidak Ditemukan</h1><p><a href="/">Kembali ke Beranda ${escHtml(siteName)}</a></p></section>`;
    } else {
      canonicalPath = `/buku/${encodeURIComponent(book.slug)}`;
      if (isReader) robots = 'noindex, follow';
      ogType = 'book';
      metaTitle = isReader ? `Baca ${book.title} — ${book.author} | ${siteName}` : `${book.title} — ${book.author} | ${siteName}`;
      metaDesc = truncateMeta(
        book.description ||
          `Baca online dan unduh ${book.title} karya ${book.author}${book.category_name ? ` (${book.category_name})` : ''} secara gratis dan terbuka di ${siteName}.`
      );
      metaImage = book.cover_path ? absUrl(origin, book.cover_path) : absUrl(origin, siteLogo);
      keywords = [
        book.title,
        book.author,
        book.category_name,
        book.source_collective || book.uploaded_by,
        'e-book gratis',
        'baca online',
        siteName,
      ]
        .filter(Boolean)
        .join(', ');

      const publisherName = book.source_collective || book.uploaded_by || siteName;
      const crumbs = [{ name: 'Beranda', url: '/' }];
      if (book.category_name && book.category_slug) {
        crumbs.push({ name: book.category_name, url: `/koleksi/${encodeURIComponent(book.category_slug)}` });
      }
      crumbs.push({ name: book.title, url: canonicalPath });

      jsonLdGraph = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Book',
            name: book.title,
            author: { '@type': 'Person', name: book.author },
            datePublished: book.year ? String(book.year) : undefined,
            dateModified: book.updated_at || undefined,
            inLanguage: book.language || 'id',
            genre: book.category_name || undefined,
            numberOfPages: Number(book.page_count) > 0 ? Number(book.page_count) : undefined,
            image: metaImage || undefined,
            description: metaDesc,
            url: `${origin}${canonicalPath}`,
            bookFormat: 'https://schema.org/EBook',
            isAccessibleForFree: true,
            publisher: { '@type': 'Organization', name: publisherName },
            offers: {
              '@type': 'Offer',
              price: '0',
              priceCurrency: 'IDR',
              availability: 'https://schema.org/InStock',
            },
          },
          buildBreadcrumb(origin, crumbs),
        ],
      };

      ssrHtml = `<article class="container" style="padding:32px 24px">
        <h1>${escHtml(book.title)}</h1>
        <p>Penulis: ${escHtml(book.author)}${book.year ? ` · Tahun: ${escHtml(book.year)}` : ''}${book.category_name ? ` · Kategori: <a href="/koleksi/${escAttr(encodeURIComponent(book.category_slug))}">${escHtml(book.category_name)}</a>` : ''}</p>
        ${book.uploaded_by ? `<p>Kontributor: <a href="/kolektif/${escAttr(encodeURIComponent(book.uploaded_by))}">${escHtml(book.uploaded_by)}</a></p>` : ''}
        ${book.cover_path ? `<img src="${escAttr(book.cover_path)}" alt="Sampul ${escAttr(book.title)}">` : ''}
        <p>${escHtml(metaDesc)}</p>
        <p><a href="/baca/${escAttr(encodeURIComponent(book.slug))}">Baca Buku Online</a></p>
      </article>`;
    }
  } else if (filmMatch) {
    let slug = filmMatch[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {}
    const isWatch = /\/tonton\/?$/.test(reqPath);
    const film = db
      .prepare(
        `SELECT f.slug, f.title, f.director, f.producer, f.year, f.country, f.language, f.synopsis,
                f.poster_path, f.duration_minutes, f.uploaded_by, f.created_at, f.updated_at,
                c.name AS category_name, c.slug AS category_slug
         FROM films f
         LEFT JOIN categories c ON c.id = f.category_id
         WHERE f.slug = ? AND f.status = 'publik'`
      )
      .get(slug);

    if (!film) {
      status = 404;
      robots = 'noindex, follow';
      metaTitle = `Film Tidak Ditemukan | ${siteName}`;
      metaDesc = `Halaman film yang Anda cari tidak tersedia di ${siteName}.`;
      ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Film Tidak Ditemukan</h1><p><a href="/film">Lihat Katalog Film ${escHtml(siteName)}</a></p></section>`;
    } else {
      canonicalPath = `/film/${encodeURIComponent(film.slug)}`;
      if (isWatch) robots = 'noindex, follow';
      ogType = 'video.movie';
      metaTitle = `${film.title}${film.year ? ` (${film.year})` : ''} | Arsip Film — ${siteName}`;
      metaDesc = truncateMeta(
        film.synopsis || `Tonton film ${film.title}${film.director ? ` karya ${film.director}` : ''} secara gratis di ${siteName}.`
      );
      metaImage = film.poster_path ? absUrl(origin, film.poster_path) : absUrl(origin, siteLogo);
      keywords = [film.title, film.director, film.category_name, film.uploaded_by, 'film dokumenter', 'film independen', siteName]
        .filter(Boolean)
        .join(', ');

      const crumbs = [
        { name: 'Beranda', url: '/' },
        { name: 'Film', url: '/film' },
        { name: film.title, url: canonicalPath },
      ];

      jsonLdGraph = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Movie',
            name: film.title,
            director: film.director ? { '@type': 'Person', name: film.director } : undefined,
            datePublished: film.year ? String(film.year) : undefined,
            dateModified: film.updated_at || undefined,
            duration: Number(film.duration_minutes) > 0 ? `PT${Number(film.duration_minutes)}M` : undefined,
            genre: film.category_name || undefined,
            inLanguage: film.language || 'id',
            countryOfOrigin: film.country ? { '@type': 'Country', name: film.country } : undefined,
            image: metaImage || undefined,
            description: metaDesc,
            url: `${origin}${canonicalPath}`,
            isAccessibleForFree: true,
          },
          buildBreadcrumb(origin, crumbs),
        ],
      };

      ssrHtml = `<article class="container" style="padding:32px 24px">
        <h1>${escHtml(film.title)}</h1>
        <p>${film.director ? `Sutradara: ${escHtml(film.director)}` : ''}${film.year ? ` · Tahun: ${escHtml(film.year)}` : ''}${film.duration_minutes ? ` · Durasi: ${escHtml(film.duration_minutes)} menit` : ''}</p>
        <p>${escHtml(metaDesc)}</p>
      </article>`;
    }
  } else if (collectionMatch) {
    let slug = collectionMatch[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {}
    const cat = db.prepare('SELECT id, slug, name, description, type FROM categories WHERE slug = ?').get(slug);
    if (!cat) {
      status = 404;
      robots = 'noindex, follow';
      metaTitle = `Kategori Tidak Ditemukan | ${siteName}`;
      metaDesc = `Kategori arsip tidak ditemukan di ${siteName}.`;
      ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Kategori Tidak Ditemukan</h1><p><a href="/koleksi">Lihat Semua Koleksi</a></p></section>`;
    } else {
      canonicalPath = `/koleksi/${encodeURIComponent(cat.slug)}`;
      const catBooks = db
        .prepare(`SELECT slug, title, author FROM books WHERE category_id = ? AND status = 'publik' ORDER BY created_at DESC LIMIT 24`)
        .all(cat.id);
      const catFilms = db
        .prepare(`SELECT slug, title FROM films WHERE category_id = ? AND status = 'publik' ORDER BY created_at DESC LIMIT 24`)
        .all(cat.id);

      metaTitle = `${cat.name} — Koleksi Arsip | ${siteName}`;
      metaDesc = truncateMeta(cat.description || `Jelajahi koleksi arsip ${cat.name} secara terbuka dan gratis di ${siteName}.`);
      keywords = `${cat.name}, koleksi ${cat.name}, arsip digital, ${siteName}`;

      jsonLdGraph = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: metaTitle,
            description: metaDesc,
            url: `${origin}${canonicalPath}`,
          },
          buildBreadcrumb(origin, [
            { name: 'Beranda', url: '/' },
            { name: 'Koleksi', url: '/koleksi' },
            { name: cat.name, url: canonicalPath },
          ]),
        ],
      };

      ssrHtml = `<section class="container" style="padding:32px 24px">
        <h1>Koleksi: ${escHtml(cat.name)}</h1>
        <p>${escHtml(metaDesc)}</p>
        ${renderListLinks(
          catBooks.map((b) => ({ slug: encodeURIComponent(b.slug), label: `${b.title} — ${b.author}` })),
          '/buku/'
        )}
        ${renderListLinks(
          catFilms.map((f) => ({ slug: encodeURIComponent(f.slug), label: f.title })),
          '/film/'
        )}
      </section>`;
    }
  } else if (collectiveMatch) {
    let name = collectiveMatch[1];
    try {
      name = decodeURIComponent(name);
    } catch {}
    const adminInfo = db
      .prepare('SELECT name, avatar_path, bio, instagram_url, threads_url FROM admins WHERE LOWER(name) = LOWER(?) LIMIT 1')
      .get(name);
    const canonicalName = adminInfo?.name || name;
    const colBooks = db
      .prepare(`SELECT slug, title, author FROM books WHERE LOWER(uploaded_by) = LOWER(?) AND status = 'publik' ORDER BY created_at DESC LIMIT 24`)
      .all(canonicalName);
    const colFilms = db
      .prepare(`SELECT slug, title FROM films WHERE LOWER(uploaded_by) = LOWER(?) AND status = 'publik' ORDER BY created_at DESC LIMIT 24`)
      .all(canonicalName);

    if (!adminInfo && colBooks.length === 0 && colFilms.length === 0) {
      status = 404;
      robots = 'noindex, follow';
      metaTitle = `Kolektif Tidak Ditemukan | ${siteName}`;
      metaDesc = `Profil kolektif tidak ditemukan di ${siteName}.`;
      ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Kolektif Tidak Ditemukan</h1><p><a href="/kolektif">Lihat Direktori Kolektif</a></p></section>`;
    } else {
      canonicalPath = `/kolektif/${encodeURIComponent(canonicalName)}`;
      metaTitle = `${canonicalName} — Kolektif Arsip | ${siteName}`;
      metaDesc = truncateMeta(
        adminInfo?.bio ||
          `Profil arsip ${canonicalName} di ${siteName}: ${colBooks.length} buku & zine dan ${colFilms.length} film terbuka.`
      );
      metaImage = adminInfo?.avatar_path ? absUrl(origin, adminInfo.avatar_path) : absUrl(origin, siteLogo);
      const sameAs = [adminInfo?.instagram_url, adminInfo?.threads_url].filter((u) => /^https?:\/\//i.test(String(u || '')));

      jsonLdGraph = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Organization',
            name: canonicalName,
            description: metaDesc,
            url: `${origin}${canonicalPath}`,
            logo: metaImage || undefined,
            sameAs: sameAs.length > 0 ? sameAs : undefined,
          },
          buildBreadcrumb(origin, [
            { name: 'Beranda', url: '/' },
            { name: 'Kolektif', url: '/kolektif' },
            { name: canonicalName, url: canonicalPath },
          ]),
        ],
      };

      ssrHtml = `<section class="container" style="padding:32px 24px">
        <h1>${escHtml(canonicalName)}</h1>
        <p>${escHtml(metaDesc)}</p>
        ${renderListLinks(
          colBooks.map((b) => ({ slug: encodeURIComponent(b.slug), label: `${b.title} — ${b.author}` })),
          '/buku/'
        )}
        ${renderListLinks(
          colFilms.map((f) => ({ slug: encodeURIComponent(f.slug), label: f.title })),
          '/film/'
        )}
      </section>`;
    }
  } else if (reqPath === '/film') {
    const films = db.prepare(`SELECT slug, title FROM films WHERE status = 'publik' ORDER BY created_at DESC LIMIT 20`).all();
    metaTitle = `Katalog Film Dokumenter & Independen | ${siteName}`;
    metaDesc = truncateMeta(`Tonton arsip film dokumenter, video seni, dan film independen secara terbuka dan gratis di ${siteName}.`);
    jsonLdGraph = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: metaTitle, description: metaDesc, url: `${origin}/film` };
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Katalog Film ${escHtml(siteName)}</h1><p>${escHtml(metaDesc)}</p>${renderListLinks(
      films.map((f) => ({ slug: encodeURIComponent(f.slug), label: f.title })),
      '/film/'
    )}</section>`;
  } else if (reqPath === '/koleksi') {
    const categories = db.prepare('SELECT slug, name FROM categories ORDER BY sort_order ASC, name ASC LIMIT 40').all();
    metaTitle = `Koleksi & Kategori Arsip | ${siteName}`;
    metaDesc = truncateMeta(`Jelajahi indeks kategori buku, genre film dokumenter, dan sketsa mewarnai di ${siteName}.`);
    jsonLdGraph = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: metaTitle, description: metaDesc, url: `${origin}/koleksi` };
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Koleksi &amp; Kategori ${escHtml(siteName)}</h1><p>${escHtml(metaDesc)}</p>${renderListLinks(
      categories.map((c) => ({ slug: encodeURIComponent(c.slug), label: c.name })),
      '/koleksi/'
    )}</section>`;
  } else if (reqPath === '/kolektif') {
    metaTitle = `Direktori Kolektif & Penerbit Arsip | ${siteName}`;
    metaDesc = truncateMeta(`Kenali jejaring perpustakaan jalanan, taman baca swadaya, dan kolektif literasi kontributor di ${siteName}.`);
    jsonLdGraph = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: metaTitle, description: metaDesc, url: `${origin}/kolektif` };
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Direktori Kolektif ${escHtml(siteName)}</h1><p>${escHtml(metaDesc)}</p></section>`;
  } else if (reqPath === '/about') {
    metaTitle = `Tentang ${siteName} & Hak Cipta`;
    metaDesc = truncateMeta(`Profil ${siteName}, tujuan inisiatif arsip digital terbuka jejaring perpustakaan jalanan, serta komitmen Hak Cipta & Koreksi.`);
    jsonLdGraph = { '@context': 'https://schema.org', '@type': 'AboutPage', name: metaTitle, description: metaDesc, url: `${origin}/about` };
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Tentang ${escHtml(siteName)}</h1><p>${escHtml(metaDesc)}</p></section>`;
  } else if (reqPath === '/donate') {
    metaTitle = `Dukung & Donasi Kolektif | ${siteName}`;
    metaDesc = truncateMeta(`Dukung keberlanjutan server, digitalisasi arsip perpustakaan jalanan, dan bacaan terbuka melalui donasi transparan di ${siteName}.`);
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Dukung ${escHtml(siteName)}</h1><p>${escHtml(metaDesc)}</p></section>`;
  } else if (/^\/(?:admin|pustaka|cari)(?:\/|$)/.test(reqPath)) {
    robots = 'noindex, nofollow';
    if (reqPath.startsWith('/admin')) {
      metaTitle = `Portal Pengelola CMS | ${siteName}`;
    } else if (reqPath.startsWith('/pustaka')) {
      metaTitle = `Pustaka Saya | ${siteName}`;
    } else {
      metaTitle = `Pencarian Arsip | ${siteName}`;
    }
  } else {
    status = 404;
    robots = 'noindex, follow';
    metaTitle = `Halaman Tidak Ditemukan | ${siteName}`;
    metaDesc = `Halaman yang Anda cari tidak ditemukan di ${siteName}.`;
    ssrHtml = `<section class="container" style="padding:32px 24px"><h1>Halaman Tidak Ditemukan</h1><p><a href="/">Kembali ke Beranda ${escHtml(siteName)}</a></p></section>`;
  }

  const canonicalUrl = `${origin}${canonicalPath}`;
  const seoTags = [
    `<title>${escHtml(metaTitle)}</title>`,
    `<meta name="description" content="${escAttr(metaDesc)}">`,
    `<meta name="keywords" content="${escAttr(keywords)}">`,
    `<meta name="robots" content="${escAttr(robots)}">`,
    `<link rel="canonical" href="${escAttr(canonicalUrl)}">`,
    googleVerification ? `<meta name="google-site-verification" content="${escAttr(googleVerification)}">` : '',
    `<link rel="apple-touch-icon" href="/assets/favicon-512.png">`,
    `<meta property="og:site_name" content="${escAttr(siteName)}">`,
    `<meta property="og:locale" content="id_ID">`,
    `<meta property="og:locale:alternate" content="en_US">`,
    `<meta property="og:type" content="${escAttr(ogType)}">`,
    `<meta property="og:title" content="${escAttr(metaTitle)}">`,
    `<meta property="og:description" content="${escAttr(metaDesc)}">`,
    `<meta property="og:url" content="${escAttr(canonicalUrl)}">`,
    metaImage ? `<meta property="og:image" content="${escAttr(metaImage)}">` : '',
    metaImage ? `<meta property="og:image:alt" content="${escAttr(metaTitle)}">` : '',
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escAttr(metaTitle)}">`,
    `<meta name="twitter:description" content="${escAttr(metaDesc)}">`,
    metaImage ? `<meta name="twitter:image" content="${escAttr(metaImage)}">` : '',
    jsonLdGraph ? `<script type="application/ld+json">${safeJsonLd(jsonLdGraph)}</script>` : '',
  ]
    .filter(Boolean)
    .join('\n  ');

  return {
    status,
    seoTags,
    ssrHtml,
  };
}
