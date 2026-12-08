import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const PDF_DIR = path.join(UPLOADS_DIR, 'books');
export const COVERS_DIR = path.join(UPLOADS_DIR, 'covers');
export const DB_PATH = path.join(DATA_DIR, 'arsip.sqlite');

for (const dir of [DATA_DIR, UPLOADS_DIR, PDF_DIR, COVERS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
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

export const CONFIG = {
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '0.0.0.0',
  SITE_URL: (process.env.SITE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),
  MAX_UPLOAD_MB: Number(process.env.MAX_UPLOAD_MB || 50),
  SESSION_SECRET: getOrCreateSecret(),
  SESSION_TTL_MS: 1000 * 60 * 60 * 24 * 7, // 7 days
  COOKIE_NAME: 'abt_session',
  NODE_ENV: process.env.NODE_ENV || 'development',
};
