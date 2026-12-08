import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { CONFIG, ROOT_DIR, UPLOADS_DIR } from './src/config.js';
import { db, getSetting } from './src/db.js';
import { runSeedIfEmpty } from './src/seed.js';
import publicRoutes from './src/routes/public.js';
import adminRoutes from './src/routes/admin.js';

const app = express();
app.set('trust proxy', 1);

// Security headers (OWASP basics + CSP allowing PDF.js workers, WASM decoders, YouTube embeds & local assets)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", 'blob:', 'https://www.youtube.com', 'https://s.ytimg.com'],
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://img.youtube.com', 'https://i.ytimg.com'],
        frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com'],
        connectSrc: ["'self'", 'blob:', 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Serve PDF.js (build + cmaps + standard_fonts) & StPageFlip directly from node_modules
const mjsHeader = (res, filePath) => {
  if (filePath.endsWith('.mjs') || filePath.endsWith('.js')) {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  }
};

app.use(
  '/vendor/pdfjs/cmaps',
  express.static(path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist', 'cmaps'), {
    maxAge: '7d',
  })
);
app.use(
  '/vendor/pdfjs/standard_fonts',
  express.static(path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist', 'standard_fonts'), {
    maxAge: '7d',
  })
);
app.use(
  '/vendor/pdfjs',
  express.static(path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist', 'build'), {
    maxAge: '7d',
    setHeaders: mjsHeader,
  })
);
app.use(
  '/vendor/page-flip',
  express.static(path.join(ROOT_DIR, 'node_modules', 'page-flip', 'dist', 'js'), {
    maxAge: '7d',
    setHeaders: mjsHeader,
  })
);

// Serve uploaded PDFs and covers
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '1d',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

// Serve static frontend files
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    maxAge: CONFIG.NODE_ENV === 'production' ? '1d' : 0,
    setHeaders: (res) => {
      if (CONFIG.NODE_ENV !== 'production') {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);

// REST API routes
app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint API tidak ditemukan.' }));

// SEO: robots.txt
app.get('/robots.txt', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\n\nSitemap: ${origin}/sitemap.xml\n`
  );
});

// SEO: dynamic sitemap.xml (Books + Films + Categories)
app.get('/sitemap.xml', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  const books = db.prepare(`SELECT slug, updated_at FROM books WHERE status = 'publik' ORDER BY updated_at DESC`).all();
  const films = db.prepare(`SELECT slug, updated_at FROM films WHERE status = 'publik' ORDER BY updated_at DESC`).all();
  const categories = db.prepare('SELECT slug FROM categories ORDER BY name ASC').all();

  const urls = [
    { loc: `${origin}/`, priority: '1.0' },
    { loc: `${origin}/film`, priority: '0.9' },
    { loc: `${origin}/koleksi`, priority: '0.8' },
    { loc: `${origin}/kolektif`, priority: '0.8' },
    { loc: `${origin}/about`, priority: '0.7' },
    { loc: `${origin}/cari`, priority: '0.8' },
    ...categories.map((c) => ({ loc: `${origin}/koleksi/${c.slug}`, priority: '0.7' })),
    ...books.map((b) => ({
      loc: `${origin}/buku/${b.slug}`,
      lastmod: (b.updated_at || '').slice(0, 10),
      priority: '0.9',
    })),
    ...films.map((f) => ({
      loc: `${origin}/film/${f.slug}`,
      lastmod: (f.updated_at || '').slice(0, 10),
      priority: '0.9',
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `  <url>\n    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}\n    <priority>${u.priority}</priority>\n  </url>`
  )
  .join('\n')}
</urlset>`;

  res.type('application/xml').send(xml);
});

