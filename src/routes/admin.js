import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {
  db,
  extractYouTubeId,
  getSetting,
  logAudit,
  setSetting,
  uniqueBookSlug,
  uniqueCategorySlug,
  uniqueFilmSlug,
  uniqueSketchSlug,
} from '../db.js';
import { AUDIO_DIR, COVERS_DIR, GALLERY_DIR, PDF_DIR, QRIS_DIR, SKETCHES_DIR, CONFIG, resolveUploadPath } from '../config.js';
import {
  buildOtpAuthUri,
  clearSessionCookie,
  completeSession2FA,
  createSession,
  deleteSession,
  generateBase32Secret,
  generateTotpCode,
  getSession,
  hashPassword,
  isAuthEnabled,
  requireAdmin,
  requireMaster,
  setSessionCookie,
  validateStrongPassword,
  verifyPassword,
  verifyTotpCode,
} from '../auth.js';
import { extractEpubText, extractPdfText, saveGeneratedCover } from '../pdf.js';
import {
  accountInputSchema,
  bookInputSchema,
  categoryInputSchema,
  collectivePhotoSchema,
  donationInputSchema,
  filmInputSchema,
  formatZodError,
  loginSchema,
  parseOfficialYouTubeUrl,
  sanitizePlainText,
  sketchInputSchema,
  validateFileMagicBytes,
} from '../security.js';

const router = express.Router();

const SOCIAL_HOSTS = {
  instagram: new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com']),
  threads: new Set(['threads.net', 'www.threads.net', 'threads.com', 'www.threads.com']),
};

function normalizeSocialUrl(raw, platform) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { ok: true, url: '' };
  if (trimmed.length > 200) {
    return {
      ok: false,
      error: `URL ${platform === 'instagram' ? 'Instagram' : 'Threads'} maksimal 200 karakter.`,
    };
  }
  if (/^@?[a-zA-Z0-9._]{1,60}$/.test(trimmed)) {
    const handle = trimmed.replace(/^@/, '');
    const url =
      platform === 'instagram'
        ? `https://www.instagram.com/${handle}`
        : `https://www.threads.net/@${handle}`;
    return { ok: true, url };
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: `URL ${platform === 'instagram' ? 'Instagram' : 'Threads'} tidak valid.`,
    };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'URL profil harus menggunakan protokol http atau https.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!SOCIAL_HOSTS[platform]?.has(host)) {
    return {
      ok: false,
      error:
        platform === 'instagram'
          ? 'URL Instagram harus mengarah ke domain resmi instagram.com.'
          : 'URL Threads harus mengarah ke domain resmi threads.net atau threads.com.',
    };
  }
  return { ok: true, url: parsed.href };
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 10),
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: (req) =>
    CONFIG.NODE_ENV !== 'production' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip),
  message: { error: 'Terlalu banyak percobaan login. Silakan coba lagi dalam 15 menit.' },
});

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.UPLOAD_RATE_LIMIT_MAX || 40),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Batas unggahan sementara tercapai. Silakan coba lagi dalam 15 menit.' },
});

const storage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (['cover', 'poster', 'avatar', 'logo'].includes(file.fieldname)) cb(null, COVERS_DIR);
    else if (file.fieldname === 'sketchImage') cb(null, SKETCHES_DIR);
    else if (file.fieldname === 'audioFile') cb(null, AUDIO_DIR);
    else if (file.fieldname === 'qrisImage') cb(null, QRIS_DIR);
    else if (file.fieldname === 'galleryPhoto') cb(null, GALLERY_DIR);
    else cb(null, PDF_DIR);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const isImageField = ['cover', 'poster', 'avatar', 'logo', 'qrisImage', 'galleryPhoto'].includes(file.fieldname);
    let allowedExt = '.pdf';
    if (file.fieldname === 'sketchImage') {
      allowedExt = rawExt === '.png' ? '.png' : '.jpg';
    } else if (file.fieldname === 'audioFile') {
      allowedExt = ['.mp3', '.ogg', '.wav', '.m4a', '.webm', '.flac'].includes(rawExt) ? rawExt : '.mp3';
    } else if (isImageField) {
      allowedExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(rawExt)
        ? rawExt === '.jpeg'
          ? '.jpg'
          : rawExt
        : '.jpg';
    } else {
      allowedExt = ['.pdf', '.epub'].includes(rawExt) ? rawExt : '.pdf';
    }
    // Randomized UUID filename prevents Path Traversal and predictable file execution
    cb(null, `${crypto.randomUUID()}${allowedExt}`);
  },
});

function getEffectiveMaxUploadMb(adminId) {
  const globalMax = Math.max(1, Math.min(250, Number(getSetting('max_upload_mb', String(CONFIG.MAX_UPLOAD_MB))) || 50));
  if (!adminId) return Math.min(50, globalMax);
  const row = db.prepare('SELECT role, max_upload_mb FROM admins WHERE id = ?').get(adminId);
  const custom = Number(row?.max_upload_mb);
  const hasCustom = Number.isInteger(custom) && custom >= 1 && custom <= 250;
  // Admin Master diperbolehkan upload di atas 50 MB (hingga batas server 250 MB)
  if (row?.role === 'master') {
    return hasCustom ? custom : Math.max(globalMax, 250);
  }
  // Admin Child dibatasi maksimal 50 MB (atau lebih kecil jika diatur khusus per akun)
  return Math.min(50, hasCustom ? custom : globalMax);
}

function createUploadMiddleware(maxMbLimit = 50) {
  const maxMb = Math.max(25, Math.min(250, Number(maxMbLimit) || 50));
  return multer({
    storage,
    limits: { fileSize: maxMb * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.fieldname === 'bookFile') {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mime = String(file.mimetype || '').toLowerCase();
        if (
          ext === '.pdf' ||
          ext === '.epub' ||
          mime === 'application/pdf' ||
          mime === 'application/x-pdf' ||
          mime === 'application/epub+zip' ||
          mime === 'application/octet-stream' ||
          mime === ''
        ) {
          // Strict magic bytes check (%PDF- / EPUB ZIP) runs immediately after in handleUpload
          return cb(null, true);
        }
        return cb(new Error('Format buku harus PDF atau EPUB.'));
      }
      if (file.fieldname === 'sketchImage') {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (
          ext === '.jpg' ||
          ext === '.jpeg' ||
          ext === '.png' ||
          file.mimetype === 'image/jpeg' ||
          file.mimetype === 'image/png'
        ) {
          return cb(null, true);
        }
        return cb(new Error('Sketsa Mewarnai harus berformat gambar JPG/JPEG atau PNG.'));
      }
      if (file.fieldname === 'audioFile') {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (['.mp3', '.ogg', '.wav', '.m4a', '.webm', '.flac'].includes(ext) || /^audio\//i.test(file.mimetype || '')) {
          return cb(null, true);
        }
        return cb(new Error('Format musik harus MP3, OGG, WAV, M4A, atau WebM.'));
      }
      if (['cover', 'poster', 'avatar', 'logo', 'qrisImage', 'galleryPhoto'].includes(file.fieldname)) {
        if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) {
          return cb(null, true);
        }
        return cb(new Error('Format gambar harus JPG, PNG, atau WebP (maks. 5 MB).'));
      }
      cb(null, false);
    },
  }).fields([
    { name: 'bookFile', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
    { name: 'poster', maxCount: 1 },
    { name: 'avatar', maxCount: 1 },
    { name: 'logo', maxCount: 1 },
    { name: 'sketchImage', maxCount: 1 },
    { name: 'qrisImage', maxCount: 1 },
    { name: 'galleryPhoto', maxCount: 1 },
    { name: 'audioFile', maxCount: 1 },
  ]);
}

function cleanupReqFiles(files) {
  if (!files) return;
  for (const list of Object.values(files)) {
    for (const f of list || []) {
      try {
        if (f?.path && fs.existsSync(f.path)) fs.unlinkSync(f.path);
      } catch {}
    }
  }
}

function handleUpload(req, res, next) {
  uploadLimiter(req, res, () => {
    const effectiveMaxMb = getEffectiveMaxUploadMb(req.admin?.id);
    const upload = createUploadMiddleware(effectiveMaxMb);
    upload(req, res, (err) => {
      if (err) {
        cleanupReqFiles(req.files);
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: `Ukuran berkas melebihi batas maksimal ${effectiveMaxMb} MB.` });
        }
        return res.status(400).json({ error: err.message || 'Gagal mengunggah berkas.' });
      }

      // Magic Bytes signature & strict size validation
      if (req.files) {
        const settingMaxBytes = Math.max(1, effectiveMaxMb) * 1024 * 1024;
        for (const [field, list] of Object.entries(req.files)) {
          const kind =
            field === 'bookFile'
              ? 'book'
              : field === 'sketchImage'
              ? 'jpg'
              : field === 'audioFile'
              ? 'audio'
              : 'image';
          for (const f of list || []) {
            if (field === 'bookFile' && f.size > settingMaxBytes) {
              cleanupReqFiles(req.files);
              return res.status(400).json({ error: `Ukuran berkas melebihi batas maksimal ${effectiveMaxMb} MB.` });
            }
            const check = validateFileMagicBytes(f.path, kind);
            if (!check.ok) {
              cleanupReqFiles(req.files);
              return res.status(400).json({ error: check.error });
            }
          }
        }
      }
      next();
    });
  });
}

function removeUploadedFile(relPath) {
  const full = resolveUploadPath(relPath);
  if (!full) return;
  try {
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  } catch {}
}

// ==========================================
// AUTHENTICATION, 2FA, PASSWORD RECOVERY & SELF PASSWORD CHANGE
// ==========================================

router.get('/me', (req, res) => {
  const authEnabled = isAuthEnabled();
  const token = req.cookies?.[CONFIG.COOKIE_NAME];
  const session = getSession(token);
  if (!session) {
    return res.json({ authenticated: false, pending2fa: false, auth_enabled: authEnabled });
  }
  if (session.pending_2fa) {
    if (!authEnabled) {
      db.prepare('UPDATE sessions SET pending_2fa = 0 WHERE token = ?').run(token);
    } else {
      return res.json({ authenticated: false, pending2fa: true, email: session.email, auth_enabled: authEnabled });
    }
  }
  res.json({
    authenticated: true,
    pending2fa: false,
    auth_enabled: authEnabled,
    admin: {
      id: session.admin_id,
      email: session.email,
      name: session.name,
      role: session.role === 'master' ? 'master' : 'child',
      is_active: Boolean(session.is_active),
      avatar_path: session.avatar_path || '',
      bio: session.bio || '',
      instagram_url: session.instagram_url || '',
      threads_url: session.threads_url || '',
      totp_enabled: Boolean(session.totp_enabled),
    },
  });
});

router.post('/login', authLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }
  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  const admin = db.prepare('SELECT * FROM admins WHERE LOWER(email) = ?').get(email);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Email atau password tidak sesuai.' });
  }

  if (!admin.is_active) {
    return res.status(403).json({ error: 'Akun ini sedang dinonaktifkan oleh Master Admin.' });
  }

  const needs2fa = isAuthEnabled() && Boolean(admin.totp_enabled && admin.totp_secret);
  const { token } = createSession(admin.id, needs2fa);
  setSessionCookie(res, token);

  if (needs2fa) {
    return res.json({
      requires2fa: true,
      email: admin.email,
      message: 'Masukkan kode 6 digit dari aplikasi autentikator Anda.',
    });
  }

  res.json({
    requires2fa: false,
    admin: {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role === 'master' ? 'master' : 'child',
      is_active: Boolean(admin.is_active),
      totp_enabled: Boolean(admin.totp_enabled),
    },
  });
});

router.post('/verify-2fa', authLimiter, (req, res) => {
  const token = req.cookies?.[CONFIG.COOKIE_NAME];
  const session = getSession(token);
  if (!session || !session.pending_2fa) {
    return res.status(401).json({ error: 'Sesi verifikasi 2FA tidak ditemukan. Silakan login ulang.' });
  }

  const code = String(req.body?.code || '').trim();
  if (!verifyTotpCode(session.totp_secret, code)) {
    return res.status(401).json({ error: 'Kode 2FA tidak valid atau sudah kedaluwarsa.' });
  }

  completeSession2FA(token);
  res.json({
    authenticated: true,
    admin: {
      id: session.admin_id,
      email: session.email,
      name: session.name,
      role: session.role === 'master' ? 'master' : 'child',
      is_active: Boolean(session.is_active),
      totp_enabled: true,
    },
  });
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[CONFIG.COOKIE_NAME];
  deleteSession(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.post('/forgot-password', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Masukkan alamat email admin.' });

  const admin = db.prepare('SELECT id, email FROM admins WHERE LOWER(email) = ?').get(email);
  if (!admin) {
    return res.json({ message: 'Jika email terdaftar, instruksi pemulihan password telah dibuat.' });
  }

  const resetToken = crypto.randomBytes(20).toString('hex');
  const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  db.prepare('UPDATE admins SET reset_token = ?, reset_token_expires = ? WHERE id = ?')
    .run(resetToken, expires, admin.id);

  res.json({
    message: 'Token pemulihan password berlaku selama 15 menit.',
    ...(CONFIG.NODE_ENV !== 'production' ? { devResetToken: resetToken } : {}),
  });
});

router.post('/reset-password', authLimiter, (req, res) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.newPassword || '');
  if (!token) return res.status(400).json({ error: 'Token pemulihan wajib diisi.' });
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr });

  const admin = db.prepare('SELECT id, reset_token_expires FROM admins WHERE reset_token = ?').get(token);
  if (!admin || !admin.reset_token_expires || new Date(admin.reset_token_expires).getTime() < Date.now()) {
    return res.status(400).json({ error: 'Token pemulihan tidak valid atau sudah kedaluwarsa.' });
  }

  db.prepare('UPDATE admins SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?')
    .run(hashPassword(newPassword), admin.id);

  res.json({ ok: true, message: 'Password berhasil diperbarui. Silakan login kembali.' });
});

