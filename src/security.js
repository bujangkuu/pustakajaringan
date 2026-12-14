import fs from 'node:fs';
import { z } from 'zod';
import { CONFIG } from './config.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB max for covers/posters/avatars/logos/qris
export const MAX_SKETCH_BYTES = 5 * 1024 * 1024; // 5 MB max for auto-compressed JPG coloring sketches
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB max for background audio tracks
export const MAX_BOOK_BYTES_DEFAULT = 50 * 1024 * 1024; // 50 MB max for PDF/EPUB

/**
 * Strip HTML tags & null/control chars to prevent stored XSS in plain text fields
 */
export function sanitizePlainText(input, maxLen = 5000) {
  return String(input ?? '')
    .replace(/\u0000/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Strict official YouTube URL validator (domain allowlist + 11-char video ID)
 */
const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
]);

export function parseOfficialYouTubeUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (!str) return null;
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) return null;

  let videoId = '';
  if (host === 'youtu.be') {
    videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v') || '';
  } else {
    const m = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
    if (m) videoId = m[1];
  }

  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

/**
 * Validate binary file signature (Magic Bytes) — never trust filename or browser MIME alone
 * @param {string} filePath
 * @param {'book'|'image'} kind
 * @returns {{ ok: boolean, detected?: string, error?: string }}
 */
export function validateFileMagicBytes(filePath, kind) {
  let fd;
  try {
    const stat = fs.statSync(filePath);
    if (kind === 'image' && stat.size > MAX_IMAGE_BYTES) {
      return { ok: false, error: 'Ukuran gambar/poster maksimal 5 MB.' };
    }
    if (kind === 'jpg' && stat.size > MAX_SKETCH_BYTES) {
      return { ok: false, error: 'Ukuran gambar sketsa JPG maksimal 5 MB.' };
    }
    if (kind === 'audio' && stat.size > MAX_AUDIO_BYTES) {
      return { ok: false, error: 'Ukuran berkas audio maksimal 25 MB.' };
    }
    const buf = Buffer.alloc(16);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead < 4) {
      return { ok: false, error: 'Berkas kosong atau tidak valid.' };
    }

    if (kind === 'book') {
      // PDF: %PDF- (25 50 44 46 2D)
      if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
        return { ok: true, detected: 'pdf' };
      }
      // EPUB (ZIP header): 50 4B 03 04
      if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
        return { ok: true, detected: 'epub' };
      }
      return { ok: false, error: 'Signature berkas tidak valid. Hanya berkas PDF atau EPUB asli yang diizinkan.' };
    }

    if (kind === 'jpg') {
      // Allow JPEG (FF D8 FF) and PNG (89 50 4E 47 0D 0A 1A 0A) for Sketsa Mewarnai
      if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { ok: true, detected: 'jpg' };
      }
      if (
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      ) {
        return { ok: true, detected: 'png' };
      }
      return { ok: false, error: 'Sketsa Mewarnai harus berformat gambar JPG/JPEG atau PNG asli.' };
    }

    if (kind === 'audio') {
      // MP3 with ID3 tag
      if (buf.subarray(0, 3).toString('ascii') === 'ID3') {
        return { ok: true, detected: 'mp3' };
      }
      // Raw MP3 MPEG frame sync
      if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
        return { ok: true, detected: 'mp3' };
      }
      // OGG Vorbis / Opus
      if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
        return { ok: true, detected: 'ogg' };
      }
      // WAV: RIFF....WAVE
      if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
        return { ok: true, detected: 'wav' };
      }
      // M4A / AAC MP4 container: ....ftyp
      if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
        return { ok: true, detected: 'm4a' };
      }
      // WebM / Matroska (EBML): 1A 45 DF A3 (sering dipakai converter YouTube ke MP3)
      if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
        return { ok: true, detected: 'webm' };
      }
      // FLAC: fLaC
      if (buf.subarray(0, 4).toString('ascii') === 'fLaC') {
        return { ok: true, detected: 'flac' };
      }
      return { ok: false, error: 'Signature audio tidak valid. Gunakan berkas MP3, OGG, WAV, M4A, atau WebM asli.' };
    }

    if (kind === 'image') {
      // JPEG: FF D8 FF
      if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { ok: true, detected: 'jpg' };
      }
      // PNG: 89 50 4E 47 0D 0A 1A 0A
      if (
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      ) {
        return { ok: true, detected: 'png' };
      }
      // WebP: RIFF....WEBP
      if (
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      ) {
        return { ok: true, detected: 'webp' };
      }
      return { ok: false, error: 'Signature gambar tidak valid. Hanya JPG, PNG, atau WebP asli yang diizinkan.' };
    }

    return { ok: false, error: 'Tipe validasi tidak dikenal.' };
  } catch {
    return { ok: false, error: 'Gagal memverifikasi signature berkas.' };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

/**
 * Zod Validation Schemas for API Endpoints
 */
export const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid.').max(100),
  password: z.string().min(1, 'Password wajib diisi.').max(72),
});

