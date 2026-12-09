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
} from '../db.js';
import { COVERS_DIR, PDF_DIR, ROOT_DIR, CONFIG } from '../config.js';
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
  filmInputSchema,
  formatZodError,
  loginSchema,
  parseOfficialYouTubeUrl,
  sanitizePlainText,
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
    else cb(null, PDF_DIR);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const isImageField = ['cover', 'poster', 'avatar', 'logo'].includes(file.fieldname);
    const allowedExt = isImageField
      ? ['.jpg', '.jpeg', '.png', '.webp'].includes(rawExt)
        ? rawExt === '.jpeg'
          ? '.jpg'
          : rawExt
        : '.jpg'
      : ['.pdf', '.epub'].includes(rawExt)
      ? rawExt
      : '.pdf';
    // Randomized UUID filename prevents Path Traversal and predictable file execution
    cb(null, `${crypto.randomUUID()}${allowedExt}`);
  },
});

function createUploadMiddleware() {
  const maxMb = Math.max(1, Math.min(250, Number(getSetting('max_upload_mb', String(CONFIG.MAX_UPLOAD_MB)))));
  return multer({
    storage,
    limits: { fileSize: maxMb * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.fieldname === 'bookFile') {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ext === '.pdf' || ext === '.epub' || file.mimetype === 'application/pdf' || file.mimetype === 'application/epub+zip') {
          return cb(null, true);
        }
        return cb(new Error('Format buku harus PDF atau EPUB.'));
      }
      if (['cover', 'poster', 'avatar', 'logo'].includes(file.fieldname)) {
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
    const upload = createUploadMiddleware();
    upload(req, res, (err) => {
      if (err) {
        cleanupReqFiles(req.files);
        if (err.code === 'LIMIT_FILE_SIZE') {
          const maxMb = getSetting('max_upload_mb', String(CONFIG.MAX_UPLOAD_MB));
          return res.status(400).json({ error: `Ukuran berkas melebihi batas maksimal ${maxMb} MB.` });
        }
        return res.status(400).json({ error: err.message || 'Gagal mengunggah berkas.' });
      }

      // Magic Bytes signature & strict size validation (50 MB PDF/EPUB, 5 MB JPG/PNG/WebP)
      if (req.files) {
        for (const [field, list] of Object.entries(req.files)) {
          const kind = field === 'bookFile' ? 'book' : 'image';
          for (const f of list || []) {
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
  if (!relPath || !String(relPath).startsWith('/uploads/')) return;
  try {
    const full = path.resolve(ROOT_DIR, relPath.replace(/^\/+/, ''));
    if (full.startsWith(path.resolve(ROOT_DIR, 'uploads')) && fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  } catch {}
}

// ==========================================
// AUTHENTICATION, 2FA, PASSWORD RECOVERY & SELF PASSWORD CHANGE
// ==========================================

router.get('/me', (req, res) => {
  const token = req.cookies?.[CONFIG.COOKIE_NAME];
  const session = getSession(token);
  if (!session) {
    return res.json({ authenticated: false, pending2fa: false });
  }
  if (session.pending_2fa) {
    return res.json({ authenticated: false, pending2fa: true, email: session.email });
  }
  res.json({
    authenticated: true,
    pending2fa: false,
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

  const needs2fa = Boolean(admin.totp_enabled && admin.totp_secret);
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
      total_categories: totalCategories,
      total_admins: totalAdmins,
    },
    topBooks,
    topFilms,
    settings: {
      max_upload_mb: Number(getSetting('max_upload_mb', String(CONFIG.MAX_UPLOAD_MB))),
    },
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
  const type = parsed.data.type === 'film' ? 'film' : 'book';
  const description = sanitizePlainText(parsed.data.description || '', 400);
  const descriptionEn = sanitizePlainText(parsed.data.description_en || description, 400);

  if (!name) return res.status(400).json({ error: 'Nama kategori wajib diisi.' });
  const slug = uniqueCategorySlug(type === 'film' ? `${name} film` : name);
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

  const name = String(req.body?.name || existing.name).trim();
  const nameEn = String(req.body?.name_en || existing.name_en || name).trim();
  const type = req.body?.type === 'film' ? 'film' : req.body?.type === 'book' ? 'book' : existing.type;
  const description = req.body?.description !== undefined ? String(req.body.description).trim() : existing.description;
  const descriptionEn =
    req.body?.description_en !== undefined ? String(req.body.description_en).trim() : existing.description_en;
  const slug = name !== existing.name ? uniqueCategorySlug(type === 'film' ? `${name} film` : name, id) : existing.slug;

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

// ==========================================
// ADMIN ACCOUNTS MANAGEMENT (EXCLUSIVE MASTER ONLY — 403 FOR CHILD)
// ==========================================

router.get('/accounts', requireAdmin, requireMaster, (_req, res) => {
  const accounts = db.prepare(`
    SELECT a.id, a.email, a.name, a.role, a.is_active, a.avatar_path, a.bio, a.instagram_url, a.threads_url, a.totp_enabled, a.created_at,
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

  if (newPassword) {
    db.prepare('UPDATE admins SET name = ?, email = ?, role = ?, avatar_path = ?, bio = ?, instagram_url = ?, threads_url = ?, password_hash = ? WHERE id = ?')
      .run(name, email, role, avatarPath, bio, instagramUrl, threadsUrl, hashPassword(newPassword), id);
  } else {
    db.prepare('UPDATE admins SET name = ?, email = ?, role = ?, avatar_path = ?, bio = ?, instagram_url = ?, threads_url = ? WHERE id = ?')
      .run(name, email, role, avatarPath, bio, instagramUrl, threadsUrl, id);
  }

  if (name !== existing.name) {
    db.prepare('UPDATE books SET uploaded_by = ? WHERE created_by = ?').run(name, id);
    db.prepare('UPDATE films SET uploaded_by = ? WHERE created_by = ?').run(name, id);
  }

  logAudit(req.admin, 'update', 'admin', id, `${name} (${email})`, `Edit akun (${role}${newPassword ? ', ganti password' : ''})`);
  const updated = db
    .prepare('SELECT id, email, name, role, is_active, avatar_path, bio, instagram_url, threads_url, totp_enabled, created_at FROM admins WHERE id = ?')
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