// Self-service profile edit (for BOTH master and child: name, email/username, avatar/logo)
router.put('/profile', requireAdmin, handleUpload, (req, res) => {
  const avatarFile = req.files?.avatar?.[0];
  const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!existing) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  }

  const name = String(req.body?.name || existing.name).trim();
  const email = String(req.body?.email || existing.email).trim().toLowerCase();
  if (!name || !email) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Nama dan email/username wajib diisi.' });
  }
  if (name.length > 60) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Nama komunitas/pengelola maksimal 60 karakter.' });
  }
  if (email.length > 100) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Email/username maksimal 100 karakter.' });
  }

  const dup = db.prepare('SELECT id FROM admins WHERE LOWER(email) = ? AND id != ?').get(email, existing.id);
  if (dup) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(409).json({ error: 'Email/username sudah digunakan akun lain.' });
  }

  let avatarPath = existing.avatar_path || '';
  if (req.body?.remove_avatar === '1') {
    removeUploadedFile(avatarPath);
    avatarPath = '';
  }
  if (avatarFile) {
    removeUploadedFile(avatarPath);
    avatarPath = `/uploads/covers/${avatarFile.filename}`;
  }

  const bioRaw = req.body?.bio !== undefined ? String(req.body.bio).trim() : existing.bio || '';
  if (bioRaw.length > 250) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Bio kolektif maksimal 250 karakter.' });
  }
  const bio = bioRaw.slice(0, 250);

  const igRaw = req.body?.instagram_url !== undefined ? req.body.instagram_url : existing.instagram_url || '';
  const thRaw = req.body?.threads_url !== undefined ? req.body.threads_url : existing.threads_url || '';
  const igCheck = normalizeSocialUrl(igRaw, 'instagram');
  if (!igCheck.ok) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: igCheck.error });
  }
  const thCheck = normalizeSocialUrl(thRaw, 'threads');
  if (!thCheck.ok) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: thCheck.error });
  }
  const instagramUrl = igCheck.url;
  const threadsUrl = thCheck.url;

  db.prepare('UPDATE admins SET name = ?, email = ?, avatar_path = ?, bio = ?, instagram_url = ?, threads_url = ? WHERE id = ?')
    .run(name, email, avatarPath, bio, instagramUrl, threadsUrl, existing.id);

  // Sync collective credit on content uploaded by this admin if name changed
  if (name !== existing.name) {
    db.prepare('UPDATE books SET uploaded_by = ? WHERE created_by = ?').run(name, existing.id);
    db.prepare('UPDATE films SET uploaded_by = ? WHERE created_by = ?').run(name, existing.id);
  }

  logAudit(req.admin, 'update', 'admin', existing.id, `${name} (${email})`, 'Memperbarui profil akun sendiri');
  res.json({
    ok: true,
    admin: {
      id: existing.id,
      name,
      email,
      role: existing.role === 'master' ? 'master' : 'child',
      avatar_path: avatarPath,
      bio,
      instagram_url: instagramUrl,
      threads_url: threadsUrl,
      totp_enabled: Boolean(existing.totp_enabled),
    },
    message: 'Profil akun Anda berhasil diperbarui.',
  });
});

// Self-service password change (for BOTH master and child)
router.post('/change-password', requireAdmin, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!currentPassword) return res.status(400).json({ error: 'Password saat ini wajib diisi.' });
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr });

  const admin = db.prepare('SELECT id, password_hash FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
    return res.status(401).json({ error: 'Password saat ini tidak sesuai.' });
  }

  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), admin.id);
  res.json({ ok: true, message: 'Password akun Anda berhasil diperbarui.' });
});

// 2FA Setup / Enable / Disable (for both master and child)
router.post('/2fa/setup', requireAdmin, (req, res) => {
  const admin = db.prepare('SELECT id, email, totp_secret, totp_enabled FROM admins WHERE id = ?').get(req.admin.id);
  let secret = admin.totp_secret;
  if (!secret) {
    secret = generateBase32Secret();
    db.prepare('UPDATE admins SET totp_secret = ? WHERE id = ?').run(secret, admin.id);
  }
  const otpauthUri = buildOtpAuthUri(admin.email, secret);
  res.json({
    secret,
    otpauthUri,
    enabled: Boolean(admin.totp_enabled),
    ...(CONFIG.NODE_ENV !== 'production' ? { devCurrentCode: generateTotpCode(secret) } : {}),
  });
});

router.post('/2fa/enable', requireAdmin, (req, res) => {
  const code = String(req.body?.code || '').trim();
  const admin = db.prepare('SELECT id, totp_secret FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin?.totp_secret || !verifyTotpCode(admin.totp_secret, code)) {
    return res.status(400).json({ error: 'Kode verifikasi 6 digit tidak valid.' });
  }
  db.prepare('UPDATE admins SET totp_enabled = 1 WHERE id = ?').run(admin.id);
  res.json({ ok: true, totp_enabled: true });
});

router.post('/2fa/disable', requireAdmin, (req, res) => {
  const password = String(req.body?.password || '');
  const admin = db.prepare('SELECT id, password_hash FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin || !verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ error: 'Password tidak sesuai.' });
  }
  db.prepare('UPDATE admins SET totp_enabled = 0 WHERE id = ?').run(admin.id);
  res.json({ ok: true, totp_enabled: false });
});

// ==========================================
// DASHBOARD & MASTER SETTINGS
// ==========================================

router.get('/dashboard', requireAdmin, (req, res) => {
  const isMaster = req.admin.role === 'master';
  const ownerWhere = isMaster ? '' : 'WHERE created_by = ?';
  const ownerParams = isMaster ? [] : [req.admin.id];

  const bookStats = db.prepare(`
    SELECT
      COUNT(*) AS total_books,
      SUM(CASE WHEN status = 'publik' THEN 1 ELSE 0 END) AS publik_books,
      SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS draft_books,
      SUM(CASE WHEN status = 'tersembunyi' THEN 1 ELSE 0 END) AS hidden_books,
      COALESCE(SUM(views), 0) AS total_views,
      COALESCE(SUM(readers), 0) AS total_readers,
      COALESCE(SUM(downloads), 0) AS total_downloads,
      COALESCE(SUM(shares), 0) AS total_shares
    FROM books
    ${ownerWhere}
  `).get(...ownerParams);

  const filmStats = db.prepare(`
    SELECT
      COUNT(*) AS total_films,
      SUM(CASE WHEN status = 'publik' THEN 1 ELSE 0 END) AS publik_films,
      COALESCE(SUM(views), 0) AS total_film_views,
      COALESCE(SUM(shares), 0) AS total_film_shares
    FROM films
    ${ownerWhere}
  `).get(...ownerParams);

  const totalCategories = db.prepare('SELECT COUNT(*) AS cnt FROM categories').get().cnt;
  const totalAdmins = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get().cnt;
  const sketchStats = db.prepare(`
    SELECT
      COUNT(*) AS total_sketches,
      SUM(CASE WHEN status = 'publik' THEN 1 ELSE 0 END) AS publik_sketches
    FROM sketches
    ${ownerWhere}
  `).get(...ownerParams);

  const topBooks = db.prepare(`
    SELECT id, slug, title, author, views, readers, downloads, shares, status, uploaded_by
    FROM books
    ${ownerWhere}
    ORDER BY views DESC
    LIMIT 5
  `).all(...ownerParams);

  const topFilms = db.prepare(`
    SELECT id, slug, title, director, year, duration_minutes, views, shares, status, uploaded_by
    FROM films
    ${ownerWhere}
    ORDER BY views DESC
    LIMIT 5
  `).all(...ownerParams);

  res.json({
    stats: {
      ...bookStats,
      ...filmStats,
      ...sketchStats,
      total_categories: totalCategories,
      total_admins: totalAdmins,
    },
    topBooks,
    topFilms,
    settings: {
      max_upload_mb: getEffectiveMaxUploadMb(req.admin.id),
      global_max_upload_mb: Number(getSetting('max_upload_mb', String(CONFIG.MAX_UPLOAD_MB))),
      auth_enabled: isAuthEnabled(),
      music_enabled: getSetting('music_enabled', '1') !== '0',
    },
  });
});

router.put('/settings/auth', requireAdmin, requireMaster, (req, res) => {
  const enabled = req.body?.auth_enabled === true || req.body?.auth_enabled === '1' || req.body?.auth_enabled === 1;
  setSetting('auth_enabled', enabled ? '1' : '0');
  if (!enabled) {
    db.prepare('UPDATE sessions SET pending_2fa = 0 WHERE pending_2fa = 1').run();
  }
  logAudit(
    req.admin,
    'update',
    'settings',
    null,
    'Verifikasi 2FA Global CMS',
    enabled ? 'Mengaktifkan kembali kewajiban verifikasi 2FA (TOTP)' : 'Menonaktifkan sementara kewajiban verifikasi 2FA (TOTP)'
  );
  res.json({
    ok: true,
    auth_enabled: enabled,
    message: enabled
      ? 'Verifikasi 2FA (Authenticator) saat login sekarang AKTIF kembali.'
      : 'Verifikasi 2FA (Authenticator) sementara DINONAKTIFKAN. Login email & password tetap aktif.',
  });
});

router.put('/settings', requireAdmin, requireMaster, (req, res) => {
  const maxMb = Number(req.body?.max_upload_mb);
  if (Number.isNaN(maxMb) || maxMb < 1 || maxMb > 250) {
    return res.status(400).json({ error: 'Batas ukuran unggahan harus antara 1 hingga 250 MB.' });
  }
  setSetting('max_upload_mb', String(Math.round(maxMb)));
  res.json({ ok: true, max_upload_mb: Math.round(maxMb) });
});

