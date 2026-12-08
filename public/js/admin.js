import { api } from './api.js';
import { getLang } from './i18n.js';
import { applySiteBranding } from './app.js';
import { attachImageEditors } from './imageEditor.js';

const L = (idText, enText) => (getLang() === 'en' ? enText : idText);

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

const EYE_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>';

function attachPasswordToggles(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.dataset.pwEyeBound === '1') return;
    input.dataset.pwEyeBound = '1';

    const wrap = document.createElement('div');
    wrap.className = 'pw-input-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye-btn';
    btn.setAttribute('aria-label', 'Tampilkan atau sembunyikan password');
    btn.title = 'Tampilkan / Sembunyikan Password';
    btn.innerHTML = EYE_SVG;
    wrap.appendChild(btn);

    btn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.innerHTML = showing ? EYE_SVG : EYE_OFF_SVG;
    });
  });
}

function validateStrongPasswordClient(pw) {
  const s = String(pw || '');
  return s.length >= 8 && /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9]/.test(s) && /[^A-Za-z0-9]/.test(s);
}

/**
 * Sleek centered custom confirmation modal (replaces native window.confirm)
 */
function showConfirmDialog({ title, message, confirmText, danger = true }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop dialog-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="dialog-card">
        <div class="dialog-header">
          <div class="dialog-icon ${danger ? 'dialog-icon-danger' : ''}">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </div>
          <div>
            <h3 class="dialog-title">${esc(title || L('Konfirmasi', 'Confirmation'))}</h3>
            <p class="dialog-msg">${esc(message)}</p>
          </div>
        </div>
        <div class="dialog-actions">
          <button type="button" class="btn" id="dlg-cancel">${L('Batal', 'Cancel')}</button>
          <button type="button" class="btn ${danger ? 'btn-primary' : 'btn-primary'}" id="dlg-ok">${esc(confirmText || L('Ya, Lanjutkan', 'Confirm'))}</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const close = (val) => {
      window.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });
    backdrop.querySelector('#dlg-cancel').addEventListener('click', () => close(false));
    backdrop.querySelector('#dlg-ok').addEventListener('click', () => close(true));
    backdrop.querySelector('#dlg-ok').focus();
  });
}

/**
 * Sleek centered custom password prompt modal with Eye toggle & live strong-password validation
 * (replaces native window.prompt for Reset PW)
 */
