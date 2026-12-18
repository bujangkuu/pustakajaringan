import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { CONFIG, ROOT_DIR, UPLOADS_DIR } from './src/config.js';
import { db } from './src/db.js';
import { runSeedIfEmpty } from './src/seed.js';
import { csrfOriginGuard } from './src/security.js';
import { buildPageSeo, buildRobotsTxt, buildSitemapXml, escAttr, getPublicOrigin } from './src/seo.js';
import publicRoutes from './src/routes/public.js';
import adminRoutes from './src/routes/admin.js';
import pustakawanRoutes from './src/routes/pustakawan.js';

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
        mediaSrc: ["'self'", 'blob:', 'data:'],
        frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com'],
        connectSrc: ["'self'", 'blob:', 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: CONFIG.IS_HTTPS ? [] : null,
      },
    },
    hsts: CONFIG.IS_HTTPS ? undefined : false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

app.use(compression({ threshold: 1024 }));

// Strict CORS from ALLOWED_ORIGINS (.env) — never open "*"
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // Same-origin / server-to-server / curl
      const norm = origin.replace(/\/$/, '').toLowerCase();
      if (CONFIG.ALLOWED_ORIGINS.includes(norm)) return callback(null, true);
      if (CONFIG.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(norm)) {
        return callback(null, true);
      }
      return callback(Object.assign(new Error('Origin tidak diizinkan oleh kebijakan CORS.'), { status: 403 }));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Public API Rate Limiter (200 req / 15 min in production)
const publicApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.PUBLIC_RATE_LIMIT_MAX || (CONFIG.NODE_ENV === 'production' ? 200 : 2000)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak permintaan dari IP Anda. Silakan coba lagi dalam 15 menit.' },
});

// Dedicated AI Chatbot Rate Limiter (separate from public navigation/catalog API)
const pustakawanLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: Number(process.env.PUSTAKAWAN_RATE_LIMIT_MAX || (CONFIG.NODE_ENV === 'production' ? 20 : 200)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Pustakawan Pusjar sedang banyak mengobrol. Tunggu sebentar lalu coba lagi ya.' },
});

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
app.use(
  '/vendor/pdf-lib',
  express.static(path.join(ROOT_DIR, 'node_modules', 'pdf-lib', 'dist'), {
    maxAge: '7d',
    setHeaders: mjsHeader,
  })
);

// Serve uploaded files with strict nosniff + sandbox CSP for any SVG
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '1d',
    setHeaders: (res, filePath) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (/\.svg$/i.test(filePath)) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      }
    },
  })
);

// Serve static frontend files with Cache-Control optimization
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    maxAge: CONFIG.NODE_ENV === 'production' ? '7d' : 0,
    setHeaders: (res, filePath) => {
      if (CONFIG.NODE_ENV !== 'production') {
        res.setHeader('Cache-Control', 'no-store');
      } else if (/\.(jpg|jpeg|png|webp|svg|woff2|ico)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  })
);

// REST API routes (AI Chatbot has dedicated rate-limiter separate from public navigation; Admin API protected by CSRF Origin/Referer guard)
app.use('/api/pustakawan', pustakawanLimiter, pustakawanRoutes);
app.use('/api/fatima', pustakawanLimiter, pustakawanRoutes);
app.use('/api', publicApiLimiter, publicRoutes);
app.use('/api/admin', csrfOriginGuard, adminRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint API tidak ditemukan.' }));

// SEO: robots.txt
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(buildRobotsTxt(getPublicOrigin(req)));
});

// SEO: dynamic XML sitemap with Image Sitemap extensions
app.get('/sitemap.xml', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('application/xml').send(buildSitemapXml(getPublicOrigin(req)));
});

// SPA fallback with dynamic per-route SEO meta tags, JSON-LD & SSR crawlable HTML
app.get('/{*splat}', (req, res) => {
  const indexFile = path.join(PUBLIC_DIR, 'index.html');
  if (!fs.existsSync(indexFile)) {
    return res.status(503).send('Frontend belum tersedia.');
  }

  let html = fs.readFileSync(indexFile, 'utf8');
  const seo = buildPageSeo(req);
  html = html.replace('<!--SEO_META-->', seo.seoTags).replace('<!--SSR_CONTENT-->', seo.ssrHtml);
  res.status(seo.status).type('text/html').send(html);
});

// Production-Safe Global Error Handler (hides stack traces & DB details when NODE_ENV=production)
app.use((err, req, res, _next) => {
  const status = Number(err?.status || err?.statusCode || 500);
  console.error(`[ERROR ${status}] ${req.method} ${req.originalUrl}:`, err?.stack || err?.message || err);

  const safeMsg =
    status < 500
      ? err?.message || 'Permintaan tidak valid.'
      : CONFIG.NODE_ENV === 'production'
      ? 'Terjadi kesalahan internal pada server. Silakan coba beberapa saat lagi.'
      : err?.message || 'Internal Server Error';

  if (req.path.startsWith('/api')) {
    return res.status(status).json({ error: safeMsg });
  }
  res.status(status).type('text/html').send(`<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>Error ${status} — Pustaka Jaringan</title></head><body style="font-family:monospace;background:#F4F1EA;color:#141413;padding:48px;max-width:640px;margin:0 auto;"><h1>Error ${status}</h1><p>${escAttr(safeMsg)}</p><p><a href="/" style="color:#B24A34;">← Kembali ke Beranda Pustaka Jaringan</a></p></body></html>`);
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