// Master-only Website Header, Footer & Branding Customization
router.put('/branding', requireAdmin, requireMaster, handleUpload, (req, res) => {
  const logoFile = req.files?.logo?.[0];
  const siteName = String(req.body?.site_name ?? getSetting('site_name', 'Pustaka Jaringan')).trim() || 'Pustaka Jaringan';
  const siteTagline = String(req.body?.site_tagline ?? getSetting('site_tagline', 'Arsip Digital Jejaring Perpustakaan Jalanan')).trim();
  const siteTaglineEn = String(
    req.body?.site_tagline_en ?? getSetting('site_tagline_en', 'Street Library Network Digital Archive')
  ).trim();
  let siteLogo = getSetting('site_logo', '');

  if (req.body?.remove_logo === '1') {
    removeUploadedFile(siteLogo);
    siteLogo = '';
  }
  if (logoFile) {
    removeUploadedFile(siteLogo);
    siteLogo = `/uploads/covers/${logoFile.filename}`;
  }

  const accentRaw = String(req.body?.accent_color ?? getSetting('accent_color', '')).trim();
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(accentRaw) ? accentRaw : '';
  const headerAnnouncement = String(req.body?.header_announcement ?? getSetting('header_announcement', '')).trim();
  const headerAnnouncementEn = String(req.body?.header_announcement_en ?? getSetting('header_announcement_en', '')).trim();
  const headerShowSearch =
    req.body?.header_show_search !== undefined
      ? req.body.header_show_search === '1' || req.body.header_show_search === 'true'
        ? '1'
        : '0'
      : getSetting('header_show_search', '1');

  let headerNav = ['home', 'films', 'collections', 'collectives', 'about', 'library'];
  if (req.body?.header_nav_json) {
    try {
      const parsed = JSON.parse(req.body.header_nav_json);
      if (Array.isArray(parsed)) {
        headerNav = parsed.filter((k) => ['home', 'films', 'collections', 'collectives', 'about', 'library'].includes(k));
      }
    } catch {}
  } else {
    try {
      headerNav = JSON.parse(getSetting('header_nav_json', JSON.stringify(headerNav)));
    } catch {}
  }

  const headerShowPortal =
    req.body?.header_show_portal === '0' || req.body?.header_show_portal === 'false' ? '0' : '1';
  const footerBrand = String(req.body?.footer_brand ?? getSetting('footer_brand', siteName)).trim() || siteName;
  const footerSubbrand = String(
    req.body?.footer_subbrand ?? getSetting('footer_subbrand', 'Ruang Arsip Digital & Kolektif Literasi Terbuka')
  ).trim();
  const footerSubbrandEn = String(
    req.body?.footer_subbrand_en ?? getSetting('footer_subbrand_en', 'Open Digital Archive & Literacy Collective')
  ).trim();
  const footerDesc = String(req.body?.footer_desc ?? getSetting('footer_desc', '')).trim();
  const footerDescEn = String(req.body?.footer_desc_en ?? getSetting('footer_desc_en', '')).trim();
  const footerStamp = String(
    req.body?.footer_stamp ?? getSetting('footer_stamp', 'Dirawat dengan cinta, bukan milik negara')
  ).trim();
  const footerStampEn = String(
    req.body?.footer_stamp_en ?? getSetting('footer_stamp_en', 'Cared for with love, not state-owned')
  ).trim();
  const footerCopyright = String(req.body?.footer_copyright ?? getSetting('footer_copyright', '')).trim();
  const footerCopyrightEn = String(req.body?.footer_copyright_en ?? getSetting('footer_copyright_en', '')).trim();
  const footerShowRibbon =
    req.body?.footer_show_ribbon === '0' || req.body?.footer_show_ribbon === 'false' ? '0' : '1';
  const footerShowStats =
    req.body?.footer_show_stats === '0' || req.body?.footer_show_stats === 'false' ? '0' : '1';
  const heroEyebrow = String(req.body?.hero_eyebrow ?? getSetting('hero_eyebrow', '')).trim();
  const heroTitle = String(req.body?.hero_title ?? getSetting('hero_title', '')).trim();
  const heroLead = String(req.body?.hero_lead ?? getSetting('hero_lead', '')).trim();
  const filmHeroTitle = String(req.body?.film_hero_title ?? getSetting('film_hero_title', '')).trim();
  const filmHeroLead = String(req.body?.film_hero_lead ?? getSetting('film_hero_lead', '')).trim();
  const seoDescription = String(req.body?.seo_description ?? getSetting('seo_description', '')).trim();
  const contactEmail = String(req.body?.contact_email ?? getSetting('contact_email', 'redaksi@pustakajaringan.id')).trim();

  let footerLinks = [];
  if (req.body?.footer_links_json) {
    try {
      const parsed = JSON.parse(req.body.footer_links_json);
      if (Array.isArray(parsed)) {
        footerLinks = parsed
          .map((item) => ({
            label: String(item?.label || '').trim().slice(0, 60),
            url: String(item?.url || '').trim().slice(0, 260),
          }))
          .filter((item) => item.label && item.url);
      }
    } catch {}
  } else {
    try {
      footerLinks = JSON.parse(getSetting('footer_links_json', '[]'));
    } catch {}
  }

  setSetting('site_name', siteName);
  setSetting('site_tagline', siteTagline);
  setSetting('site_tagline_en', siteTaglineEn);
  setSetting('site_logo', siteLogo);
  setSetting('accent_color', accentColor);
  setSetting('header_announcement', headerAnnouncement);
  setSetting('header_announcement_en', headerAnnouncementEn);
  setSetting('header_show_search', headerShowSearch);
  setSetting('header_show_portal', headerShowPortal);
  setSetting('header_nav_json', JSON.stringify(headerNav));
  setSetting('footer_brand', footerBrand);
  setSetting('footer_subbrand', footerSubbrand);
  setSetting('footer_subbrand_en', footerSubbrandEn);
  setSetting('footer_desc', footerDesc);
  setSetting('footer_desc_en', footerDescEn);
  setSetting('footer_stamp', footerStamp);
  setSetting('footer_stamp_en', footerStampEn);
  setSetting('footer_copyright', footerCopyright);
  setSetting('footer_copyright_en', footerCopyrightEn);
  setSetting('footer_show_ribbon', footerShowRibbon);
  setSetting('footer_show_stats', footerShowStats);
  setSetting('footer_links_json', JSON.stringify(footerLinks));
  setSetting('hero_eyebrow', heroEyebrow);
  setSetting('hero_title', heroTitle);
  setSetting('hero_lead', heroLead);
  setSetting('film_hero_title', filmHeroTitle);
  setSetting('film_hero_lead', filmHeroLead);
  setSetting('seo_description', seoDescription);
  setSetting('contact_email', contactEmail || 'redaksi@pustakajaringan.id');

  logAudit(req.admin, 'update', 'branding', null, siteName, 'Memperbarui tampilan Header, Hero, Footer & SEO');

  res.json({
    ok: true,
    branding: {
      site_name: siteName,
      site_tagline: siteTagline,
      site_tagline_en: siteTaglineEn,
      site_logo: siteLogo,
      accent_color: accentColor,
      header_announcement: headerAnnouncement,
      header_announcement_en: headerAnnouncementEn,
      header_show_search: headerShowSearch !== '0',
      header_show_portal: headerShowPortal !== '0',
      header_nav: headerNav,
      footer_brand: footerBrand,
      footer_subbrand: footerSubbrand,
      footer_subbrand_en: footerSubbrandEn,
      footer_desc: footerDesc,
      footer_desc_en: footerDescEn,
      footer_stamp: footerStamp,
      footer_stamp_en: footerStampEn,
      footer_copyright: footerCopyright,
      footer_copyright_en: footerCopyrightEn,
      footer_show_ribbon: footerShowRibbon !== '0',
      footer_show_stats: footerShowStats !== '0',
      footer_links: footerLinks,
      hero_eyebrow: heroEyebrow,
      hero_title: heroTitle,
      hero_lead: heroLead,
      film_hero_title: filmHeroTitle,
      film_hero_lead: filmHeroLead,
      seo_description: seoDescription,
      contact_email: contactEmail || 'redaksi@pustakajaringan.id',
    },
    message: 'Tampilan Header, Hero, Footer & SEO berhasil diperbarui.',
  });
});

// Master-only About Page (/about) Customization
router.put('/about', requireAdmin, requireMaster, (req, res) => {
  const aboutEyebrow = String(req.body?.about_eyebrow ?? '').trim();
  const aboutTitle = String(req.body?.about_title ?? '').trim() || 'Tentang Pustaka Jaringan';
  const aboutLead = String(req.body?.about_lead ?? '').trim();
  const aboutBody = String(req.body?.about_body ?? '').trim();
  const aboutCopyrightTitle = String(req.body?.about_copyright_title ?? '').trim() || 'Hak Cipta & Koreksi';
  const aboutCopyrightBox = String(req.body?.about_copyright_box ?? '').trim();
  const aboutColophonTitle = String(req.body?.about_colophon_title ?? '').trim();
  const aboutColophonText = String(req.body?.about_colophon_text ?? '').trim();
  const aboutJoinTitle = String(req.body?.about_join_title ?? '').trim() || 'Gabung Jejaring';
  const aboutJoinText = String(req.body?.about_join_text ?? '').trim();
  const contactEmail = String(req.body?.contact_email ?? getSetting('contact_email', 'redaksi@pustakajaringan.id')).trim() || 'redaksi@pustakajaringan.id';

  setSetting('about_eyebrow', aboutEyebrow);
  setSetting('about_title', aboutTitle);
  setSetting('about_lead', aboutLead);
  setSetting('about_body', aboutBody);
  setSetting('about_copyright_title', aboutCopyrightTitle);
  setSetting('about_copyright_box', aboutCopyrightBox);
  setSetting('about_colophon_title', aboutColophonTitle);
  setSetting('about_colophon_text', aboutColophonText);
  setSetting('about_join_title', aboutJoinTitle);
  setSetting('about_join_text', aboutJoinText);
  setSetting('contact_email', contactEmail);

  logAudit(req.admin, 'update', 'about', null, aboutTitle, 'Memperbarui konten Halaman Tentang, Hak Cipta & Gabung Jejaring (/about)');

  res.json({
    ok: true,
    about: {
      about_eyebrow: aboutEyebrow,
      about_title: aboutTitle,
      about_lead: aboutLead,
      about_body: aboutBody,
      about_copyright_title: aboutCopyrightTitle,
      about_copyright_box: aboutCopyrightBox,
      about_colophon_title: aboutColophonTitle,
      about_colophon_text: aboutColophonText,
      about_join_title: aboutJoinTitle,
      about_join_text: aboutJoinText,
      contact_email: contactEmail,
    },
    message: 'Konten Halaman Tentang & Hak Cipta (/about) berhasil diperbarui.',
  });
});

// Master-only Homepage Control (Featured/Best Books & Films Showcase)
router.put('/home-control', requireAdmin, requireMaster, (req, res) => {
  const featuredEnabled = req.body?.home_featured_enabled !== false && req.body?.home_featured_enabled !== '0';
  const featuredTitle = String(req.body?.home_featured_title || 'Buku Pilihan & Terpopuler').trim().slice(0, 120);
  const featuredMode = ['hybrid', 'curated', 'popular'].includes(req.body?.home_featured_mode)
    ? req.body.home_featured_mode
    : 'hybrid';
  const featuredLimit = Math.min(16, Math.max(4, Number(req.body?.home_featured_limit || 8) || 8));
  const featuredBookIds = Array.isArray(req.body?.home_featured_book_ids)
    ? Array.from(new Set(req.body.home_featured_book_ids.map(Number).filter((n) => !Number.isNaN(n) && n > 0)))
    : [];

  const filmsEnabled = req.body?.home_films_enabled !== false && req.body?.home_films_enabled !== '0';
  const filmsTitle = String(req.body?.home_films_title || 'Film Pilihan & Terpopuler').trim().slice(0, 120);
  const filmsMode = ['popular', 'newest', 'hybrid', 'curated'].includes(req.body?.home_films_mode)
    ? req.body.home_films_mode
    : 'popular';
  const filmsLimit = Math.min(12, Math.max(2, Number(req.body?.home_films_limit || 4) || 4));
  const featuredFilmIds = Array.isArray(req.body?.home_featured_film_ids)
    ? Array.from(new Set(req.body.home_featured_film_ids.map(Number).filter((n) => !Number.isNaN(n) && n > 0)))
    : [];

  const defaultSort = ['newest', 'popular', 'alpha'].includes(req.body?.home_default_sort)
    ? req.body.home_default_sort
    : 'newest';

  setSetting('home_featured_enabled', featuredEnabled ? '1' : '0');
  setSetting('home_featured_title', featuredTitle);
  setSetting('home_featured_mode', featuredMode);
  setSetting('home_featured_limit', String(featuredLimit));
  setSetting('home_featured_book_ids', JSON.stringify(featuredBookIds));
  setSetting('home_films_enabled', filmsEnabled ? '1' : '0');
  setSetting('home_films_title', filmsTitle);
  setSetting('home_films_mode', filmsMode);
  setSetting('home_films_limit', String(filmsLimit));
  setSetting('home_featured_film_ids', JSON.stringify(featuredFilmIds));
  setSetting('home_default_sort', defaultSort);

  logAudit(
    req.admin,
    'update',
    'home',
    null,
    'Kontrol Beranda',
    `Mode buku: ${featuredMode} (${featuredBookIds.length} kurasi), film: ${filmsMode} (${featuredFilmIds.length} kurasi)`
  );

  res.json({
    ok: true,
    home: {
      home_featured_enabled: featuredEnabled,
      home_featured_title: featuredTitle,
      home_featured_mode: featuredMode,
      home_featured_limit: featuredLimit,
      home_featured_book_ids: featuredBookIds,
      home_films_enabled: filmsEnabled,
      home_films_title: filmsTitle,
      home_films_mode: filmsMode,
      home_films_limit: filmsLimit,
      home_featured_film_ids: featuredFilmIds,
      home_default_sort: defaultSort,
    },
    message: 'Pengaturan Kontrol Beranda berhasil disimpan.',
  });
});

// ==========================================
// AUDIT LOGS (MASTER ONLY)
// ==========================================

router.get('/audit-logs', requireAdmin, requireMaster, (req, res) => {
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 80)));
  const logs = db
    .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?')
    .all(limit);
  res.json({ logs });
});

// ==========================================
// BOOKS CMS (MASTER & CHILD)
// ==========================================