function showPasswordPromptDialog({ title, subtitle }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop dialog-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.innerHTML = `
      <div class="dialog-card">
        <div class="dialog-header">
          <div class="dialog-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          </div>
          <div style="flex:1;min-width:0;">
            <h3 class="dialog-title">${esc(title)}</h3>
            <p class="dialog-msg">${esc(subtitle)}</p>
          </div>
        </div>
        <form id="dlg-pw-form" style="margin-top:14px;">
          <div id="dlg-pw-err"></div>
          <div class="form-group">
            <label for="dlg-pw-input">${L('Password Baru *', 'New Password *')}</label>
            <input id="dlg-pw-input" type="password" class="text-input" required placeholder="${L('Contoh: Kolektif2026!', 'e.g., Kolektif2026!')}" autocomplete="new-password">
            <small style="color:var(--text-muted);font-size:0.76rem;">
              ${L(
                'Wajib min. 8 karakter: huruf besar, huruf kecil, angka, dan karakter spesial (!@#$%^&*).',
                'Min. 8 chars: uppercase, lowercase, number, and special character (!@#$%^&*).'
              )}
            </small>
          </div>
          <div class="dialog-actions">
            <button type="button" class="btn" id="dlg-cancel">${L('Batal', 'Cancel')}</button>
            <button type="submit" class="btn btn-primary">${L('Simpan Password', 'Save Password')}</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);
    attachPasswordToggles(backdrop);

    const input = backdrop.querySelector('#dlg-pw-input');
    const errBox = backdrop.querySelector('#dlg-pw-err');
    input.focus();

    const close = (val) => {
      window.removeEventListener('keydown', onKey);
      backdrop.remove();
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
    };
    window.addEventListener('keydown', onKey);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(null);
    });
    backdrop.querySelector('#dlg-cancel').addEventListener('click', () => close(null));
    backdrop.querySelector('#dlg-pw-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = input.value;
      if (!validateStrongPasswordClient(val)) {
        errBox.innerHTML = `<div class="alert-box alert-error">${L(
          'Password minimal 8 karakter serta wajib mengandung huruf besar, huruf kecil, angka, dan karakter spesial (contoh: Kolektif2026!).',
          'Password must be at least 8 chars with uppercase, lowercase, number, and a special character (e.g., Kolektif2026!).'
        )}</div>`;
        return;
      }
      close(val);
    });
  });
}

function extractYouTubePreviewId(raw) {
  const s = String(raw || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  const m = s.match(/(?:v=|\/embed\/|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

export async function mountAdmin(container, { navigate, showToast }) {
  const state = {
    auth: null,
    tab: 'overview', // overview | books | films | add | categories | accounts | audit | security
    addType: '', // '' (chooser) | 'book' | 'film'
    dashboard: null,
    branding: { site_name: 'Arsip Bawah Tanah', site_tagline: 'Pustaka Digital Terbuka', site_logo: '' },
    books: [],
    films: [],
    categories: [],
    accounts: [],
    auditLogs: [],
    statusFilter: '',
    searchQuery: '',
    authMode: 'login', // login | 2fa | forgot | reset
    devResetToken: '',
  };

  function isMaster() {
    return state.auth?.admin?.role === 'master';
  }

  async function refreshAuth() {
    state.auth = await api.adminMe();
    if (state.auth.pending2fa) state.authMode = '2fa';
  }

  async function loadCmsData() {
    const baseCalls = [
      api.adminDashboard(),
      api.adminBooks({ status: state.statusFilter, q: state.searchQuery }),
      api.adminFilms({ status: state.statusFilter, q: state.searchQuery }),
      api.getCategories(''),
      api.getBranding(),
    ];
    if (isMaster()) {
      baseCalls.push(api.adminAccounts(), api.adminAuditLogs(100));
    }

    const results = await Promise.all(baseCalls);
    state.dashboard = results[0];
    state.books = results[1].books;
    state.films = results[2].films;
    state.categories = results[3].categories;
    state.branding = results[4];
    if (isMaster()) {
      state.accounts = results[5].accounts;
      state.auditLogs = results[6].logs;
    } else {
      state.accounts = [];
      state.auditLogs = [];
    }
  }

  function renderAuthScreen() {
    if (state.authMode === '2fa') {
      container.innerHTML = `
        <div class="container">
          <div class="auth-card">
            <span class="eyebrow">AUTENTIKASI DUA FAKTOR (2FA)</span>
            <h1>Verifikasi Kode TOTP</h1>
            <p>Masukkan 6 digit kode dari aplikasi autentikator Anda untuk akun <strong>${esc(state.auth?.email || '')}</strong>.</p>
            <div id="auth-msg"></div>
            <form id="verify-2fa-form">
              <div class="form-group">
                <label for="totp-code">Kode 6 Digit</label>
                <input id="totp-code" class="text-input" type="text" inputmode="numeric" maxlength="6" placeholder="123456" required autocomplete="one-time-code">
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;">Verifikasi & Masuk</button>
              <button type="button" id="back-to-login" class="btn" style="width:100%;margin-top:8px;">Kembali ke Login</button>
            </form>
          </div>
        </div>
      `;

      document.getElementById('verify-2fa-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = document.getElementById('totp-code').value.trim();
        try {
          await api.adminVerify2FA(code);
          showToast('Verifikasi 2FA berhasil.');
          await init();
        } catch (err) {
          document.getElementById('auth-msg').innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        }
      });

      document.getElementById('back-to-login').addEventListener('click', async () => {
        await api.adminLogout().catch(() => {});
        state.authMode = 'login';
        renderAuthScreen();
      });
      return;
    }

    if (state.authMode === 'forgot') {
      container.innerHTML = `
        <div class="container">
          <div class="auth-card">
            <span class="eyebrow">PEMULIHAN PASSWORD</span>
            <h1>Lupa Password Pengelola</h1>
            <p>Masukkan email admin terdaftar untuk membuat token pemulihan password.</p>
            <div id="auth-msg"></div>
            <form id="forgot-form">
              <div class="form-group">
                <label for="forgot-email">Email Admin</label>
                <input id="forgot-email" class="text-input" type="email" required placeholder="admin@arsipbawahtanah.org">
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;">Buat Token Pemulihan</button>
              <button type="button" id="to-login-btn" class="btn" style="width:100%;margin-top:8px;">Kembali ke Login</button>
            </form>
          </div>
        </div>
      `;

      document.getElementById('forgot-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('forgot-email').value.trim();
        try {
          const res = await api.adminForgotPassword(email);
          state.devResetToken = res.devResetToken || '';
          state.authMode = 'reset';
          renderAuthScreen();
          showToast(res.message);
        } catch (err) {
          document.getElementById('auth-msg').innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        }
      });

      document.getElementById('to-login-btn').addEventListener('click', () => {
        state.authMode = 'login';
        renderAuthScreen();
      });
      return;
    }

    if (state.authMode === 'reset') {
      container.innerHTML = `
        <div class="container">
          <div class="auth-card">
            <span class="eyebrow">ATUR ULANG PASSWORD</span>
            <h1>Masukkan Password Baru</h1>
            <p>Gunakan token pemulihan untuk menetapkan password baru (minimal 8 karakter).</p>
            ${
              state.devResetToken
                ? `<div class="alert-box alert-success">Token pemulihan lokal: <code>${esc(state.devResetToken)}</code></div>`
                : ''
            }
            <div id="auth-msg"></div>
            <form id="reset-form">
              <div class="form-group">
                <label for="reset-token">Token Pemulihan</label>
                <input id="reset-token" class="text-input" type="text" required value="${esc(state.devResetToken)}">
              </div>
              <div class="form-group">
                <label for="reset-pass">Password Baru</label>
                <input id="reset-pass" class="text-input" type="password" minlength="8" required>
              </div>
              <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Password Baru</button>
              <button type="button" id="to-login-btn" class="btn" style="width:100%;margin-top:8px;">Kembali ke Login</button>
            </form>
          </div>
        </div>
      `;

      document.getElementById('reset-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const token = document.getElementById('reset-token').value.trim();
        const newPassword = document.getElementById('reset-pass').value;
        try {
          const res = await api.adminResetPassword(token, newPassword);
          showToast(res.message);
          state.authMode = 'login';
          renderAuthScreen();
        } catch (err) {
          document.getElementById('auth-msg').innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        }
      });

      document.getElementById('to-login-btn').addEventListener('click', () => {
        state.authMode = 'login';
        renderAuthScreen();
      });
      attachPasswordToggles(container);
      return;
    }

    // Default Login screen (/admin/login)
    container.innerHTML = `
      <div class="container">
        <div class="auth-card">
          <span class="eyebrow">PORTAL PENGELOLA PUSTAKA JARINGAN • MASTER & CHILD</span>
          <h1>Login Pengelola Pustaka Jaringan</h1>
          <p>Halaman ini khusus pengelola komunitas. Pengunjung publik tetap dapat membaca buku & menonton film tanpa login.</p>
          <div id="auth-msg"></div>
          <form id="login-form">
            <div class="form-group">
              <label for="admin-email">Email</label>
              <input id="admin-email" class="text-input" type="email" required value="admin@arsipbawahtanah.org" autocomplete="username">
            </div>
            <div class="form-group">
              <label for="admin-password">Password</label>
              <input id="admin-password" class="text-input" type="password" required placeholder="••••••••" autocomplete="current-password">
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Masuk ke Dashboard</button>
          </form>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:0.84rem;">
            <button type="button" id="forgot-link" style="background:none;border:none;color:var(--accent);padding:0;">Lupa password?</button>
            <a href="/" data-link style="color:var(--text-muted);">← Kembali ke Publik</a>
          </div>
          <div class="code-box" style="margin-top:14px;font-size:0.74rem;color:var(--text-muted);">
            <strong>Akun Uji Awal:</strong><br>
            Master: <code>admin@arsipbawahtanah.org</code> / <code>Arsip2026!</code><br>
            Child: <code>kolektif@arsipbawahtanah.org</code> / <code>Kolektif2026!</code>
          </div>
        </div>
      </div>
    `;

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('admin-email').value.trim();
      const password = document.getElementById('admin-password').value;
      try {
        const res = await api.adminLogin(email, password);
        if (res.requires2fa) {
          state.auth = { authenticated: false, pending2fa: true, email };
          state.authMode = '2fa';
          renderAuthScreen();
        } else {
          showToast(`Selamat datang, ${res.admin.name} (${res.admin.role.toUpperCase()}).`);
          if (window.location.pathname === '/admin/login') {
            window.history.replaceState({}, '', '/admin');
          }
          await init();
        }
      } catch (err) {
        document.getElementById('auth-msg').innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      }
    });

    document.getElementById('forgot-link').addEventListener('click', () => {
      state.authMode = 'forgot';
      renderAuthScreen();
    });
    attachPasswordToggles(container);
  }

  function renderDashboard() {
    const s = state.dashboard.stats;
    const maxMb = state.dashboard.settings.max_upload_mb;
    const admin = state.auth.admin;
    const master = isMaster();

    // Prevent child from landing on master-only tabs
    if (!master && ['categories', 'accounts', 'audit', 'appearance', 'about', 'home'].includes(state.tab)) {
      state.tab = 'overview';
    }

    container.innerHTML = `
      <div class="container">
        <div class="admin-header">
          <div>
            <span class="eyebrow">${L('CMS PUSTAKA JARINGAN • ROLE:', 'PUSTAKA JARINGAN CMS • ROLE:')} ${master ? L('MASTER ADMIN (AKSES PENUH)', 'MASTER ADMIN (FULL ACCESS)') : L('CHILD ADMIN (KOLEKTIF)', 'CHILD ADMIN (COLLECTIVE)')}</span>
            <h1 style="font-family:var(--font-serif);margin:0;">${L('Dashboard Pengelola Pustaka Jaringan', 'Pustaka Jaringan Manager Dashboard')}</h1>
            <p style="margin:4px 0 0;color:var(--text-muted);font-size:0.88rem;">
              ${L('Masuk sebagai', 'Signed in as')} <strong>${esc(admin.name)}</strong> (${esc(admin.email)}) • 2FA: ${admin.totp_enabled ? L('Aktif', 'Active') : L('Belum aktif', 'Inactive')}
            </p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="quick-add-btn">${L('+ Tambah Koleksi', '+ Add Collection')}</button>
            ${master ? `<a href="/api/admin/backup" class="btn btn-sm">${L('Unduh Backup JSON', 'Download JSON Backup')}</a>` : ''}
            <button type="button" class="btn btn-danger btn-sm" id="admin-logout-btn">${L('Keluar', 'Log Out')}</button>
          </div>
        </div>

        <div class="admin-tabs" role="tablist">
          <button type="button" class="pill ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">${L('Ringkasan', 'Overview')}</button>
          <button type="button" class="pill ${state.tab === 'add' ? 'active' : ''}" data-tab="add">${L('+ Tambah Koleksi', '+ Add Collection')}</button>
          <button type="button" class="pill ${state.tab === 'books' ? 'active' : ''}" data-tab="books">${L('Kelola Buku', 'Manage Books')} (${s.total_books})</button>
          <button type="button" class="pill ${state.tab === 'films' ? 'active' : ''}" data-tab="films">${L('Kelola Film', 'Manage Films')} (${s.total_films})</button>
          ${master ? `<button type="button" class="pill ${state.tab === 'categories' ? 'active' : ''}" data-tab="categories">${L('Kelola Kategori', 'Categories')} (${s.total_categories})</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'accounts' ? 'active' : ''}" data-tab="accounts">${L('Kelola Admin', 'Manage Admins')} (${s.total_admins})</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'appearance' ? 'active' : ''}" data-tab="appearance">${L('Header & Footer', 'Header & Footer')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'home' ? 'active' : ''}" data-tab="home">${L('Kontrol Beranda', 'Home Control')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'about' ? 'active' : ''}" data-tab="about">${L('Halaman Tentang', 'About Page')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'audit' ? 'active' : ''}" data-tab="audit">${L('Log Aktivitas', 'Activity Log')}</button>` : ''}
          <button type="button" class="pill ${state.tab === 'security' ? 'active' : ''}" data-tab="security">${L('Profil & Keamanan', 'Profile & Security')}</button>
        </div>

        <div id="admin-tab-content"></div>
      </div>
    `;

    document.getElementById('quick-add-btn').addEventListener('click', () => {
      state.tab = 'add';
      state.addType = '';
      renderDashboard();
    });

    document.getElementById('admin-logout-btn').addEventListener('click', async () => {
      await api.adminLogout();
      showToast('Anda telah keluar dari CMS.');
      state.auth = { authenticated: false };
      state.authMode = 'login';
      renderAuthScreen();
    });

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.getAttribute('data-tab');
        if (state.tab === 'add') state.addType = '';
        renderDashboard();
      });
    });

    const tabHost = document.getElementById('admin-tab-content');

    if (state.tab === 'overview') renderOverviewTab(tabHost, s);
    else if (state.tab === 'add') renderUnifiedAddTab(tabHost, maxMb);
    else if (state.tab === 'books') renderBooksTab(tabHost);
    else if (state.tab === 'films') renderFilmsTab(tabHost);
    else if (state.tab === 'categories' && master) renderCategoriesTab(tabHost);
    else if (state.tab === 'accounts' && master) renderAccountsTab(tabHost, maxMb, admin);
    else if (state.tab === 'appearance' && master) renderAppearanceTab(tabHost);
    else if (state.tab === 'home' && master) renderHomeControlTab(tabHost);
    else if (state.tab === 'about' && master) renderAboutCmsTab(tabHost);
    else if (state.tab === 'audit' && master) renderAuditTab(tabHost);
    else if (state.tab === 'security') renderSecurityTab(tabHost, admin);

    attachImageEditors(tabHost);
    attachPasswordToggles(tabHost);
  }

  // =========================================================================
  // TAB 1: OVERVIEW
  // =========================================================================
  function renderOverviewTab(host, s) {
    host.innerHTML = `
      <div class="admin-kpi-grid">
        <div class="stat-tile"><span class="stat-val">${s.total_books}</span><span class="stat-label">${L(`Total Buku (${s.publik_books} publik)`, `Total Books (${s.publik_books} public)`)}</span></div>
        <div class="stat-tile"><span class="stat-val">${s.total_films}</span><span class="stat-label">${L(`Total Film (${s.publik_films} publik)`, `Total Films (${s.publik_films} public)`)}</span></div>
        <div class="stat-tile"><span class="stat-val">${Number(s.total_views).toLocaleString('id-ID')}</span><span class="stat-label">${L('Views Buku', 'Book Views')}</span></div>
        <div class="stat-tile"><span class="stat-val">${Number(s.total_film_views).toLocaleString('id-ID')}</span><span class="stat-label">${L('Views Film', 'Film Views')}</span></div>
        <div class="stat-tile"><span class="stat-val">${Number(s.total_readers).toLocaleString('id-ID')}</span><span class="stat-label">${L('Pembaca Unik', 'Unique Readers')}</span></div>
        <div class="stat-tile"><span class="stat-val">${Number(s.total_downloads).toLocaleString('id-ID')}</span><span class="stat-label">${L('Unduhan PDF', 'PDF Downloads')}</span></div>
      </div>

      <div class="form-grid-2">
        <div class="panel-card">
          <h2>${L('Buku Terpopuler', 'Most Viewed Books')}</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>${L('Judul', 'Title')}</th><th>${L('Kontributor', 'Contributor')}</th><th>Views</th></tr></thead>
              <tbody>
                ${state.dashboard.topBooks
                  .map(
                    (b) => `
                  <tr>
                    <td><a href="/buku/${esc(b.slug)}" data-link style="font-weight:600;">${esc(b.title)}</a></td>
                    <td style="font-size:0.8rem;color:var(--text-muted);">${esc(b.uploaded_by || '-')}</td>
                    <td style="font-family:var(--font-mono);">${b.views}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="panel-card">
          <h2>${L('Film Terpopuler', 'Most Viewed Films')}</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>${L('Judul Film', 'Film Title')}</th><th>${L('Kontributor', 'Contributor')}</th><th>Views</th></tr></thead>
              <tbody>
                ${state.dashboard.topFilms
                  .map(
                    (f) => `
                  <tr>
                    <td><a href="/film/${esc(f.slug)}" data-link style="font-weight:600;">${esc(f.title)}</a></td>
                    <td style="font-size:0.8rem;color:var(--text-muted);">${esc(f.uploaded_by || '-')}</td>
                    <td style="font-family:var(--font-mono);">${f.views}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // TAB 2: UNIFIED "+ TAMBAH KOLEKSI" (PILIH BUKU PDF ATAU FILM YOUTUBE)
  // =========================================================================
  function renderUnifiedAddTab(host, maxMb) {
    if (!state.addType) {
      host.innerHTML = `
        <div class="panel-card">
          <h2>Pilih Tipe Koleksi yang Ingin Ditambahkan</h2>
          <p style="color:var(--text-muted);margin-top:-6px;margin-bottom:20px;">
            Kredit kolektif akan otomatis dicatat atas nama akun Anda: <strong>${esc(state.auth.admin.name)}</strong>.
          </p>
          <div class="type-chooser-grid">
            <button type="button" class="type-choice-card" id="choose-book-btn">
              <div class="type-choice-icon">📚</div>
              <h3>Buku (E-Book PDF / EPUB)</h3>
              <p>Unggah berkas PDF/EPUB beserta sampul & metadata. Teks diekstrak otomatis dan langsung tampil dengan 3D Flipbook.</p>
            </button>

            <button type="button" class="type-choice-card" id="choose-film-btn">
              <div class="type-choice-icon">🎬</div>
              <h3>Film (Video YouTube)</h3>
              <p>Sematkan film dokumenter, arsip, atau fiksi independen dari link YouTube lengkap dengan poster otomatis & info kru.</p>
            </button>
          </div>
        </div>
      `;

      document.getElementById('choose-book-btn').addEventListener('click', () => {
        state.addType = 'book';
        renderDashboard();
      });
      document.getElementById('choose-film-btn').addEventListener('click', () => {
        state.addType = 'film';
        renderDashboard();
      });
      return;
    }

    if (state.addType === 'book') {
      const bookCats = state.categories.filter((c) => c.type !== 'film');
      host.innerHTML = `
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
            <h2 style="margin:0;">Tambah Buku (E-Book PDF / EPUB)</h2>
            <button type="button" class="btn btn-sm" id="back-type-btn">← Ganti Tipe Koleksi</button>
          </div>
          <div id="upload-feedback"></div>
          <form id="upload-book-form">
            <div class="form-grid-2">
              <div class="form-group">
                <label for="up-file">Berkas Buku (PDF / EPUB, maks. ${maxMb} MB) *</label>
                <input id="up-file" name="bookFile" type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" class="text-input" required>
              </div>
              <div class="form-group">
                <label for="up-cover">Sampul Buku (Opsional — dibuat otomatis jika kosong)</label>
                <input id="up-cover" name="cover" type="file" accept="image/*" class="text-input">
              </div>
              <div class="form-group">
                <label for="up-title">Judul Buku *</label>
                <input id="up-title" name="title" class="text-input" required placeholder="Contoh: Catatan Perpustakaan Jalanan">
              </div>
              <div class="form-group">
                <label for="up-author">Penulis / Kolektif *</label>
                <input id="up-author" name="author" class="text-input" required placeholder="Contoh: Kolektif Lapak Baca">
              </div>
              <div class="form-group">
                <label for="up-cat">Kategori Buku</label>
                <select id="up-cat" name="category_id" class="select-input">
                  <option value="">-- Pilih Kategori --</option>
                  ${bookCats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group">
                <label for="up-year">Tahun Terbit</label>
                <input id="up-year" name="year" type="number" class="text-input" value="${new Date().getFullYear()}">
              </div>
              <div class="form-group">
                <label for="up-lang">Bahasa</label>
                <select id="up-lang" name="language" class="select-input">
                  <option value="id">Bahasa Indonesia (id)</option>
                  <option value="en">English (en)</option>
                </select>
              </div>
              <div class="form-group">
                <label for="up-status">Status Publikasi</label>
                <select id="up-status" name="status" class="select-input">
                  <option value="publik">Publik (Langsung Terbit Otomatis)</option>
                  <option value="draft">Draft</option>
                  <option value="tersembunyi">Tersembunyi</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label for="up-desc">Deskripsi / Ringkasan</label>
              <textarea id="up-desc" name="description" class="textarea-input" rows="4" placeholder="Ringkasan singkat isi buku..."></textarea>
            </div>
            <button type="submit" class="btn btn-primary" id="upload-submit-btn">Unggah & Terbitkan Buku</button>
          </form>
        </div>
      `;

      document.getElementById('back-type-btn').addEventListener('click', () => {
        state.addType = '';
        renderDashboard();
      });

      document.getElementById('upload-book-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const btn = document.getElementById('upload-submit-btn');
        const fb = document.getElementById('upload-feedback');
        btn.disabled = true;
        btn.textContent = 'Mengunggah & memproses PDF...';
        fb.innerHTML = '';

        try {
          const res = await api.adminCreateBook(new FormData(form));
          showToast(res.message);
          fb.innerHTML = `
            <div class="alert-box alert-success">
              <strong>${esc(res.message)}</strong> (${res.book.page_count} halaman)<br>
              <a href="/buku/${esc(res.book.slug)}" data-link style="color:var(--accent);text-decoration:underline;font-weight:600;">Buka Halaman Buku (3D Flipbook) →</a>
            </div>
          `;
          form.reset();
          await loadCmsData();
        } catch (err) {
          fb.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Unggah & Terbitkan Buku';
        }
      });
      return;
    }

    // Add Film Form
    const filmCats = state.categories.filter((c) => c.type === 'film');
    host.innerHTML = `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;">
          <h2 style="margin:0;">Tambah Film (YouTube Embed)</h2>
          <button type="button" class="btn btn-sm" id="back-type-btn">← Ganti Tipe Koleksi</button>
        </div>
        <div id="film-upload-feedback"></div>
        <form id="upload-film-form">
          <div class="form-grid-2">
            <div class="form-group">
              <label for="f-title">Judul Film *</label>
              <input id="f-title" name="title" class="text-input" required placeholder="Contoh: Perpustakaan di Pinggir Rel">
            </div>
            <div class="form-group">
              <label for="f-alt">Judul Alternatif (Opsional)</label>
              <input id="f-alt" name="alt_title" class="text-input" placeholder="Judul internasional / alternatif">
            </div>
            <div class="form-group">
              <label for="f-yt">Link YouTube *</label>
              <input id="f-yt" name="youtube_url" class="text-input" required placeholder="https://www.youtube.com/watch?v=... atau https://youtu.be/...">
              <small id="yt-preview-hint" style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">
                Mendukung youtube.com/watch?v=..., youtu.be/..., youtube.com/embed/...
              </small>
            </div>
            <div class="form-group">
              <label for="f-poster">Poster / Thumbnail Film (Opsional — otomatis pakai thumbnail YouTube)</label>
              <input id="f-poster" name="poster" type="file" accept="image/*" class="text-input">
            </div>
            <div class="form-group">
              <label for="f-cat">Kategori / Genre Film</label>
              <select id="f-cat" name="category_id" class="select-input">
                <option value="">-- Pilih Genre Film --</option>
                ${filmCats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label for="f-year">Tahun Rilis</label>
              <input id="f-year" name="year" type="number" class="text-input" value="${new Date().getFullYear()}">
            </div>
            <div class="form-group">
              <label for="f-dur">Durasi (Menit)</label>
              <input id="f-dur" name="duration_minutes" type="number" min="1" class="text-input" placeholder="98">
            </div>
            <div class="form-group">
              <label for="f-country">Negara</label>
              <input id="f-country" name="country" class="text-input" value="Indonesia" placeholder="Indonesia">
            </div>
            <div class="form-group">
              <label for="f-lang">Bahasa</label>
              <select id="f-lang" name="language" class="select-input">
                <option value="id">Bahasa Indonesia (id)</option>
                <option value="en">English (en)</option>
              </select>
            </div>
            <div class="form-group">
              <label for="f-status">Status Publikasi</label>
              <select id="f-status" name="status" class="select-input">
                <option value="publik">Publik</option>
                <option value="draft">Draft</option>
                <option value="tersembunyi">Tersembunyi</option>
              </select>
            </div>
            <div class="form-group">
              <label for="f-dir">Sutradara</label>
              <input id="f-dir" name="director" class="text-input" placeholder="Nama sutradara">
            </div>
            <div class="form-group">
              <label for="f-prod">Produser</label>
              <input id="f-prod" name="producer" class="text-input" placeholder="Nama produser / kolektif produksi">
            </div>
          </div>

          <div id="yt-thumb-preview" class="hidden" style="margin-bottom:14px;"></div>

          <div class="form-group">
            <label for="f-syn">Sinopsis / Detail Film</label>
            <textarea id="f-syn" name="synopsis" class="textarea-input" rows="4" placeholder="Sinopsis lengkap film..."></textarea>
          </div>
          <div class="form-group">
            <label for="f-crew">Catatan Kru / Kredit Tambahan (Opsional)</label>
            <textarea id="f-crew" name="crew_notes" class="textarea-input" rows="3" placeholder="Sinematografi, penyunting gambar, penata suara, lisensi, dll..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary" id="film-submit-btn">Simpan & Terbitkan Film</button>
        </form>
      </div>
    `;

    document.getElementById('back-type-btn').addEventListener('click', () => {
      state.addType = '';
      renderDashboard();
    });

    const ytInput = document.getElementById('f-yt');
    const ytHint = document.getElementById('yt-preview-hint');
    const ytPreview = document.getElementById('yt-thumb-preview');
    ytInput.addEventListener('input', () => {
      const vid = extractYouTubePreviewId(ytInput.value);
      if (vid) {
        ytHint.textContent = `✓ Video ID terdeteksi: ${vid}`;
        ytHint.style.color = 'var(--success)';
        ytPreview.classList.remove('hidden');
        ytPreview.innerHTML = `<img src="https://img.youtube.com/vi/${vid}/hqdefault.jpg" alt="Thumbnail YouTube" style="width:220px;border-radius:6px;border:1px solid var(--border);">`;
      } else {
        ytHint.textContent = 'Mendukung youtube.com/watch?v=..., youtu.be/..., youtube.com/embed/...';
        ytHint.style.color = 'var(--text-muted)';
        ytPreview.classList.add('hidden');
      }
    });

    document.getElementById('upload-film-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const btn = document.getElementById('film-submit-btn');
      const fb = document.getElementById('film-upload-feedback');
      btn.disabled = true;
      btn.textContent = 'Menyimpan film...';
      fb.innerHTML = '';

      try {
        const res = await api.adminCreateFilm(new FormData(form));
        showToast(res.message);
        fb.innerHTML = `
          <div class="alert-box alert-success">
            <strong>${esc(res.message)}</strong><br>
            <a href="/film/${esc(res.film.slug)}" data-link style="color:var(--accent);text-decoration:underline;font-weight:600;">Buka Halaman Detail Film →</a>
          </div>
        `;
        form.reset();
        ytPreview.classList.add('hidden');
        await loadCmsData();
      } catch (err) {
        fb.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Simpan & Terbitkan Film';
      }
    });
  }

  // =========================================================================
  // TAB 3: KELOLA BUKU (MASTER & CHILD)
  // =========================================================================
  function renderBooksTab(host) {
    host.innerHTML = `
      <div class="panel-card">
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-bottom:16px;">
          <input id="admin-book-search" class="text-input" style="flex:1;min-width:220px;" placeholder="Cari judul, penulis, atau pengunggah..." value="${esc(state.searchQuery)}">
          <select id="admin-status-filter" class="select-input">
            <option value="">Semua Status</option>
            <option value="publik" ${state.statusFilter === 'publik' ? 'selected' : ''}>Publik</option>
            <option value="draft" ${state.statusFilter === 'draft' ? 'selected' : ''}>Draft</option>
            <option value="tersembunyi" ${state.statusFilter === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
          </select>
          <button type="button" class="btn btn-sm" id="admin-filter-apply">Terapkan</button>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Buku</th><th>Kategori</th><th>Pengunggah</th><th>Statistik</th><th>Status</th><th>Aksi</th></tr>
            </thead>
            <tbody>
              ${
                state.books.length === 0
                  ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Tidak ada buku ditemukan.</td></tr>`
                  : state.books
                      .map(
                        (b) => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;">
                        <img src="${esc(b.cover_path)}" alt="" style="width:36px;height:50px;object-fit:cover;border-radius:3px;border:1px solid var(--border);">
                        <div>
                          <div style="font-weight:600;">${esc(b.title)}</div>
                          <div style="font-size:0.8rem;color:var(--text-muted);">${esc(b.author)} • ${b.year || '-'} • ${b.page_count} hlm (${formatBytes(b.file_size)})</div>
                        </div>
                      </div>
                    </td>
                    <td>${esc(b.category_name || '-')}</td>
                    <td style="font-size:0.82rem;">
                      ${
                        isMaster() && state.accounts.length > 0
                          ? `
                        <select class="select-input book-owner-select" data-book-id="${b.id}" style="padding:4px 8px;font-size:0.78rem;max-width:190px;" title="${L('Pindahkan kepemilikan pengunggah (Khusus Master)', 'Transfer uploader ownership (Master only)')}">
                          ${
                            !state.accounts.some((acc) => acc.id === b.created_by)
                              ? `<option value="" selected>${esc(b.uploaded_by || '-')}</option>`
                              : ''
                          }
                          ${state.accounts
                            .map(
                              (acc) =>
                                `<option value="${acc.id}" ${acc.id === b.created_by ? 'selected' : ''}>${esc(acc.name)} (${acc.role.toUpperCase()})</option>`
                            )
                            .join('')}
                        </select>
                      `
                          : esc(b.uploaded_by || '-')
                      }
                    </td>
                    <td style="font-family:var(--font-mono);font-size:0.78rem;">👁 ${b.views} • 📖 ${b.readers}</td>
                    <td>
                      <select class="select-input status-select" data-book-id="${b.id}" style="padding:4px 8px;font-size:0.8rem;">
                        <option value="publik" ${b.status === 'publik' ? 'selected' : ''}>Publik</option>
                        <option value="draft" ${b.status === 'draft' ? 'selected' : ''}>Draft</option>
                        <option value="tersembunyi" ${b.status === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
                      </select>
                    </td>
                    <td>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <a href="/buku/${esc(b.slug)}" data-link class="btn btn-sm">Lihat</a>
                        <button type="button" class="btn btn-sm edit-book-btn" data-id="${b.id}">Edit</button>
                        <button type="button" class="btn btn-danger btn-sm delete-book-btn" data-id="${b.id}" data-title="${esc(b.title)}">Hapus</button>
                      </div>
                    </td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
      <div id="edit-book-container"></div>
    `;

    document.getElementById('admin-filter-apply').addEventListener('click', async () => {
      state.searchQuery = document.getElementById('admin-book-search').value.trim();
      state.statusFilter = document.getElementById('admin-status-filter').value;
      await loadCmsData();
      renderDashboard();
    });

    host.querySelectorAll('.book-owner-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const ownerId = Number(sel.value);
        if (!ownerId) return;
        try {
          const res = await api.adminTransferBookOwner(sel.getAttribute('data-book-id'), ownerId);
          showToast(res.message || L('Pengunggah buku berhasil dipindahkan.', 'Book uploader transferred.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
          renderDashboard();
        }
      });
    });

    host.querySelectorAll('.status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await api.adminUpdateStatus(sel.getAttribute('data-book-id'), sel.value);
          showToast(`Status buku diubah menjadi "${sel.value}".`);
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.edit-book-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const book = state.books.find((b) => b.id === Number(btn.getAttribute('data-id')));
        if (book) openEditBookForm(document.getElementById('edit-book-container'), book);
      });
    });

    host.querySelectorAll('.delete-book-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Buku', 'Delete Book'),
          message: L(
            `Hapus permanen buku "${btn.getAttribute('data-title')}" beserta berkas PDF-nya?`,
            `Permanently delete "${btn.getAttribute('data-title')}" and its PDF file?`
          ),
          confirmText: L('Hapus Permanen', 'Delete Permanently'),
        });
        if (!ok) return;
        try {
          await api.adminDeleteBook(btn.getAttribute('data-id'));
          showToast(L('Buku dihapus.', 'Book deleted.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  function openEditBookForm(target, book) {
    const bookCats = state.categories.filter((c) => c.type !== 'film');
    target.innerHTML = `
      <div class="panel-card" style="border-color:var(--accent);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="margin:0;">Edit Buku: ${esc(book.title)}</h3>
          <button type="button" class="btn btn-sm" id="close-edit-btn">Tutup</button>
        </div>
        <form id="edit-book-form">
          <div class="form-grid-2">
            <div class="form-group"><label>Judul (Maks. 140 karakter)</label><input name="title" maxlength="140" class="text-input" required value="${esc(book.title)}"></div>
            <div class="form-group"><label>Penulis (Maks. 100 karakter)</label><input name="author" maxlength="100" class="text-input" required value="${esc(book.author)}"></div>
            <div class="form-group">
              <label>Kategori Buku</label>
              <select name="category_id" class="select-input">
                <option value="">-- Pilih Kategori --</option>
                ${bookCats.map((c) => `<option value="${c.id}" ${c.id === book.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Tahun</label><input name="year" type="number" class="text-input" value="${esc(book.year || '')}"></div>
            <div class="form-group">
              <label>Bahasa</label>
              <select name="language" class="select-input">
                <option value="id" ${book.language === 'id' ? 'selected' : ''}>Bahasa Indonesia (id)</option>
                <option value="en" ${book.language === 'en' ? 'selected' : ''}>English (en)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Status</label>
              <select name="status" class="select-input">
                <option value="publik" ${book.status === 'publik' ? 'selected' : ''}>Publik</option>
                <option value="draft" ${book.status === 'draft' ? 'selected' : ''}>Draft</option>
                <option value="tersembunyi" ${book.status === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
              </select>
            </div>
          </div>
          <div class="form-group"><label>Deskripsi</label><textarea name="description" class="textarea-input" rows="3">${esc(book.description || '')}</textarea></div>
          <div class="form-grid-2">
            <div class="form-group"><label>Ganti PDF/EPUB (opsional)</label><input name="bookFile" type="file" accept=".pdf,.epub" class="text-input"></div>
            <div class="form-group"><label>Ganti Sampul (opsional)</label><input name="cover" type="file" accept="image/*" class="text-input"></div>
          </div>
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
        </form>
      </div>
    `;
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    attachImageEditors(target);
    document.getElementById('close-edit-btn').addEventListener('click', () => (target.innerHTML = ''));
    document.getElementById('edit-book-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.adminUpdateBook(book.id, new FormData(e.currentTarget));
        showToast('Perubahan buku disimpan.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // =========================================================================
  // TAB 4: KELOLA FILM (MASTER & CHILD)
  // =========================================================================
  function renderFilmsTab(host) {
    host.innerHTML = `
      <div class="panel-card">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Film</th><th>Genre</th><th>Pengunggah</th><th>Views</th><th>Status</th><th>Aksi</th></tr>
            </thead>
            <tbody>
              ${
                state.films.length === 0
                  ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Belum ada film di katalog.</td></tr>`
                  : state.films
                      .map(
                        (f) => `
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px;">
                        <img src="${esc(f.poster_path)}" alt="" style="width:64px;height:40px;object-fit:cover;border-radius:4px;border:1px solid var(--border);">
                        <div>
                          <div style="font-weight:600;">${esc(f.title)}</div>
                          <div style="font-size:0.8rem;color:var(--text-muted);">${esc(f.director || '-')} • ${f.year || '-'} • ${f.duration_minutes ? `${f.duration_minutes} menit` : '-'}</div>
                        </div>
                      </div>
                    </td>
                    <td>${esc(f.category_name || '-')}</td>
                    <td style="font-size:0.82rem;">
                      ${
                        isMaster() && state.accounts.length > 0
                          ? `
                        <select class="select-input film-owner-select" data-film-id="${f.id}" style="padding:4px 8px;font-size:0.78rem;max-width:190px;" title="${L('Pindahkan kepemilikan pengunggah (Khusus Master)', 'Transfer uploader ownership (Master only)')}">
                          ${
                            !state.accounts.some((acc) => acc.id === f.created_by)
                              ? `<option value="" selected>${esc(f.uploaded_by || '-')}</option>`
                              : ''
                          }
                          ${state.accounts
                            .map(
                              (acc) =>
                                `<option value="${acc.id}" ${acc.id === f.created_by ? 'selected' : ''}>${esc(acc.name)} (${acc.role.toUpperCase()})</option>`
                            )
                            .join('')}
                        </select>
                      `
                          : esc(f.uploaded_by || '-')
                      }
                    </td>
                    <td style="font-family:var(--font-mono);font-size:0.8rem;">👁 ${f.views}</td>
                    <td>
                      <select class="select-input film-status-select" data-film-id="${f.id}" style="padding:4px 8px;font-size:0.8rem;">
                        <option value="publik" ${f.status === 'publik' ? 'selected' : ''}>Publik</option>
                        <option value="draft" ${f.status === 'draft' ? 'selected' : ''}>Draft</option>
                        <option value="tersembunyi" ${f.status === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
                      </select>
                    </td>
                    <td>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;">
                        <a href="/film/${esc(f.slug)}" data-link class="btn btn-sm">Lihat</a>
                        <button type="button" class="btn btn-sm edit-film-btn" data-id="${f.id}">Edit</button>
                        <button type="button" class="btn btn-danger btn-sm delete-film-btn" data-id="${f.id}" data-title="${esc(f.title)}">Hapus</button>
                      </div>
                    </td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
      <div id="edit-film-container"></div>
    `;

    host.querySelectorAll('.film-owner-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const ownerId = Number(sel.value);
        if (!ownerId) return;
        try {
          const res = await api.adminTransferFilmOwner(sel.getAttribute('data-film-id'), ownerId);
          showToast(res.message || L('Pengunggah film berhasil dipindahkan.', 'Film uploader transferred.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
          renderDashboard();
        }
      });
    });

    host.querySelectorAll('.film-status-select').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await api.adminUpdateFilmStatus(sel.getAttribute('data-film-id'), sel.value);
          showToast(`Status film diubah menjadi "${sel.value}".`);
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.edit-film-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const film = state.films.find((f) => f.id === Number(btn.getAttribute('data-id')));
        if (film) openEditFilmForm(document.getElementById('edit-film-container'), film);
      });
    });

    host.querySelectorAll('.delete-film-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Film', 'Delete Film'),
          message: L(
            `Hapus permanen film "${btn.getAttribute('data-title')}" dari katalog?`,
            `Permanently delete "${btn.getAttribute('data-title')}" from the catalog?`
          ),
          confirmText: L('Hapus Film', 'Delete Film'),
        });
        if (!ok) return;
        try {
          await api.adminDeleteFilm(btn.getAttribute('data-id'));
          showToast(L('Film berhasil dihapus.', 'Film deleted.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  function openEditFilmForm(target, film) {
    const filmCats = state.categories.filter((c) => c.type === 'film');
    target.innerHTML = `
      <div class="panel-card" style="border-color:var(--accent);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="margin:0;">Edit Film: ${esc(film.title)}</h3>
          <button type="button" class="btn btn-sm" id="close-edit-film">Tutup</button>
        </div>
        <form id="edit-film-form">
          <div class="form-grid-2">
            <div class="form-group"><label>Judul Film * (Maks. 140 karakter)</label><input name="title" maxlength="140" class="text-input" required value="${esc(film.title)}"></div>
            <div class="form-group"><label>Judul Alternatif</label><input name="alt_title" maxlength="140" class="text-input" value="${esc(film.alt_title || '')}"></div>
            <div class="form-group"><label>Link YouTube *</label><input name="youtube_url" class="text-input" required value="${esc(film.youtube_url)}"></div>
            <div class="form-group"><label>Ganti Poster (opsional)</label><input name="poster" type="file" accept="image/*" class="text-input"></div>
            <div class="form-group">
              <label>Genre Film</label>
              <select name="category_id" class="select-input">
                <option value="">-- Pilih Genre --</option>
                ${filmCats.map((c) => `<option value="${c.id}" ${c.id === film.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Tahun Rilis</label><input name="year" type="number" class="text-input" value="${esc(film.year || '')}"></div>
            <div class="form-group"><label>Durasi (menit)</label><input name="duration_minutes" type="number" class="text-input" value="${esc(film.duration_minutes || '')}"></div>
            <div class="form-group"><label>Negara</label><input name="country" class="text-input" value="${esc(film.country || '')}"></div>
            <div class="form-group"><label>Sutradara</label><input name="director" class="text-input" value="${esc(film.director || '')}"></div>
            <div class="form-group"><label>Produser</label><input name="producer" class="text-input" value="${esc(film.producer || '')}"></div>
          </div>
          <div class="form-group"><label>Sinopsis</label><textarea name="synopsis" class="textarea-input" rows="3">${esc(film.synopsis || '')}</textarea></div>
          <div class="form-group"><label>Catatan Kru / Kredit</label><textarea name="crew_notes" class="textarea-input" rows="2">${esc(film.crew_notes || '')}</textarea></div>
          <button type="submit" class="btn btn-primary">Simpan Perubahan Film</button>
        </form>
      </div>
    `;
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    attachImageEditors(target);
    document.getElementById('close-edit-film').addEventListener('click', () => (target.innerHTML = ''));
    document.getElementById('edit-film-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.adminUpdateFilm(film.id, new FormData(e.currentTarget));
        showToast('Perubahan film disimpan.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // =========================================================================
  // TAB 5: KELOLA KATEGORI (EXCLUSIVE MASTER ONLY — ADD, EDIT, REORDER, DELETE)
  // =========================================================================
  function renderCategoriesTab(host) {
    const bookCats = state.categories.filter((c) => c.type !== 'film');
    const filmCats = state.categories.filter((c) => c.type === 'film');

    const renderGroupTable = (title, groupType, list) => `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <h2 style="margin:0;">${title}</h2>
          <span style="font-size:0.78rem;color:var(--text-muted);">Geser baris (drag) atau klik ↑ / ↓ untuk mengatur urutan tampil di publik</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th style="width:92px;">Urutan</th><th>Nama</th><th>Konten</th><th>Aksi</th></tr></thead>
            <tbody class="cat-sortable-list" data-group="${groupType}">
              ${
                list.length === 0
                  ? `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:18px;">Belum ada kategori.</td></tr>`
                  : list
                      .map(
                        (c, idx) => `
                  <tr draggable="true" data-cat-id="${c.id}" data-group="${groupType}" style="cursor:grab;">
                    <td>
                      <div style="display:flex;align-items:center;gap:4px;">
                        <span title="Geser untuk mengubah urutan" style="color:var(--text-faint);font-size:1rem;padding-right:2px;">⠿</span>
                        <button type="button" class="btn btn-sm move-cat-btn" data-group="${groupType}" data-id="${c.id}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Naikkan urutan" style="padding:3px 7px;">↑</button>
                        <button type="button" class="btn btn-sm move-cat-btn" data-group="${groupType}" data-id="${c.id}" data-dir="1" ${idx === list.length - 1 ? 'disabled' : ''} title="Turunkan urutan" style="padding:3px 7px;">↓</button>
                      </div>
                    </td>
                    <td><strong>${esc(c.name)}</strong><br><small style="color:var(--text-muted);">${esc(c.name_en)}</small></td>
                    <td style="font-family:var(--font-mono);">${groupType === 'film' ? c.film_count : c.book_count}</td>
                    <td>
                      <div style="display:flex;gap:6px;">
                        <button type="button" class="btn btn-sm edit-cat-btn" data-id="${c.id}">Edit</button>
                        <button type="button" class="btn btn-danger btn-sm del-cat-btn" data-id="${c.id}">Hapus</button>
                      </div>
                    </td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    host.innerHTML = `
      <div class="form-grid-2" style="align-items:start;">
        <div class="panel-card">
          <h2 id="cat-form-heading">Tambah Kategori / Genre Baru</h2>
          <form id="create-cat-form">
            <input type="hidden" name="edit_id" value="">
            <div class="form-group">
              <label>Tipe Kategori *</label>
              <select name="type" class="select-input">
                <option value="book">Kategori Buku (E-Book)</option>
                <option value="film">Genre / Kategori Film</option>
              </select>
            </div>
            <div class="form-group">
              <label>Nama Kategori (Indonesia) *</label>
              <input name="name" class="text-input" required placeholder="Contoh: Ekologi Politik / Dokumenter">
            </div>
            <div class="form-group">
              <label>Nama Kategori (Inggris)</label>
              <input name="name_en" class="text-input" placeholder="Contoh: Political Ecology / Documentary">
            </div>
            <div class="form-group">
              <label>Deskripsi</label>
              <textarea name="description" class="textarea-input" rows="2"></textarea>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="submit" class="btn btn-primary" id="cat-submit-btn">Simpan Kategori</button>
              <button type="button" class="btn hidden" id="cat-cancel-edit">Batal Edit</button>
            </div>
          </form>
        </div>

        <div>
          ${renderGroupTable('Urutan Kategori Buku (Beranda)', 'book', bookCats)}
          ${renderGroupTable('Urutan Genre / Kategori Film', 'film', filmCats)}
        </div>
      </div>
    `;

    const form = document.getElementById('create-cat-form');
    const cancelBtn = document.getElementById('cat-cancel-edit');
    const heading = document.getElementById('cat-form-heading');

    async function persistGroupOrder(ids) {
      try {
        await api.adminReorderCategories(ids);
        showToast('Urutan kategori berhasil disimpan.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    }

    // Arrow buttons (↑ / ↓) reordering
    host.querySelectorAll('.move-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const group = btn.getAttribute('data-group');
        const id = Number(btn.getAttribute('data-id'));
        const dir = Number(btn.getAttribute('data-dir'));
        const list = (group === 'film' ? filmCats : bookCats).map((c) => c.id);
        const idx = list.indexOf(id);
        const swapIdx = idx + dir;
        if (idx === -1 || swapIdx < 0 || swapIdx >= list.length) return;
        [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
        persistGroupOrder(list);
      });
    });

    // Drag & Drop row reordering per group
    let draggedRow = null;
    host.querySelectorAll('.cat-sortable-list tr[draggable="true"]').forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        draggedRow = row;
        row.style.opacity = '0.45';
        e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => {
        row.style.opacity = '';
        draggedRow = null;
      });
      row.addEventListener('dragover', (e) => {
        if (!draggedRow || draggedRow === row) return;
        if (draggedRow.getAttribute('data-group') !== row.getAttribute('data-group')) return;
        e.preventDefault();
        const rect = row.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        if (after) row.after(draggedRow);
        else row.before(draggedRow);
      });
      row.addEventListener('drop', (e) => {
        if (!draggedRow) return;
        e.preventDefault();
        const tbody = row.closest('.cat-sortable-list');
        const newIds = Array.from(tbody.querySelectorAll('tr[data-cat-id]')).map((tr) =>
          Number(tr.getAttribute('data-cat-id'))
        );
        persistGroupOrder(newIds);
      });
    });

    host.querySelectorAll('.edit-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = state.categories.find((c) => c.id === Number(btn.getAttribute('data-id')));
        if (!cat) return;
        form.elements.edit_id.value = String(cat.id);
        form.elements.type.value = cat.type || 'book';
        form.elements.name.value = cat.name || '';
        form.elements.name_en.value = cat.name_en || '';
        form.elements.description.value = cat.description || '';
        heading.textContent = `Edit Kategori: ${cat.name}`;
        cancelBtn.classList.remove('hidden');
      });
    });

    cancelBtn.addEventListener('click', () => {
      form.reset();
      form.elements.edit_id.value = '';
      heading.textContent = 'Tambah Kategori / Genre Baru';
      cancelBtn.classList.add('hidden');
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const editId = fd.get('edit_id');
      const payload = {
        type: fd.get('type'),
        name: fd.get('name'),
        name_en: fd.get('name_en') || fd.get('name'),
        description: fd.get('description'),
      };
      try {
        if (editId) {
          await api.adminUpdateCategory(editId, payload);
          showToast('Kategori berhasil diperbarui.');
        } else {
          await api.adminCreateCategory(payload);
          showToast('Kategori baru ditambahkan.');
        }
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });

    host.querySelectorAll('.del-cat-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Kategori', 'Delete Category'),
          message: L(
            'Hapus kategori ini? Koleksi buku atau film di dalamnya tetap tersimpan aman.',
            'Delete this category? Books and films inside it will remain safely stored.'
          ),
          confirmText: L('Hapus Kategori', 'Delete Category'),
        });
        if (!ok) return;
        try {
          await api.adminDeleteCategory(btn.getAttribute('data-id'));
          showToast(L('Kategori dihapus.', 'Category deleted.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // =========================================================================
  // TAB 6: KELOLA ADMIN CHILD & PENGATURAN (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  function renderAccountsTab(host, maxMb, currentAdmin) {
    host.innerHTML = `
      <div class="admin-accounts-grid">
        <div class="panel-card">
          <h2>${L('Buat Akun Child Admin Baru', 'Create New Child Admin')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L(
              'Akun Child hanya bisa mengelola koleksi Buku & Film yang diunggahnya sendiri, tidak dapat mengubah kategori maupun akun lain.',
              'Child accounts can only manage Books & Films they upload themselves, and cannot edit categories or other accounts.'
            )}
          </p>
          <form id="create-account-form">
            <div class="form-group">
              <label>${L('Nama Komunitas / Pengelola * (Maks. 60 karakter)', 'Collective / Manager Name * (Max 60 chars)')}</label>
              <input name="name" maxlength="60" class="text-input" required placeholder="${L('Contoh: Taman Baca Jalanan Solo', 'e.g., Street Library Collective')}">
            </div>
            <div class="form-group">
              <label>${L('Email / Username * (Maks. 100 karakter)', 'Email / Username * (Max 100 chars)')}</label>
              <input name="email" type="email" maxlength="100" class="text-input" required placeholder="komunitas@pustakajaringan.id">
            </div>
            <div class="form-group">
              <label>${L('Password Awal *', 'Initial Password *')}</label>
              <input name="password" type="password" minlength="8" maxlength="72" class="text-input" required placeholder="${L('Contoh: Kolektif2026!', 'e.g., Kolektif2026!')}">
              <small style="color:var(--text-muted);font-size:0.75rem;">
                ${L('Min. 8 karakter: huruf besar, huruf kecil, angka & karakter spesial.', 'Min. 8 chars: uppercase, lowercase, number & special character.')}
              </small>
            </div>
            <div class="form-group">
              <label>${L('Peran (Role)', 'Role')}</label>
              <select name="role" class="select-input">
                <option value="child">${L('Child (Koleksi Buku & Film Sendiri)', 'Child (Own Books & Films)')}</option>
                <option value="master">${L('Master (Akses Penuh)', 'Master (Full Access)')}</option>
              </select>
            </div>
            <button type="submit" class="btn btn-primary">${L('Buat Akun Pengelola', 'Create Account')}</button>
          </form>

          <hr style="border:none;border-top:1px solid var(--border);margin:24px 0;">

          <h3>${L('Batas Ukuran Upload PDF', 'PDF Upload Size Limit')}</h3>
          <form id="settings-form">
            <div class="form-group">
              <label for="max-upload-input">${L('Batas Maksimal Berkas (MB)', 'Maximum File Size (MB)')}</label>
              <input id="max-upload-input" name="max_upload_mb" type="number" min="1" max="250" class="text-input" value="${maxMb}">
            </div>
            <button type="submit" class="btn btn-sm">${L('Simpan Batas Upload', 'Save Upload Limit')}</button>
          </form>
        </div>

        <div class="panel-card">
          <h2>${L('Daftar Akun Pengelola', 'Manager Accounts')}</h2>
          <div class="account-cards-list">
            ${state.accounts
              .map(
                (a) => `
              <div class="account-item-card">
                <div class="account-item-top">
                  <div class="account-item-identity">
                    ${
                      a.avatar_path
                        ? `<img src="${esc(a.avatar_path)}" alt="" class="account-avatar">`
                        : `<span class="account-avatar account-avatar-fallback">${esc((a.name || 'A')[0].toUpperCase())}</span>`
                    }
                    <div style="min-width:0;">
                      <div class="account-item-name">${esc(a.name)}</div>
                      <div class="account-item-email">${esc(a.email)}</div>
                    </div>
                  </div>
                  <div class="account-item-badges">
                    <span class="status-badge ${a.role === 'master' ? 'status-publik' : 'status-draft'}">${esc(a.role.toUpperCase())}</span>
                    <span class="status-badge ${a.is_active ? 'status-publik' : 'status-tersembunyi'}">${a.is_active ? L('Aktif', 'Active') : L('Nonaktif', 'Inactive')}</span>
                  </div>
                </div>

                <div class="account-item-footer">
                  <span class="account-item-stats">
                    📚 ${a.books_uploaded || 0} ${L('Buku', 'Books')} &nbsp;•&nbsp; 🎬 ${a.films_uploaded || 0} ${L('Film', 'Films')}
                  </span>
                  <div class="account-item-actions">
                    <button type="button" class="btn btn-sm edit-acc-btn" data-id="${a.id}">${L('Edit', 'Edit')}</button>
                    ${
                      a.id === currentAdmin.id
                        ? `<span class="account-self-tag">${L('Akun Anda', 'Your Account')}</span>`
                        : `
                      <button type="button" class="btn btn-sm toggle-acc-btn" data-id="${a.id}" data-active="${a.is_active ? '1' : '0'}">${a.is_active ? L('Nonaktifkan', 'Deactivate') : L('Aktifkan', 'Activate')}</button>
                      <button type="button" class="btn btn-sm reset-acc-btn" data-id="${a.id}" data-name="${esc(a.name)}">${L('Reset PW', 'Reset PW')}</button>
                      <button type="button" class="btn btn-danger btn-sm del-acc-btn" data-id="${a.id}" data-name="${esc(a.name)}">${L('Hapus', 'Delete')}</button>
                    `
                    }
                  </div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
      <div id="edit-account-container"></div>
    `;

    host.querySelectorAll('.edit-acc-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const acc = state.accounts.find((a) => a.id === Number(btn.getAttribute('data-id')));
        if (!acc) return;
        const target = document.getElementById('edit-account-container');
        target.innerHTML = `
          <div class="panel-card" style="border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <h3 style="margin:0;">Edit Profil & Akun: ${esc(acc.name)}</h3>
              <button type="button" class="btn btn-sm" id="close-edit-acc">Tutup</button>
            </div>
            <form id="edit-account-form">
              <div class="form-grid-2">
                <div class="form-group">
                  <label>Nama Komunitas / Pengelola * (Maks. 60 karakter)</label>
                  <input name="name" maxlength="60" class="text-input" required value="${esc(acc.name)}">
                </div>
                <div class="form-group">
                  <label>Email / Username * (Maks. 100 karakter)</label>
                  <input name="email" type="email" maxlength="100" class="text-input" required value="${esc(acc.email)}">
                </div>
                <div class="form-group">
                  <label>Peran (Role)</label>
                  <select name="role" class="select-input" ${acc.id === currentAdmin.id ? 'disabled' : ''}>
                    <option value="child" ${acc.role === 'child' ? 'selected' : ''}>Child (Koleksi Buku & Film)</option>
                    <option value="master" ${acc.role === 'master' ? 'selected' : ''}>Master (Akses Penuh)</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>Password Baru (Opsional — kosongkan jika tidak diubah)</label>
                  <input name="newPassword" type="password" minlength="8" maxlength="72" class="text-input" placeholder="Minimal 8 karakter">
                </div>
                <div class="form-group">
                  <label>Logo / Foto Profil Akun (Opsional)</label>
                  <input name="avatar" type="file" accept="image/*" class="text-input">
                </div>
                ${
                  acc.avatar_path
                    ? `<div class="form-group" style="justify-content:center;">
                         <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
                           <input type="checkbox" name="remove_avatar" value="1"> Hapus logo/foto profil saat ini
                         </label>
                       </div>`
                    : ''
                }
              </div>
              <div class="form-group">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                  <label style="margin:0;">Tentang Kolektif / Bio Singkat (Maks. 250 karakter)</label>
                  <small id="edit-acc-bio-counter" style="font-family:var(--font-mono);font-size:0.74rem;color:var(--text-muted);">${(acc.bio || '').length} / 250</small>
                </div>
                <textarea id="edit-acc-bio-input" name="bio" maxlength="250" class="textarea-input" rows="3" placeholder="Contoh: Perpustakaan Jalanan Adventure Book merupakan perpustakaan kolektif yang bermula di Taman Honda...">${esc((acc.bio || '').slice(0, 250))}</textarea>
              </div>
              <button type="submit" class="btn btn-primary">Simpan Perubahan Akun</button>
            </form>
          </div>
        `;
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        attachImageEditors(target);
        attachPasswordToggles(target);
        const editBioInp = document.getElementById('edit-acc-bio-input');
        const editBioCnt = document.getElementById('edit-acc-bio-counter');
        if (editBioInp && editBioCnt) {
          editBioInp.addEventListener('input', () => {
            const len = editBioInp.value.length;
            editBioCnt.textContent = `${len} / 250`;
            editBioCnt.style.color = len >= 250 ? 'var(--accent)' : 'var(--text-muted)';
          });
        }
        document.getElementById('close-edit-acc').addEventListener('click', () => (target.innerHTML = ''));
        document.getElementById('edit-account-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const res = await api.adminUpdateAccount(acc.id, new FormData(e.currentTarget));
            showToast(res.message);
            await init();
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    });

    document.getElementById('create-account-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      try {
        await api.adminCreateAccount({
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
          role: fd.get('role'),
        });
        showToast('Akun pengelola baru berhasil dibuat.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById('settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = Number(document.getElementById('max-upload-input').value);
      try {
        await api.adminSettings(val);
        showToast(`Batas upload diperbarui menjadi ${val} MB.`);
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });

    host.querySelectorAll('.toggle-acc-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-id');
        const currentlyActive = btn.getAttribute('data-active') === '1';
        try {
          await api.adminToggleAccountStatus(id, !currentlyActive);
          showToast(currentlyActive ? 'Akun dinonaktifkan.' : 'Akun diaktifkan kembali.');
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.reset-acc-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-name');
        const newPw = await showPasswordPromptDialog({
          title: L('Reset Password Akun', 'Reset Account Password'),
          subtitle: L(
            `Tetapkan password baru untuk akun "${name}". Sesi login lama akun ini akan otomatis keluar.`,
            `Set a new password for "${name}". Existing sessions for this account will be signed out.`
          ),
        });
        if (!newPw) return;
        try {
          const res = await api.adminResetAccountPassword(btn.getAttribute('data-id'), newPw);
          showToast(res.message);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.del-acc-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-name');
        const ok = await showConfirmDialog({
          title: L('Hapus Akun Pengelola', 'Delete Manager Account'),
          message: L(
            `Hapus akun "${name}"? Seluruh buku & film yang pernah diunggahnya akan tetap tersimpan dan kredit kolektifnya tidak hilang.`,
            `Delete account "${name}"? All books and films uploaded by this account will remain preserved.`
          ),
          confirmText: L('Hapus Akun', 'Delete Account'),
        });
        if (!ok) return;
        try {
          await api.adminDeleteAccount(btn.getAttribute('data-id'));
          showToast(L('Akun dihapus. Koleksi yang diunggah tetap terjaga.', 'Account deleted. Uploaded collections remain preserved.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // =========================================================================
  // TAB 6B: HEADER & FOOTER APPEARANCE (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  function renderAppearanceTab(host) {
    const b = state.branding || {};
    const navSet = new Set(Array.isArray(b.header_nav) ? b.header_nav : ['home', 'films', 'collections', 'collectives', 'library']);
    let footerLinks = Array.isArray(b.footer_links) ? [...b.footer_links] : [];

    const navOptions = [
      { key: 'home', label: L('Menu Buku', 'Books Menu') },
      { key: 'films', label: L('Menu Film', 'Films Menu') },
      { key: 'collections', label: L('Menu Koleksi (Kategori)', 'Collections Menu') },
      { key: 'collectives', label: L('Menu Kolektif', 'Collectives Menu') },
      { key: 'about', label: L('Menu Tentang (/about)', 'About Menu (/about)') },
      { key: 'library', label: L('Menu Pustaka Saya', 'My Library Menu') },
    ];

    host.innerHTML = `
      <form id="appearance-form">
        <div id="appearance-msg"></div>
        <div class="form-grid-2" style="align-items:start;">
          <!-- HEADER SETTINGS -->
          <div class="panel-card">
            <h2>${L('Tampilan Header (Top Bar)', 'Header Settings (Top Bar)')}</h2>
            <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
              ${L('Atur nama, tagline, logo, warna aksen, banner pengumuman, dan menu navigasi atas.', 'Configure site name, tagline, logo, accent color, announcement banner, and top navigation.')}
            </p>

            ${
              b.site_logo
                ? `<div style="margin-bottom:12px;"><img src="${esc(b.site_logo)}" alt="Logo" style="height:44px;border-radius:6px;border:1px solid var(--border);padding:4px;background:var(--bg-subtle);"></div>`
                : ''
            }

            <div class="form-group">
              <label for="ap-name">${L('Nama Website *', 'Website Name *')}</label>
              <input id="ap-name" name="site_name" class="text-input" required value="${esc(b.site_name || 'Arsip Bawah Tanah')}">
            </div>

            <div class="form-group">
              <label for="ap-tag">${L('Tagline Header', 'Header Tagline')}</label>
              <input id="ap-tag" name="site_tagline" class="text-input" value="${esc(b.site_tagline || '')}">
            </div>

            <div class="form-group">
              <label for="ap-logo">${L('Logo Header (PNG / SVG / WebP)', 'Header Logo (PNG / SVG / WebP)')}</label>
              <input id="ap-logo" name="logo" type="file" accept="image/*" class="text-input">
            </div>
            ${
              b.site_logo
                ? `<div class="form-group">
                     <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
                       <input type="checkbox" name="remove_logo" value="1"> ${L('Kembalikan ke logo default', 'Reset to default logo')}
                     </label>
                   </div>`
                : ''
            }

            <div class="form-group">
              <label for="ap-ann">${L('Banner Pengumuman Atas (Opsional)', 'Top Announcement Banner (Optional)')}</label>
              <input id="ap-ann" name="header_announcement" class="text-input" value="${esc(b.header_announcement || '')}" placeholder="${L('Contoh: Kirim arsip buku/zine ke kolektif kami...', 'e.g., Open call for independent zines & films...')}">
            </div>

            <div class="form-group">
              <label for="ap-accent">${L('Warna Aksen Utama (Opsional)', 'Primary Accent Color (Optional)')}</label>
              <div style="display:flex;align-items:center;gap:10px;">
                <input id="ap-accent-picker" type="color" value="${esc(b.accent_color || '#B24A34')}" style="width:46px;height:36px;padding:2px;border:1px solid var(--border);border-radius:6px;background:var(--surface);cursor:pointer;">
                <input id="ap-accent" name="accent_color" class="text-input" value="${esc(b.accent_color || '')}" placeholder="#B24A34" style="flex:1;font-family:var(--font-mono);">
                <button type="button" class="btn btn-sm" id="ap-accent-reset">Reset</button>
              </div>
            </div>

            <div class="form-group">
              <label style="display:flex;align-items:center;gap:8px;font-weight:600;">
                <input type="checkbox" id="ap-show-search" ${b.header_show_search !== false ? 'checked' : ''}>
                ${L('Tampilkan kolom pencarian di Header', 'Show search bar in Header')}
              </label>
            </div>

            <div class="form-group">
              <label>${L('Menu Navigasi yang Ditampilkan', 'Visible Header Navigation Items')}</label>
              <div style="display:flex;flex-direction:column;gap:6px;padding:10px 12px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:var(--radius-sm);">
                ${navOptions
                  .map(
                    (opt) => `
                  <label style="display:flex;align-items:center;gap:8px;font-weight:500;font-size:0.88rem;">
                    <input type="checkbox" class="ap-nav-check" value="${opt.key}" ${navSet.has(opt.key) ? 'checked' : ''}>
                    ${esc(opt.label)}
                  </label>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          <!-- FOOTER SETTINGS -->
          <div class="panel-card">
            <h2>${L('Tampilan Footer', 'Footer Settings')}</h2>
            <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
              ${L('Atur judul, deskripsi, teks kolofon/hak cipta, serta daftar tautan di bagian bawah situs.', 'Configure footer brand, descriptions, copyright/colophon line, and footer links.')}
            </p>

            <div class="form-group">
              <label for="ap-fbrand">${L('Judul Footer', 'Footer Brand Title')}</label>
              <input id="ap-fbrand" name="footer_brand" class="text-input" value="${esc(b.footer_brand || b.site_name || 'Arsip Bawah Tanah')}">
            </div>

            <div class="form-group">
              <label for="ap-fdesc">${L('Deskripsi Footer (Bahasa Indonesia)', 'Footer Description (Indonesian)')}</label>
              <textarea id="ap-fdesc" name="footer_desc" class="textarea-input" rows="3">${esc(b.footer_desc || '')}</textarea>
            </div>

            <div class="form-group">
              <label for="ap-fdesc-en">${L('Deskripsi Footer (Bahasa Inggris)', 'Footer Description (English)')}</label>
              <textarea id="ap-fdesc-en" name="footer_desc_en" class="textarea-input" rows="3">${esc(b.footer_desc_en || '')}</textarea>
            </div>

            <div class="form-group">
              <label for="ap-fcopy">${L('Teks Kolofon / Hak Cipta (Opsional)', 'Copyright / Colophon Line (Optional)')}</label>
              <input id="ap-fcopy" name="footer_copyright" class="text-input" value="${esc(b.footer_copyright || '')}" placeholder="© 2026 Arsip Bawah Tanah — Dikelola secara kolektif.">
            </div>

            <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <label style="margin:0;">${L('Tautan Footer', 'Footer Links')}</label>
                <button type="button" class="btn btn-sm" id="ap-add-link-btn">+ ${L('Tambah Tautan', 'Add Link')}</button>
              </div>
              <div id="ap-footer-links-list" style="display:flex;flex-direction:column;gap:8px;"></div>
            </div>
          </div>
        </div>

        <!-- HERO BERANDA, HERO FILM & DEFAULT SEO -->
        <div class="panel-card">
          <h2>${L('Teks Hero Beranda, Hero Film & Meta SEO', 'Homepage Hero, Film Hero & Default SEO')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L('Ubah teks pembuka di halaman Beranda Buku, Katalog Film, serta deskripsi SEO Google tanpa perlu ubah kode.', 'Edit opening copy on the Books Home, Film Catalog, and default Google SEO description without touching code.')}
          </p>
          <div class="form-grid-2">
            <div class="form-group">
              <label for="ap-heyebrow">${L('Label Kecil Atas (Beranda Buku)', 'Hero Eyebrow (Books Home)')}</label>
              <input id="ap-heyebrow" name="hero_eyebrow" class="text-input" value="${esc(b.hero_eyebrow || '')}">
            </div>
            <div class="form-group">
              <label for="ap-htitle">${L('Judul Utama Beranda Buku', 'Books Home Hero Title')}</label>
              <input id="ap-htitle" name="hero_title" class="text-input" value="${esc(b.hero_title || '')}">
            </div>
            <div class="form-group">
              <label for="ap-hlead">${L('Deskripsi Singkat Beranda Buku', 'Books Home Hero Subtitle')}</label>
              <textarea id="ap-hlead" name="hero_lead" class="textarea-input" rows="2">${esc(b.hero_lead || '')}</textarea>
            </div>
            <div class="form-group">
              <label for="ap-ftitle">${L('Judul Utama Katalog Film', 'Film Catalog Hero Title')}</label>
              <input id="ap-ftitle" name="film_hero_title" class="text-input" value="${esc(b.film_hero_title || '')}">
            </div>
            <div class="form-group">
              <label for="ap-flead">${L('Deskripsi Singkat Katalog Film', 'Film Catalog Hero Subtitle')}</label>
              <textarea id="ap-flead" name="film_hero_lead" class="textarea-input" rows="2">${esc(b.film_hero_lead || '')}</textarea>
            </div>
            <div class="form-group">
              <label for="ap-seo">${L('Deskripsi Meta SEO (Google / Share Link)', 'Default Meta SEO Description')}</label>
              <textarea id="ap-seo" name="seo_description" class="textarea-input" rows="2">${esc(b.seo_description || '')}</textarea>
            </div>
            <div class="form-group">
              <label for="ap-contact-email">${L('Email Kontak Redaksi & Koreksi Hak Cipta (/about)', 'Editorial & Copyright Contact Email (/about)')}</label>
              <input id="ap-contact-email" name="contact_email" type="email" class="text-input" value="${esc(b.contact_email || 'redaksi@pustakajaringan.id')}" placeholder="redaksi@pustakajaringan.id">
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;margin-top:4px;">
          <button type="submit" class="btn btn-primary" id="ap-save-btn">${L('Simpan Semua Tampilan Situs', 'Save All Site Appearance')}</button>
        </div>
      </form>
    `;

    const picker = document.getElementById('ap-accent-picker');
    const accentText = document.getElementById('ap-accent');
    picker.addEventListener('input', () => (accentText.value = picker.value));
    accentText.addEventListener('input', () => {
      if (/^#[0-9a-fA-F]{6}$/.test(accentText.value)) picker.value = accentText.value;
    });
    document.getElementById('ap-accent-reset').addEventListener('click', () => {
      accentText.value = '';
      picker.value = '#B24A34';
    });

    const linksList = document.getElementById('ap-footer-links-list');
    function renderFooterLinkRows() {
      linksList.innerHTML = footerLinks
        .map(
          (item, idx) => `
        <div style="display:grid;grid-template-columns:1fr 1.2fr auto;gap:6px;align-items:center;">
          <input type="text" class="text-input fl-label" data-idx="${idx}" value="${esc(item.label)}" placeholder="${L('Label', 'Label')}">
          <input type="text" class="text-input fl-url" data-idx="${idx}" value="${esc(item.url)}" placeholder="/film atau https://...">
          <button type="button" class="btn btn-danger btn-sm fl-del" data-idx="${idx}" title="${L('Hapus', 'Remove')}">×</button>
        </div>
      `
        )
        .join('');

      linksList.querySelectorAll('.fl-label').forEach((inp) => {
        inp.addEventListener('input', () => {
          footerLinks[Number(inp.dataset.idx)].label = inp.value;
        });
      });
      linksList.querySelectorAll('.fl-url').forEach((inp) => {
        inp.addEventListener('input', () => {
          footerLinks[Number(inp.dataset.idx)].url = inp.value;
        });
      });
      linksList.querySelectorAll('.fl-del').forEach((btn) => {
        btn.addEventListener('click', () => {
          footerLinks.splice(Number(btn.dataset.idx), 1);
          renderFooterLinkRows();
        });
      });
    }
    renderFooterLinkRows();

    document.getElementById('ap-add-link-btn').addEventListener('click', () => {
      footerLinks.push({ label: '', url: '/' });
      renderFooterLinkRows();
    });

    document.getElementById('appearance-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const fd = new FormData(form);
      const selectedNav = Array.from(form.querySelectorAll('.ap-nav-check:checked')).map((el) => el.value);
      fd.set('header_show_search', document.getElementById('ap-show-search').checked ? '1' : '0');
      fd.set('header_nav_json', JSON.stringify(selectedNav));
      fd.set('footer_links_json', JSON.stringify(footerLinks.filter((l) => l.label.trim() && l.url.trim())));

      const msg = document.getElementById('appearance-msg');
      msg.innerHTML = '';
      try {
        const res = await api.adminUpdateBranding(fd);
        state.branding = res.branding;
        applySiteBranding(res.branding);
        msg.innerHTML = `<div class="alert-box alert-success">${esc(res.message)}</div>`;
        showToast(res.message);
      } catch (err) {
        msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      }
    });
  }

  // =========================================================================
  // TAB 7A: KONTROL BERANDA / HOMEPAGE SHOWCASE (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  function renderHomeControlTab(host) {
    const b = state.branding || {};
    const publicBooks = (state.books || []).filter((bk) => bk.status === 'publik');
    const publicFilms = (state.films || []).filter((fl) => fl.status === 'publik');
    const bookById = new Map(publicBooks.map((bk) => [bk.id, bk]));
    const filmById = new Map(publicFilms.map((fl) => [fl.id, fl]));

    let selectedBookIds = (Array.isArray(b.home_featured_book_ids) ? b.home_featured_book_ids : [])
      .map(Number)
      .filter((id) => bookById.has(id));
    let selectedFilmIds = (Array.isArray(b.home_featured_film_ids) ? b.home_featured_film_ids : [])
      .map(Number)
      .filter((id) => filmById.has(id));
    let bookSearch = '';
    let filmSearch = '';

    host.innerHTML = `
      <div id="home-ctrl-msg"></div>
      <form id="home-ctrl-form" style="display:flex;flex-direction:column;gap:20px;">
        <!-- BUKU BERBINTANG (TAMPIL PALING DEPAN DI BERANDA) -->
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;">★ ${L('Buku Pilihan Berbintang (Paling Depan di Beranda)', 'Starred Featured Books (Pinned First on Home)')}</h2>
              <p style="color:var(--text-muted);margin:4px 0 0;font-size:0.86rem;">
                ${L('Buku yang diberi bintang (★) akan otomatis tampil di posisi paling depan pada daftar koleksi Beranda Buku lengkap dengan lencana bintang.', 'Starred books (★) automatically appear first at the front of the Books catalog with a star badge.')}
              </p>
            </div>
            <a href="/" target="_blank" rel="noopener" class="btn btn-sm">↗ ${L('Lihat Beranda Buku', 'Preview Books Home')}</a>
          </div>

          <div class="form-group" style="max-width:360px;">
            <label for="hc-default-sort">${L('Urutan Default Buku Lainnya (Non-Bintang)', 'Default Sort for Other Books')}</label>
            <select id="hc-default-sort" name="home_default_sort" class="select-input">
              <option value="newest" ${(b.home_default_sort || 'newest') === 'newest' ? 'selected' : ''}>${L('Terbaru', 'Newest')}</option>
              <option value="popular" ${b.home_default_sort === 'popular' ? 'selected' : ''}>${L('Terpopuler (Paling Banyak Dilihat)', 'Most Popular')}</option>
              <option value="alpha" ${b.home_default_sort === 'alpha' ? 'selected' : ''}>${L('Abjad (A–Z)', 'Alphabetical (A–Z)')}</option>
            </select>
          </div>

          <div class="form-grid-2" style="margin-top:6px;">
            <div>
              <label style="display:block;font-weight:600;margin-bottom:8px;">
                ★ ${L('Urutan Buku Berbintang (Tampil Paling Depan)', 'Starred Books Order (Shown First)')}
              </label>
              <div id="hc-selected-books" class="hc-pick-list"></div>
            </div>
            <div>
              <label style="display:block;font-weight:600;margin-bottom:8px;">
                ${L('Beri Bintang dari Katalog Buku Publik', 'Star Books from Public Catalog')}
              </label>
              <input id="hc-book-search" type="search" class="text-input" placeholder="${L('Cari judul atau penulis...', 'Search title or author...')}" style="margin-bottom:8px;">
              <div id="hc-available-books" class="hc-pick-list"></div>
            </div>
          </div>
        </div>

        <!-- FILM BERBINTANG (TAMPIL PALING DEPAN DI KATALOG FILM) -->
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;">★ ${L('Film Pilihan Berbintang (Paling Depan di Katalog Film)', 'Starred Featured Films (Pinned First on Films)')}</h2>
              <p style="color:var(--text-muted);margin:4px 0 0;font-size:0.86rem;">
                ${L('Film yang diberi bintang (★) akan otomatis tampil di posisi paling depan pada halaman Katalog Film (/film) lengkap dengan lencana bintang.', 'Starred films (★) automatically appear first at the front of the Film catalog (/film) with a star badge.')}
              </p>
            </div>
            <a href="/film" target="_blank" rel="noopener" class="btn btn-sm">↗ ${L('Lihat Katalog Film', 'Preview Film Catalog')}</a>
          </div>

          <div class="form-grid-2" style="margin-top:6px;">
            <div>
              <label style="display:block;font-weight:600;margin-bottom:8px;">
                ★ ${L('Urutan Film Berbintang (Tampil Paling Depan)', 'Starred Films Order (Shown First)')}
              </label>
              <div id="hc-selected-films" class="hc-pick-list"></div>
            </div>
            <div>
              <label style="display:block;font-weight:600;margin-bottom:8px;">
                ${L('Beri Bintang dari Katalog Film Publik', 'Star Films from Public Catalog')}
              </label>
              <input id="hc-film-search" type="search" class="text-input" placeholder="${L('Cari judul atau sutradara...', 'Search title or director...')}" style="margin-bottom:8px;">
              <div id="hc-available-films" class="hc-pick-list"></div>
            </div>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary" id="home-ctrl-save-btn">${L('Simpan Kontrol Beranda', 'Save Home Control')}</button>
        </div>
      </form>
    `;

    function renderBookPickers() {
      const selEl = document.getElementById('hc-selected-books');
      const availEl = document.getElementById('hc-available-books');
      const selSet = new Set(selectedBookIds);

      if (selectedBookIds.length === 0) {
        selEl.innerHTML = `<div class="hc-empty">${L('Belum ada buku pilihan manual. Pada mode Gabungan/Terpopuler, buku dengan views tertinggi akan tampil otomatis.', 'No manual picks yet. In Hybrid/Popular mode, top viewed books will show automatically.')}</div>`;
      } else {
        selEl.innerHTML = selectedBookIds
          .map((id, idx) => {
            const bk = bookById.get(id);
            if (!bk) return '';
            return `
              <div class="hc-pick-item">
                <img src="${esc(bk.cover_path)}" alt="" class="hc-pick-thumb">
                <div class="hc-pick-meta">
                  <strong>#${idx + 1} ${esc(bk.title)}</strong>
                  <span>${esc(bk.author)} • 👁 ${bk.views}</span>
                </div>
                <div class="hc-pick-actions">
                  <button type="button" class="btn btn-sm hc-bk-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button type="button" class="btn btn-sm hc-bk-down" data-idx="${idx}" ${idx === selectedBookIds.length - 1 ? 'disabled' : ''}>↓</button>
                  <button type="button" class="btn btn-danger btn-sm hc-bk-rem" data-id="${id}">×</button>
                </div>
              </div>
            `;
          })
          .join('');
      }

      const q = bookSearch.toLowerCase();
      const avail = publicBooks.filter(
        (bk) => !selSet.has(bk.id) && (!q || bk.title.toLowerCase().includes(q) || (bk.author || '').toLowerCase().includes(q))
      );
      availEl.innerHTML =
        avail.length === 0
          ? `<div class="hc-empty">${L('Tidak ada buku lain yang cocok.', 'No other matching books.')}</div>`
          : avail
              .slice(0, 30)
              .map(
                (bk) => `
              <div class="hc-pick-item">
                <img src="${esc(bk.cover_path)}" alt="" class="hc-pick-thumb">
                <div class="hc-pick-meta">
                  <strong>${esc(bk.title)}</strong>
                  <span>${esc(bk.author)} • 👁 ${bk.views}</span>
                </div>
                <button type="button" class="btn btn-sm hc-bk-add" data-id="${bk.id}">★ ${L('Bintang', 'Star')}</button>
              </div>
            `
              )
              .join('');

      selEl.querySelectorAll('.hc-bk-up').forEach((btn) =>
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.idx);
          if (i > 0) {
            [selectedBookIds[i - 1], selectedBookIds[i]] = [selectedBookIds[i], selectedBookIds[i - 1]];
            renderBookPickers();
          }
        })
      );
      selEl.querySelectorAll('.hc-bk-down').forEach((btn) =>
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.idx);
          if (i < selectedBookIds.length - 1) {
            [selectedBookIds[i + 1], selectedBookIds[i]] = [selectedBookIds[i], selectedBookIds[i + 1]];
            renderBookPickers();
          }
        })
      );
      selEl.querySelectorAll('.hc-bk-rem').forEach((btn) =>
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.id);
          selectedBookIds = selectedBookIds.filter((x) => x !== id);
          renderBookPickers();
        })
      );
      availEl.querySelectorAll('.hc-bk-add').forEach((btn) =>
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.id);
          if (!selectedBookIds.includes(id)) selectedBookIds.push(id);
          renderBookPickers();
        })
      );
    }

    function renderFilmPickers() {
      const selEl = document.getElementById('hc-selected-films');
      const availEl = document.getElementById('hc-available-films');
      const selSet = new Set(selectedFilmIds);

      if (selectedFilmIds.length === 0) {
        selEl.innerHTML = `<div class="hc-empty">${L('Belum ada film pilihan manual. Film terpopuler/terbaru akan tampil otomatis.', 'No manual film picks yet. Popular/newest films will show automatically.')}</div>`;
      } else {
        selEl.innerHTML = selectedFilmIds
          .map((id, idx) => {
            const fl = filmById.get(id);
            if (!fl) return '';
            return `
              <div class="hc-pick-item">
                <img src="${esc(fl.poster_path)}" alt="" class="hc-pick-thumb hc-pick-thumb-wide">
                <div class="hc-pick-meta">
                  <strong>#${idx + 1} ${esc(fl.title)}</strong>
                  <span>${esc(fl.director || '-')} • 👁 ${fl.views}</span>
                </div>
                <div class="hc-pick-actions">
                  <button type="button" class="btn btn-sm hc-fl-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
                  <button type="button" class="btn btn-sm hc-fl-down" data-idx="${idx}" ${idx === selectedFilmIds.length - 1 ? 'disabled' : ''}>↓</button>
                  <button type="button" class="btn btn-danger btn-sm hc-fl-rem" data-id="${id}">×</button>
                </div>
              </div>
            `;
          })
          .join('');
      }

      const q = filmSearch.toLowerCase();
      const avail = publicFilms.filter(
        (fl) => !selSet.has(fl.id) && (!q || fl.title.toLowerCase().includes(q) || (fl.director || '').toLowerCase().includes(q))
      );
      availEl.innerHTML =
        avail.length === 0
          ? `<div class="hc-empty">${L('Tidak ada film lain yang cocok.', 'No other matching films.')}</div>`
          : avail
              .slice(0, 30)
              .map(
                (fl) => `
              <div class="hc-pick-item">
                <img src="${esc(fl.poster_path)}" alt="" class="hc-pick-thumb hc-pick-thumb-wide">
                <div class="hc-pick-meta">
                  <strong>${esc(fl.title)}</strong>
                  <span>${esc(fl.director || '-')} • 👁 ${fl.views}</span>
                </div>
                <button type="button" class="btn btn-sm hc-fl-add" data-id="${fl.id}">★ ${L('Bintang', 'Star')}</button>
              </div>
            `
              )
              .join('');

      selEl.querySelectorAll('.hc-fl-up').forEach((btn) =>
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.idx);
          if (i > 0) {
            [selectedFilmIds[i - 1], selectedFilmIds[i]] = [selectedFilmIds[i], selectedFilmIds[i - 1]];
            renderFilmPickers();
          }
        })
      );
      selEl.querySelectorAll('.hc-fl-down').forEach((btn) =>
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.idx);
          if (i < selectedFilmIds.length - 1) {
            [selectedFilmIds[i + 1], selectedFilmIds[i]] = [selectedFilmIds[i], selectedFilmIds[i + 1]];
            renderFilmPickers();
          }
        })
      );
      selEl.querySelectorAll('.hc-fl-rem').forEach((btn) =>
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.id);
          selectedFilmIds = selectedFilmIds.filter((x) => x !== id);
          renderFilmPickers();
        })
      );
      availEl.querySelectorAll('.hc-fl-add').forEach((btn) =>
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.id);
          if (!selectedFilmIds.includes(id)) selectedFilmIds.push(id);
          renderFilmPickers();
        })
      );
    }

    document.getElementById('hc-book-search').addEventListener('input', (e) => {
      bookSearch = e.target.value.trim();
      renderBookPickers();
    });
    document.getElementById('hc-film-search').addEventListener('input', (e) => {
      filmSearch = e.target.value.trim();
      renderFilmPickers();
    });

    renderBookPickers();
    renderFilmPickers();

    document.getElementById('home-ctrl-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const msg = document.getElementById('home-ctrl-msg');
      const btn = document.getElementById('home-ctrl-save-btn');
      msg.innerHTML = '';
      btn.disabled = true;

      try {
        const res = await api.adminUpdateHomeControl({
          home_featured_book_ids: selectedBookIds,
          home_featured_film_ids: selectedFilmIds,
          home_default_sort: fd.get('home_default_sort') || 'newest',
        });
        state.branding = { ...(state.branding || {}), ...(res.home || {}) };
        applySiteBranding(state.branding);
        msg.innerHTML = `<div class="alert-box alert-success">${esc(res.message)}</div>`;
        showToast(res.message);
      } catch (err) {
        msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false;
      }
    });
  }

  // =========================================================================
  // TAB 7B: HALAMAN TENTANG & HAK CIPTA (/about) (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  function renderAboutCmsTab(host) {
    const b = state.branding || {};
    const siteName = b.site_name || 'Pustaka Jaringan';
    const defaultLead =
      'Ruang arsip digital bersama yang dikelola oleh jejaring teman-teman perpustakaan jalanan dan pegiat literasi untuk merawat bacaan dan sinema independen secara terbuka.';
    const defaultBody =
      `${siteName} adalah inisiatif arsip digital kolaboratif yang lahir dan dikelola bersama oleh jejaring teman-teman perpustakaan jalanan, taman baca swadaya, serta pegiat literasi lintas kota. Platform ini hadir untuk menghubungkan rak-rak buku jalanan, zine fotokopian, catatan lapangan, dan dokumentasi audio-visual agar tidak hilang ditelan waktu maupun terbatasi oleh sekat ruang geografis.\n\nTujuan utama kami adalah menyediakan akses terbuka (open access) bagi siapa saja—tanpa akun wajib dan tanpa pagar komersial—untuk membaca berbagai koleksi buku, zine, dan arsip dalam pembaca 3D Flipbook responsif, serta menonton film dokumenter dan sinema independen. Di saat yang sama, platform ini menjadi wadah pendokumentasian kolektif tempat setiap komunitas dapat menerbitkan dan merawat koleksinya secara mandiri.`;
    const defaultCopyrightBox =
      'Kami menyadari bahwa kekeliruan terkait status lisensi maupun hak cipta bisa saja terjadi pada konten yang termuat di situs kami. Jika Anda menemukan hal tersebut, kami sangat terbuka dan berkomitmen penuh untuk segera menangani setiap laporan yang kami terima.';
    const defaultColophonTitle = `${siteName} — ruang arsip digital bersama non-komersial.`;
    const defaultColophonText =
      'Hak cipta (termasuk hak moral) atas pengelolaan, penyuntingan, tata letak, hasil digitalisasi, dan desain situs ini, kecuali dinyatakan sebaliknya, kami tiadakan. Semua publikasi yang ditampilkan di sini tetap menjadi milik pencipta, penerbit, dan kontributor masing-masing. Jika terdapat kekeliruan atau keberatan mengenai hak atas karya, hubungi kami di';

    host.innerHTML = `
      <div id="about-cms-msg"></div>
      <form id="about-cms-form" style="display:flex;flex-direction:column;gap:20px;">
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;">${L('Bagian 1 — Profil & Tentang Platform (/about)', 'Section 1 — About Platform (/about)')}</h2>
              <p style="color:var(--text-muted);margin:4px 0 0;font-size:0.86rem;">
                ${L('Atur judul, pengantar, dan isi profil platform yang tampil di halaman publik /about.', 'Edit heading, intro, and profile paragraphs shown on the public /about page.')}
              </p>
            </div>
            <a href="/about" target="_blank" rel="noopener" class="btn btn-sm">↗ ${L('Lihat Halaman /about', 'Preview /about')}</a>
          </div>

          <div class="form-grid-2">
            <div class="form-group">
              <label for="ab-eyebrow">${L('Label Kecil Atas (Eyebrow)', 'Top Eyebrow Label')}</label>
              <input id="ab-eyebrow" name="about_eyebrow" class="text-input" value="${esc(b.about_eyebrow || 'TENTANG PLATFORM • OPEN ACCESS')}">
            </div>
            <div class="form-group">
              <label for="ab-title">${L('Judul Utama Halaman Tentang *', 'About Page Main Title *')}</label>
              <input id="ab-title" name="about_title" class="text-input" required value="${esc(b.about_title || `Tentang ${siteName}`)}">
            </div>
          </div>

          <div class="form-group">
            <label for="ab-lead">${L('Teks Pengantar Singkat (Hero)', 'Short Hero Lead')}</label>
            <textarea id="ab-lead" name="about_lead" class="textarea-input" rows="2">${esc(b.about_lead || defaultLead)}</textarea>
          </div>

          <div class="form-group">
            <label for="ab-body">${L('Isi Profil Tentang Platform (pisahkan paragraf dengan 1 baris kosong)', 'About Page Body Paragraphs (separate paragraphs with a blank line)')}</label>
            <textarea id="ab-body" name="about_body" class="textarea-input" rows="7">${esc(b.about_body || defaultBody)}</textarea>
          </div>
        </div>

        <div class="panel-card">
          <h2>${L('Bagian 2 — Hak Cipta, Koreksi & Kolofon', 'Section 2 — Copyright, Corrections & Colophon')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L('Atur kotak pernyataan Hak Cipta & Koreksi, teks kolofon non-komersial, serta alamat email redaksi.', 'Edit the Copyright & Corrections statement box, non-commercial colophon, and editorial email.')}
          </p>

          <div class="form-grid-2">
            <div class="form-group">
              <label for="ab-cr-title">${L('Judul Bagian Hak Cipta *', 'Copyright Section Heading *')}</label>
              <input id="ab-cr-title" name="about_copyright_title" class="text-input" required value="${esc(b.about_copyright_title || 'Hak Cipta & Koreksi')}">
            </div>
            <div class="form-group">
              <label for="ab-email">${L('Email Redaksi & Koreksi Hak Cipta *', 'Editorial & Copyright Email *')}</label>
              <input id="ab-email" name="contact_email" type="email" class="text-input" required value="${esc(b.contact_email || 'redaksi@pustakajaringan.id')}" placeholder="redaksi@pustakajaringan.id">
            </div>
          </div>

          <div class="form-group">
            <label for="ab-cr-box">${L('Isi Kotak Pernyataan Hak Cipta & Koreksi *', 'Copyright & Corrections Statement Box *')}</label>
            <textarea id="ab-cr-box" name="about_copyright_box" class="textarea-input" rows="4" required>${esc(b.about_copyright_box || defaultCopyrightBox)}</textarea>
          </div>

          <div class="form-group">
            <label for="ab-col-title">${L('Judul Baris Kolofon', 'Colophon Title Line')}</label>
            <input id="ab-col-title" name="about_colophon_title" class="text-input" value="${esc(b.about_colophon_title || defaultColophonTitle)}">
          </div>

          <div class="form-group">
            <label for="ab-col-text">${L('Teks Kolofon Hak Cipta (sebelum tautan email)', 'Copyright Colophon Text (before email link)')}</label>
            <textarea id="ab-col-text" name="about_colophon_text" class="textarea-input" rows="3">${esc(b.about_colophon_text || defaultColophonText)}</textarea>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;">
          <button type="submit" class="btn btn-primary" id="about-cms-save-btn">${L('Simpan Halaman Tentang', 'Save About Page')}</button>
        </div>
      </form>
    `;

    document.getElementById('about-cms-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const msg = document.getElementById('about-cms-msg');
      const btn = document.getElementById('about-cms-save-btn');
      msg.innerHTML = '';
      btn.disabled = true;

      try {
        const res = await api.adminUpdateAbout({
          about_eyebrow: fd.get('about_eyebrow'),
          about_title: fd.get('about_title'),
          about_lead: fd.get('about_lead'),
          about_body: fd.get('about_body'),
          about_copyright_title: fd.get('about_copyright_title'),
          about_copyright_box: fd.get('about_copyright_box'),
          about_colophon_title: fd.get('about_colophon_title'),
          about_colophon_text: fd.get('about_colophon_text'),
          contact_email: fd.get('contact_email'),
        });
        state.branding = { ...(state.branding || {}), ...(res.about || {}) };
        applySiteBranding(state.branding);
        msg.innerHTML = `<div class="alert-box alert-success">${esc(res.message)}</div>`;
        showToast(res.message);
      } catch (err) {
        msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false;
      }
    });
  }

  // =========================================================================
  // TAB 7: LOG AKTIVITAS / AUDIT LOG (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  function renderAuditTab(host) {
    host.innerHTML = `
      <div class="panel-card">
        <h2>Log Aktivitas Pengelola (Audit Log)</h2>
        <p style="color:var(--text-muted);margin-top:-6px;margin-bottom:16px;font-size:0.88rem;">
          Rekaman riwayat siapa yang menambah, mengubah, atau menghapus buku, film, kategori, maupun akun.
        </p>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Waktu (UTC)</th><th>Pengelola</th><th>Aksi</th><th>Target</th><th>Keterangan</th></tr></thead>
            <tbody>
              ${
                state.auditLogs.length === 0
                  ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:24px;">Belum ada aktivitas tercatat.</td></tr>`
                  : state.auditLogs
                      .map(
                        (l) => `
                  <tr>
                    <td style="font-family:var(--font-mono);font-size:0.76rem;white-space:nowrap;">${esc(l.created_at)}</td>
                    <td><strong>${esc(l.admin_name)}</strong> <span class="status-badge ${l.admin_role === 'master' ? 'status-publik' : 'status-draft'}">${esc(l.admin_role)}</span></td>
                    <td style="font-family:var(--font-mono);font-size:0.78rem;text-transform:uppercase;">${esc(l.action)} (${esc(l.entity_type)})</td>
                    <td>${esc(l.entity_title)}</td>
                    <td style="font-size:0.84rem;color:var(--text-muted);">${esc(l.details)}</td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // TAB 8: PROFIL, BRANDING LOGO, GANTI PASSWORD & 2FA (MASTER & CHILD)
  // =========================================================================
  function renderSecurityTab(host, admin) {
    const master = isMaster();
    const b = state.branding || { site_name: 'Arsip Bawah Tanah', site_tagline: 'Pustaka Digital Terbuka', site_logo: '' };

    host.innerHTML = `
      <div class="form-grid-2">
        <div class="panel-card">
          <h2>${L('Edit Profil Akun Saya', 'Edit My Profile')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L(
              'Ubah nama komunitas/pengelola, email/username, serta logo atau foto profil akun Anda.',
              'Update your collective/manager name, email/username, and profile logo or photo.'
            )}
          </p>
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
            ${
              admin.avatar_path
                ? `<img src="${esc(admin.avatar_path)}" alt="Logo profil" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:1px solid var(--border);">`
                : `<span style="width:52px;height:52px;border-radius:50%;background:var(--surface-elevated);border:1px solid var(--border);display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:1.2rem;">${esc((admin.name || 'A')[0].toUpperCase())}</span>`
            }
            <div>
              <strong>${esc(admin.name)}</strong><br>
              <small style="color:var(--text-muted);">${esc(admin.email)} • ${esc(admin.role.toUpperCase())}</small>
            </div>
          </div>
          <div id="profile-msg"></div>
          <form id="self-profile-form">
            <div class="form-group">
              <label for="sp-name">${L('Nama Komunitas / Pengelola * (Maks. 60 karakter)', 'Collective / Manager Name * (Max 60 chars)')}</label>
              <input id="sp-name" name="name" maxlength="60" class="text-input" required value="${esc(admin.name)}">
            </div>
            <div class="form-group">
              <label for="sp-email">${L('Email / Username * (Maks. 100 karakter)', 'Email / Username * (Max 100 chars)')}</label>
              <input id="sp-email" name="email" type="email" maxlength="100" class="text-input" required value="${esc(admin.email)}">
            </div>
            <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                <label for="sp-bio" style="margin:0;">${L('Tentang Kolektif / Bio Singkat (Maks. 250 karakter)', 'About Collective / Short Bio (Max 250 chars)')}</label>
                <small id="sp-bio-counter" style="font-family:var(--font-mono);font-size:0.74rem;color:var(--text-muted);">${(admin.bio || '').length} / 250</small>
              </div>
              <textarea id="sp-bio" name="bio" maxlength="250" class="textarea-input" rows="3" placeholder="${L('Ceritakan singkat tentang perpustakaan jalanan atau kolektif Anda...', 'Briefly introduce your street library or collective...')}">${esc((admin.bio || '').slice(0, 250))}</textarea>
            </div>
            <div class="form-group">
              <label for="sp-avatar">${L('Upload Logo / Foto Profil (Opsional)', 'Upload Profile Logo / Photo (Optional)')}</label>
              <input id="sp-avatar" name="avatar" type="file" accept="image/*" class="text-input">
            </div>
            ${
              admin.avatar_path
                ? `<div class="form-group">
                     <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
                       <input type="checkbox" name="remove_avatar" value="1"> ${L('Hapus logo/foto profil', 'Remove profile logo/photo')}
                     </label>
                   </div>`
                : ''
            }
            <button type="submit" class="btn btn-primary">${L('Simpan Profil', 'Save Profile')}</button>
          </form>
        </div>

        <div class="panel-card">
          <h2>${L('Ganti Password Mandiri', 'Change Password')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L('Perbarui password akun', 'Update password for')} <strong>${esc(admin.email)}</strong>.
          </p>
          <div id="change-pw-msg"></div>
          <form id="change-pw-form">
            <div class="form-group">
              <label for="cp-curr">${L('Password Saat Ini *', 'Current Password *')}</label>
              <input id="cp-curr" name="currentPassword" type="password" class="text-input" required>
            </div>
            <div class="form-group">
              <label for="cp-new">${L('Password Baru *', 'New Password *')}</label>
              <input id="cp-new" name="newPassword" type="password" minlength="8" class="text-input" required placeholder="${L('Contoh: Kolektif2026!', 'e.g., Kolektif2026!')}">
              <small style="color:var(--text-muted);font-size:0.76rem;">
                ${L(
                  'Wajib min. 8 karakter, huruf besar, huruf kecil, angka, dan karakter spesial (!@#$%^&*).',
                  'Min. 8 chars with uppercase, lowercase, number, and special character (!@#$%^&*).'
                )}
              </small>
            </div>
            <button type="submit" class="btn btn-primary">${L('Perbarui Password', 'Update Password')}</button>
          </form>
        </div>

        ${
          master
            ? `
          <div class="panel-card">
            <h2>${L('Identitas & Logo Website (Khusus Master)', 'Website Identity & Logo (Master Only)')}</h2>
            <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
              ${L(
                'Ubah nama website, tagline, dan logo utama yang tampil di navbar dan footer seluruh situs.',
                'Change the website name, tagline, and main logo shown in the navbar and footer.'
              )}
            </p>
            ${
              b.site_logo
                ? `<div style="margin-bottom:12px;"><img src="${esc(b.site_logo)}" alt="Logo Website" style="height:44px;border-radius:6px;border:1px solid var(--border);padding:4px;background:var(--bg-subtle);"></div>`
                : ''
            }
            <div id="branding-msg"></div>
            <form id="site-branding-form">
              <div class="form-group">
                <label for="br-name">${L('Nama Website *', 'Website Name *')}</label>
                <input id="br-name" name="site_name" class="text-input" required value="${esc(b.site_name)}">
              </div>
              <div class="form-group">
                <label for="br-tag">${L('Tagline Website', 'Website Tagline')}</label>
                <input id="br-tag" name="site_tagline" class="text-input" value="${esc(b.site_tagline)}">
              </div>
              <div class="form-group">
                <label for="br-logo">${L('Upload Logo Website (PNG / SVG / WebP)', 'Upload Website Logo (PNG / SVG / WebP)')}</label>
                <input id="br-logo" name="logo" type="file" accept="image/*" class="text-input">
              </div>
              ${
                b.site_logo
                  ? `<div class="form-group">
                       <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
                         <input type="checkbox" name="remove_logo" value="1"> ${L('Kembalikan ke logo default', 'Reset to default logo')}
                       </label>
                     </div>`
                  : ''
              }
              <button type="submit" class="btn btn-primary">${L('Simpan Nama & Logo Website', 'Save Website Name & Logo')}</button>
            </form>
          </div>
        `
            : ''
        }

        <div class="panel-card">
          <h2>${L('Autentikasi Dua Faktor (2FA / TOTP)', 'Two-Factor Authentication (2FA / TOTP)')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L(
              'Lindungi akun Anda dengan kode 6 digit dari Google Authenticator, Aegis, atau Authy.',
              'Protect your account with a 6-digit code from Google Authenticator, Aegis, or Authy.'
            )}
          </p>
          <div class="alert-box ${admin.totp_enabled ? 'alert-success' : ''}">
            ${L('Status 2FA:', '2FA Status:')} <strong>${admin.totp_enabled ? L('AKTIF', 'ACTIVE') : L('BELUM AKTIF', 'INACTIVE')}</strong>
          </div>
          <div id="twofa-area">
            ${
              admin.totp_enabled
                ? `
              <form id="disable-2fa-form">
                <div class="form-group">
                  <label>${L('Konfirmasi Password untuk Menonaktifkan 2FA', 'Confirm Password to Disable 2FA')}</label>
                  <input name="password" type="password" class="text-input" required>
                </div>
                <button type="submit" class="btn btn-danger">${L('Nonaktifkan 2FA', 'Disable 2FA')}</button>
              </form>
            `
                : `<button type="button" class="btn btn-primary" id="start-2fa-setup">${L('Konfigurasi & Aktifkan 2FA', 'Configure & Enable 2FA')}</button>`
            }
          </div>
        </div>
      </div>
    `;

    const spBioInp = document.getElementById('sp-bio');
    const spBioCnt = document.getElementById('sp-bio-counter');
    if (spBioInp && spBioCnt) {
      spBioInp.addEventListener('input', () => {
        const len = spBioInp.value.length;
        spBioCnt.textContent = `${len} / 250`;
        spBioCnt.style.color = len >= 250 ? 'var(--accent)' : 'var(--text-muted)';
      });
    }

    document.getElementById('self-profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('profile-msg');
      msg.innerHTML = '';
      try {
        const res = await api.adminUpdateProfile(new FormData(e.currentTarget));
        showToast(res.message);
        await init();
      } catch (err) {
        msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      }
    });

    const brandingForm = document.getElementById('site-branding-form');
    if (brandingForm) {
      brandingForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = document.getElementById('branding-msg');
        msg.innerHTML = '';
        try {
          const res = await api.adminUpdateBranding(new FormData(e.currentTarget));
          applySiteBranding(res.branding);
          showToast(res.message);
          await init();
        } catch (err) {
          msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        }
      });
    }

    document.getElementById('change-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const fd = new FormData(form);
      const msg = document.getElementById('change-pw-msg');
      msg.innerHTML = '';

      const newPw = String(fd.get('newPassword') || '');
      if (!validateStrongPasswordClient(newPw)) {
        msg.innerHTML = `<div class="alert-box alert-error">Password baru minimal 8 karakter serta wajib mengandung huruf besar, huruf kecil, angka, dan karakter spesial (contoh: Kolektif2026!).</div>`;
        return;
      }

      try {
        const res = await api.adminChangePassword(fd.get('currentPassword'), newPw);
        msg.innerHTML = `<div class="alert-box alert-success">${esc(res.message)}</div>`;
        form.reset();
        showToast(res.message);
      } catch (err) {
        msg.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
      }
    });

    const setupBtn = document.getElementById('start-2fa-setup');
    if (setupBtn) {
      setupBtn.addEventListener('click', async () => {
        try {
          const data = await api.adminSetup2FA();
          document.getElementById('twofa-area').innerHTML = `
            <div style="display:flex;flex-direction:column;gap:10px;">
              <div><strong>1. Kunci Rahasia (Base32):</strong><div class="code-box" style="margin-top:4px;">${esc(data.secret)}</div></div>
              ${data.devCurrentCode ? `<div class="alert-box">Kode uji lokal: <strong style="font-family:var(--font-mono);">${esc(data.devCurrentCode)}</strong></div>` : ''}
              <form id="enable-2fa-form">
                <div class="form-group">
                  <label>2. Masukkan Kode 6 Digit</label>
                  <input name="code" class="text-input" maxlength="6" inputmode="numeric" required placeholder="123456">
                </div>
                <button type="submit" class="btn btn-primary">Verifikasi & Aktifkan 2FA</button>
              </form>
            </div>
          `;
          document.getElementById('enable-2fa-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            try {
              await api.adminEnable2FA(new FormData(e.currentTarget).get('code'));
              showToast('2FA berhasil diaktifkan.');
              await init();
            } catch (err) {
              showToast(err.message);
            }
          });
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const disableForm = document.getElementById('disable-2fa-form');
    if (disableForm) {
      disableForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api.adminDisable2FA(new FormData(e.currentTarget).get('password'));
          showToast('2FA dinonaktifkan.');
          await init();
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  async function init() {
    try {
      await refreshAuth();
      if (!state.auth.authenticated) {
        renderAuthScreen();
        return;
      }
      await loadCmsData();
      renderDashboard();
    } catch (err) {
      container.innerHTML = `<div class="container" style="padding-top:32px;"><div class="alert-box alert-error">${esc(err.message)}</div></div>`;
    }
  }

  await init();
}