// Helper to escape HTML attributes for SEO meta tags
function escAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// SPA fallback with dynamic per-book SEO meta tags + JSON-LD
app.get('/{*splat}', (req, res) => {
  const indexFile = path.join(PUBLIC_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res.status(503).send('Frontend belum tersedia.');
  }

  let html = fs.readFileSync(indexFile, 'utf8');
  const origin = `${req.protocol}://${req.get('host')}`;
  const siteName = getSetting('site_name', 'Pustaka Jaringan');
  const siteTagline = getSetting('site_tagline', 'Arsip Digital Jejaring Perpustakaan Jalanan');
  const siteLogo = getSetting('site_logo', '/assets/logo-pustaka-jaringan.jpg') || '/assets/logo-pustaka-jaringan.jpg';

  let metaTitle = `${siteName}${siteTagline ? ` — ${siteTagline}` : ''}`;
  let metaDesc = getSetting(
    'seo_description',
    'Pustaka Jaringan — Ruang arsip digital bersama dari jejaring perpustakaan jalanan untuk koleksi e-book, zine, dan film dokumenter/independen secara terbuka.'
  );
  let metaImage = siteLogo ? (siteLogo.startsWith('http') ? siteLogo : `${origin}${siteLogo}`) : '';
  let jsonLd = '';

  const bookMatch = req.path.match(/^\/(?:buku|baca)\/([^/]+)/);
  const filmMatch = req.path.match(/^\/film\/([^/]+)(?:\/tonton)?$/);
  if (bookMatch) {
    const slug = decodeURIComponent(bookMatch[1]);
    const book = db
      .prepare(
        `SELECT b.slug, b.title, b.author, b.year, b.language, b.description, b.cover_path, c.name AS category_name
         FROM books b
         LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.slug = ? AND b.status = 'publik'`
      )
      .get(slug);

    if (book) {
      metaTitle = `${book.title} — ${book.author} | ${siteName}`;
      metaDesc = book.description || `Baca dan unduh ${book.title} karya ${book.author} secara bebas di ${siteName}.`;
      metaImage = book.cover_path ? `${origin}${book.cover_path}` : '';
      jsonLd = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: book.title,
        author: { '@type': 'Person', name: book.author },
        datePublished: book.year ? String(book.year) : undefined,
        inLanguage: book.language,
        description: metaDesc,
        url: `${origin}/buku/${book.slug}`,
      });
    }
  } else if (filmMatch) {
    const slug = decodeURIComponent(filmMatch[1]);
    const film = db
      .prepare(
        `SELECT f.slug, f.title, f.director, f.year, f.language, f.synopsis, f.poster_path, f.duration_minutes
         FROM films f
         WHERE f.slug = ? AND f.status = 'publik'`
      )
      .get(slug);

    if (film) {
      metaTitle = `${film.title}${film.year ? ` (${film.year})` : ''} | Arsip Film — ${siteName}`;
      metaDesc = film.synopsis || `Tonton ${film.title} secara bebas di ${siteName}.`;
      metaImage = film.poster_path
        ? film.poster_path.startsWith('http')
          ? film.poster_path
          : `${origin}${film.poster_path}`
        : '';
      jsonLd = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Movie',
        name: film.title,
        director: film.director ? { '@type': 'Person', name: film.director } : undefined,
        datePublished: film.year ? String(film.year) : undefined,
        inLanguage: film.language,
        description: metaDesc,
        url: `${origin}/film/${film.slug}`,
      });
    }
  } else if (req.path === '/about') {
    metaTitle = `Tentang ${siteName} & Hak Cipta`;
    metaDesc = `Profil ${siteName}, tujuan inisiatif arsip digital terbuka jejaring perpustakaan jalanan, serta pernyataan komitmen Hak Cipta & Koreksi.`;
  }

  const seoTags = [
    `<title>${escAttr(metaTitle)}</title>`,
    `<meta name="description" content="${escAttr(metaDesc)}">`,
    `<link rel="icon" type="image/jpeg" href="/assets/logo-pustaka-jaringan-dark.jpg">`,
    `<link rel="apple-touch-icon" href="/assets/logo-pustaka-jaringan-dark.jpg">`,
    `<meta property="og:type" content="${bookMatch ? 'book' : filmMatch ? 'video.movie' : 'website'}">`,
    `<meta property="og:title" content="${escAttr(metaTitle)}">`,
    `<meta property="og:description" content="${escAttr(metaDesc)}">`,
    `<meta property="og:url" content="${escAttr(`${origin}${req.originalUrl}`)}">`,
    metaImage ? `<meta property="og:image" content="${escAttr(metaImage)}">` : '',
    jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : '',
  ]
    .filter(Boolean)
    .join('\n  ');

  html = html.replace('<!--SEO_META-->', seoTags);
  res.type('text/html').send(html);
});

async function start() {
  await runSeedIfEmpty();
  app.listen(CONFIG.PORT, CONFIG.HOST, () => {
    console.log(`Arsip Bawah Tanah berjalan di http://localhost:${CONFIG.PORT}`);
  });
}

start().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