router.get('/books', requireAdmin, (req, res) => {
  const status = String(req.query.status || '').trim();
  const q = String(req.query.q || '').trim();
  const conditions = [];
  const params = [];

  if (req.admin.role !== 'master') {
    conditions.push('b.created_by = ?');
    params.push(req.admin.id);
  }
  if (status && ['draft', 'publik', 'tersembunyi'].includes(status)) {
    conditions.push('b.status = ?');
    params.push(status);
  }
  if (q) {
    conditions.push('(b.title LIKE ? OR b.author LIKE ? OR b.uploaded_by LIKE ? OR b.source_collective LIKE ? OR c.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const books = db.prepare(`
    SELECT b.id, b.slug, b.title, b.author, b.category_id, b.year, b.language, b.description,
           b.cover_path, b.file_path, b.file_type, b.file_size, b.page_count, b.status,
           b.views, b.readers, b.downloads, b.shares, b.source_collective, b.uploaded_by, b.created_at, b.updated_at,
           c.name AS category_name
    FROM books b
    LEFT JOIN categories c ON c.id = b.category_id
    ${whereSql}
    ORDER BY b.created_at DESC, b.id DESC
  `).all(...params);

  res.json({ books });
});

router.post('/books', requireAdmin, handleUpload, async (req, res) => {
  const bookFile = req.files?.bookFile?.[0];
  const coverFile = req.files?.cover?.[0];

  try {
    const parsed = bookInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      if (bookFile) fs.unlinkSync(bookFile.path);
      if (coverFile) fs.unlinkSync(coverFile.path);
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }
    const title = sanitizePlainText(parsed.data.title, 140);
    const author = sanitizePlainText(parsed.data.author, 100);
    const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
    const year = parsed.data.year ? Number(parsed.data.year) : new Date().getFullYear();
    const language = sanitizePlainText(parsed.data.language || 'id', 10).toLowerCase() || 'id';
    const description = String(req.body?.description || '').trim();
    const sourceCollective = String(req.body?.source_collective || '').trim() || req.admin.name;
    const status = ['draft', 'publik', 'tersembunyi'].includes(req.body?.status) ? req.body.status : 'publik';

    if (!title || !author) {
      if (bookFile) fs.unlinkSync(bookFile.path);
      if (coverFile) fs.unlinkSync(coverFile.path);
      return res.status(400).json({ error: 'Judul dan penulis buku wajib diisi.' });
    }
    if (!bookFile) {
      if (coverFile) fs.unlinkSync(coverFile.path);
      return res.status(400).json({ error: 'Berkas PDF atau EPUB wajib diunggah.' });
    }

    const ext = path.extname(bookFile.originalname || bookFile.filename).toLowerCase();
    const fileType = ext === '.epub' ? 'epub' : 'pdf';
    const extracted = fileType === 'epub' ? extractEpubText(bookFile.path) : await extractPdfText(bookFile.path);

    const slug = uniqueBookSlug(title);
    let categoryName = 'Arsip';
    if (categoryId) {
      const cat = db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId);
      if (cat) categoryName = cat.name;
    }

    const coverPath = coverFile
      ? `/uploads/covers/${coverFile.filename}`
      : saveGeneratedCover(COVERS_DIR, slug, { title, author, category: categoryName, year });
    const filePath = `/uploads/books/${bookFile.filename}`;

    const result = db.prepare(`
      INSERT INTO books (
        slug, title, author, category_id, year, language, description,
        cover_path, file_path, file_type, file_size, page_count, status,
        full_text, pages_json, source_collective, uploaded_by, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      title,
      author,
      categoryId || null,
      Number.isNaN(year) ? null : year,
      language,
      description,
      coverPath,
      filePath,
      fileType,
      bookFile.size || 0,
      extracted.pageCount,
      status,
      extracted.fullText,
      JSON.stringify(extracted.pages),
      sourceCollective,
      req.admin.name,
      req.admin.id
    );

    const newId = Number(result.lastInsertRowid);
    logAudit(req.admin, 'create', 'book', newId, title, `Unggah buku (${status}, ${extracted.pageCount} hal)`);

    const created = db
      .prepare(`SELECT b.*, c.name AS category_name FROM books b LEFT JOIN categories c ON c.id = b.category_id WHERE b.id = ?`)
      .get(newId);
    const { full_text, pages_json, ...cleanCreated } = created;

    res.status(201).json({
      book: cleanCreated,
      extractedChars: extracted.fullText.length,
      message:
        status === 'publik'
          ? 'Buku berhasil diunggah, diekstrak, dan langsung diterbitkan ke katalog publik.'
          : 'Buku berhasil diunggah dan disimpan.',
    });
  } catch (err) {
    if (bookFile && fs.existsSync(bookFile.path)) fs.unlinkSync(bookFile.path);
    if (coverFile && fs.existsSync(coverFile.path)) fs.unlinkSync(coverFile.path);
    res.status(500).json({ error: `Gagal memproses berkas buku: ${err.message}` });
  }
});

router.put('/books/:id', requireAdmin, handleUpload, async (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM books WHERE id = ?').get(id);
  const bookFile = req.files?.bookFile?.[0];
  const coverFile = req.files?.cover?.[0];

  if (!existing) {
    if (bookFile) fs.unlinkSync(bookFile.path);
    if (coverFile) fs.unlinkSync(coverFile.path);
    return res.status(404).json({ error: 'Buku tidak ditemukan.' });
  }
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    if (bookFile) fs.unlinkSync(bookFile.path);
    if (coverFile) fs.unlinkSync(coverFile.path);
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat mengedit buku yang diunggah sendiri.' });
  }

  try {
    const title = String(req.body?.title || existing.title).trim();
    const author = String(req.body?.author || existing.author).trim();
    const categoryId =
      req.body?.category_id !== undefined ? (req.body.category_id ? Number(req.body.category_id) : null) : existing.category_id;
    const year = req.body?.year !== undefined ? Number(req.body.year) || null : existing.year;
    const language = String(req.body?.language || existing.language).trim().toLowerCase();
    const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
    const sourceCollective =
      req.body?.source_collective !== undefined ? String(req.body.source_collective).trim() : existing.source_collective;
    const status = ['draft', 'publik', 'tersembunyi'].includes(req.body?.status) ? req.body.status : existing.status;
    const slug = title !== existing.title ? uniqueBookSlug(title, id) : existing.slug;

    let filePath = existing.file_path;
    let fileType = existing.file_type;
    let fileSize = existing.file_size;
    let pageCount = existing.page_count;
    let fullText = existing.full_text;
    let pagesJson = existing.pages_json;

    if (bookFile) {
      const ext = path.extname(bookFile.originalname || bookFile.filename).toLowerCase();
      fileType = ext === '.epub' ? 'epub' : 'pdf';
      const extracted = fileType === 'epub' ? extractEpubText(bookFile.path) : await extractPdfText(bookFile.path);
      filePath = `/uploads/books/${bookFile.filename}`;
      fileSize = bookFile.size || 0;
      pageCount = extracted.pageCount;
      fullText = extracted.fullText;
      pagesJson = JSON.stringify(extracted.pages);
      removeUploadedFile(existing.file_path);
    }

    let coverPath = existing.cover_path;
    const resetToDefault = req.body?.cover_action === 'reset_default' || req.body?.remove_cover === '1';
    if (!coverFile && resetToDefault) {
      removeUploadedFile(existing.cover_path);
      let categoryName = 'Arsip';
      if (categoryId) {
        const cat = db.prepare('SELECT name FROM categories WHERE id = ?').get(categoryId);
        if (cat) categoryName = cat.name;
      }
      coverPath = saveGeneratedCover(COVERS_DIR, slug, { title, author, category: categoryName, year });
    }
    if (coverFile) {
      coverPath = `/uploads/covers/${coverFile.filename}`;
      removeUploadedFile(existing.cover_path);
    }

    db.prepare(`
      UPDATE books
      SET slug = ?, title = ?, author = ?, category_id = ?, year = ?, language = ?,
          description = ?, cover_path = ?, file_path = ?, file_type = ?, file_size = ?,
          page_count = ?, status = ?, full_text = ?, pages_json = ?, source_collective = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      slug, title, author, categoryId, year, language,
      description, coverPath, filePath, fileType, fileSize,
      pageCount, status, fullText, pagesJson, sourceCollective,
      id
    );

    logAudit(req.admin, 'update', 'book', id, title, `Edit metadata buku (${status})`);

    const updated = db.prepare(`
      SELECT b.id, b.slug, b.title, b.author, b.category_id, b.year, b.language, b.description,
             b.cover_path, b.file_path, b.file_type, b.file_size, b.page_count, b.status,
             b.views, b.readers, b.downloads, b.shares, b.source_collective, b.uploaded_by, b.created_at, b.updated_at,
             c.name AS category_name
      FROM books b LEFT JOIN categories c ON c.id = b.category_id WHERE b.id = ?
    `).get(id);

    res.json({ book: updated, message: 'Perubahan buku berhasil disimpan.' });
  } catch (err) {
    if (bookFile && fs.existsSync(bookFile.path)) fs.unlinkSync(bookFile.path);
    if (coverFile && fs.existsSync(coverFile.path)) fs.unlinkSync(coverFile.path);
    res.status(500).json({ error: `Gagal memperbarui buku: ${err.message}` });
  }
});

router.patch('/books/:id/status', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!['draft', 'publik', 'tersembunyi'].includes(status)) {
    return res.status(400).json({ error: 'Status publikasi tidak valid.' });
  }
  const existing = db.prepare('SELECT id, title, created_by FROM books WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Buku tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat mengubah status buku yang diunggah sendiri.' });
  }

  db.prepare(`UPDATE books SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
  logAudit(req.admin, 'status', 'book', id, existing.title, `Ubah status menjadi ${status}`);
  res.json({ ok: true, id, status });
});

// Master-only: Transfer Book Uploader / Owner to any Master or Child Account
router.patch('/books/:id/owner', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const ownerId = Number(req.body?.owner_id);
  if (!ownerId || Number.isNaN(ownerId)) {
    return res.status(400).json({ error: 'Akun pengunggah tujuan wajib dipilih.' });
  }
  const existing = db.prepare('SELECT id, title, created_by, uploaded_by, source_collective FROM books WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Buku tidak ditemukan.' });

  const target = db.prepare('SELECT id, name, role FROM admins WHERE id = ?').get(ownerId);
  if (!target) return res.status(404).json({ error: 'Akun pengunggah tujuan tidak ditemukan.' });

  const nextCollective =
    !existing.source_collective || existing.source_collective === existing.uploaded_by
      ? target.name
      : existing.source_collective;

  db.prepare(`
    UPDATE books
    SET created_by = ?, uploaded_by = ?, source_collective = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(target.id, target.name, nextCollective, id);

  logAudit(
    req.admin,
    'transfer',
    'book',
    id,
    existing.title,
    `Pindah pengunggah: ${existing.uploaded_by || '-'} → ${target.name} (${target.role})`
  );
  res.json({
    ok: true,
    id,
    owner_id: target.id,
    uploaded_by: target.name,
    message: `Pengunggah buku "${existing.title}" dipindahkan ke ${target.name}.`,
  });
});

// Master-only: Adjust or Reset Book Statistics (views, readers, downloads, shares) with Audit Log
router.patch('/books/:id/stats', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db
    .prepare('SELECT id, title, views, readers, downloads, shares FROM books WHERE id = ?')
    .get(id);
  if (!existing) return res.status(404).json({ error: 'Buku tidak ditemukan.' });

  const isReset = req.body?.reset === true || req.body?.reset === '1';
  const parseNonNeg = (val, fallback) => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Math.floor(Number(val));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const views = isReset ? 0 : parseNonNeg(req.body?.views, existing.views);
  const readers = isReset ? 0 : parseNonNeg(req.body?.readers, existing.readers);
  const downloads = isReset ? 0 : parseNonNeg(req.body?.downloads, existing.downloads);
  const shares = isReset ? 0 : parseNonNeg(req.body?.shares, existing.shares);

  if ([views, readers, downloads, shares].some((v) => v === null)) {
    return res.status(400).json({ error: 'Nilai statistik harus berupa angka 0 atau lebih.' });
  }

  db.prepare(`
    UPDATE books
    SET views = ?, readers = ?, downloads = ?, shares = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(views, readers, downloads, shares, id);

  if (isReset || readers === 0) {
    db.prepare('DELETE FROM anonymous_stats_dedupe WHERE book_id = ?').run(id);
  }

  const detail = isReset
    ? `Reset statistik buku ke 0 (sebelumnya: views ${existing.views}, readers ${existing.readers}, downloads ${existing.downloads}, shares ${existing.shares})`
    : `Atur statistik buku: views ${existing.views}→${views}, readers ${existing.readers}→${readers}, downloads ${existing.downloads}→${downloads}, shares ${existing.shares}→${shares}`;

  logAudit(req.admin, isReset ? 'reset_stats' : 'stats', 'book', id, existing.title, detail);
  res.json({
    ok: true,
    id,
    stats: { views, readers, downloads, shares },
    message: isReset
      ? `Statistik buku "${existing.title}" berhasil direset ke 0.`
      : `Statistik buku "${existing.title}" berhasil diperbarui.`,
  });
});

router.delete('/books/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, file_path, cover_path, created_by FROM books WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Buku tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat menghapus buku yang diunggah sendiri.' });
  }

  db.prepare('DELETE FROM books WHERE id = ?').run(id);
  removeUploadedFile(existing.file_path);
  removeUploadedFile(existing.cover_path);
  logAudit(req.admin, 'delete', 'book', id, existing.title, 'Menghapus buku');
  res.json({ ok: true, id });
});

// ==========================================
// FILMS CMS (MASTER: SEMUA, CHILD: MILIK SENDIRI SAJA)
// ==========================================

