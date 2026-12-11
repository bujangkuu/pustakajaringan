import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, getSetting } from './db.js';
import { CONFIG } from './config.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

/**
 * Strong password policy: min 8 chars, uppercase, lowercase, digit, and special character (e.g., Kolektif2026!)
 */
export function validateStrongPassword(password) {
  const pw = String(password || '');
  const ok =
    pw.length >= 8 &&
    /[A-Z]/.test(pw) &&
    /[a-z]/.test(pw) &&
    /[0-9]/.test(pw) &&
    /[^A-Za-z0-9]/.test(pw);
  if (!ok) {
    return 'Password minimal 8 karakter serta wajib mengandung huruf besar, huruf kecil, angka, dan karakter spesial (contoh: Kolektif2026!).';
  }
  return null;
}

export function generateBase32Secret(byteLength = 20) {
  const bytes = crypto.randomBytes(byteLength);
  let bits = '';
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, '0');
  }
  let output = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    output += BASE32_ALPHABET[parseInt(chunk, 2)];
  }
  return output;
}

function base32ToBuffer(base32) {
  const cleaned = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of cleaned) {
    const val = BASE32_ALPHABET.indexOf(ch);
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secret, timeStepOffset = 0) {
  const key = base32ToBuffer(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secret, token) {
  const clean = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean) || !secret) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email, secret) {
  const issuer = encodeURIComponent('Pustaka Jaringan');
  const label = encodeURIComponent(`Pustaka Jaringan:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function createSession(adminId, pending2fa = false) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + CONFIG.SESSION_TTL_MS).toISOString();
  db.prepare('INSERT INTO sessions (token, admin_id, pending_2fa, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, adminId, pending2fa ? 1 : 0, expiresAt);
  return { token, expiresAt };
}

export function getSession(token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT s.token, s.admin_id, s.pending_2fa, s.expires_at,
           a.email, a.name, a.role, a.is_active, a.avatar_path, a.bio, a.instagram_url, a.threads_url, a.totp_enabled, a.totp_secret
    FROM sessions s
    JOIN admins a ON a.id = s.admin_id
    WHERE s.token = ?
  `).get(token);

  if (!row) return null;
  if (!row.is_active || new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

export function completeSession2FA(token) {
  db.prepare('UPDATE sessions SET pending_2fa = 0 WHERE token = ?').run(token);
}

export function deleteSession(token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function setSessionCookie(res, token) {
  res.cookie(CONFIG.COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.COOKIE_SECURE,
    maxAge: CONFIG.SESSION_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(CONFIG.COOKIE_NAME, { path: '/' });
}

export function isAuthEnabled() {
  return getSetting('auth_enabled', '1') !== '0';
}

export function requireAdmin(req, res, next) {
  const token = req.cookies?.[CONFIG.COOKIE_NAME];
  const session = getSession(token);
  if (session && !session.pending_2fa) {
    req.admin = {
      id: session.admin_id,
      email: session.email,
      name: session.name,
      role: session.role === 'master' ? 'master' : 'child',
      is_active: Boolean(session.is_active),
      avatar_path: session.avatar_path || '',
      totp_enabled: Boolean(session.totp_enabled),
    };
    return next();
  }

  return res.status(401).json({ error: 'Autentikasi admin diperlukan.' });
}

export function requireMaster(req, res, next) {
  if (!req.admin || req.admin.role !== 'master') {
    return res.status(403).json({ error: 'Akses ditolak. Fitur ini hanya tersedia untuk akun Master Admin.' });
  }
  next();
}

export function createAnonymousVisitorHash(req) {
  const day = new Date().toISOString().slice(0, 10);
  const raw = `${req.ip || 'unknown'}|${req.headers['user-agent'] || ''}|${day}|${CONFIG.SESSION_SECRET}`;
  return {
    dayKey: day,
    visitorHash: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24),
  };
}
