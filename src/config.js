import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

// Load .env without overwriting variables already injected by PM2 / systemd / Docker
function loadDotEnv() {
  const envFile = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envFile)) return;
  try {
    const raw = fs.readFileSync(envFile, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch (err) {
    console.warn('[CONFIG] Gagal membaca .env:', err?.message || err);
  }
}

loadDotEnv();

const BUNDLED_DATA_DIR = path.join(ROOT_DIR, 'data');
const BUNDLED_UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');

export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : BUNDLED_DATA_DIR;
export const UPLOADS_DIR = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : BUNDLED_UPLOADS_DIR;
export const PDF_DIR = path.join(UPLOADS_DIR, 'books');
export const COVERS_DIR = path.join(UPLOADS_DIR, 'covers');
export const SKETCHES_DIR = path.join(UPLOADS_DIR, 'sketches');
export const AUDIO_DIR = path.join(UPLOADS_DIR, 'audio');
export const QRIS_DIR = path.join(UPLOADS_DIR, 'qris');
export const GALLERY_DIR = path.join(UPLOADS_DIR, 'gallery');
export const DB_PATH = path.join(DATA_DIR, 'arsip.sqlite');

for (const dir of [DATA_DIR, UPLOADS_DIR, PDF_DIR, COVERS_DIR, SKETCHES_DIR, AUDIO_DIR, QRIS_DIR, GALLERY_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyMissingFilesRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyMissingFilesRecursive(srcPath, destPath);
    } else if (entry.isFile() && !fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// One-time initial migration when deploying with external DATA_DIR / UPLOADS_DIR.
// Never overwrites existing production DB or uploads on subsequent deployments.
function bootstrapExternalStorageOnce() {
  const sameDataDir = path.resolve(DATA_DIR) === path.resolve(BUNDLED_DATA_DIR);
  const bundledDb = path.join(BUNDLED_DATA_DIR, 'arsip.sqlite');

  if (!sameDataDir && !fs.existsSync(DB_PATH) && fs.existsSync(bundledDb)) {
    fs.copyFileSync(bundledDb, DB_PATH);
    console.log(`[BOOTSTRAP] Menyalin database awal ke ${DB_PATH}`);

    if (path.resolve(UPLOADS_DIR) !== path.resolve(BUNDLED_UPLOADS_DIR) && fs.existsSync(BUNDLED_UPLOADS_DIR)) {
      copyMissingFilesRecursive(BUNDLED_UPLOADS_DIR, UPLOADS_DIR);
      console.log(`[BOOTSTRAP] Menyalin berkas unggahan awal ke ${UPLOADS_DIR}`);
    }
  }
}

bootstrapExternalStorageOnce();

export function resolveUploadPath(relPath) {
  if (!relPath || !String(relPath).startsWith('/uploads/')) return null;
  const base = path.resolve(UPLOADS_DIR);
  const cleaned = String(relPath).replace(/^\/+uploads\/+/, '');
  if (!cleaned) return null;
  const full = path.resolve(base, cleaned);
  if (!full.startsWith(base + path.sep)) return null;
  return full;
}

function getOrCreateSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const secretFile = path.join(DATA_DIR, '.secret');
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, 'utf8').trim();
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  return secret;
}

const defaultPort = Number(process.env.PORT || 3000);
const defaultSiteUrl = (process.env.SITE_URL || `http://localhost:${defaultPort}`).replace(/\/$/, '');
const isHttps = /^https:\/\//i.test(defaultSiteUrl);
const cookieSecure =
  process.env.COOKIE_SECURE !== undefined
    ? ['1', 'true', 'yes'].includes(String(process.env.COOKIE_SECURE).toLowerCase())
    : process.env.NODE_ENV === 'production' && isHttps;

const parsedOrigins = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, '').toLowerCase())
  .filter(Boolean);

export const CONFIG = {
  PORT: defaultPort,
  HOST: process.env.HOST || '0.0.0.0',
  SITE_URL: defaultSiteUrl,
  IS_HTTPS: isHttps,
  COOKIE_SECURE: cookieSecure,
  ALLOWED_ORIGINS:
    parsedOrigins.length > 0
      ? parsedOrigins
      : [defaultSiteUrl.toLowerCase(), `http://127.0.0.1:${defaultPort}`, `http://localhost:${defaultPort}`],
  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB || 50),
  SESSION_SECRET: getOrCreateSecret(),
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 7, // 7 days
  COOKIE_NAME: 'abt_session',
  NODE_ENV: process.env.NODE_ENV || 'development',
  GEMINI_API_KEY: String(process.env.GEMINI_API_KEY || '').trim(),
  GEMINI_MODEL: String(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
};