router.get('/films', requireAdmin, (req, res) => {
  const status = String(req.query.status || '').trim();
  const q = String(req.query.q || '').trim();
  const conditions = [];
  const params = [];

  if (req.admin.role !== 'master') {
    conditions.push('f.created_by = ?');
    params.push(req.admin.id);
  }
  if (status && ['draft', 'publik', 'tersembunyi'].includes(status)) {
    conditions.push('f.status = ?');
    params.push(status);
  }
  if (q) {
    conditions.push('(f.title LIKE ? OR f.alt_title LIKE ? OR f.director LIKE ? OR f.producer LIKE ? OR f.uploaded_by LIKE ? OR c.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const films = db.prepare(`
    SELECT f.*, c.name AS category_name
    FROM films f
    LEFT JOIN categories c ON c.id = f.category_id
    ${whereSql}
    ORDER BY f.created_at DESC, f.id DESC
  `).all(...params);

  res.json({ films });
});

router.post('/films', requireAdmin, handleUpload, (req, res) => {
  const posterFile = req.files?.poster?.[0];

  try {
    const parsed = filmInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      if (posterFile) fs.unlinkSync(posterFile.path);
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }
    const title = sanitizePlainText(parsed.data.title, 140);
    const altTitle = sanitizePlainText(parsed.data.alt_title || '', 140);
    const ytParsed = parseOfficialYouTubeUrl(parsed.data.youtube_url);
    const youtubeUrl = ytParsed ? ytParsed.canonicalUrl : '';
    const youtubeId = ytParsed ? ytParsed.videoId : '';
    const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
    const year = parsed.data.year ? Number(parsed.data.year) : new Date().getFullYear();
    const durationMinutes = parsed.data.duration_minutes ? Number(parsed.data.duration_minutes) : null;
    const country = sanitizePlainText(parsed.data.country || '', 60);
    const language = sanitizePlainText(parsed.data.language || 'id', 10).toLowerCase() || 'id';
    const director = sanitizePlainText(parsed.data.director || '', 100);
    const producer = sanitizePlainText(parsed.data.producer || '', 100);
    const synopsis = sanitizePlainText(parsed.data.synopsis || '', 4000);
    const crewNotes = sanitizePlainText(parsed.data.crew_notes || '', 2000);
    const status = parsed.data.status || 'publik';

    if (!title) {
      if (posterFile) fs.unlinkSync(posterFile.path);
      return res.status(400).json({ error: 'Judul film wajib diisi.' });
    }
    if (!youtubeUrl || !youtubeId) {
      if (posterFile) fs.unlinkSync(posterFile.path);
      return res.status(400).json({
        error: 'Link YouTube tidak valid. Gunakan format youtube.com/watch?v=..., youtu.be/..., atau youtube.com/embed/...',
      });
    }

    const slug = uniqueFilmSlug(title);
    const posterPath = posterFile
      ? `/uploads/covers/${posterFile.filename}`
      : `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`;

    const result = db.prepare(`
      INSERT INTO films (
        slug, title, alt_title, youtube_url, youtube_id, poster_path,
        category_id, year, duration_minutes, country, language,
        director, producer, synopsis, crew_notes, status,
        uploaded_by, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      title,
      altTitle,
      youtubeUrl,
      youtubeId,
      posterPath,
      categoryId || null,
      Number.isNaN(year) ? null : year,
      durationMinutes && !Number.isNaN(durationMinutes) ? durationMinutes : null,
      country,
      language,
      director,
      producer,
      synopsis,
      crewNotes,
      status,
      req.admin.name,
      req.admin.id
    );

    const newId = Number(result.lastInsertRowid);
    logAudit(req.admin, 'create', 'film', newId, title, `Tambah film YouTube (${youtubeId}, ${status})`);

    const created = db
      .prepare(`SELECT f.*, c.name AS category_name FROM films f LEFT JOIN categories c ON c.id = f.category_id WHERE f.id = ?`)
      .get(newId);

    res.status(201).json({
      film: created,
      message:
        status === 'publik'
          ? 'Film berhasil ditambahkan dan langsung tampil di katalog publik.'
          : 'Film berhasil disimpan.',
    });
  } catch (err) {
    if (posterFile && fs.existsSync(posterFile.path)) fs.unlinkSync(posterFile.path);
    res.status(500).json({ error: `Gagal menyimpan film: ${err.message}` });
  }
});

router.put('/films/:id', requireAdmin, handleUpload, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM films WHERE id = ?').get(id);
  const posterFile = req.files?.poster?.[0];

  if (!existing) {
    if (posterFile) fs.unlinkSync(posterFile.path);
    return res.status(404).json({ error: 'Film tidak ditemukan.' });
  }
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    if (posterFile) fs.unlinkSync(posterFile.path);
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat mengedit film yang diunggah sendiri.' });
  }

  try {
    const title = String(req.body?.title || existing.title).trim();
    const altTitle = req.body?.alt_title !== undefined ? String(req.body.alt_title).trim() : existing.alt_title;
    const youtubeUrlRaw = req.body?.youtube_url !== undefined ? String(req.body.youtube_url).trim() : existing.youtube_url;
    const ytParsed = parseOfficialYouTubeUrl(youtubeUrlRaw);
    if (!ytParsed) {
      if (posterFile) fs.unlinkSync(posterFile.path);
      return res.status(400).json({ error: 'Link YouTube tidak valid. Hanya domain resmi youtube.com atau youtu.be yang diizinkan.' });
    }
    const youtubeUrl = ytParsed.canonicalUrl;
    const youtubeId = ytParsed.videoId;

    const categoryId =
      req.body?.category_id !== undefined ? (req.body.category_id ? Number(req.body.category_id) : null) : existing.category_id;
    const year = req.body?.year !== undefined ? Number(req.body.year) || null : existing.year;
    const durationMinutes =
      req.body?.duration_minutes !== undefined ? Number(req.body.duration_minutes) || null : existing.duration_minutes;
    const country = req.body?.country !== undefined ? String(req.body.country).trim() : existing.country;
    const language = String(req.body?.language || existing.language).trim().toLowerCase();
    const director = req.body?.director !== undefined ? String(req.body.director).trim() : existing.director;
    const producer = req.body?.producer !== undefined ? String(req.body.producer).trim() : existing.producer;
    const synopsis = req.body?.synopsis !== undefined ? String(req.body.synopsis).trim() : existing.synopsis;
    const crewNotes = req.body?.crew_notes !== undefined ? String(req.body.crew_notes).trim() : existing.crew_notes;
    const status = ['draft', 'publik', 'tersembunyi'].includes(req.body?.status) ? req.body.status : existing.status;
    const slug = title !== existing.title ? uniqueFilmSlug(title, id) : existing.slug;

    let posterPath = existing.poster_path;
    if (posterFile) {
      removeUploadedFile(existing.poster_path);
      posterPath = `/uploads/covers/${posterFile.filename}`;
    } else if (!posterPath || posterPath.startsWith('https://img.youtube.com/vi/')) {
      posterPath = `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`;
    }

    db.prepare(`
      UPDATE films
      SET slug = ?, title = ?, alt_title = ?, youtube_url = ?, youtube_id = ?, poster_path = ?,
          category_id = ?, year = ?, duration_minutes = ?, country = ?, language = ?,
          director = ?, producer = ?, synopsis = ?, crew_notes = ?, status = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      slug, title, altTitle, youtubeUrl, youtubeId, posterPath,
      categoryId, year, durationMinutes, country, language,
      director, producer, synopsis, crewNotes, status,
      id
    );

    logAudit(req.admin, 'update', 'film', id, title, `Edit data film (${status})`);

    const updated = db
      .prepare(`SELECT f.*, c.name AS category_name FROM films f LEFT JOIN categories c ON c.id = f.category_id WHERE f.id = ?`)
      .get(id);

    res.json({ film: updated, message: 'Perubahan film berhasil disimpan.' });
  } catch (err) {
    if (posterFile && fs.existsSync(posterFile.path)) fs.unlinkSync(posterFile.path);
    res.status(500).json({ error: `Gagal memperbarui film: ${err.message}` });
  }
});

router.patch('/films/:id/status', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!['draft', 'publik', 'tersembunyi'].includes(status)) {
    return res.status(400).json({ error: 'Status publikasi tidak valid.' });
  }
  const existing = db.prepare('SELECT id, title, created_by FROM films WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Film tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat mengubah status film yang diunggah sendiri.' });
  }

  db.prepare(`UPDATE films SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
  logAudit(req.admin, 'status', 'film', id, existing.title, `Ubah status film menjadi ${status}`);
  res.json({ ok: true, id, status });
});

// Master-only: Transfer Film Uploader / Owner to any Master or Child Account
router.patch('/films/:id/owner', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const ownerId = Number(req.body?.owner_id);
  if (!ownerId || Number.isNaN(ownerId)) {
    return res.status(400).json({ error: 'Akun pengunggah tujuan wajib dipilih.' });
  }
  const existing = db.prepare('SELECT id, title, created_by, uploaded_by FROM films WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Film tidak ditemukan.' });

  const target = db.prepare('SELECT id, name, role FROM admins WHERE id = ?').get(ownerId);
  if (!target) return res.status(404).json({ error: 'Akun pengunggah tujuan tidak ditemukan.' });

  db.prepare(`
    UPDATE films
    SET created_by = ?, uploaded_by = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(target.id, target.name, id);

  logAudit(
    req.admin,
    'transfer',
    'film',
    id,
    existing.title,
    `Pindah pengunggah film: ${existing.uploaded_by || '-'} → ${target.name} (${target.role})`
  );
  res.json({
    ok: true,
    id,
    owner_id: target.id,
    uploaded_by: target.name,
    message: `Pengunggah film "${existing.title}" dipindahkan ke ${target.name}.`,
  });
});

// Master-only: Adjust or Reset Film Statistics (views, shares) with Audit Log
router.patch('/films/:id/stats', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, views, shares FROM films WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Film tidak ditemukan.' });

  const isReset = req.body?.reset === true || req.body?.reset === '1';
  const parseNonNeg = (val, fallback) => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Math.floor(Number(val));
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const views = isReset ? 0 : parseNonNeg(req.body?.views, existing.views);
  const shares = isReset ? 0 : parseNonNeg(req.body?.shares, existing.shares);

  if ([views, shares].some((v) => v === null)) {
    return res.status(400).json({ error: 'Nilai statistik harus berupa angka 0 atau lebih.' });
  }

  db.prepare(`
    UPDATE films
    SET views = ?, shares = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(views, shares, id);

  const detail = isReset
    ? `Reset statistik film ke 0 (sebelumnya: views ${existing.views}, shares ${existing.shares})`
    : `Atur statistik film: views ${existing.views}→${views}, shares ${existing.shares}→${shares}`;

  logAudit(req.admin, isReset ? 'reset_stats' : 'stats', 'film', id, existing.title, detail);
  res.json({
    ok: true,
    id,
    stats: { views, shares },
    message: isReset
      ? `Statistik film "${existing.title}" berhasil direset ke 0.`
      : `Statistik film "${existing.title}" berhasil diperbarui.`,
  });
});

// Master-only: Bulk Reset Statistics (all | books | films) with Audit Log
router.post('/stats/reset-all', requireAdmin, requireMaster, (req, res) => {
  const target = ['books', 'films', 'all'].includes(req.body?.target) ? req.body.target : 'all';

  const prevBooks = db
    .prepare('SELECT COALESCE(SUM(views),0) AS v, COALESCE(SUM(readers),0) AS r, COALESCE(SUM(downloads),0) AS d FROM books')
    .get();
  const prevFilms = db.prepare('SELECT COALESCE(SUM(views),0) AS v FROM films').get();

  if (target === 'books' || target === 'all') {
    db.prepare(`UPDATE books SET views = 0, readers = 0, downloads = 0, shares = 0, updated_at = datetime('now')`).run();
    db.prepare('DELETE FROM anonymous_stats_dedupe').run();
  }
  if (target === 'films' || target === 'all') {
    db.prepare(`UPDATE films SET views = 0, shares = 0, updated_at = datetime('now')`).run();
  }

  const label =
    target === 'books' ? 'Semua Buku' : target === 'films' ? 'Semua Film' : 'Semua Buku & Film';
  const detail = `Reset massal statistik (${label}) ke 0 — sebelumnya: buku(views=${prevBooks.v}, readers=${prevBooks.r}, downloads=${prevBooks.d}), film(views=${prevFilms.v})`;

  logAudit(req.admin, 'reset_stats', 'system', null, `Reset Statistik (${label})`, detail);
  res.json({
    ok: true,
    target,
    message: `Statistik ${label} berhasil direset ke 0 dan tercatat di Log Aktivitas.`,
  });
});

router.delete('/films/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, poster_path, created_by FROM films WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Film tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat menghapus film yang diunggah sendiri.' });
  }

  db.prepare('DELETE FROM films WHERE id = ?').run(id);
  removeUploadedFile(existing.poster_path);
  logAudit(req.admin, 'delete', 'film', id, existing.title, 'Menghapus film');
  res.json({ ok: true, id });
});

// ==========================================
// CATEGORIES MANAGEMENT (EXCLUSIVE MASTER ONLY — 403 FOR CHILD)
// ==========================================

router.post('/categories', requireAdmin, requireMaster, (req, res) => {
  const parsed = categoryInputSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: formatZodError(parsed.error) });
  const name = sanitizePlainText(parsed.data.name, 50);
  const nameEn = sanitizePlainText(parsed.data.name_en || name, 50);
  const type = ['film', 'sketch', 'book'].includes(parsed.data.type) ? parsed.data.type : 'book';
  const description = sanitizePlainText(parsed.data.description || '', 400);
  const descriptionEn = sanitizePlainText(parsed.data.description_en || description, 400);

  if (!name) return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
  const slugBase = type === 'film' ? `${name} film` : type === 'sketch' ? `${name} sketch` : name;
  const slug = uniqueCategorySlug(slugBase);
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories WHERE type = ?').get(type).m;

  const resInsert = db
    .prepare(
      'INSERT INTO categories (slug, name, name_en, type, sort_order, description, description_en) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(slug, name, nameEn, type, maxOrder + 1, description, descriptionEn);

  const id = Number(resInsert.lastInsertRowid);
  logAudit(req.admin, 'create', 'category', id, name, `Tambah kategori ${type}`);
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.status(201).json({ category });
});

router.put('/categories/reorder', requireAdmin, requireMaster, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n) => !Number.isNaN(n)) : [];
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Daftar urutan kategori tidak valid.' });
  }
  const stmt = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?');
  ids.forEach((id, idx) => stmt.run(idx + 1, id));
  logAudit(req.admin, 'update', 'category', null, 'Urutan Kategori', `Mengubah urutan ${ids.length} kategori`);
  res.json({ ok: true, message: 'Urutan kategori berhasil disimpan.' });
});

router.put('/categories/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

  const requestedType = ['film', 'sketch', 'book'].includes(req.body?.type) ? req.body.type : existing.type;

  const name = sanitizePlainText(req.body?.name || existing.name, 50);
  const nameEn = sanitizePlainText(req.body?.name_en || existing.name_en || name, 50);
  const type = requestedType;
  const description = sanitizePlainText(
    req.body?.description !== undefined ? req.body.description : existing.description,
    400
  );
  const descriptionEn = sanitizePlainText(
    req.body?.description_en !== undefined ? req.body.description_en : existing.description_en,
    400
  );
  const slugBase = type === 'film' ? `${name} film` : type === 'sketch' ? `${name} sketch` : name;
  const slug = name !== existing.name ? uniqueCategorySlug(slugBase, id) : existing.slug;

  db.prepare(`
    UPDATE categories SET slug = ?, name = ?, name_en = ?, type = ?, description = ?, description_en = ?
    WHERE id = ?
  `).run(slug, name, nameEn, type, description, descriptionEn, id);

  logAudit(req.admin, 'update', 'category', id, name, `Edit kategori ${type}`);
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  res.json({ category });
});

