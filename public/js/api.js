// =========================================================================
// Global Editorial Zine Loading / Upload Progress Modal
// =========================================================================
const SILENT_ENDPOINTS = ['/read', '/watch', '/share', '/view', '/api/music/current'];
let activeLoadingCount = 0;
let slowHintTimer = null;
let loadingEls = null;

function ensureLoadingModal() {
  if (loadingEls && document.body.contains(loadingEls.backdrop)) return loadingEls;
  const backdrop = document.createElement('div');
  backdrop.id = 'pj-global-loading-modal';
  backdrop.className = 'pj-loading-backdrop hidden';
  backdrop.setAttribute('role', 'status');
  backdrop.setAttribute('aria-live', 'polite');
  backdrop.innerHTML = `
    <div class="pj-loading-card">
      <div class="pj-loading-head">
        <div class="pj-loading-spinner" aria-hidden="true"></div>
        <div style="min-width:0;flex:1;">
          <div class="pj-loading-kicker">PUSTAKA JARINGAN • SERVER</div>
          <h3 class="pj-loading-title" id="pj-loading-title">Memproses permintaan...</h3>
        </div>
      </div>
      <p class="pj-loading-desc" id="pj-loading-desc">Menyinkronkan data dengan server...</p>
      <div class="pj-loading-bar-wrap">
        <div class="pj-loading-bar-fill is-indeterminate" id="pj-loading-bar"></div>
      </div>
      <div class="pj-loading-meta">
        <span id="pj-loading-status">Mohon tunggu...</span>
        <span id="pj-loading-pct"></span>
      </div>
      <div class="pj-loading-slow-note hidden" id="pj-loading-slow">
        Koneksi atau pemrosesan berkas besar membutuhkan waktu sedikit lebih lama. Jangan tutup halaman ini...
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  loadingEls = {
    backdrop,
    card: backdrop.querySelector('.pj-loading-card'),
    title: backdrop.querySelector('#pj-loading-title'),
    desc: backdrop.querySelector('#pj-loading-desc'),
    bar: backdrop.querySelector('#pj-loading-bar'),
    status: backdrop.querySelector('#pj-loading-status'),
    pct: backdrop.querySelector('#pj-loading-pct'),
    slow: backdrop.querySelector('#pj-loading-slow'),
  };
  return loadingEls;
}

function showGlobalLoading({ title, desc, pct = null, status = 'Mohon tunggu...' } = {}) {
  if (typeof document === 'undefined' || !document.body) return () => {};
  const els = ensureLoadingModal();
  activeLoadingCount += 1;
  const wasHidden = els.backdrop.classList.contains('hidden');
  els.title.textContent = title || 'Memproses permintaan...';
  els.desc.textContent = desc || 'Menyinkronkan data dengan server...';
  els.status.textContent = status;
  if (typeof pct === 'number' && !Number.isNaN(pct)) {
    els.bar.classList.remove('is-indeterminate');
    els.bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    els.pct.textContent = `${Math.round(pct)}%`;
  } else {
    els.bar.classList.add('is-indeterminate');
    els.pct.textContent = '';
  }

  if (wasHidden) {
    els.slow.classList.add('hidden');
    els.backdrop.classList.remove('hidden');
    if (
      window.gsap &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      window.gsap.killTweensOf(els.card);
      window.gsap.fromTo(
        els.card,
        { opacity: 0, y: 10, scale: 0.98 },
        { opacity: 1, y: 0, scale: 1, duration: 0.2, ease: 'power2.out' }
      );
    }
  }

  clearTimeout(slowHintTimer);
  slowHintTimer = setTimeout(() => {
    if (activeLoadingCount > 0 && loadingEls) {
      loadingEls.slow.classList.remove('hidden');
    }
  }, 5000);

  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    activeLoadingCount = Math.max(0, activeLoadingCount - 1);
    if (activeLoadingCount === 0 && loadingEls) {
      clearTimeout(slowHintTimer);
      if (window.gsap) window.gsap.killTweensOf(loadingEls.card);
      loadingEls.backdrop.classList.add('hidden');
      loadingEls.slow.classList.add('hidden');
    }
  };
}

function updateGlobalLoading({ title, desc, pct, status } = {}) {
  if (!loadingEls || loadingEls.backdrop.classList.contains('hidden')) return;
  if (title !== undefined) loadingEls.title.textContent = title;
  if (desc !== undefined) loadingEls.desc.textContent = desc;
  if (status !== undefined) loadingEls.status.textContent = status;
  if (typeof pct === 'number' && !Number.isNaN(pct)) {
    loadingEls.bar.classList.remove('is-indeterminate');
    loadingEls.bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    loadingEls.pct.textContent = `${Math.round(pct)}%`;
  } else if (pct === null) {
    loadingEls.bar.classList.add('is-indeterminate');
    loadingEls.pct.textContent = '';
  }
}

function buildHttpError(status, data) {
  let fallbackMsg = `Permintaan gagal (${status})`;
  if (status === 413) {
    fallbackMsg = 'Ukuran berkas terlalu besar untuk diunggah (batas server terlampaui). Kompres atau perkecil file terlebih dahulu.';
  } else if (status === 502 || status === 504) {
    fallbackMsg = `Server sedang sibuk atau waktu tunggu habis (${status}). Silakan coba lagi beberapa saat.`;
  }
  const err = new Error(data?.error || fallbackMsg);
  err.status = status;
  err.data = data;
  return err;
}

function uploadWithProgress(url, options) {
  return new Promise((resolve, reject) => {
    const closeLoading = showGlobalLoading({
      title: 'Mengunggah ke Server...',
      desc: 'Sedang mengirim berkas dan data ke server Pustaka Jaringan.',
      pct: 2,
      status: 'Memulai unggahan...',
    });

    const xhr = new XMLHttpRequest();
    xhr.open((options.method || 'POST').toUpperCase(), url, true);
    xhr.withCredentials = true;
    xhr.timeout = options.timeoutMs || 180000;

    if (options.headers) {
      for (const [k, v] of Object.entries(options.headers)) {
        xhr.setRequestHeader(k, v);
      }
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const rawPct = Math.round((ev.loaded / ev.total) * 100);
        const shownPct = Math.min(95, rawPct);
        const loadedMb = (ev.loaded / (1024 * 1024)).toFixed(1);
        const totalMb = (ev.total / (1024 * 1024)).toFixed(1);
        updateGlobalLoading({
          pct: shownPct,
          status: `${loadedMb} MB / ${totalMb} MB terkirim`,
        });
        if (rawPct >= 100) {
          updateGlobalLoading({
            title: 'Memproses di Server...',
            desc: 'Berkas sudah terkirim. Server sedang memvalidasi & menyimpan data...',
            pct: null,
            status: 'Menyimpan ke arsip...',
          });
        }
      }
    };

    xhr.upload.onload = () => {
      updateGlobalLoading({
        title: 'Memproses di Server...',
        desc: 'Berkas sudah terkirim. Server sedang memvalidasi & menyimpan data...',
        pct: null,
        status: 'Menyimpan ke arsip...',
      });
    };

    xhr.onload = () => {
      closeLoading();
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        reject(buildHttpError(xhr.status, data));
      }
    };

    xhr.onerror = () => {
      closeLoading();
      const err = new Error(
        'Gagal mengunggah berkas ke server (koneksi terputus atau berkas cloud/Google Drive tidak bisa dibaca browser). Pastikan file sudah diunduh ke penyimpanan lokal perangkat, cek ukuran file & koneksi internet, lalu coba unggah kembali.'
      );
      err.isNetworkError = true;
      reject(err);
    };

    xhr.ontimeout = () => {
      closeLoading();
      const err = new Error('Waktu unggah habis (timeout). Periksa koneksi internet atau perkecil ukuran berkas lalu coba lagi.');
      err.isNetworkError = true;
      reject(err);
    };

    xhr.onabort = () => {
      closeLoading();
      reject(new Error('Proses unggah dibatalkan.'));
    };

    xhr.send(options.body);
  });
}

async function request(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  if (isFormData) {
    return uploadWithProgress(url, options);
  }

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const isSilent = SILENT_ENDPOINTS.some((suffix) => url.includes(suffix));
  let closeLoading = null;
  let delayTimer = null;
  if (!isSilent && typeof document !== 'undefined') {
    delayTimer = setTimeout(() => {
      closeLoading = showGlobalLoading({
        title: 'Memuat Data...',
        desc: 'Menyinkronkan data dengan server Pustaka Jaringan...',
        pct: null,
        status: 'Menghubungi server...',
      });
    }, 450);
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutTimer = controller
    ? setTimeout(() => controller.abort(), options.timeoutMs || 25000)
    : null;

  let res;
  try {
    res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers,
      signal: options.signal || controller?.signal,
    });
  } catch (networkErr) {
    console.error('[API] Network/fetch error:', url, networkErr);
    if (networkErr?.name === 'AbortError') {
      const err = new Error('Koneksi ke server terlalu lama (timeout). Silakan coba lagi.');
      err.isNetworkError = true;
      throw err;
    }
    const rawMsg = String(networkErr?.message || '');
    const isNetworkFail =
      networkErr?.name === 'TypeError' ||
      /failed to fetch|networkerror|load failed/i.test(rawMsg);
    const friendlyMsg = isNetworkFail
      ? 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.'
      : rawMsg || 'Terjadi kesalahan jaringan saat menghubungi server.';
    const err = new Error(friendlyMsg);
    err.cause = networkErr;
    err.isNetworkError = isNetworkFail;
    throw err;
  } finally {
    clearTimeout(delayTimer);
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (closeLoading) closeLoading();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw buildHttpError(res.status, data);
  }
  return data;
}

export const api = {
  // Public
  getBranding: () => request('/api/branding'),
  getHomeShowcase: () => request('/api/home-showcase'),
  submitCopyrightReport: (payload) =>
    request('/api/reports/copyright', { method: 'POST', body: JSON.stringify(payload) }),
  getCollectives: () => request('/api/collectives'),
  getCollective: (name) => request(`/api/collectives/${encodeURIComponent(name)}`),
  getSummary: () => request('/api/stats/summary'),
  getCategories: (type = '') => request(`/api/categories${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  getBooks: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return request(`/api/books?${qs.toString()}`);
  },
  getBook: (slug, noTrack = false) =>
    request(`/api/books/${encodeURIComponent(slug)}${noTrack ? '?noTrack=1' : ''}`),
  trackRead: (slug) => request(`/api/books/${encodeURIComponent(slug)}/read`, { method: 'POST' }),
  trackShare: (slug) => request(`/api/books/${encodeURIComponent(slug)}/share`, { method: 'POST' }),

  // Public Films
  getFilms: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return request(`/api/films?${qs.toString()}`);
  },
  getFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}`),
  watchFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}/watch`, { method: 'POST' }),
  shareFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}/share`, { method: 'POST' }),

  // Public Sketsa Mewarnai, Donate & Background Music
  getSketches: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return request(`/api/sketches?${qs.toString()}`);
  },
  viewSketch: (slugOrId) => request(`/api/sketches/${encodeURIComponent(slugOrId)}/view`, { method: 'POST' }),
  getDonations: () => request('/api/donations'),
  getCurrentMusic: () => request('/api/music/current'),

  // Admin Auth & Self Security
  adminMe: () => request('/api/admin/me'),
  adminLogin: (email, password) =>
    request('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  adminVerify2FA: (code) =>
    request('/api/admin/verify-2fa', { method: 'POST', body: JSON.stringify({ code }) }),
  adminLogout: () => request('/api/admin/logout', { method: 'POST' }),
  adminForgotPassword: (email) =>
    request('/api/admin/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  adminResetPassword: (token, newPassword) =>
    request('/api/admin/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) }),
  adminUpdateProfile: (formData) => request('/api/admin/profile', { method: 'PUT', body: formData }),
  adminChangePassword: (currentPassword, newPassword) =>
    request('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  adminSetup2FA: () => request('/api/admin/2fa/setup', { method: 'POST' }),
  adminEnable2FA: (code) =>
    request('/api/admin/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
  adminDisable2FA: (password) =>
    request('/api/admin/2fa/disable', { method: 'POST', body: JSON.stringify({ password }) }),

  // Admin CMS (Master & Child)
  adminDashboard: () => request('/api/admin/dashboard'),
  adminBooks: (params = {}) => {
    const qs = new URLSearchParams(params);
    return request(`/api/admin/books?${qs.toString()}`);
  },
  adminCreateBook: (formData) => request('/api/admin/books', { method: 'POST', body: formData }),
  adminUpdateBook: (id, formData) => request(`/api/admin/books/${id}`, { method: 'PUT', body: formData }),
  adminUpdateStatus: (id, status) =>
    request(`/api/admin/books/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminTransferBookOwner: (id, owner_id) =>
    request(`/api/admin/books/${id}/owner`, { method: 'PATCH', body: JSON.stringify({ owner_id }) }),
  adminUpdateBookStats: (id, payload) =>
    request(`/api/admin/books/${id}/stats`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminDeleteBook: (id) => request(`/api/admin/books/${id}`, { method: 'DELETE' }),

  adminFilms: (params = {}) => {
    const qs = new URLSearchParams(params);
    return request(`/api/admin/films?${qs.toString()}`);
  },
  adminCreateFilm: (formData) => request('/api/admin/films', { method: 'POST', body: formData }),
  adminUpdateFilm: (id, formData) => request(`/api/admin/films/${id}`, { method: 'PUT', body: formData }),
  adminUpdateFilmStatus: (id, status) =>
    request(`/api/admin/films/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminTransferFilmOwner: (id, owner_id) =>
    request(`/api/admin/films/${id}/owner`, { method: 'PATCH', body: JSON.stringify({ owner_id }) }),
  adminUpdateFilmStats: (id, payload) =>
    request(`/api/admin/films/${id}/stats`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminResetAllStats: (target = 'all') =>
    request('/api/admin/stats/reset-all', { method: 'POST', body: JSON.stringify({ target }) }),
  adminDeleteFilm: (id) => request(`/api/admin/films/${id}`, { method: 'DELETE' }),

  // Exclusive Master Endpoints
  adminSettings: (max_upload_mb) =>
    request('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ max_upload_mb }) }),
  adminUpdateBranding: (formData) => request('/api/admin/branding', { method: 'PUT', body: formData }),
  adminUpdateAbout: (payload) =>
    request('/api/admin/about', { method: 'PUT', body: JSON.stringify(payload) }),
  adminUpdateHomeControl: (payload) =>
    request('/api/admin/home-control', { method: 'PUT', body: JSON.stringify(payload) }),
  adminAuditLogs: (limit = 80) => request(`/api/admin/audit-logs?limit=${limit}`),
  adminCreateCategory: (payload) =>
    request('/api/admin/categories', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateCategory: (id, payload) =>
    request(`/api/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminReorderCategories: (ids) =>
    request('/api/admin/categories/reorder', { method: 'PUT', body: JSON.stringify({ ids }) }),
  adminDeleteCategory: (id) => request(`/api/admin/categories/${id}`, { method: 'DELETE' }),
  adminTranslate: (text, from = 'id', to = 'en') =>
    request('/api/admin/translate', { method: 'POST', body: JSON.stringify({ text, from, to }) }),
  adminAccounts: () => request('/api/admin/accounts'),
  adminCreateAccount: (payload) =>
    request('/api/admin/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateAccount: (id, formData) => request(`/api/admin/accounts/${id}`, { method: 'PUT', body: formData }),
  adminToggleAccountStatus: (id, is_active) =>
    request(`/api/admin/accounts/${id}/status`, { method: 'PATCH', body: JSON.stringify({ is_active }) }),
  adminResetAccountPassword: (id, newPassword) =>
    request(`/api/admin/accounts/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  adminResetAccount2FA: (id) => request(`/api/admin/accounts/${id}/reset-2fa`, { method: 'POST' }),
  adminDeleteAccount: (id) => request(`/api/admin/accounts/${id}`, { method: 'DELETE' }),

  // Sketsa Mewarnai Admin
  adminSketches: (params = {}) => {
    const qs = new URLSearchParams(params);
    return request(`/api/admin/sketches?${qs.toString()}`);
  },
  adminCreateSketch: (formData) => request('/api/admin/sketches', { method: 'POST', body: formData }),
  adminUpdateSketch: (id, formData) => request(`/api/admin/sketches/${id}`, { method: 'PUT', body: formData }),
  adminUpdateSketchStatus: (id, status) =>
    request(`/api/admin/sketches/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminDeleteSketch: (id) => request(`/api/admin/sketches/${id}`, { method: 'DELETE' }),

  // Collective Display Control (Master & Child)
  adminGetCollectiveControl: () => request('/api/admin/collective-control'),
  adminSaveCollectiveControl: (featured_order) =>
    request('/api/admin/collective-control', { method: 'PUT', body: JSON.stringify({ featured_order }) }),

  // Master Auth Toggle
  adminSetAuthEnabled: (auth_enabled) =>
    request('/api/admin/settings/auth', { method: 'PUT', body: JSON.stringify({ auth_enabled }) }),

  // Master Donate & QRIS Management
  adminGetDonations: () => request('/api/admin/donations'),
  adminSaveDonateSettings: (formData) => request('/api/admin/donate-settings', { method: 'PUT', body: formData }),
  adminCreateDonation: (payload) =>
    request('/api/admin/donations', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateDonation: (id, payload) =>
    request(`/api/admin/donations/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminDeleteDonation: (id) => request(`/api/admin/donations/${id}`, { method: 'DELETE' }),

  // Master Background Music Management
  adminGetMusic: () => request('/api/admin/music'),
  adminUploadMusic: (formData) => request('/api/admin/music', { method: 'POST', body: formData }),
  adminToggleMusic: (enabled) =>
    request('/api/admin/music/toggle', { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  adminUpdateMusicSettings: (payload) =>
    request('/api/admin/music/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  adminActivateMusic: (id) => request(`/api/admin/music/${id}/activate`, { method: 'PATCH' }),
  adminDeleteMusic: (id) => request(`/api/admin/music/${id}`, { method: 'DELETE' }),

  // Collective Activity Gallery (Master & Child, max 10 active)
  adminGetGallery: (adminId = '') =>
    request(`/api/admin/gallery${adminId ? `?admin_id=${encodeURIComponent(adminId)}` : ''}`),
  adminUploadGalleryPhoto: (formData) => request('/api/admin/gallery', { method: 'POST', body: formData }),
  adminUpdateGalleryPhoto: (id, payload) =>
    request(`/api/admin/gallery/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminReorderGallery: (ids, admin_id) =>
    request('/api/admin/gallery/reorder', { method: 'PUT', body: JSON.stringify({ ids, admin_id }) }),
  adminDeleteGalleryPhoto: (id) => request(`/api/admin/gallery/${id}`, { method: 'DELETE' }),
};
