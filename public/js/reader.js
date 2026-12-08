import { api } from './api.js';
import { cleanupFlipbook, mountFlipbook } from './flipbook.js';

export function cleanupReader() {
  cleanupFlipbook();
  document.body.classList.remove('reader-active');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function mountReader(container, slug, { navigate, openShareModal, showToast }) {
  cleanupReader();
  document.body.classList.add('reader-active');

  container.innerHTML = `
    <div class="fb-shell fb-fullpage">
      <div class="fb-stage">
        <div class="fb-loading-overlay">
          <div class="fb-spinner"></div>
          <p>Memuat dokumen arsip...</p>
        </div>
      </div>
    </div>
  `;

  let book;
  try {
    const res = await api.getBook(slug, true);
    book = res.book;
  } catch (err) {
    document.body.classList.remove('reader-active');
    container.innerHTML = `
      <div class="container" style="padding-top:40px;">
        <div class="empty-state">
          <h3>Dokumen tidak ditemukan</h3>
          <p>${escapeHtml(err.message)}</p>
          <a href="/" data-link class="btn btn-primary" style="margin-top:12px;">Kembali ke Beranda</a>
        </div>
      </div>
    `;
    return;
  }

  await mountFlipbook(container, book, {
    mode: 'fullpage',
    navigate,
    openShareModal,
    showToast,
  });
}