router.delete('/categories/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, name, type FROM categories WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kategori tidak ditemukan.' });

  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  logAudit(req.admin, 'delete', 'category', id, existing.name, `Hapus kategori ${existing.type}`);
  res.json({ ok: true });
});

// Helper: Server-side ID <-> EN auto-translate for CMS categories (no API key required)
router.post('/translate', requireAdmin, requireMaster, async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 500);
  const from = req.body?.from === 'en' ? 'en' : 'id';
  const to = req.body?.to === 'id' ? 'id' : 'en';
  if (!text) return res.json({ ok: true, translated: '' });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    // Primary: Google Translate public web endpoint (no key)
    const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`;
    const gRes = await fetch(gUrl, { signal: controller.signal });
    if (gRes.ok) {
      const data = await gRes.json();
      const translated = Array.isArray(data?.[0])
        ? data[0].map((part) => (Array.isArray(part) ? String(part[0] || '') : '')).join('').trim()
        : '';
      if (translated) {
        return res.json({ ok: true, translated, provider: 'google' });
      }
    }

    // Fallback: MyMemory API (free tier, no key)
    const mUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${from}|${to}`;
    const mRes = await fetch(mUrl, { signal: controller.signal });
    if (mRes.ok) {
      const mData = await mRes.json();
      const translated = String(mData?.responseData?.translatedText || '').trim();
      if (translated && mData?.responseStatus === 200) {
        return res.json({ ok: true, translated, provider: 'mymemory' });
      }
    }

    return res.status(502).json({ error: 'Layanan terjemahan otomatis sedang tidak tersedia. Silakan isi terjemahan secara manual.' });
  } catch (err) {
    return res.status(502).json({ error: 'Gagal menghubungi layanan terjemahan otomatis. Silakan isi secara manual.' });
  } finally {
    clearTimeout(timer);
  }
});

// ==========================================
// SKETSA MEWARNAI (COLORING SKETCHES JPG) MANAGEMENT
// ==========================================