export const bookInputSchema = z.object({
  title: z.string().trim().min(1, 'Judul buku wajib diisi.').max(140, 'Judul buku maksimal 140 karakter.'),
  author: z.string().trim().min(1, 'Nama penulis wajib diisi.').max(100, 'Nama penulis maksimal 100 karakter.'),
  year: z.union([z.coerce.number().int().min(1400).max(2100), z.literal(''), z.null(), z.undefined()]).optional(),
  language: z.string().trim().min(2).max(10).optional(),
  description: z.string().max(4000).optional(),
  source_collective: z.string().max(80).optional(),
  status: z.enum(['draft', 'publik', 'tersembunyi']).optional(),
});

export const filmInputSchema = z.object({
  title: z.string().trim().min(1, 'Judul film wajib diisi.').max(140, 'Judul film maksimal 140 karakter.'),
  alt_title: z.string().max(140).optional(),
  youtube_url: z.string().trim().min(1, 'Link YouTube wajib diisi.').max(300),
  year: z.union([z.coerce.number().int().min(1880).max(2100), z.literal(''), z.null(), z.undefined()]).optional(),
  duration_minutes: z.union([z.coerce.number().int().min(1).max(1440), z.literal(''), z.null(), z.undefined()]).optional(),
  country: z.string().max(60).optional(),
  language: z.string().trim().min(2).max(10).optional(),
  director: z.string().max(100).optional(),
  producer: z.string().max(100).optional(),
  synopsis: z.string().max(4000).optional(),
  crew_notes: z.string().max(2000).optional(),
  status: z.enum(['draft', 'publik', 'tersembunyi']).optional(),
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Nama kategori wajib diisi.').max(50, 'Nama kategori maksimal 50 karakter.'),
  name_en: z.string().max(50).optional(),
  type: z.enum(['book', 'film', 'sketch']).optional(),
  description: z.string().max(400).optional(),
  description_en: z.string().max(400).optional(),
});

export const sketchInputSchema = z.object({
  title: z.string().trim().min(1, 'Judul sketsa wajib diisi.').max(140, 'Judul sketsa maksimal 140 karakter.'),
  artist: z.string().max(100).optional(),
  description: z.string().max(2000).optional(),
  status: z.enum(['draft', 'publik', 'tersembunyi']).optional(),
});

export const donationInputSchema = z.object({
  donor_name: z.string().trim().min(1, 'Nama donatur wajib diisi.').max(120),
  amount: z.coerce.number().int().min(100, 'Nominal donasi minimal Rp 100.').max(1000000000),
  donation_date: z.string().trim().max(30).optional(),
  note: z.string().max(300).optional(),
});

export const collectivePhotoSchema = z.object({
  caption: z.string().max(180, 'Caption maksimal 180 karakter.').optional(),
  event_date: z.string().trim().max(40, 'Tanggal maksimal 40 karakter.').optional(),
  is_archived: z.union([z.boolean(), z.string(), z.number()]).optional(),
});

export const accountInputSchema = z.object({
  name: z.string().trim().min(1, 'Nama komunitas/pengelola wajib diisi.').max(60, 'Nama maksimal 60 karakter.'),
  email: z.string().trim().email('Format email tidak valid.').max(100, 'Email maksimal 100 karakter.'),
  role: z.enum(['master', 'child']).optional(),
  bio: z.string().max(250, 'Bio kolektif maksimal 250 karakter.').optional(),
});

export const copyrightReportSchema = z.object({
  reporter_name: z.string().trim().min(2, 'Nama pelapor wajib diisi.').max(120),
  reporter_email: z.string().trim().email('Format email pelapor tidak valid.').max(160),
  content_title: z.string().trim().min(2, 'Judul konten wajib diisi.').max(200),
  content_url: z.string().trim().max(300).optional(),
  reason: z.string().trim().min(5, 'Keterangan laporan wajib diisi.').max(2000),
});

export function formatZodError(err) {
  const first = err?.issues?.[0];
  return first?.message || 'Data input tidak valid.';
}

/**
 * CSRF Protection Middleware for Cookie-Authenticated State-Changing Requests
 * Verifies Origin / Referer against current host or ALLOWED_ORIGINS
 */
export function csrfOriginGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const origin = req.get('origin');
  const referer = req.get('referer');
  const host = req.get('host');
  const allowed = new Set(CONFIG.ALLOWED_ORIGINS || []);

  const isAllowedOrigin = (val) => {
    if (!val) return false;
    try {
      const u = new URL(val);
      if (host && u.host.toLowerCase() === host.toLowerCase()) return true;
      if (allowed.has(u.origin.toLowerCase())) return true;
      return false;
    } catch {
      return false;
    }
  };

  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ error: 'Permintaan ditolak oleh proteksi CSRF (Origin tidak diizinkan).' });
  }
  if (!origin && referer && !isAllowedOrigin(referer)) {
    return res.status(403).json({ error: 'Permintaan ditolak oleh proteksi CSRF (Referer tidak diizinkan).' });
  }
  if (CONFIG.NODE_ENV === 'production' && !origin && !referer && req.cookies?.[CONFIG.COOKIE_NAME]) {
    return res.status(403).json({ error: 'Permintaan ditolak oleh proteksi CSRF (header Origin/Referer wajib ada).' });
  }
  return next();
}
