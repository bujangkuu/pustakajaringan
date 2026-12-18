// =========================================================================
// Global Editorial Zine Loading / Upload Progress Modal (ZineServerLoadingModal)
// =========================================================================
const SILENT_ENDPOINTS = ['/read', '/watch', '/share', '/view', '/api/music/current', '/api/pustakawan/chat'];
let activeLoadingCount = 0;
let slowHintTimer = null;
let loadingEls = null;
let loadingGsapCtx = null;

function isEnLang() {
  try {
    return localStorage.getItem('abt_lang') === 'en';
  } catch {
    return false;
  }
}

function stepIconSvg(state) {
  if (state === 'done') {
    return `<svg class="pj-step-ico is-done" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8.5 12.5l2.3 2.3 4.7-5.1" fill="none" stroke="#FAF7F2" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (state === 'active') {
    return `<svg class="pj-step-ico is-active" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>`;
  }
  return `<svg class="pj-step-ico is-pending" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/></svg>`;
}

function renderLoadingSteps(steps) {
  if (!loadingEls?.stepsRow) return;
  const list = Array.isArray(steps) && steps.length > 0 ? steps : [
    { label: isEnLang() ? 'Reading file' : 'Membaca berkas', state: 'done' },
    { label: isEnLang() ? 'Preparing data' : 'Menyiapkan data', state: 'done' },
    { label: isEnLang() ? 'Sending to server...' : 'Mengirim ke server...', state: 'active' },
  ];
  loadingEls.stepsRow.innerHTML = list
    .map(
      (s) =>
        `<span class="pj-loading-step ${s.state === 'done' ? 'is-done' : s.state === 'active' ? 'is-active' : ''}">${stepIconSvg(s.state)}<span>${String(s.label || '')}</span></span>`
    )
    .join('');
}

function ensureLoadingModal() {
  if (loadingEls && document.body.contains(loadingEls.backdrop)) return loadingEls;
  const en = isEnLang();
  const backdrop = document.createElement('div');
  backdrop.id = 'pj-global-loading-modal';
  backdrop.className = 'pj-loading-backdrop hidden';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'pj-loading-title');
  backdrop.innerHTML = `
    <div class="pj-loading-card">
      <div class="pj-loading-top-pill">✦ ${en ? 'PUSTAKA JARINGAN • SERVER PROCESS' : 'PUSTAKA JARINGAN • PROSES SERVER'} ✦</div>

      <div class="pj-loading-emblem-wrap" aria-hidden="true">
        <svg class="pj-loading-orbit" viewBox="0 0 220 220" fill="none">
          <circle cx="110" cy="110" r="102" stroke="currentColor" stroke-width="1" stroke-dasharray="44 18 14 22" opacity="0.24"/>
          <circle cx="110" cy="110" r="90" stroke="currentColor" stroke-width="1" stroke-dasharray="62 28" opacity="0.18"/>
        </svg>
        <div class="pj-loading-emblem-medallion">
          <img src="/assets/favicon-512.png" alt="Pustaka Jaringan" class="pj-loading-emblem-img">
        </div>
      </div>

      <h3 class="pj-loading-title" id="pj-loading-title">${en ? 'Processing...' : 'Sedang Memproses...'}</h3>
      <p class="pj-loading-desc" id="pj-loading-desc">${en ? 'Syncing data & files with Pustaka Jaringan server...' : 'Menyinkronkan data & berkas dengan server Pustaka Jaringan...'}</p>

      <div class="pj-loading-progress-head" id="pj-loading-progress-head">${en ? 'Connecting...' : 'Menghubungi server...'}</div>
      <div class="pj-loading-bar-wrap">
        <div class="pj-loading-bar-fill is-indeterminate" id="pj-loading-bar"></div>
      </div>

      <div class="pj-loading-steps" id="pj-loading-steps"></div>

      <div class="pj-loading-note-box" id="pj-loading-note-box">
        <div class="pj-loading-note-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 5a2 2 0 0 1 2-2h6a3 3 0 0 1 3 3v14a2 2 0 0 0-2-2H4a2 2 0 0 1-2-2V5z"/>
            <path d="M22 5a2 2 0 0 0-2-2h-6a3 3 0 0 0-3 3v14a2 2 0 0 1 2-2h7a2 2 0 0 0 2-2V5z"/>
          </svg>
        </div>
        <div class="pj-loading-note-text" id="pj-loading-note-text">
          <strong>${en ? 'COLLECTIVE NOTE:' : 'CATATAN KOLEKTIF:'}</strong>
          ${en
            ? 'Processing large files (PDF/images) or network sync may take a little longer. Please do not close or reload this page...'
            : 'Pemrosesan berkas besar (PDF/gambar) atau koneksi jaringan membutuhkan waktu sedikit lebih lama. Harap jangan tutup atau muat ulang halaman ini...'}
        </div>
      </div>

      <div class="pj-loading-footer">✦ ${en ? 'From the streets for public knowledge' : 'Dari jalanan untuk pengetahuan publik'} ✦</div>
    </div>
  `;
  document.body.appendChild(backdrop);
  loadingEls = {
    backdrop,
    card: backdrop.querySelector('.pj-loading-card'),
    emblem: backdrop.querySelector('.pj-loading-emblem-medallion'),
    orbit: backdrop.querySelector('.pj-loading-orbit'),
    title: backdrop.querySelector('#pj-loading-title'),
    desc: backdrop.querySelector('#pj-loading-desc'),
    progressHead: backdrop.querySelector('#pj-loading-progress-head'),
    bar: backdrop.querySelector('#pj-loading-bar'),
    stepsRow: backdrop.querySelector('#pj-loading-steps'),
    noteBox: backdrop.querySelector('#pj-loading-note-box'),
  };
  return loadingEls;
}

function startLoadingMotion(els) {
  if (loadingGsapCtx) {
    try { loadingGsapCtx.revert(); } catch {}
    loadingGsapCtx = null;
  }
  if (!window.gsap || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  loadingGsapCtx = window.gsap.context(() => {
    window.gsap.fromTo(
      els.card,
      { opacity: 0, y: 12, scale: 0.97 },
      { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power2.out' }
    );
    if (els.emblem) {
      window.gsap.to(els.emblem, {
        y: -4,
        rotation: 1.4,
        duration: 2.2,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }
    if (els.orbit) {
      window.gsap.to(els.orbit, {
        rotation: 360,
        duration: 28,
        repeat: -1,
        ease: 'none',
      });
    }
  }, els.backdrop);
}

function showGlobalLoading({ title, desc, pct = null, status = '', steps = null } = {}) {
  if (typeof document === 'undefined' || !document.body) return () => {};
  const en = isEnLang();
  const els = ensureLoadingModal();
  activeLoadingCount += 1;
  const wasHidden = els.backdrop.classList.contains('hidden');

  els.title.textContent = title || (en ? 'Processing...' : 'Sedang Memproses...');
  els.desc.textContent =
    desc || (en ? 'Syncing data & files with Pustaka Jaringan server...' : 'Menyinkronkan data & berkas dengan server Pustaka Jaringan...');

  if (typeof pct === 'number' && !Number.isNaN(pct)) {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    els.bar.classList.remove('is-indeterminate');
    els.bar.style.width = `${safePct}%`;
    els.progressHead.textContent = status ? `${safePct}% • ${status}` : `${safePct}%`;
  } else {
    els.bar.classList.add('is-indeterminate');
    els.progressHead.textContent = status || (en ? 'Syncing with server...' : 'Menghubungi server...');
  }

  renderLoadingSteps(steps);

  if (wasHidden) {
    els.backdrop.classList.remove('hidden');
    startLoadingMotion(els);
  }

  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    activeLoadingCount = Math.max(0, activeLoadingCount - 1);
    if (activeLoadingCount === 0 && loadingEls) {
      clearTimeout(slowHintTimer);
      if (loadingGsapCtx) {
        try { loadingGsapCtx.revert(); } catch {}
        loadingGsapCtx = null;
      }
      loadingEls.backdrop.classList.add('hidden');
    }
  };
}

function updateGlobalLoading({ title, desc, pct, status, steps } = {}) {
  if (!loadingEls || loadingEls.backdrop.classList.contains('hidden')) return;
  if (title !== undefined) loadingEls.title.textContent = title;
  if (desc !== undefined) loadingEls.desc.textContent = desc;
  if (typeof pct === 'number' && !Number.isNaN(pct)) {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    loadingEls.bar.classList.remove('is-indeterminate');
    loadingEls.bar.style.width = `${safePct}%`;
    loadingEls.progressHead.textContent = status ? `${safePct}% • ${status}` : `${safePct}%`;
  } else if (pct === null) {
    loadingEls.bar.classList.add('is-indeterminate');
    if (status !== undefined) loadingEls.progressHead.textContent = status;
  } else if (status !== undefined) {
    loadingEls.progressHead.textContent = status;
  }
  if (steps !== undefined) {
    renderLoadingSteps(steps);
  }
}

if (typeof window !== 'undefined') {
  window.pjLoading = { show: showGlobalLoading, update: updateGlobalLoading };
}

// =========================================================================
// Reusable Editorial Zine Error Alert Component (ZineErrorAlert)
// =========================================================================
function escErrorText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function splitErrorMessage(rawMessage, en) {
  const raw = String(rawMessage || '').trim();
  if (!raw) {
    return {
      title: en ? 'Unable to reach the server' : 'Gagal terhubung ke server',
      desc: en ? 'Please try again or check your internet connection.' : 'Silakan coba lagi atau periksa jaringan Anda.',
    };
  }
  const idx = raw.indexOf('. ');
  if (idx > 8 && idx < 90) {
    return {
      title: raw.slice(0, idx).trim(),
      desc: raw.slice(idx + 2).trim(),
    };
  }
  return {
    title: raw,
    desc: en ? 'Please try again or check your internet connection.' : 'Silakan coba lagi atau periksa jaringan Anda.',
  };
}

export function mountZineErrorAlert(targetEl, options = {}) {
  if (!targetEl) return null;
  const en = isEnLang();
  const {
    error = null,
    title = '',
    desc = '',
    badge = '',
    compact = false,
    dismissible = true,
    onRetry = null,
    wrapContainer = false,
  } = options;

  const parsed = splitErrorMessage(error?.message || error || title, en);
  const finalTitle = title || parsed.title;
  const finalDesc = desc || parsed.desc;
  const isConn =
    error?.isNetworkError ||
    /timeout|koneksi|jaringan|server|fetch|network/i.test(finalTitle);
  const badgeLabel =
    badge ||
    (isConn
      ? en
        ? 'PUSTAKA JARINGAN • CONNECTION ISSUE'
        : 'PUSTAKA JARINGAN • GANGGUAN KONEKSI'
      : en
      ? 'PUSTAKA JARINGAN • NOTICE'
      : 'PUSTAKA JARINGAN • PERHATIAN');

  const cardHtml = `
    <div class="pj-zine-error ${compact ? 'is-compact' : ''}" role="alert" aria-live="assertive">
      ${
        dismissible
          ? `<button type="button" class="pj-zine-error-close" aria-label="${en ? 'Close notice' : 'Tutup peringatan'}">×</button>`
          : ''
      }
      <div class="pj-zine-error-inner">
        <div class="pj-zine-error-emblem" aria-hidden="true">
          <img src="/assets/favicon-512.png" alt="" loading="lazy">
        </div>
        <div class="pj-zine-error-body">
          <span class="pj-zine-error-badge">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            <span>${escErrorText(badgeLabel)}</span>
          </span>
          <h3 class="pj-zine-error-title">${escErrorText(finalTitle)}</h3>
          ${finalDesc ? `<p class="pj-zine-error-desc">${escErrorText(finalDesc)}</p>` : ''}
        </div>
        ${
          typeof onRetry === 'function'
            ? `<div class="pj-zine-error-actions">
                <button type="button" class="pj-zine-retry-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
                  <span>${en ? 'TRY AGAIN' : 'COBA LAGI'}</span>
                </button>
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  targetEl.innerHTML = wrapContainer
    ? `<div class="container" style="padding-top:32px;padding-bottom:32px;">${cardHtml}</div>`
    : cardHtml;

  const alertCard = targetEl.querySelector('.pj-zine-error');
  if (!alertCard) return null;

  let gsapCtx = null;
  if (window.gsap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    gsapCtx = window.gsap.context(() => {
      window.gsap.fromTo(
        alertCard,
        { opacity: 0, y: -8 },
        { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    }, alertCard);
  }

  const cleanup = () => {
    if (gsapCtx) {
      try { gsapCtx.revert(); } catch {}
      gsapCtx = null;
    }
  };

  alertCard.querySelector('.pj-zine-error-close')?.addEventListener('click', () => {
    cleanup();
    alertCard.remove();
  });

  const retryBtn = alertCard.querySelector('.pj-zine-retry-btn');
  if (retryBtn && typeof onRetry === 'function') {
    retryBtn.addEventListener('click', async () => {
      if (window.gsap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        window.gsap.fromTo(retryBtn, { scale: 0.96 }, { scale: 1, duration: 0.16, ease: 'power2.out' });
      }
      retryBtn.disabled = true;
      cleanup();
      await onRetry();
    });
  }

  return alertCard;
}

if (typeof window !== 'undefined') {
  window.pjErrorAlert = { mount: mountZineErrorAlert };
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
    const en = isEnLang();
    const closeLoading = showGlobalLoading({
      title: en ? 'Processing...' : 'Sedang Memproses...',
      desc: en
        ? 'Syncing data & files with Pustaka Jaringan server...'
        : 'Menyinkronkan data & berkas dengan server Pustaka Jaringan...',
      pct: 2,
      status: en ? 'Uploading & Processing...' : 'Mengunggah & Memproses...',
      steps: [
        { label: en ? 'Reading file' : 'Membaca berkas', state: 'done' },
        { label: en ? 'Preparing upload' : 'Menyiapkan berkas', state: 'done' },
        { label: en ? 'Sending to server...' : 'Mengirim ke server...', state: 'active' },
      ],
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
          status: en
            ? `Uploading (${loadedMb} / ${totalMb} MB)...`
            : `Mengunggah (${loadedMb} / ${totalMb} MB)...`,
        });
        if (rawPct >= 100) {
          updateGlobalLoading({
            title: en ? 'Processing on Server...' : 'Memproses di Server...',
            desc: en
              ? 'Files received. Validating & saving to archive...'
              : 'Berkas terkirim. Server sedang memvalidasi & menyimpan ke arsip...',
            pct: 98,
            status: en ? 'Saving to archive...' : 'Menyimpan ke arsip...',
            steps: [
              { label: en ? 'Reading file' : 'Membaca berkas', state: 'done' },
              { label: en ? 'Sent to server' : 'Terkirim ke server', state: 'done' },
              { label: en ? 'Saving archive...' : 'Menyimpan arsip...', state: 'active' },
            ],
          });
        }
      }
    };

    xhr.upload.onload = () => {
      updateGlobalLoading({
        title: en ? 'Processing on Server...' : 'Memproses di Server...',
        desc: en
          ? 'Files received. Validating & saving to archive...'
          : 'Berkas terkirim. Server sedang memvalidasi & menyimpan ke arsip...',
        pct: 98,
        status: en ? 'Saving to archive...' : 'Menyimpan ke arsip...',
        steps: [
          { label: en ? 'Reading file' : 'Membaca berkas', state: 'done' },
          { label: en ? 'Sent to server' : 'Terkirim ke server', state: 'done' },
          { label: en ? 'Saving archive...' : 'Menyimpan arsip...', state: 'active' },
        ],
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
  pustakawanChat: (payload) =>
    request('/api/pustakawan/chat', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 15000 }),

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
  adminReorderMusic: (ids) =>
    request('/api/admin/music/reorder', { method: 'PUT', body: JSON.stringify({ ids }) }),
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