router.get('/sketches', requireAdmin, (req, res) => {
  const isMaster = req.admin.role === 'master';
  const q = String(req.query.q || '').trim().toLowerCase();
  const status = String(req.query.status || '').trim();
  const conditions = [];
  const params = [];

  if (!isMaster) {
    conditions.push('s.created_by = ?');
    params.push(req.admin.id);
  }
  if (['draft', 'publik', 'tersembunyi'].includes(status)) {
    conditions.push('s.status = ?');
    params.push(status);
  }
  if (q) {
    conditions.push('(LOWER(s.title) LIKE ? OR LOWER(s.artist) LIKE ? OR LOWER(COALESCE(c.name, \'\')) LIKE ? OR LOWER(s.uploaded_by) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sketches = db.prepare(`
    SELECT s.*, c.name AS category_name, c.slug AS category_slug
    FROM sketches s
    LEFT JOIN categories c ON c.id = s.category_id
    ${where}
    ORDER BY s.created_at DESC, s.id DESC
  `).all(...params);

  res.json({ sketches });
});

router.post('/sketches', requireAdmin, handleUpload, (req, res) => {
  const imgFile = req.files?.sketchImage?.[0];
  try {
    const parsed = sketchInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      if (imgFile && fs.existsSync(imgFile.path)) fs.unlinkSync(imgFile.path);
      return res.status(400).json({ error: formatZodError(parsed.error) });
    }
    if (!imgFile) {
      return res.status(400).json({ error: 'Gambar sketsa berformat JPG wajib diunggah.' });
    }

    const title = sanitizePlainText(parsed.data.title, 140);
    const artist = sanitizePlainText(parsed.data.artist || req.admin.name, 100);
    const description = sanitizePlainText(parsed.data.description || '', 2000);
    const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
    const status = ['draft', 'publik', 'tersembunyi'].includes(parsed.data.status) ? parsed.data.status : 'publik';
    const slug = uniqueSketchSlug(title);
    const imagePath = `/uploads/sketches/${imgFile.filename}`;

    const result = db.prepare(`
      INSERT INTO sketches (slug, title, artist, category_id, image_path, description, status, uploaded_by, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(slug, title, artist, categoryId || null, imagePath, description, status, req.admin.name, req.admin.id);

    const newId = Number(result.lastInsertRowid);
    logAudit(req.admin, 'create', 'sketch', newId, title, `Unggah sketsa mewarnai (${status})`);
    const created = db.prepare('SELECT s.*, c.name AS category_name FROM sketches s LEFT JOIN categories c ON c.id = s.category_id WHERE s.id = ?').get(newId);
    res.status(201).json({ sketch: created, message: 'Sketsa mewarnai JPG berhasil diunggah.' });
  } catch (err) {
    if (imgFile && fs.existsSync(imgFile.path)) fs.unlinkSync(imgFile.path);
    res.status(500).json({ error: `Gagal mengunggah sketsa: ${err.message}` });
  }
});

router.put('/sketches/:id', requireAdmin, handleUpload, (req, res) => {
  const id = Number(req.params.id);
  const imgFile = req.files?.sketchImage?.[0];
  const existing = db.prepare('SELECT * FROM sketches WHERE id = ?').get(id);
  if (!existing) {
    if (imgFile && fs.existsSync(imgFile.path)) fs.unlinkSync(imgFile.path);
    return res.status(404).json({ error: 'Sketsa tidak ditemukan.' });
  }
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    if (imgFile && fs.existsSync(imgFile.path)) fs.unlinkSync(imgFile.path);
    return res.status(403).json({ error: 'Akses ditolak. Akun Child hanya dapat mengedit sketsa milik sendiri.' });
  }

  const title = sanitizePlainText(req.body?.title || existing.title, 140) || existing.title;
  const artist = sanitizePlainText(req.body?.artist !== undefined ? req.body.artist : existing.artist, 100);
  const description = sanitizePlainText(req.body?.description !== undefined ? req.body.description : existing.description, 2000);
  const categoryId = req.body?.category_id !== undefined ? (req.body.category_id ? Number(req.body.category_id) : null) : existing.category_id;
  const status = ['draft', 'publik', 'tersembunyi'].includes(req.body?.status) ? req.body.status : existing.status;
  const slug = title !== existing.title ? uniqueSketchSlug(title, id) : existing.slug;
  let imagePath = existing.image_path;
  if (imgFile) {
    imagePath = `/uploads/sketches/${imgFile.filename}`;
    removeUploadedFile(existing.image_path);
  }

  db.prepare(`
    UPDATE sketches SET slug = ?, title = ?, artist = ?, category_id = ?, image_path = ?, description = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(slug, title, artist, categoryId, imagePath, description, status, id);

  logAudit(req.admin, 'update', 'sketch', id, title, `Edit sketsa (${status})`);
  const updated = db.prepare('SELECT s.*, c.name AS category_name FROM sketches s LEFT JOIN categories c ON c.id = s.category_id WHERE s.id = ?').get(id);
  res.json({ sketch: updated, message: 'Perubahan sketsa berhasil disimpan.' });
});

router.patch('/sketches/:id/status', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body?.status || '');
  if (!['draft', 'publik', 'tersembunyi'].includes(status)) {
    return res.status(400).json({ error: 'Status publikasi tidak valid.' });
  }
  const existing = db.prepare('SELECT id, title, status, created_by FROM sketches WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Sketsa tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak.' });
  }
  db.prepare("UPDATE sketches SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  logAudit(req.admin, 'status', 'sketch', id, existing.title, `${existing.status} → ${status}`);
  res.json({ ok: true, id, status });
});

router.delete('/sketches/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, image_path, created_by FROM sketches WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Sketsa tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.created_by !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak.' });
  }
  db.prepare('DELETE FROM sketches WHERE id = ?').run(id);
  removeUploadedFile(existing.image_path);
  logAudit(req.admin, 'delete', 'sketch', id, existing.title, 'Menghapus sketsa mewarnai');
  res.json({ ok: true, id });
});

// ==========================================
// COLLECTIVE DISPLAY CONTROL (CHILD & MASTER OWN DETAIL PAGE ORDER)
// ==========================================

router.get('/collective-control', requireAdmin, (req, res) => {
  const row = db.prepare('SELECT id, name, featured_order_json FROM admins WHERE id = ?').get(req.admin.id);
  if (!row) return res.status(404).json({ error: 'Akun tidak ditemukan.' });

  let featuredOrder = [];
  try {
    const parsed = JSON.parse(row.featured_order_json || '[]');
    if (Array.isArray(parsed)) featuredOrder = parsed;
  } catch {}

  const books = db.prepare(`
    SELECT id, slug, title, author AS sub, cover_path AS thumb, status, views, created_at
    FROM books
    WHERE status = 'publik' AND (created_by = ? OR LOWER(uploaded_by) = LOWER(?))
    ORDER BY created_at DESC, id DESC
  `).all(req.admin.id, req.admin.name);

  const films = db.prepare(`
    SELECT id, slug, title, director AS sub, poster_path AS thumb, youtube_id, status, views, created_at
    FROM films
    WHERE status = 'publik' AND (created_by = ? OR LOWER(uploaded_by) = LOWER(?))
    ORDER BY created_at DESC, id DESC
  `).all(req.admin.id, req.admin.name);

  const sketches = db.prepare(`
    SELECT id, slug, title, artist AS sub, image_path AS thumb, status, views, created_at
    FROM sketches
    WHERE status = 'publik' AND (created_by = ? OR LOWER(uploaded_by) = LOWER(?))
    ORDER BY created_at DESC, id DESC
  `).all(req.admin.id, req.admin.name);

  res.json({
    collective_name: row.name,
    featured_order: featuredOrder,
    books,
    films,
    sketches,
  });
});

router.put('/collective-control', requireAdmin, (req, res) => {
  const incoming = Array.isArray(req.body?.featured_order) ? req.body.featured_order : [];
  const validTypes = new Set(['book', 'film', 'sketch']);
  const seen = new Set();
  const sanitized = [];

  for (const item of incoming) {
    const type = String(item?.type || '');
    const id = Number(item?.id);
    if (!validTypes.has(type) || Number.isNaN(id) || id <= 0) continue;
    const key = `${type}:${id}`;
    if (seen.has(key)) continue;

    const tbl = type === 'book' ? 'books' : type === 'film' ? 'films' : 'sketches';
    const owns = db
      .prepare(`SELECT id FROM ${tbl} WHERE id = ? AND (created_by = ? OR LOWER(uploaded_by) = LOWER(?))`)
      .get(id, req.admin.id, req.admin.name);
    if (owns) {
      seen.add(key);
      sanitized.push({ type, id });
    }
  }

  db.prepare('UPDATE admins SET featured_order_json = ? WHERE id = ?').run(JSON.stringify(sanitized), req.admin.id);
  logAudit(
    req.admin,
    'update',
    'collective_control',
    req.admin.id,
    req.admin.name,
    `Mengatur urutan tampilan unggulan kolektif (${sanitized.length} item)`
  );
  res.json({
    ok: true,
    featured_order: sanitized,
    message: 'Urutan tampilan halaman detail kolektif berhasil disimpan.',
  });
});

// ==========================================
// ADMIN ACCOUNTS MANAGEMENT (EXCLUSIVE MASTER ONLY — 403 FOR CHILD)
// ==========================================

router.get('/accounts', requireAdmin, requireMaster, (_req, res) => {
  const accounts = db.prepare(`
    SELECT a.id, a.email, a.name, a.role, a.is_active, a.avatar_path, a.bio, a.instagram_url, a.threads_url, a.max_upload_mb, a.totp_enabled, a.created_at,
      (SELECT COUNT(*) FROM books b WHERE b.created_by = a.id) AS books_uploaded,
      (SELECT COUNT(*) FROM films f WHERE f.created_by = a.id) AS films_uploaded
    FROM admins a
    ORDER BY CASE WHEN a.role = 'master' THEN 0 ELSE 1 END, a.id ASC
  `).all();
  res.json({ accounts });
});

router.put('/accounts/:id', requireAdmin, requireMaster, handleUpload, (req, res) => {
  const id = Number(req.params.id);
  const avatarFile = req.files?.avatar?.[0];
  const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
  if (!existing) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(404).json({ error: 'Akun admin tidak ditemukan.' });
  }

  const name = String(req.body?.name || existing.name).trim();
  const email = String(req.body?.email || existing.email).trim().toLowerCase();
  const role = req.body?.role === 'master' ? 'master' : req.body?.role === 'child' ? 'child' : existing.role;
  const newPassword = String(req.body?.newPassword || '');

  if (!name || !email) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Nama dan email/username wajib diisi.' });
  }
  if (name.length > 60) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Nama komunitas/pengelola maksimal 60 karakter.' });
  }
  if (email.length > 100) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Email/username maksimal 100 karakter.' });
  }
  if (newPassword) {
    const pwErr = validateStrongPassword(newPassword);
    if (pwErr) {
      if (avatarFile) fs.unlinkSync(avatarFile.path);
      return res.status(400).json({ error: pwErr });
    }
  }
  if (id === req.admin.id && role !== 'master') {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Tidak dapat menurunkan role akun Master yang sedang Anda gunakan.' });
  }

  const dup = db.prepare('SELECT id FROM admins WHERE LOWER(email) = ? AND id != ?').get(email, id);
  if (dup) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(409).json({ error: 'Email/username sudah dipakai akun lain.' });
  }

  let avatarPath = existing.avatar_path || '';
  if (req.body?.remove_avatar === '1') {
    removeUploadedFile(avatarPath);
    avatarPath = '';
  }
  if (avatarFile) {
    removeUploadedFile(avatarPath);
    avatarPath = `/uploads/covers/${avatarFile.filename}`;
  }

  const bioRaw = req.body?.bio !== undefined ? String(req.body.bio).trim() : existing.bio || '';
  if (bioRaw.length > 250) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: 'Bio kolektif maksimal 250 karakter.' });
  }
  const bio = bioRaw.slice(0, 250);

  const igRaw = req.body?.instagram_url !== undefined ? req.body.instagram_url : existing.instagram_url || '';
  const thRaw = req.body?.threads_url !== undefined ? req.body.threads_url : existing.threads_url || '';
  const igCheck = normalizeSocialUrl(igRaw, 'instagram');
  if (!igCheck.ok) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: igCheck.error });
  }
  const thCheck = normalizeSocialUrl(thRaw, 'threads');
  if (!thCheck.ok) {
    if (avatarFile) fs.unlinkSync(avatarFile.path);
    return res.status(400).json({ error: thCheck.error });
  }
  const instagramUrl = igCheck.url;
  const threadsUrl = thCheck.url;

  const remove2fa = req.body?.remove_2fa === '1';

  let maxUploadMb = existing.max_upload_mb ?? null;
  if (req.body?.max_upload_mb !== undefined) {
    const rawMax = String(req.body.max_upload_mb).trim();
    if (rawMax === '') {
      maxUploadMb = null;
    } else {
      const n = Number(rawMax);
      if (!Number.isInteger(n) || n < 1 || n > 250) {
        if (avatarFile) fs.unlinkSync(avatarFile.path);
        return res.status(400).json({ error: 'Batas ukuran upload PDF harus bilangan bulat antara 1 hingga 250 MB.' });
      }
      maxUploadMb = n;
    }
  }

  if (newPassword) {
    db.prepare('UPDATE admins SET name = ?, email = ?, role = ?, avatar_path = ?, bio = ?, instagram_url = ?, threads_url = ?, max_upload_mb = ?, password_hash = ? WHERE id = ?')
      .run(name, email, role, avatarPath, bio, instagramUrl, threadsUrl, maxUploadMb, hashPassword(newPassword), id);
  } else {
    db.prepare('UPDATE admins SET name = ?, email = ?, role = ?, avatar_path = ?, bio = ?, instagram_url = ?, threads_url = ?, max_upload_mb = ? WHERE id = ?')
      .run(name, email, role, avatarPath, bio, instagramUrl, threadsUrl, maxUploadMb, id);
  }

  if (remove2fa) {
    db.prepare('UPDATE admins SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(id);
    db.prepare('UPDATE sessions SET pending_2fa = 0 WHERE admin_id = ? AND pending_2fa = 1').run(id);
  }

  if (name !== existing.name) {
    db.prepare('UPDATE books SET uploaded_by = ? WHERE created_by = ?').run(name, id);
    db.prepare('UPDATE films SET uploaded_by = ? WHERE created_by = ?').run(name, id);
  }

  logAudit(
    req.admin,
    'update',
    'admin',
    id,
    `${name} (${email})`,
    `Edit akun (${role}${newPassword ? ', ganti password' : ''}${remove2fa ? ', nonaktifkan 2FA' : ''})`
  );
  const updated = db
    .prepare('SELECT id, email, name, role, is_active, avatar_path, bio, instagram_url, threads_url, max_upload_mb, totp_enabled, created_at FROM admins WHERE id = ?')
    .get(id);
  res.json({ ok: true, account: updated, message: `Data akun ${name} berhasil diperbarui.` });
});

router.post('/accounts', requireAdmin, requireMaster, (req, res) => {
  const parsed = accountInputSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: formatZodError(parsed.error) });
  const email = parsed.data.email.toLowerCase();
  const name = sanitizePlainText(parsed.data.name, 60);
  const password = String(req.body?.password || '');
  const role = parsed.data.role === 'master' ? 'master' : 'child';

  if (!email || !name) {
    return res.status(400).json({ error: 'Nama komunitas dan email wajib diisi.' });
  }
  if (name.length > 60) {
    return res.status(400).json({ error: 'Nama komunitas/pengelola maksimal 60 karakter.' });
  }
  if (email.length > 100) {
    return res.status(400).json({ error: 'Email/username maksimal 100 karakter.' });
  }
  const pwErr = validateStrongPassword(password);
  if (pwErr) {
    return res.status(400).json({ error: pwErr });
  }

  const exists = db.prepare('SELECT id FROM admins WHERE LOWER(email) = ?').get(email);
  if (exists) return res.status(409).json({ error: 'Email admin sudah terdaftar.' });

  const info = db
    .prepare(
      'INSERT INTO admins (email, name, password_hash, role, is_active, totp_secret, totp_enabled) VALUES (?, ?, ?, ?, 1, ?, 0)'
    )
    .run(email, name, hashPassword(password), role, generateBase32Secret());

  const newId = Number(info.lastInsertRowid);
  logAudit(req.admin, 'create', 'admin', newId, `${name} (${email})`, `Buat akun ${role}`);

  const account = db
    .prepare('SELECT id, email, name, role, is_active, totp_enabled, created_at FROM admins WHERE id = ?')
    .get(newId);
  res.status(201).json({ account });
});

router.patch('/accounts/:id/status', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.admin.id) {
    return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Master yang sedang aktif digunakan.' });
  }
  const existing = db.prepare('SELECT id, name, email, is_active FROM admins WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Akun admin tidak ditemukan.' });

  const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active ? 0 : 1;
  db.prepare('UPDATE admins SET is_active = ? WHERE id = ?').run(nextActive, id);
  if (!nextActive) {
    db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
  }
  logAudit(
    req.admin,
    'status',
    'admin',
    id,
    `${existing.name} (${existing.email})`,
    nextActive ? 'Mengaktifkan akun' : 'Menonaktifkan akun'
  );
  res.json({ ok: true, id, is_active: Boolean(nextActive) });
});

router.post('/accounts/:id/reset-password', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const newPassword = String(req.body?.newPassword || '');
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr });
  const existing = db.prepare('SELECT id, name, email FROM admins WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Akun admin tidak ditemukan.' });

  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
  logAudit(req.admin, 'update', 'admin', id, `${existing.name} (${existing.email})`, 'Reset password akun');
  res.json({ ok: true, message: `Password untuk ${existing.name} berhasil direset.` });
});

router.post('/accounts/:id/reset-2fa', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, name, email FROM admins WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Akun admin tidak ditemukan.' });

  db.prepare('UPDATE admins SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(id);
  db.prepare('UPDATE sessions SET pending_2fa = 0 WHERE admin_id = ? AND pending_2fa = 1').run(id);
  logAudit(req.admin, 'update', 'admin', id, `${existing.name} (${existing.email})`, 'Reset 2FA (TOTP) akun oleh Master');
  res.json({ ok: true, message: `2FA (Authenticator) untuk akun "${existing.name}" berhasil direset.` });
});

router.delete('/accounts/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.admin.id) {
    return res.status(400).json({ error: 'Tidak dapat menghapus akun yang sedang aktif digunakan.' });
  }
  const existing = db.prepare('SELECT id, name, email FROM admins WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Akun admin tidak ditemukan.' });

  // ON DELETE SET NULL on books.created_by & films.created_by preserves all uploaded content + uploaded_by credit!
  db.prepare('DELETE FROM admins WHERE id = ?').run(id);
  logAudit(req.admin, 'delete', 'admin', id, `${existing.name} (${existing.email})`, 'Hapus akun admin (konten tetap dipertahankan)');
  res.json({ ok: true });
});

// ==========================================
// DONATE / QRIS & DONATIONS CRUD (EXCLUSIVE MASTER ONLY — 403 FOR CHILD)
// ==========================================

router.get('/donations', requireAdmin, requireMaster, (_req, res) => {
  const donations = db.prepare('SELECT * FROM donations ORDER BY donation_date DESC, id DESC').all();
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
    donations,
  });
});

router.put('/donate-settings', requireAdmin, requireMaster, handleUpload, (req, res) => {
  const qrisFile = req.files?.qrisImage?.[0];
  let qrisPath = getSetting('donate_qris_image', '');

  if (req.body?.remove_qris === '1') {
    removeUploadedFile(qrisPath);
    qrisPath = '';
  }
  if (qrisFile) {
    removeUploadedFile(qrisPath);
    qrisPath = `/uploads/qris/${qrisFile.filename}`;
  }

  const title = sanitizePlainText(req.body?.donate_title ?? getSetting('donate_title', 'Dukung Pustaka Jaringan'), 120);
  const titleEn = sanitizePlainText(req.body?.donate_title_en ?? getSetting('donate_title_en', 'Support Pustaka Jaringan'), 120);
  const desc = sanitizePlainText(req.body?.donate_desc ?? getSetting('donate_desc', ''), 1200);
  const descEn = sanitizePlainText(req.body?.donate_desc_en ?? getSetting('donate_desc_en', ''), 1200);
  const qrisNote = sanitizePlainText(req.body?.donate_qris_note ?? getSetting('donate_qris_note', ''), 300);
  const qrisNoteEn = sanitizePlainText(req.body?.donate_qris_note_en ?? getSetting('donate_qris_note_en', ''), 300);

  setSetting('donate_qris_image', qrisPath);
  setSetting('donate_title', title || 'Dukung Pustaka Jaringan');
  setSetting('donate_title_en', titleEn || 'Support Pustaka Jaringan');
  setSetting('donate_desc', desc);
  setSetting('donate_desc_en', descEn);
  setSetting('donate_qris_note', qrisNote);
  setSetting('donate_qris_note_en', qrisNoteEn);

  logAudit(req.admin, 'update', 'donate', null, 'Pengaturan Donasi & QRIS', 'Memperbarui gambar QRIS / keterangan donasi');
  res.json({ ok: true, qris_image: qrisPath, message: 'Pengaturan Donasi & QRIS berhasil disimpan.' });
});

router.post('/donations', requireAdmin, requireMaster, (req, res) => {
  const parsed = donationInputSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: formatZodError(parsed.error) });

  const donorName = sanitizePlainText(parsed.data.donor_name, 120);
  const amount = Math.round(Number(parsed.data.amount));
  const donationDate = sanitizePlainText(parsed.data.donation_date || new Date().toISOString().slice(0, 10), 30);
  const note = sanitizePlainText(parsed.data.note || '', 300);

  const r = db
    .prepare('INSERT INTO donations (donor_name, amount, donation_date, note) VALUES (?, ?, ?, ?)')
    .run(donorName, amount, donationDate, note);
  const id = Number(r.lastInsertRowid);
  logAudit(req.admin, 'create', 'donation', id, donorName, `Tambah rincian donasi Rp ${amount.toLocaleString('id-ID')}`);
  const donation = db.prepare('SELECT * FROM donations WHERE id = ?').get(id);
  res.status(201).json({ donation, message: 'Rincian donasi berhasil ditambahkan.' });
});

router.put('/donations/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM donations WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Data donasi tidak ditemukan.' });

  const parsed = donationInputSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: formatZodError(parsed.error) });

  const donorName = sanitizePlainText(parsed.data.donor_name, 120);
  const amount = Math.round(Number(parsed.data.amount));
  const donationDate = sanitizePlainText(parsed.data.donation_date || existing.donation_date, 30);
  const note = sanitizePlainText(parsed.data.note !== undefined ? parsed.data.note : existing.note, 300);

  db.prepare(`UPDATE donations SET donor_name = ?, amount = ?, donation_date = ?, note = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(donorName, amount, donationDate, note, id);
  logAudit(req.admin, 'update', 'donation', id, donorName, `Edit rincian donasi Rp ${amount.toLocaleString('id-ID')}`);
  const donation = db.prepare('SELECT * FROM donations WHERE id = ?').get(id);
  res.json({ donation, message: 'Rincian donasi berhasil diperbarui.' });
});

router.delete('/donations/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, donor_name, amount FROM donations WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Data donasi tidak ditemukan.' });
  db.prepare('DELETE FROM donations WHERE id = ?').run(id);
  logAudit(req.admin, 'delete', 'donation', id, existing.donor_name, `Hapus rincian donasi Rp ${Number(existing.amount).toLocaleString('id-ID')}`);
  res.json({ ok: true });
});

// ==========================================
// BACKGROUND MUSIC MANAGEMENT (EXCLUSIVE MASTER ONLY — 403 FOR CHILD)
// ==========================================

router.get('/music', requireAdmin, requireMaster, (_req, res) => {
  const enabled = getSetting('music_enabled', '1') !== '0';
  const autoplay = getSetting('music_autoplay', '0') === '1';
  const rawMode = getSetting('music_play_mode', 'shuffle');
  const play_mode = ['shuffle', 'sequential', 'single'].includes(rawMode) ? rawMode : 'shuffle';
  const tracks = db.prepare('SELECT * FROM music_tracks ORDER BY sort_order ASC, is_active DESC, id DESC').all();
  res.json({ enabled, autoplay, play_mode, tracks });
});

router.post('/music', requireAdmin, requireMaster, handleUpload, (req, res) => {
  const audioFile = req.files?.audioFile?.[0];
  try {
    if (!audioFile) {
      return res.status(400).json({ error: 'Berkas lagu (.mp3/.ogg/.wav/.m4a) wajib diunggah.' });
    }
    const rawName = path.basename(audioFile.originalname || 'Musik Latar', path.extname(audioFile.originalname || ''));
    const title = sanitizePlainText(req.body?.title || rawName, 120) || rawName;
    const artist = sanitizePlainText(req.body?.artist || 'Pustaka Jaringan', 100);
    const filePath = `/uploads/audio/${audioFile.filename}`;

    const hasActive = db.prepare('SELECT COUNT(*) AS c FROM music_tracks WHERE is_active = 1').get().c > 0;
    const shouldActivate = req.body?.activate === '1' || req.body?.activate === 'true' || !hasActive;
    if (shouldActivate) {
      db.prepare('UPDATE music_tracks SET is_active = 0').run();
    }

    const nextSortOrder = Number(db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM music_tracks').get()?.n || 1);
    const r = db
      .prepare('INSERT INTO music_tracks (title, artist, file_path, file_size, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
      .run(title, artist, filePath, audioFile.size || 0, shouldActivate ? 1 : 0, nextSortOrder);
    const id = Number(r.lastInsertRowid);
    logAudit(req.admin, 'create', 'music', id, title, `Unggah musik latar${shouldActivate ? ' & aktifkan' : ''}`);
    const track = db.prepare('SELECT * FROM music_tracks WHERE id = ?').get(id);
    res.status(201).json({ track, message: 'Lagu berhasil ditambahkan ke daftar platform.' });
  } catch (err) {
    if (audioFile && fs.existsSync(audioFile.path)) fs.unlinkSync(audioFile.path);
    res.status(500).json({ error: `Gagal mengunggah lagu: ${err.message}` });
  }
});

router.patch('/music/toggle', requireAdmin, requireMaster, (req, res) => {
  const enabled = req.body?.enabled === true || req.body?.enabled === '1' || req.body?.enabled === 1;
  setSetting('music_enabled', enabled ? '1' : '0');
  logAudit(req.admin, 'update', 'music', null, 'Musik Latar Platform', enabled ? 'Mengaktifkan musik latar' : 'Menonaktifkan musik latar');
  res.json({
    ok: true,
    enabled,
    message: enabled ? 'Musik latar di seluruh platform sekarang AKTIF.' : 'Musik latar di seluruh platform DINONAKTIFKAN.',
  });
});

router.patch('/music/settings', requireAdmin, requireMaster, (req, res) => {
  const body = req.body || {};
  if (body.enabled !== undefined) {
    const on = body.enabled === true || body.enabled === '1' || body.enabled === 1;
    setSetting('music_enabled', on ? '1' : '0');
  }
  if (body.autoplay !== undefined) {
    const auto = body.autoplay === true || body.autoplay === '1' || body.autoplay === 1;
    setSetting('music_autoplay', auto ? '1' : '0');
  }
  if (body.play_mode !== undefined) {
    const mode = String(body.play_mode || '').trim();
    if (!['shuffle', 'sequential', 'single'].includes(mode)) {
      return res.status(400).json({ error: 'Mode putar musik tidak valid.' });
    }
    setSetting('music_play_mode', mode);
  }
  const enabled = getSetting('music_enabled', '1') !== '0';
  const autoplay = getSetting('music_autoplay', '0') === '1';
  const rawMode = getSetting('music_play_mode', 'shuffle');
  const play_mode = ['shuffle', 'sequential', 'single'].includes(rawMode) ? rawMode : 'shuffle';
  logAudit(req.admin, 'update', 'music', null, 'Pengaturan Musik Latar', `Autoplay=${autoplay ? 'ON' : 'OFF'}, Mode=${play_mode}`);
  res.json({
    ok: true,
    enabled,
    autoplay,
    play_mode,
    message: 'Pengaturan pemutaran musik latar berhasil disimpan.',
  });
});

router.put('/music/reorder', requireAdmin, requireMaster, (req, res) => {
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Daftar urutan lagu tidak valid.' });
  }
  const updateOrder = db.prepare('UPDATE music_tracks SET sort_order = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    ids.forEach((id, idx) => {
      updateOrder.run(idx + 1, id);
    });
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    return res.status(500).json({ error: 'Gagal menyimpan urutan playlist.' });
  }
  logAudit(req.admin, 'update', 'music', null, 'Urutan Playlist Musik', `Mengatur urutan ${ids.length} lagu`);
  res.json({ ok: true, message: 'Urutan playlist musik berhasil diperbarui.' });
});

router.patch('/music/:id/activate', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title FROM music_tracks WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Lagu tidak ditemukan.' });
  db.prepare('UPDATE music_tracks SET is_active = 0').run();
  db.prepare('UPDATE music_tracks SET is_active = 1 WHERE id = ?').run(id);
  logAudit(req.admin, 'update', 'music', id, existing.title, 'Mengganti lagu aktif platform');
  res.json({ ok: true, id, message: `Lagu "${existing.title}" sekarang aktif diputar untuk pengunjung.` });
});

router.delete('/music/:id', requireAdmin, requireMaster, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, file_path, is_active FROM music_tracks WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Lagu tidak ditemukan.' });
  db.prepare('DELETE FROM music_tracks WHERE id = ?').run(id);
  removeUploadedFile(existing.file_path);
  if (existing.is_active) {
    const nextTrack = db.prepare('SELECT id FROM music_tracks ORDER BY id DESC LIMIT 1').get();
    if (nextTrack) db.prepare('UPDATE music_tracks SET is_active = 1 WHERE id = ?').run(nextTrack.id);
  }
  logAudit(req.admin, 'delete', 'music', id, existing.title, 'Menghapus lagu dari daftar musik latar');
  res.json({ ok: true });
});

// ==========================================
// SUB-GALERI KEGIATAN KOLEKTIF (MASTER & CHILD — MAKS. 10 FOTO AKTIF)
// ==========================================

const MAX_COLLECTIVE_GALLERY_ACTIVE = 10;

function resolveGalleryTargetAdmin(req, explicitAdminId) {
  if (req.admin.role === 'master' && explicitAdminId) {
    const id = Number(explicitAdminId);
    if (Number.isInteger(id) && id > 0) {
      const target = db.prepare('SELECT id, name FROM admins WHERE id = ?').get(id);
      if (target) return target;
    }
  }
  return { id: req.admin.id, name: req.admin.name };
}

router.get('/gallery', requireAdmin, (req, res) => {
  const target = resolveGalleryTargetAdmin(req, req.query.admin_id);
  const photos = db
    .prepare(
      `SELECT id, admin_id, image_path, caption, event_date, sort_order, is_archived, created_at, updated_at
       FROM collective_photos
       WHERE admin_id = ?
       ORDER BY is_archived ASC, sort_order ASC, id DESC`
    )
    .all(target.id);
  const activeCount = photos.filter((p) => !p.is_archived).length;
  const archivedCount = photos.length - activeCount;
  const collectives =
    req.admin.role === 'master'
      ? db.prepare("SELECT id, name, role FROM admins WHERE is_active = 1 ORDER BY CASE WHEN role='master' THEN 0 ELSE 1 END, LOWER(name) ASC").all()
      : [];

  res.json({
    admin_id: target.id,
    collective_name: target.name,
    max_active: MAX_COLLECTIVE_GALLERY_ACTIVE,
    active_count: activeCount,
    archived_count: archivedCount,
    photos,
    collectives,
  });
});

router.post('/gallery', requireAdmin, handleUpload, (req, res) => {
  const photoFile = req.files?.galleryPhoto?.[0];
  if (!photoFile) {
    return res.status(400).json({ error: 'Berkas foto kegiatan (JPG/PNG/WebP) wajib diunggah.' });
  }

  const parsed = collectivePhotoSchema.safeParse(req.body || {});
  if (!parsed.success) {
    cleanupReqFiles(req.files);
    return res.status(400).json({ error: formatZodError(parsed.error) });
  }

  const target = resolveGalleryTargetAdmin(req, req.body?.admin_id);
  const isArchived =
    parsed.data.is_archived === true || parsed.data.is_archived === '1' || parsed.data.is_archived === 1 ? 1 : 0;

  if (!isArchived) {
    const activeCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM collective_photos WHERE admin_id = ? AND is_archived = 0')
      .get(target.id).cnt;
    if (activeCount >= MAX_COLLECTIVE_GALLERY_ACTIVE) {
      cleanupReqFiles(req.files);
      return res.status(400).json({
        error: `Kuota galeri aktif maksimal ${MAX_COLLECTIVE_GALLERY_ACTIVE} foto. Arsipkan atau hapus foto lama terlebih dahulu, atau simpan foto baru ke Arsip.`,
      });
    }
  }

  const caption = sanitizePlainText(parsed.data.caption || '', 180);
  const eventDate = sanitizePlainText(parsed.data.event_date || '', 40);
  const imagePath = `/uploads/gallery/${photoFile.filename}`;
  const maxOrder = db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM collective_photos WHERE admin_id = ?')
    .get(target.id).m;

  const info = db
    .prepare(
      `INSERT INTO collective_photos (admin_id, image_path, caption, event_date, sort_order, is_archived)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(target.id, imagePath, caption, eventDate, Number(maxOrder) + 1, isArchived);

  const photo = db.prepare('SELECT * FROM collective_photos WHERE id = ?').get(info.lastInsertRowid);
  logAudit(req.admin, 'create', 'gallery', photo.id, `${target.name}`, caption || 'Unggah foto kegiatan kolektif');
  res.status(201).json({
    photo,
    message: isArchived ? 'Foto kegiatan disimpan ke Arsip Galeri.' : 'Foto kegiatan berhasil ditambahkan ke galeri kolektif.',
  });
});

router.put('/gallery/reorder', requireAdmin, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Daftar urutan foto tidak valid.' });
  }

  const rows = db.prepare(`SELECT id, admin_id FROM collective_photos WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  if (req.admin.role !== 'master' && rows.some((r) => r.admin_id !== req.admin.id)) {
    return res.status(403).json({ error: 'Akses ditolak: Anda hanya bisa mengurutkan galeri kolektif sendiri.' });
  }

  const isMaster = req.admin.role === 'master' ? 1 : 0;
  const upd = db.prepare(
    "UPDATE collective_photos SET sort_order = ?, updated_at = datetime('now') WHERE id = ? AND (? = 1 OR admin_id = ?)"
  );
  db.exec('BEGIN');
  try {
    ids.forEach((id, idx) => upd.run(idx + 1, id, isMaster, req.admin.id));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  logAudit(req.admin, 'update', 'gallery', null, req.admin.name, `Mengatur ulang urutan ${ids.length} foto galeri`);
  res.json({ ok: true, message: 'Urutan foto galeri berhasil disimpan.' });
});

router.put('/gallery/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM collective_photos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Foto galeri tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.admin_id !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak: foto ini milik kolektif lain.' });
  }

  const parsed = collectivePhotoSchema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: formatZodError(parsed.error) });

  const nextCaption =
    parsed.data.caption !== undefined ? sanitizePlainText(parsed.data.caption, 180) : existing.caption || '';
  const nextDate =
    parsed.data.event_date !== undefined ? sanitizePlainText(parsed.data.event_date, 40) : existing.event_date || '';
  const nextArchived =
    parsed.data.is_archived !== undefined
      ? parsed.data.is_archived === true || parsed.data.is_archived === '1' || parsed.data.is_archived === 1
        ? 1
        : 0
      : existing.is_archived;

  if (existing.is_archived && !nextArchived) {
    const activeCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM collective_photos WHERE admin_id = ? AND is_archived = 0')
      .get(existing.admin_id).cnt;
    if (activeCount >= MAX_COLLECTIVE_GALLERY_ACTIVE) {
      return res.status(400).json({
        error: `Kuota galeri aktif maksimal ${MAX_COLLECTIVE_GALLERY_ACTIVE} foto. Arsipkan atau hapus foto aktif lainnya terlebih dahulu.`,
      });
    }
  }

  db.prepare(
    `UPDATE collective_photos
     SET caption = ?, event_date = ?, is_archived = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(nextCaption, nextDate, nextArchived, id);

  const photo = db.prepare('SELECT * FROM collective_photos WHERE id = ?').get(id);
  logAudit(req.admin, 'update', 'gallery', id, nextCaption || `Foto #${id}`, nextArchived ? 'Arsipkan / ubah foto galeri' : 'Perbarui foto galeri');
  res.json({ ok: true, photo, message: 'Foto galeri berhasil diperbarui.' });
});

router.delete('/gallery/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM collective_photos WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Foto galeri tidak ditemukan.' });
  if (req.admin.role !== 'master' && existing.admin_id !== req.admin.id) {
    return res.status(403).json({ error: 'Akses ditolak: foto ini milik kolektif lain.' });
  }

  db.prepare('DELETE FROM collective_photos WHERE id = ?').run(id);
  removeUploadedFile(existing.image_path);
  logAudit(req.admin, 'delete', 'gallery', id, existing.caption || `Foto #${id}`, 'Menghapus foto galeri kolektif');
  res.json({ ok: true, message: 'Foto galeri berhasil dihapus.' });
});

// ==========================================
// BACKUP EXPORT (MASTER ONLY)
// ==========================================

router.get('/backup', requireAdmin, requireMaster, (_req, res) => {
  const categories = db.prepare('SELECT * FROM categories ORDER BY id ASC').all();
  const books = db.prepare(`
    SELECT id, slug, title, author, category_id, year, language, description,
           cover_path, file_path, file_type, file_size, page_count, status,
           views, readers, downloads, shares, source_collective, uploaded_by, created_at, updated_at
    FROM books ORDER BY id ASC
  `).all();
  const films = db.prepare('SELECT * FROM films ORDER BY id ASC').all();

  const payload = {
    exportedAt: new Date().toISOString(),
    platform: 'Pustaka Jaringan',
    categories,
    books,
    films,
  };

  const filename = `pustaka-jaringan-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(payload, null, 2));
});

export default router;
