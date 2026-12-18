import { api, mountZineErrorAlert } from './api.js';
import { getLang } from './i18n.js';
import { applySiteBranding } from './app.js';
import { attachImageEditors } from './imageEditor.js';
import { animateLoginPortal } from './motion.js';
import { compressPdfIfNeeded, formatMb } from './pdfCompress.js';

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

/**
 * Compress a JPG coloring sketch on HTML5 Canvas without cropping or changing aspect ratio,
 * keeping print-grade resolution (up to 2480px) and guaranteed <= 5 MB.
 */
async function compressSketchJpg(file, maxBytes = 5 * 1024 * 1024) {
  const isPng = file?.type === 'image/png' || /\.png$/i.test(file?.name || '');
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca berkas gambar JPG/PNG.'));
      el.src = srcUrl;
    });

    const maxDim = 2480;
    let w = img.naturalWidth || img.width || 1200;
    let h = img.naturalHeight || img.height || 900;
    const origW = w;
    const origH = h;
    if (Math.max(w, h) > maxDim) {
      const ratio = maxDim / Math.max(w, h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }

    // Keep sharp original PNG if already within dimension and size limits
    if (isPng && file.size <= maxBytes && origW === w && origH === h) {
      return {
        file,
        originalSize: file.size,
        finalSize: file.size,
        compressed: false,
        width: origW,
        height: origH,
        origWidth: origW,
        origHeight: origH,
      };
    }

    const encodeAt = (width, height, quality, mime = 'image/jpeg') =>
      new Promise((resolve) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (mime === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => resolve(blob), mime, quality);
      });

    let bestBlob = null;
    let bestW = w;
    let bestH = h;
    let outExt = isPng ? '.png' : '.jpg';
    let outMime = isPng ? 'image/png' : 'image/jpeg';

    if (isPng) {
      const pngBlob = await encodeAt(w, h, undefined, 'image/png');
      if (pngBlob && pngBlob.size <= maxBytes) {
        bestBlob = pngBlob;
      } else {
        outExt = '.jpg';
        outMime = 'image/jpeg';
      }
    }

    if (!bestBlob) {
      for (let pass = 0; pass < 4; pass++) {
        for (const q of [0.86, 0.80, 0.74, 0.66, 0.58, 0.50]) {
          const blob = await encodeAt(bestW, bestH, q, 'image/jpeg');
          if (!blob) continue;
          bestBlob = blob;
          if (blob.size <= maxBytes) break;
        }
        if (bestBlob && bestBlob.size <= maxBytes) break;
        bestW = Math.max(400, Math.round(bestW * 0.85));
        bestH = Math.max(400, Math.round(bestH * 0.85));
      }
    }

    const baseName = String(file.name || 'sketsa.jpg').replace(/\.[^.]+$/, '') + outExt;
    const resized = origW !== bestW || origH !== bestH;
    const shouldKeepOriginal =
      file.size <= maxBytes && !resized && bestBlob && bestBlob.size >= file.size;

    const finalFile = shouldKeepOriginal
      ? file
      : new File([bestBlob || file], baseName, { type: outMime, lastModified: Date.now() });

    return {
      file: finalFile,
      width: shouldKeepOriginal ? origW : bestW,
      height: shouldKeepOriginal ? origH : bestH,
      originalSize: file.size,
      compressedSize: finalFile.size,
      wasCompressed: finalFile !== file,
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
}

/**
 * Client-side auto-compress for Collective Activity Gallery photos (Canvas -> WebP with JPEG fallback).
 */
async function compressGalleryPhoto(file, maxEdge = 1600, maxBytes = 1.2 * 1024 * 1024) {
  const srcUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar foto kegiatan.'));
      el.src = srcUrl;
    });

    let w = img.naturalWidth || img.width || 1200;
    let h = img.naturalHeight || img.height || 900;
    if (Math.max(w, h) > maxEdge) {
      const ratio = maxEdge / Math.max(w, h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }

    const encode = (width, height, mime, quality) =>
      new Promise((resolve) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FAF7F2';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => resolve(blob), mime, quality);
      });

    let chosenMime = 'image/webp';
    const probe = await encode(Math.min(w, 64), Math.min(h, 64), 'image/webp', 0.8);
    if (!probe || probe.type !== 'image/webp') {
      chosenMime = 'image/jpeg';
    }

    let bestBlob = null;
    let bestW = w;
    let bestH = h;
    for (let pass = 0; pass < 3; pass++) {
      for (const q of [0.84, 0.76, 0.68, 0.58]) {
        const blob = await encode(bestW, bestH, chosenMime, q);
        if (!blob) continue;
        bestBlob = blob;
        if (blob.size <= maxBytes) break;
      }
      if (bestBlob && bestBlob.size <= maxBytes) break;
      bestW = Math.max(600, Math.round(bestW * 0.82));
      bestH = Math.max(600, Math.round(bestH * 0.82));
    }

    const ext = chosenMime === 'image/webp' ? '.webp' : '.jpg';
    const baseName = String(file.name || 'kegiatan').replace(/\.[^.]+$/, '') + ext;
    const outFile = new File([bestBlob || file], baseName, {
      type: bestBlob?.type || chosenMime,
      lastModified: Date.now(),
    });
    const savedPct =
      file.size > 0 ? Math.max(0, Math.round(((file.size - outFile.size) / file.size) * 100)) : 0;

    return {
      file: outFile,
      width: bestW,
      height: bestH,
      originalSize: file.size,
      compressedSize: outFile.size,
      format: chosenMime === 'image/webp' ? 'WebP' : 'JPEG',
      savedPct,
    };
  } finally {
    URL.revokeObjectURL(srcUrl);
  }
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

let cachedPdfjsLib = null;

async function renderPdfFirstPageFromSource(sourceOpts) {
  if (!cachedPdfjsLib) {
    const mod = await import('/vendor/pdfjs/pdf.min.mjs');
    mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    cachedPdfjsLib = mod;
  }

  const loadingTask = cachedPdfjsLib.getDocument({
    ...sourceOpts,
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
  });

  let pdf = null;
  try {
    pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const targetWidth = 720;
    let scale = baseVp.width > 0 ? targetWidth / baseVp.width : 1.5;
    if (baseVp.height * scale > 1100) {
      scale = 1100 / baseVp.height;
    }
    scale = Math.max(0.5, Math.min(scale, 3));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Gagal membuat gambar sampul dari Halaman 1 PDF.'))),
        'image/jpeg',
        0.88
      );
    });

    const file = new File([blob], 'auto-cover-page1.jpg', { type: 'image/jpeg' });
    const previewUrl = URL.createObjectURL(blob);
    return { file, previewUrl, pageCount: pdf.numPages || 1 };
  } finally {
    if (pdf) {
      try {
        await pdf.destroy();
      } catch {}
    }
  }
}

async function extractPdfFirstPageCover(pdfFile) {
  if (!pdfFile) return null;
  const isPdf = pdfFile.type === 'application/pdf' || /\.pdf$/i.test(pdfFile.name || '');
  if (!isPdf) return null;
  const data = new Uint8Array(await pdfFile.arrayBuffer());
  return renderPdfFirstPageFromSource({ data });
}

async function extractPdfFirstPageCoverFromUrl(pdfUrl) {
  if (!pdfUrl) return null;
  return renderPdfFirstPageFromSource({ url: pdfUrl });
}

/**
 * Buffers a File selected via <input type="file"> (especially from Android Google Drive
 * / cloud content:// URIs) into a stable in-memory File copy so repeated reads
 * (PDF.js cover preview, compression, FormData fetch upload) never fail with
 * "Failed to fetch" due to stale/revoked stream handles.
 */
async function materializeFileForUpload(file) {
  if (!file) return null;
  const buf = await file.arrayBuffer();
  const header = new Uint8Array(buf.slice(0, 8));
  const isPdfMagic =
    header.length >= 5 &&
    header[0] === 0x25 && // %
    header[1] === 0x50 && // P
    header[2] === 0x44 && // D
    header[3] === 0x46 && // F
    header[4] === 0x2d;   // -
  const isZipMagic =
    header.length >= 4 &&
    header[0] === 0x50 && // P
    header[1] === 0x4b && // K
    header[2] === 0x03 &&
    header[3] === 0x04;

  let safeName = file.name || 'upload.bin';
  let safeType = file.type || '';

  if (isPdfMagic) {
    safeType = 'application/pdf';
    if (!/\.pdf$/i.test(safeName)) {
      safeName = `${safeName.replace(/\.+$/, '')}.pdf`;
    }
  } else if (isZipMagic && (/\.epub$/i.test(safeName) || /epub/i.test(safeType))) {
    safeType = 'application/epub+zip';
    if (!/\.epub$/i.test(safeName)) {
      safeName = `${safeName.replace(/\.+$/, '')}.epub`;
    }
  } else if (!safeType) {
    safeType = /\.pdf$/i.test(safeName)
      ? 'application/pdf'
      : /\.epub$/i.test(safeName)
      ? 'application/epub+zip'
      : 'application/octet-stream';
  }

  return new File([buf], safeName, {
    type: safeType,
    lastModified: file.lastModified || Date.now(),
  });
}

/**
 * Enhances <select name="category_id"> dropdowns into searchable, alphabetically
 * sorted (A-Z) comboboxes while preserving the hidden native <select> as the
 * single source of truth for FormData & form.reset().
 */
function attachSearchableCategorySelects(container) {
  if (!container) return;
  const selects = container.querySelectorAll('select[name="category_id"]');
  selects.forEach((select) => {
    if (select.dataset.catComboReady === '1') return;
    select.dataset.catComboReady = '1';

    // Sort non-empty options alphabetically (A-Z) while keeping placeholder first
    const allOpts = Array.from(select.options);
    const placeholderOpt = allOpts.find((o) => o.value === '') || null;
    const itemOpts = allOpts
      .filter((o) => o.value !== '')
      .sort((a, b) => a.textContent.trim().localeCompare(b.textContent.trim(), 'id', { sensitivity: 'base' }));

    const currentVal = select.value;
    select.innerHTML = '';
    if (placeholderOpt) select.appendChild(placeholderOpt);
    itemOpts.forEach((opt) => select.appendChild(opt));
    select.value = currentVal;

    const placeholderText = placeholderOpt ? placeholderOpt.textContent.trim() : '-- Pilih Kategori --';

    // Wrap select cleanly
    const wrap = document.createElement('div');
    wrap.className = 'cat-combo';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('cat-combo-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'cat-combo-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const triggerText = document.createElement('span');
    triggerText.className = 'cat-combo-label';
    const triggerCaret = document.createElement('span');
    triggerCaret.className = 'cat-combo-caret';
    triggerCaret.setAttribute('aria-hidden', 'true');
    triggerCaret.textContent = '▾';
    trigger.append(triggerText, triggerCaret);

    const panel = document.createElement('div');
    panel.className = 'cat-combo-panel hidden';

    const searchRow = document.createElement('div');
    searchRow.className = 'cat-combo-search-wrap';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'cat-combo-search';
    searchInput.placeholder = L('Cari kategori / genre (A–Z)...', 'Search category / genre (A–Z)...');
    searchInput.setAttribute('autocomplete', 'off');
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'cat-combo-clear hidden';
    clearBtn.setAttribute('aria-label', L('Hapus pencarian', 'Clear search'));
    clearBtn.textContent = '×';
    searchRow.append(searchInput, clearBtn);

    const listEl = document.createElement('div');
    listEl.className = 'cat-combo-list';
    listEl.setAttribute('role', 'listbox');

    panel.append(searchRow, listEl);
    wrap.append(trigger, panel);

    let activeIndex = -1;
    let isOpen = false;

    const syncLabel = () => {
      const selected = select.options[select.selectedIndex];
      const text = selected && selected.value !== '' ? selected.textContent.trim() : placeholderText;
      triggerText.textContent = text;
      trigger.classList.toggle('is-placeholder', !selected || selected.value === '');
    };

    const getFilteredItems = () => {
      const q = searchInput.value.trim().toLowerCase();
      const items = [];
      if (!q && placeholderOpt) {
        items.push({ value: '', label: placeholderText, isPlaceholder: true });
      }
      itemOpts.forEach((opt) => {
        const label = opt.textContent.trim();
        if (!q || label.toLowerCase().includes(q)) {
          items.push({ value: opt.value, label, isPlaceholder: false });
        }
      });
      return items;
    };

    const renderList = () => {
      const items = getFilteredItems();
      listEl.innerHTML = '';
      clearBtn.classList.toggle('hidden', searchInput.value.length === 0);

      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cat-combo-empty';
        empty.textContent = L('Kategori tidak ditemukan.', 'No matching category found.');
        listEl.appendChild(empty);
        activeIndex = -1;
        return;
      }

      items.forEach((item, idx) => {
        const optBtn = document.createElement('button');
        optBtn.type = 'button';
        optBtn.className = 'cat-combo-option';
        optBtn.setAttribute('role', 'option');
        const isSelected = String(select.value) === String(item.value);
        if (isSelected) optBtn.classList.add('is-selected');
        if (item.isPlaceholder) optBtn.classList.add('is-placeholder');
        if (idx === activeIndex) optBtn.classList.add('is-active');
        optBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        optBtn.textContent = item.label;
        optBtn.addEventListener('click', () => {
          select.value = item.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          syncLabel();
          closePanel();
        });
        listEl.appendChild(optBtn);
      });
    };

    const openPanel = () => {
      if (isOpen) return;
      isOpen = true;
      wrap.classList.add('is-open');
      panel.classList.remove('hidden');
      trigger.setAttribute('aria-expanded', 'true');
      activeIndex = -1;
      renderList();
      if (window.innerWidth > 768) {
        setTimeout(() => searchInput.focus(), 10);
      }
    };

    const closePanel = () => {
      if (!isOpen) return;
      isOpen = false;
      wrap.classList.remove('is-open');
      panel.classList.add('hidden');
      trigger.setAttribute('aria-expanded', 'false');
      searchInput.value = '';
      clearBtn.classList.add('hidden');
      activeIndex = -1;
    };

    trigger.addEventListener('click', () => {
      if (isOpen) closePanel();
      else openPanel();
    });

    searchInput.addEventListener('input', () => {
      activeIndex = 0;
      renderList();
    });

    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      activeIndex = -1;
      renderList();
      searchInput.focus();
    });

    searchInput.addEventListener('keydown', (e) => {
      const items = listEl.querySelectorAll('.cat-combo-option');
      if (e.key === 'Escape') {
        e.preventDefault();
        closePanel();
        trigger.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length === 0) return;
        activeIndex = (activeIndex + 1) % items.length;
        renderList();
        listEl.querySelectorAll('.cat-combo-option')[activeIndex]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length === 0) return;
        activeIndex = (activeIndex - 1 + items.length) % items.length;
        renderList();
        listEl.querySelectorAll('.cat-combo-option')[activeIndex]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (items.length === 0) return;
        const targetIdx = activeIndex >= 0 ? activeIndex : 0;
        items[targetIdx]?.click();
        trigger.focus();
      }
    });

    document.addEventListener('click', (e) => {
      if (isOpen && !wrap.contains(e.target)) {
        closePanel();
      }
    });

    const parentForm = select.closest('form');
    if (parentForm) {
      parentForm.addEventListener('reset', () => {
        setTimeout(() => syncLabel(), 0);
      });
    }

    syncLabel();
  });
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
    tab: 'overview', // overview | books | films | sketches | add | categories | collective | accounts | appearance | home | about | donate | music | audit | security
    addType: '', // '' (chooser) | 'book' | 'film' | 'sketch'
    dashboard: null,
    branding: { site_name: 'Arsip Bawah Tanah', site_tagline: 'Pustaka Digital Terbuka', site_logo: '' },
    books: [],
    films: [],
    sketches: [],
    categories: [],
    accounts: [],
    auditLogs: [],
    statusFilter: '',
    searchQuery: '',
    authMode: 'login', // login | 2fa | forgot | reset
    devResetToken: '',
    galleryAdminId: '',
  };

  function isMaster() {
    return state.auth?.admin?.role === 'master';
  }

  async function refreshAuth() {
    state.auth = await api.adminMe();
    if (state.auth.pending2fa) state.authMode = '2fa';
  }

  let activeCmsLoadPromise = null;

  async function loadCmsData() {
    if (activeCmsLoadPromise) return activeCmsLoadPromise;
    activeCmsLoadPromise = (async () => {
      const baseCalls = [
        api.adminDashboard(),
        api.adminBooks({ status: state.statusFilter, q: state.searchQuery }),
        api.adminFilms({ status: state.statusFilter, q: state.searchQuery }),
        api.adminSketches({ status: state.statusFilter, q: state.searchQuery }),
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
      state.sketches = results[3].sketches || [];
      state.categories = results[4].categories;
      state.branding = results[5];
      if (isMaster()) {
        state.accounts = results[6].accounts;
        state.auditLogs = results[7].logs;
      } else {
        state.accounts = [];
        state.auditLogs = [];
      }
    })();

    try {
      return await activeCmsLoadPromise;
    } finally {
      activeCmsLoadPromise = null;
    }
  }

  function renderAuthScreen() {
    const renderSplitShell = (caption, formHtml) => `
      <section class="auth-login-stage">
        <svg class="auth-stage-wm auth-stage-wm-tr" viewBox="0 0 320 260" fill="none" aria-hidden="true">
          <g stroke="currentColor" stroke-width="1.4">
            <path d="M35 45 L125 28 L195 92 L285 40"/>
            <path d="M125 28 L160 155 L260 190 L195 92"/>
            <path d="M160 155 L65 188 L35 45"/>
            <path d="M260 190 L300 128 L285 40"/>
          </g>
          <g fill="currentColor">
            <circle cx="35" cy="45" r="5"/><circle cx="125" cy="28" r="6"/><circle cx="195" cy="92" r="7"/>
            <circle cx="285" cy="40" r="5"/><circle cx="160" cy="155" r="6"/><circle cx="260" cy="190" r="5"/>
            <circle cx="65" cy="188" r="4"/><circle cx="300" cy="128" r="4"/>
          </g>
        </svg>
        <svg class="auth-stage-wm auth-stage-wm-bl" viewBox="0 0 300 240" fill="none" aria-hidden="true">
          <g stroke="currentColor" stroke-width="1.4">
            <path d="M20 195 L98 135 L182 178 L268 118"/>
            <path d="M98 135 L68 50 L170 68 L182 178"/>
            <path d="M20 195 L130 222 L182 178"/>
          </g>
          <g fill="currentColor">
            <circle cx="20" cy="195" r="5"/><circle cx="98" cy="135" r="6"/><circle cx="182" cy="178" r="6"/>
            <circle cx="268" cy="118" r="4"/><circle cx="68" cy="50" r="5"/><circle cx="170" cy="68" r="5"/>
            <circle cx="130" cy="222" r="4"/>
          </g>
        </svg>

        <div class="container auth-split-wrap">
          <div class="auth-split-card">
            <div class="auth-split-visual">
              <figure class="auth-split-art">
                <img class="auth-art-light" src="/images/login-illustration.png" alt="Ilustrasi Portal Kurator Pustaka Jaringan">
                <img class="auth-art-dark" src="/images/login-illustration-dark.jpg" alt="Ilustrasi Portal Kurator Pustaka Jaringan">
                <figcaption class="auth-plate-caption">${esc(caption)}</figcaption>
              </figure>
            </div>
            <div class="auth-split-form">
              ${formHtml}
            </div>
          </div>
        </div>
      </section>
    `;

    if (state.authMode === '2fa') {
      container.innerHTML = renderSplitShell(
        'AUTENTIKASI 2FA // PORTAL KURATOR',
        `
          <span class="auth-eyebrow auth-stagger">${L('AUTENTIKASI DUA FAKTOR (2FA)', 'TWO-FACTOR AUTHENTICATION (2FA)')}</span>
          <h1 class="auth-split-title auth-stagger">${L('Verifikasi Kode TOTP', 'Verify TOTP Code')}</h1>
          <p class="auth-split-desc auth-stagger">
            ${L('Masukkan 6 digit kode dari aplikasi autentikator Anda untuk akun', 'Enter the 6-digit code from your authenticator app for')} <strong>${esc(state.auth?.email || '')}</strong>.
          </p>
          <div id="auth-msg"></div>
          <form id="verify-2fa-form" autocomplete="off">
            <div class="form-group auth-stagger">
              <label for="totp-code">${L('Kode 6 Digit', '6-Digit Code')}</label>
              <input id="totp-code" class="text-input auth-login-input" type="text" inputmode="numeric" maxlength="6" placeholder="123456" required autocomplete="one-time-code">
            </div>
            <button type="submit" class="btn auth-submit-btn auth-stagger">${L('VERIFIKASI & MASUK', 'VERIFY & SIGN IN')}</button>
            <button type="button" id="back-to-login" class="btn auth-secondary-btn auth-stagger">${L('KEMBALI KE LOGIN', 'BACK TO LOGIN')}</button>
          </form>
        `
      );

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
      animateLoginPortal(container);
      return;
    }

    if (state.authMode === 'forgot') {
      container.innerHTML = renderSplitShell(
        'PEMULIHAN AKSES // PORTAL KURATOR',
        `
          <span class="auth-eyebrow auth-stagger">${L('PEMULIHAN PASSWORD', 'PASSWORD RECOVERY')}</span>
          <h1 class="auth-split-title auth-stagger">${L('Lupa Password Pengelola', 'Forgot Curator Password')}</h1>
          <p class="auth-split-desc auth-stagger">
            ${L('Masukkan email admin terdaftar untuk membuat token pemulihan password.', 'Enter your registered admin email to generate a password recovery token.')}
          </p>
          <div id="auth-msg"></div>
          <form id="forgot-form" autocomplete="off">
            <div class="form-group auth-stagger">
              <label for="forgot-email">${L('Email Admin', 'Admin Email')}</label>
              <input id="forgot-email" class="text-input auth-login-input" type="email" maxlength="100" required placeholder="admin@pustakajaringan.id">
            </div>
            <button type="submit" class="btn auth-submit-btn auth-stagger">${L('BUAT TOKEN PEMULIHAN', 'GENERATE RECOVERY TOKEN')}</button>
            <button type="button" id="to-login-btn" class="btn auth-secondary-btn auth-stagger">${L('KEMBALI KE LOGIN', 'BACK TO LOGIN')}</button>
          </form>
        `
      );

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
      animateLoginPortal(container);
      return;
    }

    if (state.authMode === 'reset') {
      container.innerHTML = renderSplitShell(
        'PEMULIHAN AKSES // PORTAL KURATOR',
        `
          <span class="auth-eyebrow auth-stagger">${L('ATUR ULANG PASSWORD', 'RESET PASSWORD')}</span>
          <h1 class="auth-split-title auth-stagger">${L('Masukkan Password Baru', 'Set New Password')}</h1>
          <p class="auth-split-desc auth-stagger">
            ${L('Gunakan token pemulihan untuk menetapkan password baru (minimal 8 karakter).', 'Use your recovery token to set a new password (at least 8 characters).')}
          </p>
          ${
            state.devResetToken
              ? `<div class="alert-box alert-success">Token pemulihan lokal: <code>${esc(state.devResetToken)}</code></div>`
              : ''
          }
          <div id="auth-msg"></div>
          <form id="reset-form" autocomplete="off">
            <div class="form-group auth-stagger">
              <label for="reset-token">${L('Token Pemulihan', 'Recovery Token')}</label>
              <input id="reset-token" class="text-input auth-login-input" type="text" required value="${esc(state.devResetToken)}">
            </div>
            <div class="form-group auth-stagger">
              <label for="reset-pass">${L('Password Baru', 'New Password')}</label>
              <input id="reset-pass" class="text-input auth-login-input" type="password" minlength="8" maxlength="72" required placeholder="••••••••••••">
            </div>
            <button type="submit" class="btn auth-submit-btn auth-stagger">${L('SIMPAN PASSWORD BARU', 'SAVE NEW PASSWORD')}</button>
            <button type="button" id="to-login-btn" class="btn auth-secondary-btn auth-stagger">${L('KEMBALI KE LOGIN', 'BACK TO LOGIN')}</button>
          </form>
        `
      );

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
      animateLoginPortal(container);
      return;
    }

    // Default Login screen (/admin/login) — 2-Column Editorial Archival Portal
    container.innerHTML = renderSplitShell(
      'PORTAL KURATOR // AKSES KOLEKTIF',
      `
        <span class="auth-eyebrow auth-stagger">PORTAL PENGELOLA PUSTAKA JARINGAN</span>
        <h1 class="auth-split-title auth-stagger">${L('Login Pengelola', 'Curator Login')}</h1>
        <p class="auth-split-desc auth-stagger">
          ${L(
            'Halaman ini khusus pengelola komunitas. Pengunjung publik tetap dapat membaca buku & menonton film tanpa login.',
            'This portal is for collective curators only. Public visitors can freely read books and watch films without logging in.'
          )}
        </p>
        <div id="auth-msg"></div>
        <form id="login-form" autocomplete="off">
          <div class="form-group auth-stagger">
            <label for="admin-email">${L('Email / Username', 'Email / Username')}</label>
            <input id="admin-email" class="text-input auth-login-input" type="email" maxlength="100" required placeholder="nama@kolektif.org" autocomplete="username">
          </div>
          <div class="form-group auth-stagger">
            <label for="admin-password">${L('Password', 'Password')}</label>
            <input id="admin-password" class="text-input auth-login-input" type="password" maxlength="72" required placeholder="••••••••••••" autocomplete="current-password">
          </div>
          <button type="submit" class="btn auth-submit-btn auth-stagger">
            ${L('MASUK KE DASHBOARD', 'SIGN IN TO DASHBOARD')}
          </button>
        </form>
        <div class="auth-split-footer auth-stagger">
          <button type="button" id="forgot-link" class="auth-forgot-btn">${L('Lupa password?', 'Forgot password?')}</button>
          <a href="/" data-link class="auth-back-public">← ${L('Kembali ke Publik', 'Back to Public Archive')}</a>
        </div>
      `
    );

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
    animateLoginPortal(container);
  }

  let adminTabGsapCtx = null;

  function renderDashboard() {
    if (adminTabGsapCtx) {
      try { adminTabGsapCtx.revert(); } catch {}
      adminTabGsapCtx = null;
    }
    const s = state.dashboard.stats;
    const skStats = state.dashboard.sketchStats || { total_sketches: state.sketches.length, publik_sketches: 0 };
    const maxMb = state.dashboard.settings.max_upload_mb;
    const authEnabled = state.dashboard.settings.auth_enabled !== false;
    const admin = state.auth.admin;
    const master = isMaster();

    // Prevent child from landing on master-only tabs
    if (!master && ['categories', 'accounts', 'audit', 'appearance', 'about', 'home', 'donate', 'music'].includes(state.tab)) {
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

        ${
          !authEnabled && master
            ? `
          <div class="admin-auth-warning" role="alert">
            <div>
              <strong>⚠ ${L('VERIFIKASI 2FA (AUTHENTICATOR) SEDANG DINONAKTIFKAN SEMENTARA', 'GLOBAL 2FA VERIFICATION IS TEMPORARILY DISABLED')}</strong>
              <span>${L(
                'Login email & password tetap wajib, namun permintaan kode 6 digit Authenticator dilewati sementara agar akun Child/Master yang lupa 2FA tetap bisa login.',
                'Email & password login remains enforced, while 6-digit Authenticator codes are temporarily skipped so users locked out of 2FA can sign in.'
              )}</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" id="banner-reenable-auth-btn">${L('Aktifkan 2FA Kembali', 'Re-enable 2FA')}</button>
            </div>
          </div>
        `
            : ''
        }

        <div class="admin-tabs" role="tablist">
          <button type="button" class="pill ${state.tab === 'overview' ? 'active' : ''}" data-tab="overview">${L('Ringkasan', 'Overview')}</button>
          <button type="button" class="pill ${state.tab === 'add' ? 'active' : ''}" data-tab="add">${L('+ Tambah Koleksi', '+ Add Collection')}</button>
          <button type="button" class="pill ${state.tab === 'books' ? 'active' : ''}" data-tab="books">${L('Kelola Buku', 'Manage Books')} (${s.total_books})</button>
          <button type="button" class="pill ${state.tab === 'films' ? 'active' : ''}" data-tab="films">${L('Kelola Film', 'Manage Films')} (${s.total_films})</button>
          <button type="button" class="pill ${state.tab === 'sketches' ? 'active' : ''}" data-tab="sketches">${L('Kelola Sketsa', 'Coloring Sketches')} (${skStats.total_sketches})</button>
          ${master ? `<button type="button" class="pill ${state.tab === 'categories' ? 'active' : ''}" data-tab="categories">${L('Kelola Kategori', 'Categories')} (${s.total_categories})</button>` : ''}
          <button type="button" class="pill ${state.tab === 'collective' ? 'active' : ''}" data-tab="collective">${L('Tampilan Kolektif', 'Collective Display')}</button>
          <button type="button" class="pill ${state.tab === 'gallery' ? 'active' : ''}" data-tab="gallery">${L('Galeri Kegiatan', 'Activity Gallery')}</button>
          ${master ? `<button type="button" class="pill ${state.tab === 'accounts' ? 'active' : ''}" data-tab="accounts">${L('Kelola Admin', 'Manage Admins')} (${s.total_admins})</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'appearance' ? 'active' : ''}" data-tab="appearance">${L('Header & Footer', 'Header & Footer')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'home' ? 'active' : ''}" data-tab="home">${L('Kontrol Beranda', 'Home Control')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'about' ? 'active' : ''}" data-tab="about">${L('Halaman Tentang', 'About Page')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'donate' ? 'active' : ''}" data-tab="donate">${L('Donasi & QRIS', 'Donations & QRIS')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'music' ? 'active' : ''}" data-tab="music">${L('Musik Latar', 'Background Music')}</button>` : ''}
          ${master ? `<button type="button" class="pill ${state.tab === 'audit' ? 'active' : ''}" data-tab="audit">${L('Log Aktivitas', 'Activity Log')}</button>` : ''}
          <button type="button" class="pill ${state.tab === 'security' ? 'active' : ''}" data-tab="security">${L('Profil & Keamanan', 'Profile & Security')}</button>
        </div>

        <div id="admin-tab-content"></div>
      </div>
    `;

    const bannerReenableBtn = document.getElementById('banner-reenable-auth-btn');
    if (bannerReenableBtn) {
      bannerReenableBtn.addEventListener('click', async () => {
        try {
          await api.adminSetAuthEnabled(true);
          showToast(L('Verifikasi 2FA login berhasil diaktifkan kembali.', 'Global 2FA verification re-enabled.'));
          await init();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    document.getElementById('quick-add-btn').addEventListener('click', () => {
      state.tab = 'add';
      state.addType = '';
      renderDashboard();
    });

    document.getElementById('admin-logout-btn').addEventListener('click', async () => {
      await api.adminLogout();
      showToast('Anda telah keluar dari CMS.');
      state.auth = { authenticated: false, auth_enabled: authEnabled };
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
    else if (state.tab === 'sketches') renderSketchesTab(tabHost);
    else if (state.tab === 'categories' && master) renderCategoriesTab(tabHost);
    else if (state.tab === 'collective') renderCollectiveControlTab(tabHost);
    else if (state.tab === 'gallery') renderGalleryCmsTab(tabHost);
    else if (state.tab === 'accounts' && master) renderAccountsTab(tabHost, maxMb, admin);
    else if (state.tab === 'appearance' && master) renderAppearanceTab(tabHost);
    else if (state.tab === 'home' && master) renderHomeControlTab(tabHost);
    else if (state.tab === 'about' && master) renderAboutCmsTab(tabHost);
    else if (state.tab === 'donate' && master) renderDonateCmsTab(tabHost);
    else if (state.tab === 'music' && master) renderMusicCmsTab(tabHost);
    else if (state.tab === 'audit' && master) renderAuditTab(tabHost);
    else if (state.tab === 'security') renderSecurityTab(tabHost, admin);

    attachImageEditors(tabHost);
    attachSearchableCategorySelects(tabHost);
    attachPasswordToggles(tabHost);

    if (window.gsap && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      adminTabGsapCtx = window.gsap.context(() => {
        window.gsap.from('#admin-tab-content > .panel-card, #admin-tab-content > .admin-kpi-grid > .stat-tile, #admin-tab-content .admin-accounts-grid > .panel-card', {
          y: 12,
          opacity: 0,
          duration: 0.36,
          stagger: 0.04,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        });
      }, tabHost);
    }
  }

  // =========================================================================
  // TAB 1: OVERVIEW
  // =========================================================================
  function renderOverviewTab(host, s) {
    const skStats = state.dashboard?.sketchStats || { total_sketches: state.sketches.length, publik_sketches: 0 };
    host.innerHTML = `
      <div class="admin-kpi-grid">
        <div class="stat-tile"><span class="stat-val">${s.total_books}</span><span class="stat-label">${L(`Total Buku (${s.publik_books} publik)`, `Total Books (${s.publik_books} public)`)}</span></div>
        <div class="stat-tile"><span class="stat-val">${s.total_films}</span><span class="stat-label">${L(`Total Film (${s.publik_films} publik)`, `Total Films (${s.publik_films} public)`)}</span></div>
        <div class="stat-tile"><span class="stat-val">${skStats.total_sketches || 0}</span><span class="stat-label">${L(`Sketsa Mewarnai (${skStats.publik_sketches || 0} publik)`, `Coloring Sketches (${skStats.publik_sketches || 0} public)`)}</span></div>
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

      ${
        isMaster()
          ? `
        <div class="panel-card" style="margin-top:20px;">
          <h2 style="margin-bottom:6px;">${L('Kontrol & Reset Statistik (Khusus Master)', 'Statistics Reset Control (Master Only)')}</h2>
          <p style="color:var(--text-muted);margin:0 0 14px;font-size:0.86rem;">
            ${L(
              'Gunakan untuk mereset angka dilihat/pembaca/unduhan ke 0 sebelum rilis produksi. Untuk mengatur angka per buku atau film secara spesifik, klik tombol "Statistik" di tab Kelola Buku atau Kelola Film. Semua perubahan otomatis tercatat di Log Aktivitas.',
              'Reset views/readers/downloads to 0 before going live. To edit numbers for an individual book or film, click "Stats" inside Manage Books or Manage Films. Every action is recorded in Activity Log.'
            )}
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm bulk-reset-stats-btn" data-target="books">${L('Reset Statistik Semua Buku', 'Reset All Book Stats')}</button>
            <button type="button" class="btn btn-sm bulk-reset-stats-btn" data-target="films">${L('Reset Statistik Semua Film', 'Reset All Film Stats')}</button>
            <button type="button" class="btn btn-danger btn-sm bulk-reset-stats-btn" data-target="all">${L('Reset Semua Statistik (Buku & Film)', 'Reset All Stats (Books & Films)')}</button>
          </div>
        </div>
      `
          : ''
      }
    `;

    host.querySelectorAll('.bulk-reset-stats-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.getAttribute('data-target');
        const label =
          target === 'books'
            ? L('Semua Buku', 'All Books')
            : target === 'films'
            ? L('Semua Film', 'All Films')
            : L('Semua Buku & Film', 'All Books & Films');
        const ok = await showConfirmDialog({
          title: L(`Reset Statistik (${label})`, `Reset Statistics (${label})`),
          message: L(
            `Yakin ingin mereset angka dilihat, pembaca, unduhan, dan dibagikan untuk ${label} menjadi 0? Aksi ini akan tercatat di Log Aktivitas.`,
            `Reset views, readers, downloads, and shares for ${label} to 0? This action will be recorded in the Activity Log.`
          ),
          confirmText: L('Ya, Reset ke 0', 'Yes, Reset to 0'),
        });
        if (!ok) return;
        try {
          const res = await api.adminResetAllStats(target);
          showToast(res.message);
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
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

            <button type="button" class="type-choice-card" id="choose-sketch-btn">
              <div class="type-choice-icon">🎨</div>
              <h3>Sketsa Mewarnai (JPG)</h3>
              <p>Unggah lembar sketsa gambar berformat JPG sebagai media mewarnai anak-anak yang bisa dilihat, dicetak, dan diunduh bebas.</p>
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
      document.getElementById('choose-sketch-btn').addEventListener('click', () => {
        state.addType = 'sketch';
        renderDashboard();
      });
      return;
    }

    if (state.addType === 'book') {
      const bookCats = state.categories.filter((c) => c.type === 'book');
      host.innerHTML = `
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
            <h2 style="margin:0;min-width:0;flex:1 1 200px;">Tambah Buku (E-Book PDF / EPUB)</h2>
            <button type="button" class="btn btn-sm" id="back-type-btn">← Ganti Tipe Koleksi</button>
          </div>
          <div id="upload-feedback"></div>
          <form id="upload-book-form">
            <div class="form-grid-2">
              <div class="form-group">
                <label for="up-file">Berkas Buku (PDF / EPUB, maks. ${maxMb} MB${isMaster() ? ' — Admin Master boleh > 50 MB' : ` — PDF otomatis dikompres jika > ${Math.min(50, Number(maxMb) || 50)} MB`}) *</label>
                <input id="up-file" name="bookFile" type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" class="text-input" required>
                <div id="up-pdf-status" class="pdf-compress-status hidden"></div>
              </div>
              <div class="form-group">
                <label for="up-cover">Sampul Buku (Opsional — otomatis dari Halaman 1 PDF jika kosong)</label>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;min-width:0;max-width:100%;">
                  <input id="up-cover" name="cover" type="file" accept="image/*" class="text-input" style="flex:1 1 160px;min-width:0;max-width:100%;">
                  <button type="button" class="btn btn-sm hidden" id="up-cover-reset-btn">Hapus Sampul / Pakai Bawaan</button>
                </div>
                <div id="up-cover-auto-preview" style="margin-top:8px;"></div>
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

      const fileInput = document.getElementById('up-file');
      const coverInput = document.getElementById('up-cover');
      const autoPreviewEl = document.getElementById('up-cover-auto-preview');
      let autoCoverFile = null;
      let autoCoverPreviewUrl = '';
      let autoCoverPromise = null;
      let extractSeq = 0;

      const clearAutoCover = () => {
        if (autoCoverPreviewUrl) {
          URL.revokeObjectURL(autoCoverPreviewUrl);
          autoCoverPreviewUrl = '';
        }
        autoCoverFile = null;
        autoCoverPromise = null;
      };

      const runAutoCoverFromPdf = (pdfFile) => {
        clearAutoCover();
        if (!pdfFile) {
          if (autoPreviewEl) autoPreviewEl.innerHTML = '';
          return;
        }
        if (coverInput.files && coverInput.files.length > 0) return;

        const isPdf = pdfFile.type === 'application/pdf' || /\.pdf$/i.test(pdfFile.name || '');
        if (!isPdf) {
          if (autoPreviewEl) {
            autoPreviewEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">Format EPUB: sampul tipografi otomatis akan dibuat jika sampul tidak dipilih.</small>`;
          }
          return;
        }

        const seq = ++extractSeq;
        if (autoPreviewEl) {
          autoPreviewEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.76rem;">⏳ Mengambil sampul otomatis dari Halaman 1 PDF...</small>`;
        }

        autoCoverPromise = extractPdfFirstPageCover(pdfFile)
          .then((res) => {
            if (seq !== extractSeq || (coverInput.files && coverInput.files.length > 0)) {
              if (res?.previewUrl) URL.revokeObjectURL(res.previewUrl);
              return null;
            }
            if (!res) return null;
            autoCoverFile = res.file;
            autoCoverPreviewUrl = res.previewUrl;
            if (autoPreviewEl) {
              autoPreviewEl.innerHTML = `
                <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1.5px solid var(--border);background:var(--surface);">
                  <img src="${res.previewUrl}" alt="Pratinjau Halaman 1 PDF" style="width:46px;height:64px;object-fit:cover;border:1px solid var(--border);flex-shrink:0;background:#fff;">
                  <div style="font-size:0.78rem;line-height:1.4;">
                    <strong style="color:var(--accent);display:block;">✓ Sampul otomatis dari Halaman 1 PDF</strong>
                    <span style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.72rem;">${res.pageCount} halaman • Pilih file di atas jika ingin ganti sampul manual.</span>
                  </div>
                </div>
              `;
            }
            return res.file;
          })
          .catch((err) => {
            console.warn('[AutoCover] Gagal ekstrak Halaman 1 PDF:', err);
            if (seq === extractSeq && autoPreviewEl) {
              autoPreviewEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">Gagal membaca pratinjau Halaman 1 PDF — sampul tipografi otomatis akan digunakan jika kosong.</small>`;
            }
            return null;
          });
      };

      const upPdfStatusEl = document.getElementById('up-pdf-status');
      const childPdfLimitMb = Math.min(50, Number(maxMb) || 50);
      let compressedUploadFile = null;
      let compressUploadPromise = null;
      let compressUploadBlocked = false;
      let compressSeq = 0;

      const runAutoCompressForUpload = (pdfFile) => {
        const mySeq = ++compressSeq;
        compressedUploadFile = null;
        compressUploadBlocked = false;
        if (!upPdfStatusEl) return;
        if (!pdfFile || isMaster() || !/\.pdf$/i.test(pdfFile.name || '') || pdfFile.size <= childPdfLimitMb * 1024 * 1024) {
          upPdfStatusEl.classList.add('hidden');
          upPdfStatusEl.innerHTML = '';
          compressUploadPromise = null;
          return;
        }
        upPdfStatusEl.classList.remove('hidden', 'is-error', 'is-ok');
        upPdfStatusEl.textContent = `⏳ Ukuran PDF ${formatMb(pdfFile.size)} melebihi ${childPdfLimitMb} MB — memulai kompresi otomatis...`;
        compressUploadPromise = compressPdfIfNeeded(pdfFile, {
          maxMb: childPdfLimitMb,
          onProgress: ({ page, total, pass, percent }) => {
            if (mySeq !== compressSeq) return;
            upPdfStatusEl.textContent = `⏳ Mengompres PDF (tahap ${pass})... Hal. ${page}/${total} (${percent}%)`;
          },
        })
          .then((res) => {
            if (mySeq !== compressSeq) return null;
            compressedUploadFile = res.file;
            if (res.withinLimit) {
              compressUploadBlocked = false;
              upPdfStatusEl.classList.add('is-ok');
              upPdfStatusEl.textContent = `✓ Berhasil dikompres: ${formatMb(res.originalSize)} → ${formatMb(res.finalSize)} (siap diunggah).`;
            } else {
              compressUploadBlocked = true;
              upPdfStatusEl.classList.add('is-error');
              upPdfStatusEl.textContent = `⚠ Setelah dikompres (${formatMb(res.originalSize)} → ${formatMb(res.finalSize)}), ukuran masih di atas ${childPdfLimitMb} MB. Mohon kurangi jumlah halaman atau resolusi PDF.`;
            }
            return res;
          })
          .catch(() => {
            if (mySeq !== compressSeq) return null;
            compressUploadBlocked = true;
            upPdfStatusEl.classList.add('is-error');
            upPdfStatusEl.textContent = `⚠ Gagal mengompres PDF otomatis. Pastikan file tidak rusak dan berukuran ≤ ${childPdfLimitMb} MB.`;
            return null;
          });
      };

      let selectedBookFile = null;
      let selectedBookFilePromise = null;
      let fileReadError = null;
      let fileReadSeq = 0;

      const cacheSelectedBookFile = (rawFile) => {
        const mySeq = ++fileReadSeq;
        selectedBookFile = null;
        fileReadError = null;
        if (!rawFile) {
          selectedBookFilePromise = null;
          return;
        }
        selectedBookFilePromise = materializeFileForUpload(rawFile)
          .then((cloned) => {
            if (mySeq !== fileReadSeq) return null;
            selectedBookFile = cloned;
            return cloned;
          })
          .catch((err) => {
            if (mySeq !== fileReadSeq) return null;
            console.error('[UploadBook] Gagal membaca berkas ke memori (kemungkinan Google Drive/cloud):', err);
            fileReadError = new Error(
              'Berkas tidak dapat dibaca penuh oleh browser (biasanya terjadi saat memilih langsung dari Google Drive/penyimpanan cloud). Unduh dulu berkas PDF/EPUB ke memori lokal perangkat, lalu pilih kembali.'
            );
            return null;
          });
      };

      fileInput.addEventListener('change', async () => {
        const rawFile = fileInput.files && fileInput.files[0];
        const fb = document.getElementById('upload-feedback');
        if (fb) fb.innerHTML = '';
        cacheSelectedBookFile(rawFile);
        if (!rawFile) {
          runAutoCoverFromPdf(null);
          runAutoCompressForUpload(null);
          return;
        }
        const materialized = selectedBookFilePromise ? await selectedBookFilePromise : rawFile;
        if (fileReadError) {
          if (fb) fb.innerHTML = `<div class="alert-box alert-error">${esc(fileReadError.message)}</div>`;
          runAutoCoverFromPdf(null);
          runAutoCompressForUpload(null);
          return;
        }
        const activeFile = materialized || rawFile;
        runAutoCoverFromPdf(activeFile);
        runAutoCompressForUpload(activeFile);
      });

      const resetCoverBtn = document.getElementById('up-cover-reset-btn');
      coverInput.addEventListener('change', () => {
        if (coverInput.files && coverInput.files.length > 0) {
          extractSeq++;
          clearAutoCover();
          if (resetCoverBtn) resetCoverBtn.classList.remove('hidden');
          if (autoPreviewEl) {
            autoPreviewEl.innerHTML = `<small style="color:var(--accent);font-family:var(--font-mono);font-size:0.75rem;">✓ Menggunakan sampul manual pilihan Anda.</small>`;
          }
        } else {
          if (resetCoverBtn) resetCoverBtn.classList.add('hidden');
          const f = fileInput.files && fileInput.files[0];
          runAutoCoverFromPdf(f);
        }
      });

      if (resetCoverBtn) {
        resetCoverBtn.addEventListener('click', async () => {
          const ok = await showConfirmDialog({
            title: L('Hapus Sampul Manual', 'Remove Manual Cover'),
            message: L(
              'Hapus gambar sampul manual dan kembali ke sampul bawaan (Halaman 1 PDF atau tipografi standar)?',
              'Remove the manual cover image and revert to the default cover (PDF Page 1 or standard typography)?'
            ),
            confirmText: L('Pakai Bawaan', 'Use Default'),
          });
          if (!ok) return;
          coverInput.value = '';
          const formCard = coverInput.closest('.form-group');
          formCard?.querySelectorAll('.img-editor-badge').forEach((el) => el.remove());
          resetCoverBtn.classList.add('hidden');
          const f = fileInput.files && fileInput.files[0];
          runAutoCoverFromPdf(f);
          if (!f && autoPreviewEl) {
            autoPreviewEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">✓ Sampul manual dihapus — akan menggunakan sampul bawaan saat terbit.</small>`;
          }
        });
      }

      document.getElementById('upload-book-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const btn = document.getElementById('upload-submit-btn');
        const fb = document.getElementById('upload-feedback');
        btn.disabled = true;
        btn.textContent = 'Mengunggah & memproses PDF...';
        fb.innerHTML = '';

        try {
          if (selectedBookFilePromise) {
            btn.textContent = 'Menyiapkan berkas buku...';
            await selectedBookFilePromise;
          }
          if (fileReadError) {
            throw fileReadError;
          }
          const fd = new FormData(form);
          if (compressUploadPromise) {
            btn.textContent = 'Menunggu kompresi PDF...';
            await compressUploadPromise;
          }
          if (!isMaster() && compressUploadBlocked) {
            throw new Error(`Ukuran PDF masih melebihi batas maksimal ${childPdfLimitMb} MB setelah kompresi. Mohon kurangi halaman/resolusi PDF terlebih dahulu.`);
          }
          if (compressedUploadFile) {
            fd.set('bookFile', compressedUploadFile, compressedUploadFile.name);
          } else if (selectedBookFile) {
            fd.set('bookFile', selectedBookFile, selectedBookFile.name);
          }
          btn.textContent = 'Mengunggah & memproses PDF...';
          const hasManualCover = coverInput.files && coverInput.files.length > 0;
          if (hasManualCover) {
            try {
              const safeCover = await materializeFileForUpload(coverInput.files[0]);
              if (safeCover) fd.set('cover', safeCover, safeCover.name);
            } catch (coverReadErr) {
              console.warn('[UploadBook] Cover cloud read fallback:', coverReadErr);
            }
          } else {
            if (!autoCoverFile && autoCoverPromise) {
              await autoCoverPromise;
            }
            const sourceForCover = selectedBookFile || (fileInput.files && fileInput.files[0]);
            if (!autoCoverFile && sourceForCover) {
              const fallback = await extractPdfFirstPageCover(sourceForCover).catch(() => null);
              if (fallback?.file) {
                autoCoverFile = fallback.file;
                if (fallback.previewUrl) URL.revokeObjectURL(fallback.previewUrl);
              }
            }
            if (autoCoverFile) {
              fd.set('cover', autoCoverFile, autoCoverFile.name);
            }
          }

          const res = await api.adminCreateBook(fd);
          showToast(res.message);
          fb.innerHTML = `
            <div class="alert-box alert-success">
              <strong>${esc(res.message)}</strong> (${res.book.page_count} halaman)<br>
              <a href="/buku/${esc(res.book.slug)}" data-link style="color:var(--accent);text-decoration:underline;font-weight:600;">Buka Halaman Buku (3D Flipbook) →</a>
            </div>
          `;
          form.reset();
          selectedBookFile = null;
          selectedBookFilePromise = null;
          fileReadError = null;
          clearAutoCover();
          if (autoPreviewEl) autoPreviewEl.innerHTML = '';
          await loadCmsData();
        } catch (err) {
          console.error('[UploadBook] Gagal unggah buku:', err);
          fb.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        } finally {
          btn.disabled = false;
          btn.textContent = 'Unggah & Terbitkan Buku';
        }
      });
      return;
    }

    if (state.addType === 'sketch') {
      const sketchCats = state.categories.filter((c) => c.type === 'sketch');
      host.innerHTML = `
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
            <h2 style="margin:0;min-width:0;flex:1 1 200px;">${L('Tambah Sketsa Mewarnai (Gambar JPG / PNG)', 'Add Coloring Sketch (JPG / PNG Image)')}</h2>
            <button type="button" class="btn btn-sm" id="back-type-btn">← ${L('Ganti Tipe Koleksi', 'Change Collection Type')}</button>
          </div>
          <div id="sketch-upload-feedback"></div>
          <form id="upload-sketch-form">
            <div class="form-grid-2">
              <div class="form-group">
                <label for="sk-file">${L('Gambar Sketsa JPG / PNG * (Otomatis dikompres, maks. 5 MB)', 'JPG / PNG Sketch Image * (Auto-compressed, max 5 MB)')}</label>
                <input id="sk-file" name="sketchImage" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" class="text-input" data-no-editor="1" required>
                <small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">
                  ${L('Gambar asli langsung dipakai tanpa potong/edit & otomatis dikompres hingga ≤ 5 MB agar tetap tajam saat dicetak anak-anak.', 'Original image is kept uncropped and automatically compressed ≤ 5 MB for crisp kid-friendly printing.')}
                </small>
                <div id="sk-upload-preview" style="margin-top:8px;"></div>
              </div>
              <div style="display:flex;flex-direction:column;gap:12px;">
                <div class="form-group">
                  <label for="sk-title">${L('Judul Sketsa *', 'Sketch Title *')}</label>
                  <input id="sk-title" name="title" maxlength="160" class="text-input" required placeholder="${L('Contoh: Membaca di Taman Kota', 'e.g., Reading in the City Park')}">
                </div>
                <div class="form-group">
                  <label for="sk-artist">${L('Ilustrator / Kolektif', 'Illustrator / Collective')}</label>
                  <input id="sk-artist" name="artist" maxlength="100" class="text-input" value="${esc(state.auth?.admin?.name || '')}" placeholder="${L('Nama ilustrator atau kolektif', 'Illustrator or collective name')}">
                </div>
                <div class="form-grid-2">
                  <div class="form-group">
                    <label for="sk-cat">${L('Kategori Sketsa Mewarnai', 'Coloring Sketch Category')}</label>
                    <select id="sk-cat" name="category_id" class="select-input">
                      <option value="">-- ${L('Pilih Kategori Sketsa', 'Choose Sketch Category')} --</option>
                      ${sketchCats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="form-group">
                    <label for="sk-status">${L('Status Publikasi', 'Publication Status')}</label>
                    <select id="sk-status" name="status" class="select-input">
                      <option value="publik">${L('Publik (Langsung Terbit)', 'Public (Publish Immediately)')}</option>
                      <option value="draft">Draft</option>
                      <option value="tersembunyi">${L('Tersembunyi', 'Hidden')}</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
            <div class="form-group">
              <label for="sk-desc">${L('Deskripsi / Catatan Mewarnai', 'Description / Coloring Notes')}</label>
              <textarea id="sk-desc" name="description" class="textarea-input" rows="3" placeholder="${L('Deskripsi singkat tema gambar untuk anak-anak atau orang tua...', 'Short description of the coloring sheet...')}"></textarea>
            </div>
            <button type="submit" class="btn btn-primary" id="sketch-submit-btn">${L('Unggah & Terbitkan Sketsa JPG', 'Upload & Publish JPG Sketch')}</button>
          </form>
        </div>
      `;

      document.getElementById('back-type-btn').addEventListener('click', () => {
        state.addType = '';
        renderDashboard();
      });

      const skFileInp = document.getElementById('sk-file');
      const skPrevEl = document.getElementById('sk-upload-preview');
      let skPrevUrl = '';
      let readySketchFile = null;
      let sketchCompressPromise = null;
      let sketchSeq = 0;

      const handleSketchFileSelect = (rawFile) => {
        if (skPrevUrl) {
          URL.revokeObjectURL(skPrevUrl);
          skPrevUrl = '';
        }
        readySketchFile = null;
        sketchCompressPromise = null;
        if (!rawFile) {
          skPrevEl.innerHTML = '';
          return;
        }
        const seq = ++sketchSeq;
        skPrevEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">⏳ ${L('Mengompres gambar JPG otomatis...', 'Auto-compressing JPG image...')}</small>`;
        sketchCompressPromise = compressSketchJpg(rawFile, 5 * 1024 * 1024)
          .then((res) => {
            if (seq !== sketchSeq) return null;
            readySketchFile = res.file;
            skPrevUrl = URL.createObjectURL(res.file);
            skPrevEl.innerHTML = `
              <div style="display:flex;align-items:center;gap:10px;padding:8px;border:1.5px solid var(--border);background:var(--surface);">
                <img src="${skPrevUrl}" alt="Pratinjau Sketsa JPG" style="width:72px;height:54px;object-fit:contain;background:#fff;border:1px solid var(--border);flex-shrink:0;">
                <div style="font-size:0.78rem;line-height:1.4;">
                  <strong style="display:block;">${esc(res.file.name)}</strong>
                  <span style="color:var(--accent);font-family:var(--font-mono);font-weight:700;">
                    ✓ ${res.wasCompressed ? `${formatBytes(res.originalSize)} → ${formatBytes(res.compressedSize)}` : formatBytes(res.compressedSize)}
                  </span>
                  <span style="color:var(--text-muted);font-family:var(--font-mono);"> • ${res.width}×${res.height}px</span>
                </div>
              </div>
            `;
            return res.file;
          })
          .catch((err) => {
            if (seq === sketchSeq) {
              skPrevEl.innerHTML = `<div class="alert-box alert-error" style="padding:8px 10px;font-size:0.8rem;">${esc(err.message)}</div>`;
            }
            return null;
          });
      };

      skFileInp.addEventListener('change', () => {
        handleSketchFileSelect(skFileInp.files?.[0] || null);
      });

      document.getElementById('upload-sketch-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const btn = document.getElementById('sketch-submit-btn');
        const fb = document.getElementById('sketch-upload-feedback');
        btn.disabled = true;
        btn.textContent = L('Memproses & mengunggah JPG...', 'Compressing & uploading JPG...');
        fb.innerHTML = '';
        try {
          if (!readySketchFile && sketchCompressPromise) {
            await sketchCompressPromise;
          }
          const rawFile = skFileInp.files?.[0];
          if (!readySketchFile && rawFile) {
            const res = await compressSketchJpg(rawFile, 5 * 1024 * 1024);
            readySketchFile = res.file;
          }
          if (!readySketchFile) {
            throw new Error(L('Pilih berkas sketsa JPG terlebih dahulu.', 'Please select a JPG sketch file first.'));
          }
          if (readySketchFile.size > 5 * 1024 * 1024) {
            throw new Error(L('Ukuran file melebihi batas maksimal 5 MB setelah kompresi.', 'File size exceeds 5 MB after compression.'));
          }
          const fd = new FormData(form);
          fd.set('sketchImage', readySketchFile, readySketchFile.name);
          const res = await api.adminCreateSketch(fd);
          showToast(res.message);
          fb.innerHTML = `
            <div class="alert-box alert-success">
              <strong>${esc(res.message)}</strong><br>
              <a href="/koleksi" data-link style="color:var(--accent);text-decoration:underline;font-weight:600;">${L('Lihat di Menu Koleksi Sketsa Mewarnai →', 'View in Coloring Sketches Collections →')}</a>
            </div>
          `;
          form.reset();
          readySketchFile = null;
          sketchCompressPromise = null;
          if (skPrevUrl) {
            URL.revokeObjectURL(skPrevUrl);
            skPrevUrl = '';
          }
          skPrevEl.innerHTML = '';
          await loadCmsData();
        } catch (err) {
          fb.innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
        } finally {
          btn.disabled = false;
          btn.textContent = L('Unggah & Terbitkan Sketsa JPG', 'Upload & Publish JPG Sketch');
        }
      });
      return;
    }

    // Add Film Form
    const filmCats = state.categories.filter((c) => c.type === 'film');
    host.innerHTML = `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <h2 style="margin:0;min-width:0;flex:1 1 200px;">Tambah Film (YouTube Embed)</h2>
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
        <form id="admin-book-filter-form" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-bottom:16px;">
          <input id="admin-book-search" type="search" class="text-input" style="flex:1;min-width:220px;" placeholder="Cari judul, penulis, kategori, atau pengunggah..." value="${esc(state.searchQuery)}">
          <select id="admin-status-filter" class="select-input">
            <option value="">Semua Status</option>
            <option value="publik" ${state.statusFilter === 'publik' ? 'selected' : ''}>Publik</option>
            <option value="draft" ${state.statusFilter === 'draft' ? 'selected' : ''}>Draft</option>
            <option value="tersembunyi" ${state.statusFilter === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
          </select>
          <button type="submit" class="btn btn-sm" id="admin-filter-apply">Terapkan</button>
          ${state.searchQuery || state.statusFilter ? `<button type="button" class="btn btn-sm" id="admin-filter-reset">Reset</button>` : ''}
        </form>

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
                        ${isMaster() ? `<button type="button" class="btn btn-sm stats-book-btn" data-id="${b.id}">${L('Statistik', 'Stats')}</button>` : ''}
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

    const applyBookFilter = async () => {
      state.searchQuery = document.getElementById('admin-book-search').value.trim();
      state.statusFilter = document.getElementById('admin-status-filter').value;
      await loadCmsData();
      renderDashboard();
    };

    document.getElementById('admin-book-filter-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await applyBookFilter();
    });
    document.getElementById('admin-status-filter').addEventListener('change', applyBookFilter);
    document.getElementById('admin-filter-reset')?.addEventListener('click', async () => {
      state.searchQuery = '';
      state.statusFilter = '';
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

    host.querySelectorAll('.stats-book-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const book = state.books.find((b) => b.id === Number(btn.getAttribute('data-id')));
        if (!book) return;
        const target = document.getElementById('edit-book-container');
        target.innerHTML = `
          <div class="panel-card" style="border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap;">
              <h3 style="margin:0;">${L('Atur / Reset Statistik Buku:', 'Adjust / Reset Book Stats:')} ${esc(book.title)}</h3>
              <button type="button" class="btn btn-sm" id="close-stats-book">Tutup</button>
            </div>
            <p style="color:var(--text-muted);margin:0 0 14px;font-size:0.84rem;">
              ${L('Perubahan angka dilihat, pembaca, unduhan, atau dibagikan akan otomatis tercatat di Log Aktivitas.', 'Any adjustment or reset is automatically recorded in the Activity Log.')}
            </p>
            <form id="stats-book-form">
              <div class="form-grid-2">
                <div class="form-group"><label>${L('Jumlah Dilihat (Views)', 'Views')}</label><input name="views" type="number" min="0" class="text-input" required value="${Number(book.views || 0)}"></div>
                <div class="form-group"><label>${L('Pembaca Unik (Readers)', 'Unique Readers')}</label><input name="readers" type="number" min="0" class="text-input" required value="${Number(book.readers || 0)}"></div>
                <div class="form-group"><label>${L('Unduhan PDF (Downloads)', 'Downloads')}</label><input name="downloads" type="number" min="0" class="text-input" required value="${Number(book.downloads || 0)}"></div>
                <div class="form-group"><label>${L('Dibagikan (Shares)', 'Shares')}</label><input name="shares" type="number" min="0" class="text-input" required value="${Number(book.shares || 0)}"></div>
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="submit" class="btn btn-primary">${L('Simpan Statistik', 'Save Stats')}</button>
                <button type="button" class="btn btn-danger" id="reset-single-book-stats">${L('Reset ke 0', 'Reset to 0')}</button>
              </div>
            </form>
          </div>
        `;
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        document.getElementById('close-stats-book').addEventListener('click', () => (target.innerHTML = ''));
        document.getElementById('stats-book-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            const res = await api.adminUpdateBookStats(book.id, {
              views: Number(fd.get('views')),
              readers: Number(fd.get('readers')),
              downloads: Number(fd.get('downloads')),
              shares: Number(fd.get('shares')),
            });
            showToast(res.message);
            await loadCmsData();
            renderDashboard();
          } catch (err) {
            showToast(err.message);
          }
        });
        document.getElementById('reset-single-book-stats').addEventListener('click', async () => {
          const ok = await showConfirmDialog({
            title: L('Reset Statistik Buku', 'Reset Book Statistics'),
            message: L(`Reset semua statistik buku "${book.title}" menjadi 0?`, `Reset all statistics for "${book.title}" to 0?`),
            confirmText: L('Reset ke 0', 'Reset to 0'),
          });
          if (!ok) return;
          try {
            const res = await api.adminUpdateBookStats(book.id, { reset: true });
            showToast(res.message);
            await loadCmsData();
            renderDashboard();
          } catch (err) {
            showToast(err.message);
          }
        });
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
    const bookCats = state.categories.filter((c) => c.type === 'book');
    const hasCustomCover = Boolean(book.cover_path);
    const isPdfBook = book.file_type === 'pdf' || /\.pdf$/i.test(book.file_path || '');
    const resetCoverLabel = isPdfBook
      ? L('Hapus Sampul / Pakai Halaman 1 PDF', 'Remove Cover / Use PDF Page 1')
      : L('Hapus Sampul / Kembali ke Bawaan', 'Remove Cover / Use Default');
    target.innerHTML = `
      <div class="panel-card" style="border-color:var(--accent);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
          <h3 style="margin:0;min-width:0;flex:1 1 180px;overflow-wrap:break-word;">Edit Buku: ${esc(book.title)}</h3>
          <button type="button" class="btn btn-sm" id="close-edit-btn">Tutup</button>
        </div>
        <div id="edit-book-feedback"></div>
        <form id="edit-book-form">
          <input type="hidden" name="cover_action" id="edit-book-cover-action" value="">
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
          <div class="form-grid-2" style="align-items:start;">
            <div class="form-group">
              <label for="edit-book-file-input">Ganti PDF/EPUB (opsional${isMaster() ? ' — Admin Master boleh > 50 MB' : ` — maks. ${Math.min(50, Number(state.dashboard?.settings?.max_upload_mb) || 50)} MB, otomatis dikompres jika lebih`})</label>
              <input id="edit-book-file-input" name="bookFile" type="file" accept=".pdf,.epub" class="text-input">
              <div id="edit-book-pdf-status" class="pdf-compress-status hidden"></div>
            </div>
            <div class="form-group">
              <label>Sampul Buku (Proporsi Tetap 7:10)</label>
              <div class="admin-cover-preview-wrap">
                <div class="admin-cover-preview-frame" id="edit-book-cover-preview">
                  ${
                    hasCustomCover
                      ? `<img src="${esc(book.cover_path)}" alt="${esc(book.title)}">`
                      : `<div class="admin-cover-default-fallback"><span>SAMPUL BAWAAN</span><small>${esc(book.title)}</small></div>`
                  }
                </div>
                <div style="flex:1 1 160px;min-width:0;max-width:100%;display:flex;flex-direction:column;gap:8px;">
                  <input id="edit-book-cover-input" name="cover" type="file" accept="image/*" class="text-input">
                  <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    <button type="button" class="btn btn-sm btn-danger ${hasCustomCover || isPdfBook ? '' : 'hidden'}" id="edit-book-reset-cover-btn">
                      ${resetCoverLabel}
                    </button>
                    <small id="edit-book-cover-status" style="font-family:var(--font-mono);font-size:0.74rem;color:var(--text-muted);">
                      ${hasCustomCover ? L('Menggunakan sampul tersimpan saat ini.', 'Using currently saved cover.') : L('Menggunakan sampul bawaan.', 'Using default cover.')}
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
        </form>
      </div>
    `;
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    attachImageEditors(target);
    attachSearchableCategorySelects(target);
    document.getElementById('close-edit-btn').addEventListener('click', () => (target.innerHTML = ''));

    const editFileInp = document.getElementById('edit-book-file-input');
    const editCoverInp = document.getElementById('edit-book-cover-input');
    const editCoverAction = document.getElementById('edit-book-cover-action');
    const editCoverPreview = document.getElementById('edit-book-cover-preview');
    const editCoverResetBtn = document.getElementById('edit-book-reset-cover-btn');
    const editCoverStatus = document.getElementById('edit-book-cover-status');
    let editCoverBlobUrl = '';
    let pendingAutoCoverFile = null;

    if (editCoverInp) {
      editCoverInp.addEventListener('change', () => {
        if (editCoverBlobUrl) {
          URL.revokeObjectURL(editCoverBlobUrl);
          editCoverBlobUrl = '';
        }
        const f = editCoverInp.files?.[0];
        if (f) {
          pendingAutoCoverFile = null;
          editCoverAction.value = '';
          editCoverBlobUrl = URL.createObjectURL(f);
          editCoverPreview.innerHTML = `<img src="${editCoverBlobUrl}" alt="Pratinjau Sampul Baru">`;
          if (editCoverResetBtn) editCoverResetBtn.classList.remove('hidden');
          if (editCoverStatus) {
            editCoverStatus.textContent = L('Sampul baru siap disimpan (7:10).', 'New cover ready to save (7:10).');
            editCoverStatus.style.color = 'var(--text-muted)';
          }
        }
      });
    }

    if (editCoverResetBtn) {
      editCoverResetBtn.addEventListener('click', async () => {
        const newBookFile = editFileInp?.files?.[0] || null;
        const newFileIsPdf = Boolean(newBookFile && (newBookFile.type === 'application/pdf' || /\.pdf$/i.test(newBookFile.name || '')));
        const willExtractPdf = newFileIsPdf || (!newBookFile && isPdfBook && Boolean(book.file_path));

        const ok = await showConfirmDialog({
          title: willExtractPdf
            ? L('Hapus Sampul & Ambil Halaman 1 PDF', 'Remove Cover & Use PDF Page 1')
            : L('Hapus Sampul & Pakai Bawaan', 'Remove Cover & Use Default'),
          message: willExtractPdf
            ? L(
                'Hapus sampul saat ini dan ganti otomatis menggunakan Halaman 1 dari PDF buku ini?',
                'Remove the current cover and automatically use Page 1 of this PDF as the cover?'
              )
            : L(
                'Hapus sampul buku saat ini dan kembalikan ke sampul tipografi bawaan?',
                'Delete the current book cover and reset it to the default typography cover?'
              ),
          confirmText: willExtractPdf ? L('Ya, Pakai Halaman 1 PDF', 'Yes, Use PDF Page 1') : L('Ya, Pakai Bawaan', 'Yes, Reset Cover'),
        });
        if (!ok) return;

        if (editCoverBlobUrl) {
          URL.revokeObjectURL(editCoverBlobUrl);
          editCoverBlobUrl = '';
        }
        editCoverInp.value = '';
        editCoverInp.closest('.form-group')?.querySelectorAll('.ie-inline-preview, .img-editor-badge').forEach((el) => el.remove());

        if (willExtractPdf) {
          editCoverResetBtn.disabled = true;
          if (editCoverStatus) {
            editCoverStatus.textContent = L('⏳ Mengambil sampul dari Halaman 1 PDF...', '⏳ Extracting cover from PDF Page 1...');
            editCoverStatus.style.color = 'var(--text-muted)';
          }
          try {
            const extracted = newFileIsPdf
              ? await extractPdfFirstPageCover(newBookFile)
              : await extractPdfFirstPageCoverFromUrl(book.file_path);
            if (extracted?.file) {
              pendingAutoCoverFile = extracted.file;
              editCoverBlobUrl = extracted.previewUrl || '';
              editCoverAction.value = '';
              editCoverPreview.innerHTML = `<img src="${editCoverBlobUrl}" alt="Sampul Halaman 1 PDF">`;
              if (editCoverStatus) {
                editCoverStatus.textContent = L(
                  `✓ Menggunakan Halaman 1 PDF (${extracted.pageCount} hal.) — klik Simpan Perubahan.`,
                  `✓ Using PDF Page 1 (${extracted.pageCount} pages) — click Save Changes.`
                );
                editCoverStatus.style.color = 'var(--accent)';
              }
              return;
            }
          } catch (err) {
            console.warn('[EditAutoCover] Gagal ekstrak Halaman 1 PDF:', err);
          } finally {
            editCoverResetBtn.disabled = false;
          }
        }

        pendingAutoCoverFile = null;
        editCoverAction.value = 'reset_default';
        editCoverPreview.innerHTML = `<div class="admin-cover-default-fallback"><span>SAMPUL BAWAAN</span><small>${esc(book.title)}</small></div>`;
        editCoverResetBtn.classList.add('hidden');
        if (editCoverStatus) {
          editCoverStatus.textContent = L('Sampul ditandai untuk direset ke bawaan saat disimpan.', 'Marked to reset to default cover on save.');
          editCoverStatus.style.color = 'var(--accent)';
        }
      });
    }

    const editPdfStatusEl = document.getElementById('edit-book-pdf-status');
    const editPdfLimitMb = Math.min(50, Number(state.dashboard?.settings?.max_upload_mb) || 50);
    let editCompressedPdf = null;
    let editCompressPromise = null;
    let editCompressBlocked = false;
    let editCompressSeq = 0;

    editFileInp?.addEventListener('change', () => {
      const f = editFileInp.files?.[0];
      const mySeq = ++editCompressSeq;
      editCompressedPdf = null;
      editCompressBlocked = false;
      if (!editPdfStatusEl) return;
      if (!f || isMaster() || !/\.pdf$/i.test(f.name || '') || f.size <= editPdfLimitMb * 1024 * 1024) {
        editPdfStatusEl.classList.add('hidden');
        editPdfStatusEl.innerHTML = '';
        editCompressPromise = null;
        return;
      }
      editPdfStatusEl.classList.remove('hidden', 'is-error', 'is-ok');
      editPdfStatusEl.textContent = `⏳ Ukuran PDF ${formatMb(f.size)} melebihi ${editPdfLimitMb} MB — memulai kompresi otomatis...`;
      editCompressPromise = compressPdfIfNeeded(f, {
        maxMb: editPdfLimitMb,
        onProgress: ({ page, total, pass, percent }) => {
          if (mySeq !== editCompressSeq) return;
          editPdfStatusEl.textContent = `⏳ Mengompres PDF (tahap ${pass})... Hal. ${page}/${total} (${percent}%)`;
        },
      })
        .then((res) => {
          if (mySeq !== editCompressSeq) return null;
          editCompressedPdf = res.file;
          if (res.withinLimit) {
            editCompressBlocked = false;
            editPdfStatusEl.classList.add('is-ok');
            editPdfStatusEl.textContent = `✓ Berhasil dikompres: ${formatMb(res.originalSize)} → ${formatMb(res.finalSize)} (siap diunggah).`;
          } else {
            editCompressBlocked = true;
            editPdfStatusEl.classList.add('is-error');
            editPdfStatusEl.textContent = `⚠ Setelah dikompres (${formatMb(res.originalSize)} → ${formatMb(res.finalSize)}), ukuran masih di atas ${editPdfLimitMb} MB. Mohon kurangi jumlah halaman atau resolusi PDF.`;
          }
          return res;
        })
        .catch(() => {
          if (mySeq !== editCompressSeq) return null;
          editCompressBlocked = true;
          editPdfStatusEl.classList.add('is-error');
          editPdfStatusEl.textContent = `⚠ Gagal mengompres PDF otomatis. Pastikan file tidak rusak dan berukuran ≤ ${editPdfLimitMb} MB.`;
          return null;
        });
    });

    document.getElementById('edit-book-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const submitBtn = form.querySelector('button[type="submit"]');
      const fb = document.getElementById('edit-book-feedback');
      if (fb) fb.innerHTML = '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Menyimpan perubahan...';
      }
      try {
        const fd = new FormData(form);
        if (editCompressPromise) {
          showToast('Menunggu proses kompresi PDF selesai...');
          await editCompressPromise;
        }
        if (!isMaster() && editCompressBlocked) {
          throw new Error(`Ukuran PDF masih melebihi batas maksimal ${editPdfLimitMb} MB setelah kompresi.`);
        }
        if (editCompressedPdf) {
          fd.set('bookFile', editCompressedPdf, editCompressedPdf.name);
        } else if (editFileInp?.files?.[0]) {
          try {
            const safeBook = await materializeFileForUpload(editFileInp.files[0]);
            if (safeBook) fd.set('bookFile', safeBook, safeBook.name);
          } catch (bookReadErr) {
            console.error('[EditBook] Gagal membaca PDF/EPUB baru:', bookReadErr);
            throw new Error(
              'Berkas PDF/EPUB pengganti tidak dapat dibaca browser (jika dari Google Drive/cloud, unduh dulu ke perangkat lokal lalu pilih ulang).'
            );
          }
        }
        const hasManual = editCoverInp?.files && editCoverInp.files.length > 0;
        if (hasManual) {
          try {
            const safeCover = await materializeFileForUpload(editCoverInp.files[0]);
            if (safeCover) fd.set('cover', safeCover, safeCover.name);
          } catch (coverReadErr) {
            console.error('[EditBook] Gagal membaca sampul baru:', coverReadErr);
            throw new Error(
              'Gambar sampul baru tidak dapat dibaca browser (jika dari Google Drive/cloud, unduh dulu ke perangkat lokal lalu pilih ulang).'
            );
          }
        } else if (pendingAutoCoverFile) {
          fd.set('cover', pendingAutoCoverFile, pendingAutoCoverFile.name);
          fd.set('cover_action', '');
        }
        await api.adminUpdateBook(book.id, fd);
        if (editCoverBlobUrl) {
          URL.revokeObjectURL(editCoverBlobUrl);
          editCoverBlobUrl = '';
        }
        showToast('Perubahan buku disimpan.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        console.error('[EditBook] Gagal simpan perubahan buku:', err);
        if (fb) fb.innerHTML = `<div class="alert-box alert-error" style="margin-bottom:12px;">${esc(err.message)}</div>`;
        showToast(err.message);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Simpan Perubahan';
        }
      }
    });
  }

  // =========================================================================
  // TAB 4: KELOLA FILM (MASTER & CHILD)
  // =========================================================================
  function renderFilmsTab(host) {
    host.innerHTML = `
      <div class="panel-card">
        <form id="admin-film-filter-form" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-bottom:16px;">
          <input id="admin-film-search" type="search" class="text-input" style="flex:1;min-width:220px;" placeholder="Cari judul film, sutradara, genre, atau pengunggah..." value="${esc(state.searchQuery)}">
          <select id="admin-film-status-filter" class="select-input">
            <option value="">Semua Status</option>
            <option value="publik" ${state.statusFilter === 'publik' ? 'selected' : ''}>Publik</option>
            <option value="draft" ${state.statusFilter === 'draft' ? 'selected' : ''}>Draft</option>
            <option value="tersembunyi" ${state.statusFilter === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
          </select>
          <button type="submit" class="btn btn-sm" id="admin-film-filter-apply">Terapkan</button>
          ${state.searchQuery || state.statusFilter ? `<button type="button" class="btn btn-sm" id="admin-film-filter-reset">Reset</button>` : ''}
        </form>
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
                        ${isMaster() ? `<button type="button" class="btn btn-sm stats-film-btn" data-id="${f.id}">${L('Statistik', 'Stats')}</button>` : ''}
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

    const applyFilmFilter = async () => {
      state.searchQuery = document.getElementById('admin-film-search').value.trim();
      state.statusFilter = document.getElementById('admin-film-status-filter').value;
      await loadCmsData();
      renderDashboard();
    };

    document.getElementById('admin-film-filter-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await applyFilmFilter();
    });
    document.getElementById('admin-film-status-filter').addEventListener('change', applyFilmFilter);
    document.getElementById('admin-film-filter-reset')?.addEventListener('click', async () => {
      state.searchQuery = '';
      state.statusFilter = '';
      await loadCmsData();
      renderDashboard();
    });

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

    host.querySelectorAll('.stats-film-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const film = state.films.find((f) => f.id === Number(btn.getAttribute('data-id')));
        if (!film) return;
        const target = document.getElementById('edit-film-container');
        target.innerHTML = `
          <div class="panel-card" style="border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap;">
              <h3 style="margin:0;">${L('Atur / Reset Statistik Film:', 'Adjust / Reset Film Stats:')} ${esc(film.title)}</h3>
              <button type="button" class="btn btn-sm" id="close-stats-film">Tutup</button>
            </div>
            <p style="color:var(--text-muted);margin:0 0 14px;font-size:0.84rem;">
              ${L('Perubahan angka dilihat atau dibagikan akan otomatis tercatat di Log Aktivitas.', 'Any adjustment or reset is automatically recorded in the Activity Log.')}
            </p>
            <form id="stats-film-form">
              <div class="form-grid-2">
                <div class="form-group"><label>${L('Jumlah Dilihat (Views)', 'Views')}</label><input name="views" type="number" min="0" class="text-input" required value="${Number(film.views || 0)}"></div>
                <div class="form-group"><label>${L('Dibagikan (Shares)', 'Shares')}</label><input name="shares" type="number" min="0" class="text-input" required value="${Number(film.shares || 0)}"></div>
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="submit" class="btn btn-primary">${L('Simpan Statistik', 'Save Stats')}</button>
                <button type="button" class="btn btn-danger" id="reset-single-film-stats">${L('Reset ke 0', 'Reset to 0')}</button>
              </div>
            </form>
          </div>
        `;
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        document.getElementById('close-stats-film').addEventListener('click', () => (target.innerHTML = ''));
        document.getElementById('stats-film-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            const res = await api.adminUpdateFilmStats(film.id, {
              views: Number(fd.get('views')),
              shares: Number(fd.get('shares')),
            });
            showToast(res.message);
            await loadCmsData();
            renderDashboard();
          } catch (err) {
            showToast(err.message);
          }
        });
        document.getElementById('reset-single-film-stats').addEventListener('click', async () => {
          const ok = await showConfirmDialog({
            title: L('Reset Statistik Film', 'Reset Film Statistics'),
            message: L(`Reset semua statistik film "${film.title}" menjadi 0?`, `Reset all statistics for "${film.title}" to 0?`),
            confirmText: L('Reset ke 0', 'Reset to 0'),
          });
          if (!ok) return;
          try {
            const res = await api.adminUpdateFilmStats(film.id, { reset: true });
            showToast(res.message);
            await loadCmsData();
            renderDashboard();
          } catch (err) {
            showToast(err.message);
          }
        });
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
    attachSearchableCategorySelects(target);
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
    const master = isMaster();
    const bookCats = state.categories.filter((c) => c.type === 'book');
    const filmCats = state.categories.filter((c) => c.type === 'film');
    const sketchCats = state.categories.filter((c) => c.type === 'sketch');

    const renderGroupTable = (title, groupType, list) => `
      <div class="panel-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0 0 3px;">${title}</h2>
            <span style="font-size:0.78rem;color:var(--text-muted);">Geser baris (drag) atau klik ↑ / ↓ untuk menyusun urutan (1–15 tampil langsung di strip atas), lalu klik <strong>Simpan Urutan</strong>.</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="cat-order-status" data-group="${groupType}" style="font-family:var(--font-mono);font-size:0.74rem;color:#C94F36;font-weight:700;"></span>
            <button type="button" class="btn btn-sm hidden cat-reset-order-btn" data-group="${groupType}">Batal</button>
            <button type="button" class="btn btn-primary btn-sm cat-save-order-btn" data-group="${groupType}" disabled>Simpan Urutan</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th style="width:124px;">Urutan</th><th>Nama</th><th>Konten</th><th>Aksi</th></tr></thead>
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
                        <span class="cat-row-pos" style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-muted);min-width:20px;text-align:right;margin-right:2px;">${idx + 1}.</span>
                        <button type="button" class="btn btn-sm move-cat-btn" data-group="${groupType}" data-id="${c.id}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Naikkan urutan" style="padding:3px 7px;">↑</button>
                        <button type="button" class="btn btn-sm move-cat-btn" data-group="${groupType}" data-id="${c.id}" data-dir="1" ${idx === list.length - 1 ? 'disabled' : ''} title="Turunkan urutan" style="padding:3px 7px;">↓</button>
                      </div>
                    </td>
                    <td><strong>${esc(c.name)}</strong><br><small style="color:var(--text-muted);">${esc(c.name_en)}</small></td>
                    <td style="font-family:var(--font-mono);">${groupType === 'film' ? c.film_count : groupType === 'sketch' ? (c.sketch_count || 0) : c.book_count}</td>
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
          ${
            !master
              ? `<p style="color:var(--text-muted);margin-top:-6px;font-size:0.84rem;">${L('Sebagai Admin Child, Anda dapat mengelola dan mengurutkan kategori <strong>Sketsa Mewarnai (JPG)</strong>.', 'As Child Admin, you can manage and reorder <strong>Coloring Sketch (JPG)</strong> categories.')}</p>`
              : ''
          }
          <form id="create-cat-form">
            <input type="hidden" name="edit_id" value="">
            <div class="form-group">
              <label>Tipe Kategori *</label>
              <select name="type" class="select-input">
                ${
                  master
                    ? `
                  <option value="book">Kategori Buku (E-Book)</option>
                  <option value="film">Genre / Kategori Film</option>
                  <option value="sketch">Sketsa Mewarnai (JPG)</option>
                `
                    : `<option value="sketch">Sketsa Mewarnai (JPG)</option>`
                }
              </select>
            </div>
            <div class="form-group">
              <label>Nama Kategori (Indonesia) *</label>
              <input name="name" class="text-input" required placeholder="Contoh: Ekologi Politik / Sketsa Hewan">
            </div>
            <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                <label style="margin:0;">Nama Kategori (Inggris)</label>
                <button type="button" class="btn btn-sm" id="cat-auto-translate-btn" style="padding:4px 10px;font-size:0.72rem;">🌐 Terjemahkan Otomatis (ID → EN)</button>
              </div>
              <input name="name_en" class="text-input" placeholder="Contoh: Political Ecology / Animal Sketches">
            </div>
            <div class="form-group">
              <label>Deskripsi (Indonesia)</label>
              <textarea name="description" class="textarea-input" rows="2" placeholder="Contoh: Bahas tentang seputar Agama"></textarea>
            </div>
            <div class="form-group">
              <label>Deskripsi (Inggris)</label>
              <textarea name="description_en" class="textarea-input" rows="2" placeholder="Contoh: Discussions and archives about religion"></textarea>
              <small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.72rem;">
                Isi manual atau klik <strong>Terjemahkan Otomatis (ID → EN)</strong> di atas agar tampil dalam bahasa Inggris di /koleksi mode EN.
              </small>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="submit" class="btn btn-primary" id="cat-submit-btn">Simpan Kategori</button>
              <button type="button" class="btn hidden" id="cat-cancel-edit">Batal Edit</button>
            </div>
          </form>
        </div>

        <div style="display:flex;flex-direction:column;gap:18px;">
          ${master ? renderGroupTable('Urutan Kategori Buku (Beranda)', 'book', bookCats) : ''}
          ${master ? renderGroupTable('Urutan Genre / Kategori Film', 'film', filmCats) : ''}
          ${renderGroupTable('Urutan Kategori Sketsa Mewarnai (JPG)', 'sketch', sketchCats)}
        </div>
      </div>
    `;

    const form = document.getElementById('create-cat-form');
    const cancelBtn = document.getElementById('cat-cancel-edit');
    const heading = document.getElementById('cat-form-heading');
    const autoTranslateBtn = document.getElementById('cat-auto-translate-btn');

    if (autoTranslateBtn) {
      autoTranslateBtn.addEventListener('click', async () => {
        const nameId = form.elements.name.value.trim();
        const descId = form.elements.description.value.trim();
        if (!nameId && !descId) {
          showToast('Isi Nama Kategori atau Deskripsi (Indonesia) terlebih dahulu.');
          return;
        }
        const origLabel = autoTranslateBtn.textContent;
        autoTranslateBtn.disabled = true;
        autoTranslateBtn.textContent = '⏳ Menerjemahkan...';
        try {
          const [nameRes, descRes] = await Promise.all([
            nameId ? api.adminTranslate(nameId, 'id', 'en') : Promise.resolve({ translated: '' }),
            descId ? api.adminTranslate(descId, 'id', 'en') : Promise.resolve({ translated: '' }),
          ]);
          if (nameRes?.translated) form.elements.name_en.value = nameRes.translated;
          if (descRes?.translated) form.elements.description_en.value = descRes.translated;
          showToast('Terjemahan otomatis (ID → EN) berhasil! Silakan tinjau lalu klik Simpan Kategori.');
        } catch (err) {
          showToast(err.message || 'Gagal menerjemahkan otomatis.');
        } finally {
          autoTranslateBtn.disabled = false;
          autoTranslateBtn.textContent = origLabel;
        }
      });
    }

    function syncGroupRowStates(groupType, markDirty = true) {
      const tbody = host.querySelector(`.cat-sortable-list[data-group="${groupType}"]`);
      if (!tbody) return;
      const rows = Array.from(tbody.querySelectorAll('tr[data-cat-id]'));
      rows.forEach((tr, idx) => {
        const posEl = tr.querySelector('.cat-row-pos');
        if (posEl) posEl.textContent = `${idx + 1}.`;
        const upBtn = tr.querySelector('.move-cat-btn[data-dir="-1"]');
        const downBtn = tr.querySelector('.move-cat-btn[data-dir="1"]');
        if (upBtn) upBtn.disabled = idx === 0;
        if (downBtn) downBtn.disabled = idx === rows.length - 1;
      });
      if (markDirty) {
        const saveBtn = host.querySelector(`.cat-save-order-btn[data-group="${groupType}"]`);
        const resetBtn = host.querySelector(`.cat-reset-order-btn[data-group="${groupType}"]`);
        const statusEl = host.querySelector(`.cat-order-status[data-group="${groupType}"]`);
        if (saveBtn) saveBtn.disabled = false;
        if (resetBtn) resetBtn.classList.remove('hidden');
        if (statusEl) statusEl.textContent = 'Ada perubahan urutan belum disimpan';
      }
    }

    async function persistGroupOrder(groupType, ids) {
      const saveBtn = host.querySelector(`.cat-save-order-btn[data-group="${groupType}"]`);
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Menyimpan...';
      }
      try {
        await api.adminReorderCategories(ids);
        showToast('Urutan kategori berhasil disimpan.');
        await loadCmsData();
        renderDashboard();
      } catch (err) {
        showToast(err.message);
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Simpan Urutan';
        }
      }
    }

    // Arrow buttons (↑ / ↓) reordering in-place without jumping scroll
    host.querySelectorAll('.move-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const group = btn.getAttribute('data-group');
        const dir = Number(btn.getAttribute('data-dir'));
        const row = btn.closest('tr[data-cat-id]');
        if (!row) return;
        if (dir < 0 && row.previousElementSibling) {
          row.previousElementSibling.before(row);
        } else if (dir > 0 && row.nextElementSibling) {
          row.nextElementSibling.after(row);
        } else {
          return;
        }
        syncGroupRowStates(group, true);
      });
    });

    // Drag & Drop row reordering per group (handled on tbody so dropping anywhere on row works)
    let draggedRow = null;
    let movedDuringDrag = false;
    host.querySelectorAll('.cat-sortable-list tr[draggable="true"]').forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        draggedRow = row;
        movedDuringDrag = false;
        row.style.opacity = '0.45';
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.getAttribute('data-cat-id') || '');
      });
      row.addEventListener('dragend', () => {
        const group = row.getAttribute('data-group');
        row.style.opacity = '';
        draggedRow = null;
        if (movedDuringDrag && group) {
          syncGroupRowStates(group, true);
        }
        movedDuringDrag = false;
      });
    });

    host.querySelectorAll('.cat-sortable-list').forEach((tbody) => {
      const group = tbody.getAttribute('data-group');
      tbody.addEventListener('dragover', (e) => {
        if (!draggedRow || draggedRow.getAttribute('data-group') !== group) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const targetRow = e.target.closest('tr[data-cat-id]');
        if (!targetRow || targetRow === draggedRow || targetRow.getAttribute('data-group') !== group) return;
        const rect = targetRow.getBoundingClientRect();
        const after = e.clientY > rect.top + rect.height / 2;
        if (after) {
          if (targetRow.nextElementSibling !== draggedRow) {
            targetRow.after(draggedRow);
            movedDuringDrag = true;
          }
        } else if (targetRow.previousElementSibling !== draggedRow) {
          targetRow.before(draggedRow);
          movedDuringDrag = true;
        }
      });
      tbody.addEventListener('drop', (e) => {
        if (!draggedRow || draggedRow.getAttribute('data-group') !== group) return;
        e.preventDefault();
        movedDuringDrag = false;
        syncGroupRowStates(group, true);
      });
    });

    // Explicit Save Order & Cancel buttons
    host.querySelectorAll('.cat-save-order-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const group = btn.getAttribute('data-group');
        const tbody = host.querySelector(`.cat-sortable-list[data-group="${group}"]`);
        if (!tbody) return;
        const newIds = Array.from(tbody.querySelectorAll('tr[data-cat-id]')).map((tr) =>
          Number(tr.getAttribute('data-cat-id'))
        );
        if (newIds.length > 0) persistGroupOrder(group, newIds);
      });
    });

    host.querySelectorAll('.cat-reset-order-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        renderDashboard();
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
        form.elements.description_en.value = cat.description_en || '';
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
        description_en: fd.get('description_en') || '',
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
    const globalMaxMb = state.dashboard.settings.global_max_upload_mb || maxMb;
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
              <input id="max-upload-input" name="max_upload_mb" type="number" min="1" max="250" class="text-input" value="${globalMaxMb}">
            </div>
            <button type="submit" class="btn btn-sm">${L('Simpan Batas Upload', 'Save Upload Limit')}</button>
          </form>

          <hr style="border:none;border-top:1px solid var(--border);margin:24px 0;">

          ${(() => {
            const authOn = state.dashboard?.settings?.auth_enabled !== false;
            return `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <h3 style="margin:0;">${L('Verifikasi 2FA Global (Authenticator)', 'Global 2FA Verification (Authenticator)')}</h3>
                <span class="status-badge ${authOn ? 'status-publik' : 'status-tersembunyi'}">
                  ${authOn ? L('2FA AKTIF', '2FA ENFORCED') : L('2FA DINONAKTIFKAN', '2FA PAUSED')}
                </span>
              </div>
              <p style="color:var(--text-muted);font-size:0.82rem;margin:0 0 12px;">
                ${L(
                  'Login email & password tetap aktif. Nonaktifkan 2FA global sementara jika ada akun Child yang lupa kode Authenticator agar mereka tetap bisa masuk dan mengatur ulang 2FA-nya.',
                  'Email & password login always stays active. Temporarily pause global 2FA if a Child account lost their Authenticator access so they can still sign in.'
                )}
              </p>
              <button type="button" class="btn btn-sm ${authOn ? 'btn-danger' : 'btn-primary'}" id="toggle-auth-enabled-btn">
                ${authOn ? L('Nonaktifkan 2FA Global Sementara', 'Pause Global 2FA Temporarily') : L('Aktifkan 2FA Global Kembali', 'Re-enable Global 2FA')}
              </button>
            `;
          })()}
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
                    ${a.max_upload_mb ? `<span class="status-badge status-draft">PDF ${Number(a.max_upload_mb)} MB</span>` : ''}
                    ${a.totp_enabled ? `<span class="status-badge status-publik">2FA ${L('AKTIF', 'ON')}</span>` : ''}
                  </div>
                </div>

                <div class="account-item-footer">
                  <span class="account-item-stats">
                    📚 ${a.books_uploaded || 0} ${L('Buku', 'Books')} &nbsp;•&nbsp; 🎬 ${a.films_uploaded || 0} ${L('Film', 'Films')}
                  </span>
                  <div class="account-item-actions">
                    <button type="button" class="btn btn-sm edit-acc-btn" data-id="${a.id}">${L('Edit', 'Edit')}</button>
                    ${a.totp_enabled ? `<button type="button" class="btn btn-sm reset-2fa-acc-btn" data-id="${a.id}" data-name="${esc(a.name)}">${L('Nonaktifkan 2FA', 'Disable 2FA')}</button>` : ''}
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
                  <label>${L('Batas Ukuran Upload PDF (MB — opsional)', 'PDF Upload Size Limit (MB — optional)')}</label>
                  <input name="max_upload_mb" type="number" min="1" max="250" class="text-input" value="${acc.max_upload_mb ? Number(acc.max_upload_mb) : ''}" placeholder="${L(`Ikuti global (${globalMaxMb} MB)`, `Follow global (${globalMaxMb} MB)`)}">
                  <small style="color:var(--text-muted);font-size:0.74rem;">${L(`Kosongkan untuk mengikuti batas global (${globalMaxMb} MB). Maks. 250 MB.`, `Leave blank to follow global limit (${globalMaxMb} MB). Max 250 MB.`)}</small>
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
                ${
                  acc.totp_enabled
                    ? `<div class="form-group" style="justify-content:center;">
                         <label style="display:flex;align-items:center;gap:8px;font-weight:600;color:var(--accent);">
                           <input type="checkbox" name="remove_2fa" value="1"> Nonaktifkan &amp; hapus 2FA (Authenticator) akun ini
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
              <div class="form-grid-2">
                <div class="form-group">
                  <label>URL Instagram (Opsional)</label>
                  <input name="instagram_url" type="text" maxlength="200" class="text-input" value="${esc(acc.instagram_url || '')}" placeholder="https://instagram.com/namakolektif">
                </div>
                <div class="form-group">
                  <label>URL Threads (Opsional)</label>
                  <input name="threads_url" type="text" maxlength="200" class="text-input" value="${esc(acc.threads_url || '')}" placeholder="https://www.threads.net/@namakolektif">
                </div>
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

    const toggleAuthBtn = document.getElementById('toggle-auth-enabled-btn');
    if (toggleAuthBtn) {
      toggleAuthBtn.addEventListener('click', async () => {
        const currentlyOn = state.dashboard?.settings?.auth_enabled !== false;
        const ok = await showConfirmDialog({
          title: currentlyOn
            ? L('Nonaktifkan 2FA Global Sementara?', 'Pause Global 2FA Temporarily?')
            : L('Aktifkan 2FA Global Kembali?', 'Re-enable Global 2FA?'),
          message: currentlyOn
            ? L(
                'Email & password tetap wajib untuk login, tetapi kode 6 digit Authenticator akan dilewati sementara agar akun yang lupa 2FA tetap bisa login.',
                'Email & password login stays enforced, while 6-digit Authenticator codes will be skipped so accounts locked out of 2FA can sign in.'
              )
            : L(
                'Aktifkan kembali kewajiban kode 6 digit Authenticator bagi akun yang menyalakan 2FA?',
                'Re-enable 6-digit Authenticator verification for accounts that have 2FA enabled?'
              ),
          confirmText: currentlyOn ? L('Ya, Nonaktifkan 2FA Global', 'Yes, Pause Global 2FA') : L('Ya, Aktifkan 2FA', 'Yes, Enable 2FA'),
        });
        if (!ok) return;
        try {
          const res = await api.adminSetAuthEnabled(!currentlyOn);
          showToast(res.message);
          await init();
        } catch (err) {
          showToast(err.message);
        }
      });
    }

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

    host.querySelectorAll('.reset-2fa-acc-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-name');
        const ok = await showConfirmDialog({
          title: L('Reset 2FA (Authenticator) Akun', 'Reset Account 2FA (Authenticator)'),
          message: L(
            `Matikan dan hapus kunci Authenticator (2FA) untuk akun "${name}"? Pengguna bisa login ulang hanya dengan email & password, lalu mengatur 2FA baru jika diinginkan.`,
            `Disable and clear Authenticator (2FA) for "${name}"? The user can sign in with email & password again.`
          ),
          confirmText: L('Reset 2FA', 'Reset 2FA'),
        });
        if (!ok) return;
        try {
          const res = await api.adminResetAccount2FA(btn.getAttribute('data-id'));
          showToast(res.message);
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
              <input id="ap-name" name="site_name" class="text-input" required value="${esc(b.site_name || 'Pustaka Jaringan')}">
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label for="ap-tag">${L('Tagline Header (ID)', 'Header Tagline (ID)')}</label>
                <input id="ap-tag" name="site_tagline" class="text-input" value="${esc(b.site_tagline || '')}">
              </div>
              <div class="form-group">
                <label for="ap-tag-en">${L('Tagline Header (EN)', 'Header Tagline (EN)')}</label>
                <input id="ap-tag-en" name="site_tagline_en" class="text-input" value="${esc(b.site_tagline_en || 'Street Library Network Digital Archive')}">
              </div>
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

            <div class="form-grid-2">
              <div class="form-group">
                <label for="ap-ann">${L('Banner Pengumuman Atas (ID, Opsional)', 'Top Announcement Banner (ID, Optional)')}</label>
                <input id="ap-ann" name="header_announcement" class="text-input" value="${esc(b.header_announcement || '')}" placeholder="${L('Contoh: Kirim arsip buku/zine ke kolektif kami...', 'e.g., Open call for independent zines...')}">
              </div>
              <div class="form-group">
                <label for="ap-ann-en">${L('Banner Pengumuman Atas (EN, Opsional)', 'Top Announcement Banner (EN, Optional)')}</label>
                <input id="ap-ann-en" name="header_announcement_en" class="text-input" value="${esc(b.header_announcement_en || '')}" placeholder="e.g., Open call for independent zines &amp; films...">
              </div>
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
              <label style="display:flex;align-items:center;gap:8px;font-weight:600;">
                <input type="checkbox" id="ap-show-portal" ${b.header_show_portal !== false ? 'checked' : ''}>
                ${L('Tampilkan tombol Portal Pengelola di Header', 'Show CMS Portal button in Header')}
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
            <h2>${L('Tampilan Footer (3 Kolom Zine)', 'Footer Settings (3-Column Zine)')}</h2>
            <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
              ${L('Atur judul, subjudul, deskripsi manifesto, badge stempel, teks kredit bawah, pita linocut, statistik jejaring, serta tautan tambahan.', 'Configure footer brand, subtitle, manifesto, stamp badge, credit line, linocut ribbon, live stats, and extra links.')}
            </p>

            <div class="form-group">
              <label for="ap-fbrand">${L('Judul Footer', 'Footer Brand Title')}</label>
              <input id="ap-fbrand" name="footer_brand" class="text-input" value="${esc(b.footer_brand || b.site_name || 'Pustaka Jaringan')}">
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label for="ap-fsub">${L('Subjudul Footer (ID)', 'Footer Subtitle (ID)')}</label>
                <input id="ap-fsub" name="footer_subbrand" class="text-input" value="${esc(b.footer_subbrand || 'Ruang Arsip Digital & Kolektif Literasi Terbuka')}">
              </div>
              <div class="form-group">
                <label for="ap-fsub-en">${L('Subjudul Footer (EN)', 'Footer Subtitle (EN)')}</label>
                <input id="ap-fsub-en" name="footer_subbrand_en" class="text-input" value="${esc(b.footer_subbrand_en || 'Open Digital Archive & Literacy Collective')}">
              </div>
            </div>

            <div class="form-group">
              <label for="ap-fdesc">${L('Deskripsi / Manifesto Footer (ID)', 'Footer Manifesto (ID)')}</label>
              <textarea id="ap-fdesc" name="footer_desc" class="textarea-input" rows="3">${esc(b.footer_desc || '')}</textarea>
            </div>

            <div class="form-group">
              <label for="ap-fdesc-en">${L('Deskripsi / Manifesto Footer (EN)', 'Footer Manifesto (EN)')}</label>
              <textarea id="ap-fdesc-en" name="footer_desc_en" class="textarea-input" rows="3">${esc(b.footer_desc_en || '')}</textarea>
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label for="ap-fstamp">${L('Teks Stempel / Badge Manifesto (ID)', 'Manifesto Stamp Badge (ID)')}</label>
                <input id="ap-fstamp" name="footer_stamp" class="text-input" value="${esc(b.footer_stamp || 'Dirawat dengan cinta, bukan milik negara')}">
              </div>
              <div class="form-group">
                <label for="ap-fstamp-en">${L('Teks Stempel / Badge Manifesto (EN)', 'Manifesto Stamp Badge (EN)')}</label>
                <input id="ap-fstamp-en" name="footer_stamp_en" class="text-input" value="${esc(b.footer_stamp_en || 'Cared for with love, not state-owned')}">
              </div>
            </div>

            <div class="form-group">
              <label for="ap-fcopy">${L('Teks Kredit / Bottom Bar (ID)', 'Bottom Credit Line (ID)')}</label>
              <input id="ap-fcopy" name="footer_copyright" class="text-input" value="${esc(b.footer_copyright || '© Pustaka Jaringan — Dari Jalanan untuk Pengetahuan Publik. Bebas digandakan dan disebarluaskan untuk kepentingan non-komersial.')}">
            </div>

            <div class="form-group">
              <label for="ap-fcopy-en">${L('Teks Kredit / Bottom Bar (EN)', 'Bottom Credit Line (EN)')}</label>
              <input id="ap-fcopy-en" name="footer_copyright_en" class="text-input" value="${esc(b.footer_copyright_en || '© Pustaka Jaringan — From the Streets for Public Knowledge. Free to copy and share for non-commercial purposes.')}">
            </div>

            <div class="form-group" style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;background:var(--bg-subtle);border:1px solid var(--border);">
              <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin:0;">
                <input type="checkbox" id="ap-show-ribbon" ${b.footer_show_ribbon !== false ? 'checked' : ''}>
                ${L('Tampilkan pita grafis linocut di atas Footer', 'Show decorative linocut ribbon above Footer')}
              </label>
              <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin:0;">
                <input type="checkbox" id="ap-show-stats" ${b.footer_show_stats !== false ? 'checked' : ''}>
                ${L('Tampilkan 3 kartu statistik live (Kolektif, Buku, Film) di Footer', 'Show 3 live stat cards (Collectives, Books, Films) in Footer')}
              </label>
            </div>

            <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <label style="margin:0;">${L('Tautan Tambahan di Kolom Jelajahi (Opsional)', 'Extra Links in Explore Column (Optional)')}</label>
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
      fd.set('header_show_portal', document.getElementById('ap-show-portal').checked ? '1' : '0');
      fd.set('footer_show_ribbon', document.getElementById('ap-show-ribbon').checked ? '1' : '0');
      fd.set('footer_show_stats', document.getElementById('ap-show-stats').checked ? '1' : '0');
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
    const defaultJoinTitle = 'Gabung Jejaring';
    const defaultJoinText =
      'Punya koleksi perpustakaan jalanan atau film independen yang ingin didigitalisasi? Kirim pesan ke email kami untuk mulai mengelola arsip bersama.';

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

        <div class="panel-card">
          <h2>${L('Bagian 3 — Kartu Sidebar "Gabung Jejaring"', 'Section 3 — "Join the Network" Sidebar Card')}</h2>
          <p style="color:var(--text-muted);margin-top:-6px;font-size:0.86rem;">
            ${L('Ajakan kolaborasi untuk kolektif baru. Alamat email otomatis mengambil dari Email Redaksi di atas.', 'Collaboration invitation for new collectives. Contact email automatically syncs from Editorial Email above.')}
          </p>
          <div class="form-group">
            <label for="ab-join-title">${L('Judul Kartu Gabung Jejaring', 'Join Network Card Title')}</label>
            <input id="ab-join-title" name="about_join_title" maxlength="80" class="text-input" value="${esc(b.about_join_title || defaultJoinTitle)}">
          </div>
          <div class="form-group">
            <label for="ab-join-text">${L('Teks Ajakan Gabung Jejaring', 'Join Network Invitation Text')}</label>
            <textarea id="ab-join-text" name="about_join_text" maxlength="500" class="textarea-input" rows="3">${esc(b.about_join_text || defaultJoinText)}</textarea>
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
          about_join_title: fd.get('about_join_title'),
          about_join_text: fd.get('about_join_text'),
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

      ${
        isMaster()
          ? `
        <div class="panel-card" style="margin-top:20px;">
          <h2 style="margin-bottom:6px;">${L('Kontrol & Reset Statistik (Khusus Master)', 'Statistics Reset Control (Master Only)')}</h2>
          <p style="color:var(--text-muted);margin:0 0 14px;font-size:0.86rem;">
            ${L(
              'Gunakan untuk mereset angka dilihat/pembaca/unduhan ke 0 sebelum rilis produksi. Untuk mengatur angka per buku atau film secara spesifik, klik tombol "Statistik" di tab Kelola Buku atau Kelola Film. Semua perubahan otomatis tercatat di Log Aktivitas.',
              'Reset views/readers/downloads to 0 before going live. To edit numbers for an individual book or film, click "Stats" inside Manage Books or Manage Films. Every action is recorded in Activity Log.'
            )}
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm bulk-reset-stats-btn" data-target="books">${L('Reset Statistik Semua Buku', 'Reset All Book Stats')}</button>
            <button type="button" class="btn btn-sm bulk-reset-stats-btn" data-target="films">${L('Reset Statistik Semua Film', 'Reset All Film Stats')}</button>
            <button type="button" class="btn btn-danger btn-sm bulk-reset-stats-btn" data-target="all">${L('Reset Semua Statistik (Buku & Film)', 'Reset All Stats (Books & Films)')}</button>
          </div>
        </div>
      `
          : ''
      }
    `;

    host.querySelectorAll('.bulk-reset-stats-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const target = btn.getAttribute('data-target');
        const label =
          target === 'books'
            ? L('Semua Buku', 'All Books')
            : target === 'films'
            ? L('Semua Film', 'All Films')
            : L('Semua Buku & Film', 'All Books & Films');
        const ok = await showConfirmDialog({
          title: L(`Reset Statistik (${label})`, `Reset Statistics (${label})`),
          message: L(
            `Yakin ingin mereset angka dilihat, pembaca, unduhan, dan dibagikan untuk ${label} menjadi 0? Aksi ini akan tercatat di Log Aktivitas.`,
            `Reset views, readers, downloads, and shares for ${label} to 0? This action will be recorded in the Activity Log.`
          ),
          confirmText: L('Ya, Reset ke 0', 'Yes, Reset to 0'),
        });
        if (!ok) return;
        try {
          const res = await api.adminResetAllStats(target);
          showToast(res.message);
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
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
            <div class="form-grid-2">
              <div class="form-group">
                <label for="sp-instagram">${L('URL Instagram (Opsional)', 'Instagram URL (Optional)')}</label>
                <input id="sp-instagram" name="instagram_url" type="text" maxlength="200" class="text-input" value="${esc(admin.instagram_url || '')}" placeholder="https://instagram.com/namakolektif">
              </div>
              <div class="form-group">
                <label for="sp-threads">${L('URL Threads (Opsional)', 'Threads URL (Optional)')}</label>
                <input id="sp-threads" name="threads_url" type="text" maxlength="200" class="text-input" value="${esc(admin.threads_url || '')}" placeholder="https://www.threads.net/@namakolektif">
              </div>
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

  // =========================================================================
  // TAB 4B: KELOLA SKETSA MEWARNAI JPG (MASTER & CHILD)
  // =========================================================================
  function renderSketchesTab(host) {
    const sketchCats = state.categories.filter((c) => c.type === 'sketch');
    host.innerHTML = `
      <div class="panel-card">
        <form id="admin-sketch-filter-form" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-bottom:16px;">
          <input id="admin-sketch-search" type="search" class="text-input" style="flex:1;min-width:220px;" placeholder="${L('Cari judul sketsa, ilustrator, kategori...', 'Search sketch title, artist, category...')}" value="${esc(state.searchQuery)}">
          <select id="admin-sketch-status-filter" class="select-input">
            <option value="">${L('Semua Status', 'All Statuses')}</option>
            <option value="publik" ${state.statusFilter === 'publik' ? 'selected' : ''}>Publik</option>
            <option value="draft" ${state.statusFilter === 'draft' ? 'selected' : ''}>Draft</option>
            <option value="tersembunyi" ${state.statusFilter === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
          </select>
          <button type="submit" class="btn btn-sm">${L('Terapkan', 'Apply')}</button>
          ${state.searchQuery || state.statusFilter ? `<button type="button" class="btn btn-sm" id="admin-sketch-filter-reset">Reset</button>` : ''}
        </form>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>${L('Sketsa JPG', 'JPG Sketch')}</th><th>${L('Kategori', 'Category')}</th><th>${L('Pengunggah', 'Uploader')}</th><th>${L('Dilihat / Unduh', 'Views / DL')}</th><th>Status</th><th>${L('Aksi', 'Action')}</th></tr>
            </thead>
            <tbody>
              ${
                state.sketches.length === 0
                  ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">${L('Belum ada sketsa mewarnai.', 'No coloring sketches found.')}</td></tr>`
                  : state.sketches
                      .map(
                        (sk) => `
                <tr>
                  <td>
                    <div style="display:flex;gap:10px;align-items:center;">
                      <img src="${esc(sk.image_path)}" alt="${esc(sk.title)}" style="width:52px;height:40px;object-fit:contain;background:#fff;border:1px solid var(--border);flex-shrink:0;">
                      <div>
                        <strong>${esc(sk.title)}</strong><br>
                        <small style="color:var(--text-muted);">${esc(sk.artist || '-')}</small>
                      </div>
                    </div>
                  </td>
                  <td>${esc(sk.category_name || '-')}</td>
                  <td style="font-size:0.82rem;">${esc(sk.uploaded_by || '-')}</td>
                  <td style="font-family:var(--font-mono);font-size:0.8rem;">👁 ${sk.views || 0} / ⬇ ${sk.downloads || 0}</td>
                  <td>
                    <select class="select-input sketch-status-sel" data-id="${sk.id}" style="padding:5px 8px;font-size:0.8rem;">
                      <option value="publik" ${sk.status === 'publik' ? 'selected' : ''}>Publik</option>
                      <option value="draft" ${sk.status === 'draft' ? 'selected' : ''}>Draft</option>
                      <option value="tersembunyi" ${sk.status === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
                    </select>
                  </td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-sm edit-sketch-btn" data-id="${sk.id}">Edit</button>
                      <button type="button" class="btn btn-danger btn-sm del-sketch-btn" data-id="${sk.id}" data-title="${esc(sk.title)}">${L('Hapus', 'Delete')}</button>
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
      <div id="edit-sketch-container"></div>
    `;

    document.getElementById('admin-sketch-filter-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      state.searchQuery = document.getElementById('admin-sketch-search').value.trim();
      state.statusFilter = document.getElementById('admin-sketch-status-filter').value;
      await loadCmsData();
      renderDashboard();
    });

    const resetBtn = document.getElementById('admin-sketch-filter-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        state.searchQuery = '';
        state.statusFilter = '';
        await loadCmsData();
        renderDashboard();
      });
    }

    host.querySelectorAll('.sketch-status-sel').forEach((sel) => {
      sel.addEventListener('change', async () => {
        try {
          await api.adminUpdateSketchStatus(sel.getAttribute('data-id'), sel.value);
          showToast(L('Status sketsa diperbarui.', 'Sketch status updated.'));
          await loadCmsData();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.edit-sketch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sk = state.sketches.find((x) => x.id === Number(btn.getAttribute('data-id')));
        if (!sk) return;
        const target = document.getElementById('edit-sketch-container');
        target.innerHTML = `
          <div class="panel-card" style="border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
              <h3 style="margin:0;">Edit Sketsa: ${esc(sk.title)}</h3>
              <button type="button" class="btn btn-sm" id="close-edit-sketch">Tutup</button>
            </div>
            <form id="edit-sketch-form">
              <div class="form-grid-2">
                <div class="form-group"><label>Judul *</label><input name="title" maxlength="160" class="text-input" required value="${esc(sk.title)}"></div>
                <div class="form-group"><label>Ilustrator / Kolektif</label><input name="artist" maxlength="100" class="text-input" value="${esc(sk.artist || '')}"></div>
                <div class="form-group">
                  <label>Kategori Sketsa Mewarnai</label>
                  <select name="category_id" class="select-input">
                    <option value="">-- Pilih Kategori --</option>
                    ${sketchCats.map((c) => `<option value="${c.id}" ${c.id === sk.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label>Status</label>
                  <select name="status" class="select-input">
                    <option value="publik" ${sk.status === 'publik' ? 'selected' : ''}>Publik</option>
                    <option value="draft" ${sk.status === 'draft' ? 'selected' : ''}>Draft</option>
                    <option value="tersembunyi" ${sk.status === 'tersembunyi' ? 'selected' : ''}>Tersembunyi</option>
                  </select>
                </div>
                <div class="form-group"><label>${L('Ganti Gambar JPG / PNG (Opsional — otomatis dikompres, maks. 5 MB)', 'Replace JPG / PNG Image (Optional — auto-compressed, max 5 MB)')}</label><input id="edit-sketch-file" name="sketchImage" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" class="text-input" data-no-editor="1"></div>
              </div>
              <div class="form-group"><label>Deskripsi</label><textarea name="description" class="textarea-input" rows="3">${esc(sk.description || '')}</textarea></div>
              <button type="submit" class="btn btn-primary">${L('Simpan Perubahan Sketsa', 'Save Sketch Changes')}</button>
            </form>
          </div>
        `;
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        attachSearchableCategorySelects(target);
        document.getElementById('close-edit-sketch').addEventListener('click', () => (target.innerHTML = ''));
        document.getElementById('edit-sketch-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const form = e.currentTarget;
            const fd = new FormData(form);
            const editFile = document.getElementById('edit-sketch-file')?.files?.[0];
            if (editFile) {
              const compressed = await compressSketchJpg(editFile, 5 * 1024 * 1024);
              if (compressed.file.size > 5 * 1024 * 1024) {
                throw new Error(L('Ukuran sketsa melebihi batas maksimal 5 MB.', 'Sketch image exceeds 5 MB limit.'));
              }
              fd.set('sketchImage', compressed.file, compressed.file.name);
            }
            await api.adminUpdateSketch(sk.id, fd);
            showToast(L('Sketsa mewarnai diperbarui.', 'Coloring sketch updated.'));
            await loadCmsData();
            renderDashboard();
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    });

    host.querySelectorAll('.del-sketch-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Sketsa Mewarnai', 'Delete Coloring Sketch'),
          message: L(`Hapus permanen "${btn.getAttribute('data-title')}"?`, `Permanently delete "${btn.getAttribute('data-title')}"?`),
          confirmText: L('Hapus Sketsa', 'Delete Sketch'),
        });
        if (!ok) return;
        try {
          await api.adminDeleteSketch(btn.getAttribute('data-id'));
          showToast(L('Sketsa dihapus.', 'Sketch deleted.'));
          await loadCmsData();
          renderDashboard();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // =========================================================================
  // TAB 5B: KONTROL TAMPILAN DETAIL KOLEKTIF (MASTER & CHILD)
  // =========================================================================
  async function renderCollectiveControlTab(host) {
    host.innerHTML = `<div class="panel-card"><p style="color:var(--text-muted);margin:0;">${L('Memuat pengaturan tampilan kolektif...', 'Loading collective display settings...')}</p></div>`;
    let data;
    try {
      data = await api.adminGetCollectiveControl();
    } catch (err) {
      mountZineErrorAlert(host, {
        error: err,
        compact: true,
        onRetry: () => renderCollectiveControlTab(host),
      });
      return;
    }

    const typeLabels = {
      book: L('📚 Buku', '📚 Book'),
      film: L('🎬 Film', '🎬 Film'),
      sketch: L('🎨 Sketsa', '🎨 Sketch'),
    };
    const pool = [
      ...(data.books || []).map((b) => ({ type: 'book', id: b.id, title: b.title, meta: b.author || '', thumb: b.cover_path || '' })),
      ...(data.films || []).map((f) => ({ type: 'film', id: f.id, title: f.title, meta: f.director || '', thumb: f.poster_path || f.thumbnail_url || '' })),
      ...(data.sketches || []).map((sk) => ({ type: 'sketch', id: sk.id, title: sk.title, meta: sk.artist || '', thumb: sk.image_path || '' })),
    ];
    const poolMap = new Map(pool.map((item) => [`${item.type}:${item.id}`, item]));

    let pinnedOrder = (Array.isArray(data.featured_order) ? data.featured_order : [])
      .map((entry) => poolMap.get(`${entry.type}:${entry.id}`))
      .filter(Boolean);
    const pinnedSet = new Set(pinnedOrder.map((x) => `${x.type}:${x.id}`));

    function renderCollectiveUi() {
      const unpinned = pool.filter((x) => !pinnedSet.has(`${x.type}:${x.id}`));
      host.innerHTML = `
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
            <div>
              <h2 style="margin:0 0 4px;">${L('Kontrol Tampilan Detail Kolektif', 'Collective Page Display Control')}</h2>
              <p style="margin:0;color:var(--text-muted);font-size:0.86rem;">
                ${L(
                  'Pilih konten unggulan dan atur urutannya (seret/drag atau tombol ↑ ↓) agar tampil paling awal di halaman publik kolektif Anda.',
                  'Pin featured items and reorder them (drag or ↑ ↓ buttons) so they appear first on your public collective page.'
                )}
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a href="/kolektif/${encodeURIComponent(data.collective_name)}" data-link class="btn btn-sm">
                ${L('Lihat Halaman Publik', 'View Public Page')} →
              </a>
              <button type="button" class="btn btn-primary btn-sm" id="save-collective-order-btn">
                ${L('Simpan Perubahan', 'Save Changes')}
              </button>
            </div>
          </div>

          <h3 style="margin:12px 0 8px;">★ ${L('Konten Unggulan (Tampil Paling Awal di Halaman Kolektif)', 'Featured Items (Shown First on Collective Page)')} (${pinnedOrder.length})</h3>
          <div class="collective-control-list" id="cc-pinned-list">
            ${
              pinnedOrder.length === 0
                ? `<div class="empty-state" style="padding:20px;">${L('Belum ada item unggulan yang disematkan. Centang item di bawah untuk menampilkannya paling awal.', 'No pinned items yet. Pin any published item below to show it first.')}</div>`
                : pinnedOrder
                    .map(
                      (item, idx) => `
                  <div class="collective-control-row" draggable="true" data-cc-idx="${idx}">
                    <div class="collective-row-left">
                      <span title="${L('Seret untuk mengurutkan', 'Drag to reorder')}" style="cursor:grab;color:var(--text-faint);font-size:1.1rem;">⠿</span>
                      <span class="mono" style="min-width:22px;font-weight:700;">#${idx + 1}</span>
                      ${item.thumb ? `<img src="${esc(item.thumb)}" alt="" class="collective-row-thumb">` : ''}
                      <div>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <span class="tag-pill">${typeLabels[item.type]}</span>
                          <strong>${esc(item.title)}</strong>
                        </div>
                        ${item.meta ? `<small style="color:var(--text-muted);">${esc(item.meta)}</small>` : ''}
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <button type="button" class="btn btn-sm cc-move-btn" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
                      <button type="button" class="btn btn-sm cc-move-btn" data-idx="${idx}" data-dir="1" ${idx === pinnedOrder.length - 1 ? 'disabled' : ''}>↓</button>
                      <button type="button" class="btn btn-danger btn-sm cc-unpin-btn" data-key="${item.type}:${item.id}">${L('Lepas', 'Unpin')}</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>

          <h3 style="margin:22px 0 8px;">${L('Arsip Terbit Lainnya Milik Kolektif', 'Other Published Collective Archives')} (${unpinned.length})</h3>
          <div class="collective-control-list">
            ${
              unpinned.length === 0
                ? `<p style="color:var(--text-muted);font-size:0.86rem;">${L('Semua arsip terbit sudah disematkan atau belum ada arsip publik.', 'All published archives are pinned or none published yet.')}</p>`
                : unpinned
                    .map(
                      (item) => `
                  <div class="collective-control-row is-unpinned">
                    <div class="collective-row-left">
                      ${item.thumb ? `<img src="${esc(item.thumb)}" alt="" class="collective-row-thumb">` : ''}
                      <div>
                        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                          <span class="tag-pill">${typeLabels[item.type]}</span>
                          <strong>${esc(item.title)}</strong>
                        </div>
                        ${item.meta ? `<small style="color:var(--text-muted);">${esc(item.meta)}</small>` : ''}
                      </div>
                    </div>
                    <button type="button" class="btn btn-sm btn-primary cc-pin-btn" data-key="${item.type}:${item.id}">
                      ★ ${L('Tampilkan di Awal', 'Pin to Top')}
                    </button>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      `;

      host.querySelectorAll('.cc-pin-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-key');
          const item = poolMap.get(key);
          if (!item || pinnedSet.has(key)) return;
          pinnedOrder.push(item);
          pinnedSet.add(key);
          renderCollectiveUi();
        });
      });

      host.querySelectorAll('.cc-unpin-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-key');
          pinnedOrder = pinnedOrder.filter((x) => `${x.type}:${x.id}` !== key);
          pinnedSet.delete(key);
          renderCollectiveUi();
        });
      });

      host.querySelectorAll('.cc-move-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-idx'));
          const dir = Number(btn.getAttribute('data-dir'));
          const next = idx + dir;
          if (next < 0 || next >= pinnedOrder.length) return;
          [pinnedOrder[idx], pinnedOrder[next]] = [pinnedOrder[next], pinnedOrder[idx]];
          renderCollectiveUi();
        });
      });

      const listEl = document.getElementById('cc-pinned-list');
      let dragIdx = null;
      listEl?.querySelectorAll('.collective-control-row[draggable="true"]').forEach((row) => {
        row.addEventListener('dragstart', (e) => {
          dragIdx = Number(row.getAttribute('data-cc-idx'));
          row.style.opacity = '0.5';
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        });
        row.addEventListener('dragend', () => {
          row.style.opacity = '';
          dragIdx = null;
        });
        row.addEventListener('dragover', (e) => {
          e.preventDefault();
        });
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          const dropIdx = Number(row.getAttribute('data-cc-idx'));
          if (dragIdx === null || dragIdx === dropIdx) return;
          const [moved] = pinnedOrder.splice(dragIdx, 1);
          pinnedOrder.splice(dropIdx, 0, moved);
          dragIdx = null;
          renderCollectiveUi();
        });
      });

      document.getElementById('save-collective-order-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          const payload = pinnedOrder.map((x) => ({ type: x.type, id: x.id }));
          const res = await api.adminSaveCollectiveControl(payload);
          showToast(res.message);
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }

    renderCollectiveUi();
  }

  // =========================================================================
  // TAB 7C: DONASI & QRIS (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  async function renderDonateCmsTab(host) {
    host.innerHTML = `<div class="panel-card"><p style="color:var(--text-muted);margin:0;">${L('Memuat pengaturan donasi & QRIS...', 'Loading donation & QRIS settings...')}</p></div>`;
    let data;
    try {
      data = await api.adminGetDonations();
    } catch (err) {
      mountZineErrorAlert(host, {
        error: err,
        compact: true,
        onRetry: () => renderDonateCmsTab(host),
      });
      return;
    }

    const donations = Array.isArray(data.donations) ? data.donations : [];
    const formatRp = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID')}`;

    host.innerHTML = `
      <div class="admin-accounts-grid">
        <div class="panel-card">
          <h2>${L('Pengaturan QRIS & Halaman Donasi', 'QRIS & Donation Page Settings')}</h2>
          <form id="donate-settings-form">
            <div class="form-grid-2">
              <div class="form-group">
                <label>${L('Judul Halaman Donasi (ID)', 'Donation Page Title (ID)')}</label>
                <input name="donate_title" maxlength="140" class="text-input" value="${esc(data.title || '')}" placeholder="Dukung Pustaka Jaringan">
              </div>
              <div class="form-group">
                <label>${L('Judul Halaman Donasi (EN)', 'Donation Page Title (EN)')}</label>
                <input name="donate_title_en" maxlength="140" class="text-input" value="${esc(data.title_en || '')}" placeholder="Support Pustaka Jaringan">
              </div>
            </div>
            <div class="form-group">
              <label>${L('Deskripsi Singkat (ID)', 'Short Description (ID)')}</label>
              <textarea name="donate_desc" class="textarea-input" rows="2">${esc(data.description || '')}</textarea>
            </div>
            <div class="form-group">
              <label>${L('Deskripsi Singkat (EN)', 'Short Description (EN)')}</label>
              <textarea name="donate_desc_en" class="textarea-input" rows="2">${esc(data.description_en || '')}</textarea>
            </div>
            <div class="form-grid-2">
              <div class="form-group">
                <label>${L('Catatan di Bawah QRIS (ID)', 'Note Below QRIS (ID)')}</label>
                <input name="donate_qris_note" maxlength="300" class="text-input" value="${esc(data.qris_note || '')}" placeholder="Pindai kode QRIS di atas...">
              </div>
              <div class="form-group">
                <label>${L('Catatan di Bawah QRIS (EN)', 'Note Below QRIS (EN)')}</label>
                <input name="donate_qris_note_en" maxlength="300" class="text-input" value="${esc(data.qris_note_en || '')}" placeholder="Scan the QRIS code above...">
              </div>
            </div>
            <div class="form-group">
              <label>${L('Unggah / Ganti Gambar QRIS (PNG/JPG/WebP)', 'Upload / Replace QRIS Image')}</label>
              <input name="qrisImage" type="file" accept="image/*" class="text-input" data-no-editor="1">
              ${
                data.qris_image
                  ? `<div style="margin-top:10px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
                       <div class="donate-qris-plate" style="max-width:120px;padding:8px;">
                         <img src="${esc(data.qris_image)}" alt="QRIS Saat Ini" style="width:100%;height:auto;display:block;">
                       </div>
                       <label style="display:flex;align-items:center;gap:6px;font-size:0.84rem;">
                         <input type="checkbox" name="remove_qris" value="1"> ${L('Hapus gambar QRIS saat ini', 'Remove current QRIS image')}
                       </label>
                     </div>`
                  : ''
              }
            </div>
            <button type="submit" class="btn btn-primary">${L('Simpan Pengaturan QRIS', 'Save QRIS Settings')}</button>
          </form>
        </div>

        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <h2 style="margin:0;">${L('Catatan Donasi Masuk', 'Incoming Donations Ledger')}</h2>
            <span class="status-badge status-publik">${L('Total', 'Total')}: ${formatRp(data.total_amount)}</span>
          </div>

          <form id="donation-entry-form" style="margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid var(--border);">
            <input type="hidden" name="edit_id" value="">
            <h3 id="donation-form-heading" style="margin:0 0 10px;">${L('Tambah Catatan Donasi Baru', 'Add New Donation Record')}</h3>
            <div class="form-grid-2">
              <div class="form-group">
                <label>${L('Nama Donatur / Kolektif *', 'Donor / Collective Name *')}</label>
                <input name="donor_name" maxlength="100" class="text-input" required placeholder="Anonim / Kolektif Pembaca">
              </div>
              <div class="form-group">
                <label>${L('Nominal (Rp) *', 'Amount (IDR) *')}</label>
                <input name="amount" type="number" min="100" class="text-input" required placeholder="50000">
              </div>
              <div class="form-group">
                <label>${L('Tanggal *', 'Date *')}</label>
                <input name="donation_date" type="date" class="text-input" required value="${new Date().toISOString().slice(0, 10)}">
              </div>
              <div class="form-group">
                <label>${L('Keterangan (Opsional)', 'Note (Optional)')}</label>
                <input name="note" maxlength="200" class="text-input" placeholder="Dukungan server & cetak zine">
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="submit" class="btn btn-primary btn-sm" id="donation-submit-btn">${L('Tambah Donasi', 'Add Donation')}</button>
              <button type="button" class="btn btn-sm hidden" id="donation-cancel-edit">${L('Batal Edit', 'Cancel Edit')}</button>
            </div>
          </form>

          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>${L('Tanggal', 'Date')}</th><th>${L('Donatur', 'Donor')}</th><th>${L('Nominal', 'Amount')}</th><th>${L('Keterangan', 'Note')}</th><th>${L('Aksi', 'Action')}</th></tr></thead>
              <tbody>
                ${
                  donations.length === 0
                    ? `<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:18px;">${L('Belum ada catatan donasi.', 'No donations recorded yet.')}</td></tr>`
                    : donations
                        .map(
                          (d) => `
                    <tr>
                      <td style="font-family:var(--font-mono);white-space:nowrap;">${esc(d.donation_date)}</td>
                      <td><strong>${esc(d.donor_name)}</strong></td>
                      <td style="font-family:var(--font-mono);color:var(--accent);font-weight:700;white-space:nowrap;">${formatRp(d.amount)}</td>
                      <td>${esc(d.note || '-')}</td>
                      <td>
                        <div style="display:flex;gap:6px;">
                          <button type="button" class="btn btn-sm edit-donation-btn" data-id="${d.id}">Edit</button>
                          <button type="button" class="btn btn-danger btn-sm del-donation-btn" data-id="${d.id}">${L('Hapus', 'Delete')}</button>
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
      </div>
    `;

    document.getElementById('donate-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.adminSaveDonateSettings(new FormData(e.currentTarget));
        showToast(res.message);
        renderDonateCmsTab(host);
      } catch (err) {
        showToast(err.message);
      }
    });

    const entryForm = document.getElementById('donation-entry-form');
    const heading = document.getElementById('donation-form-heading');
    const cancelBtn = document.getElementById('donation-cancel-edit');

    host.querySelectorAll('.edit-donation-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = donations.find((d) => d.id === Number(btn.getAttribute('data-id')));
        if (!row) return;
        entryForm.elements.edit_id.value = String(row.id);
        entryForm.elements.donor_name.value = row.donor_name || '';
        entryForm.elements.amount.value = String(row.amount || '');
        entryForm.elements.donation_date.value = row.donation_date || '';
        entryForm.elements.note.value = row.note || '';
        heading.textContent = `${L('Edit Donasi', 'Edit Donation')}: ${row.donor_name}`;
        cancelBtn.classList.remove('hidden');
      });
    });

    cancelBtn.addEventListener('click', () => {
      entryForm.reset();
      entryForm.elements.edit_id.value = '';
      entryForm.elements.donation_date.value = new Date().toISOString().slice(0, 10);
      heading.textContent = L('Tambah Catatan Donasi Baru', 'Add New Donation Record');
      cancelBtn.classList.add('hidden');
    });

    entryForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(entryForm);
      const editId = fd.get('edit_id');
      const payload = {
        donor_name: fd.get('donor_name'),
        amount: Number(fd.get('amount')),
        donation_date: fd.get('donation_date'),
        note: fd.get('note'),
      };
      try {
        if (editId) {
          const res = await api.adminUpdateDonation(editId, payload);
          showToast(res.message);
        } else {
          const res = await api.adminCreateDonation(payload);
          showToast(res.message);
        }
        renderDonateCmsTab(host);
      } catch (err) {
        showToast(err.message);
      }
    });

    host.querySelectorAll('.del-donation-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Catatan Donasi', 'Delete Donation Record'),
          message: L('Hapus baris donasi ini dari rincian publik?', 'Delete this donation entry from the public ledger?'),
          confirmText: L('Hapus Catatan', 'Delete Record'),
        });
        if (!ok) return;
        try {
          const res = await api.adminDeleteDonation(btn.getAttribute('data-id'));
          showToast(res.message);
          renderDonateCmsTab(host);
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // =========================================================================
  // TAB 7D: MUSIK LATAR PLATFORM (EXCLUSIVE MASTER ONLY)
  // =========================================================================
  async function renderMusicCmsTab(host) {
    host.innerHTML = `<div class="panel-card"><p style="color:var(--text-muted);margin:0;">${L('Memuat pengaturan musik latar...', 'Loading background music settings...')}</p></div>`;
    let data;
    try {
      data = await api.adminGetMusic();
    } catch (err) {
      mountZineErrorAlert(host, {
        error: err,
        compact: true,
        onRetry: () => renderMusicCmsTab(host),
      });
      return;
    }

    const enabled = Boolean(data.enabled);
    const autoplay = Boolean(data.autoplay);
    const playMode = ['shuffle', 'sequential', 'single'].includes(data.play_mode) ? data.play_mode : 'shuffle';
    const tracks = Array.isArray(data.tracks) ? data.tracks : [];

    host.innerHTML = `
      <div class="admin-accounts-grid">
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <h2 style="margin:0;">${L('Status Musik Latar Platform', 'Platform Music Status')}</h2>
            <span class="status-badge ${enabled ? 'status-publik' : 'status-tersembunyi'}">
              ${enabled ? L('AKTIF GLOBAL', 'GLOBALLY ON') : L('NONAKTIF', 'GLOBALLY OFF')}
            </span>
          </div>
          <p style="color:var(--text-muted);font-size:0.84rem;margin:0 0 12px;">
            ${L(
              'Jika aktif, pemutar musik ringkas akan muncul di pojok kiri bawah bagi semua pengunjung.',
              'When enabled, a compact music controller popup appears at the bottom-left for all visitors.'
            )}
          </p>
          <button type="button" class="btn btn-sm ${enabled ? 'btn-danger' : 'btn-primary'}" id="toggle-global-music-btn" style="white-space:normal;text-align:center;max-width:100%;line-height:1.35;">
            ${enabled ? L('Matikan Musik Latar di Seluruh Platform', 'Disable Platform Music') : L('Aktifkan Musik Latar Platform', 'Enable Platform Music')}
          </button>

          <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;">

          <h2>${L('Pengaturan Mode Pemutaran', 'Playback Settings')}</h2>
          <form id="music-playback-settings-form">
            <div class="form-group">
              <label for="music-autoplay-select">${L('Perilaku Saat Website Dibuka', 'Startup Playback Behavior')}</label>
              <select id="music-autoplay-select" name="autoplay" class="text-input">
                <option value="0" ${!autoplay ? 'selected' : ''}>${L('Manual — User klik tombol Play (Direkomendasikan)', 'Manual — User clicks Play button (Recommended)')}</option>
                <option value="1" ${autoplay ? 'selected' : ''}>${L('Autoplay — Putar otomatis saat buka web / klik pertama', 'Autoplay — Auto-start on load / first interaction')}</option>
              </select>
            </div>
            <div class="form-group">
              <label for="music-playmode-select">${L('Urutan / Mode Playlist', 'Playlist Play Mode')}</label>
              <select id="music-playmode-select" name="play_mode" class="text-input">
                <option value="shuffle" ${playMode === 'shuffle' ? 'selected' : ''}>${L('Acak / Shuffle (Semua lagu yang diunggah)', 'Shuffle (Random across all uploaded tracks)')}</option>
                <option value="sequential" ${playMode === 'sequential' ? 'selected' : ''}>${L('Berurutan (Playlist semua lagu)', 'Sequential (Play all tracks in order)')}</option>
                <option value="single" ${playMode === 'single' ? 'selected' : ''}>${L('Ulang 1 Lagu Aktif saja', 'Loop single active track only')}</option>
              </select>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" id="save-music-settings-btn">${L('Simpan Pengaturan Pemutaran', 'Save Playback Settings')}</button>
          </form>

          <hr style="border:none;border-top:1px solid var(--border);margin:22px 0;">

          <h2>${L('Unggah Lagu Baru', 'Upload New Track')}</h2>
          <form id="upload-music-form">
            <div class="form-group">
              <label>${L('Berkas Audio * (MP3 / OGG / WAV / M4A, maks. 25 MB)', 'Audio File * (MP3 / OGG / WAV / M4A, max 25 MB)')}</label>
              <input name="audioFile" type="file" accept=".mp3,.ogg,.wav,.m4a,audio/mpeg,audio/ogg,audio/wav,audio/mp4" class="text-input" required>
            </div>
            <div class="form-group">
              <label>${L('Judul Lagu *', 'Track Title *')}</label>
              <input name="title" maxlength="140" class="text-input" required placeholder="Contoh: Instrumental Akustik Jalanan">
            </div>
            <div class="form-group">
              <label>${L('Nama Musisi / Kolektif', 'Artist / Collective')}</label>
              <input name="artist" maxlength="100" class="text-input" placeholder="Pustaka Jaringan">
            </div>
            <div class="form-group">
              <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
                <input type="checkbox" name="activate" value="1" checked>
                ${L('Langsung jadikan lagu aktif setelah diunggah', 'Immediately set as active track after upload')}
              </label>
            </div>
            <button type="submit" class="btn btn-primary" id="upload-music-btn">${L('Unggah Lagu', 'Upload Track')}</button>
          </form>
        </div>

        <div class="panel-card">
          <h2>${L('Daftar Lagu Tersedia', 'Available Tracks')} (${tracks.length})</h2>
          <p style="color:var(--text-muted);font-size:0.82rem;margin:0 0 12px;">
            ${L(
              'Pada mode Acak / Berurutan, pengunjung dapat memutar & mengganti seluruh lagu di daftar ini lewat tombol Next/Shuffle. Lagu berlabel LAGU AKTIF menjadi lagu pembuka/default.',
              'In Shuffle / Sequential mode, visitors can listen to & cycle through all uploaded tracks via the Next/Shuffle button. The ACTIVE TRACK is used as default/single loop.'
            )}
          </p>
          <div class="collective-control-list">
            ${
              tracks.length === 0
                ? `<div class="empty-state" style="padding:20px;">${L('Belum ada lagu yang diunggah. Unggah berkas audio di samping untuk mulai memutar musik latar.', 'No tracks uploaded yet. Upload an audio file to enable background music.')}</div>`
                : tracks
                    .map(
                      (tr, idx) => `
                  <div class="collective-control-row music-track-row" draggable="true" data-id="${tr.id}" data-idx="${idx}" style="flex-direction:column;align-items:stretch;gap:10px;min-width:0;max-width:100%;transition:transform 120ms ease,border-color 120ms ease,opacity 120ms ease;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;max-width:100%;">
                      <div style="min-width:0;flex:1 1 180px;overflow-wrap:break-word;">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                          <span class="music-drag-handle" title="${L('Seret untuk mengubah urutan', 'Drag to reorder')}" style="cursor:grab;user-select:none;font-size:1rem;line-height:1;color:var(--text-muted);padding:2px 4px;border:1px dashed var(--border);border-radius:4px;">⋮⋮</span>
                          <span style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-muted);">#${idx + 1}</span>
                          <strong style="overflow-wrap:break-word;word-break:normal;">${esc(tr.title)}</strong>
                          ${tr.is_active ? `<span class="status-badge status-publik">★ ${L('LAGU AKTIF', 'ACTIVE TRACK')}</span>` : ''}
                        </div>
                        <small style="color:var(--text-muted);display:block;overflow-wrap:break-word;">${esc(tr.artist || 'Pustaka Jaringan')}</small>
                      </div>
                      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;max-width:100%;">
                        <button type="button" class="btn btn-sm btn-outline move-track-btn" data-idx="${idx}" data-dir="up" ${idx === 0 ? 'disabled' : ''} aria-label="${L('Naikkan urutan', 'Move up')}" title="${L('Naikkan urutan', 'Move up')}">↑</button>
                        <button type="button" class="btn btn-sm btn-outline move-track-btn" data-idx="${idx}" data-dir="down" ${idx === tracks.length - 1 ? 'disabled' : ''} aria-label="${L('Turunkan urutan', 'Move down')}" title="${L('Turunkan urutan', 'Move down')}">↓</button>
                        ${!tr.is_active ? `<button type="button" class="btn btn-sm btn-primary activate-track-btn" data-id="${tr.id}">${L('Putar untuk User', 'Set Active')}</button>` : ''}
                        <button type="button" class="btn btn-danger btn-sm del-track-btn" data-id="${tr.id}" data-title="${esc(tr.title)}">${L('Hapus', 'Delete')}</button>
                      </div>
                    </div>
                    <audio controls preload="none" src="${esc(tr.file_path)}" style="width:100%;max-width:100%;min-width:0;height:36px;"></audio>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    document.getElementById('toggle-global-music-btn').addEventListener('click', async () => {
      try {
        const res = await api.adminToggleMusic(!enabled);
        showToast(res.message);
        if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
        renderMusicCmsTab(host);
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById('music-playback-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('save-music-settings-btn');
      saveBtn.disabled = true;
      try {
        const nextAuto = document.getElementById('music-autoplay-select').value === '1';
        const nextMode = document.getElementById('music-playmode-select').value;
        const res = await api.adminUpdateMusicSettings({ autoplay: nextAuto, play_mode: nextMode });
        showToast(res.message);
        if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
        renderMusicCmsTab(host);
      } catch (err) {
        showToast(err.message);
      } finally {
        saveBtn.disabled = false;
      }
    });

    document.getElementById('upload-music-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('upload-music-btn');
      btn.disabled = true;
      btn.textContent = L('Mengunggah lagu...', 'Uploading track...');
      try {
        const res = await api.adminUploadMusic(new FormData(e.currentTarget));
        showToast(res.message);
        if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
        renderMusicCmsTab(host);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = L('Unggah Lagu', 'Upload Track');
      }
    });

    const persistMusicOrder = async (reorderedTracks) => {
      try {
        const res = await api.adminReorderMusic(reorderedTracks.map((t) => t.id));
        showToast(res.message || L('Urutan playlist diperbarui.', 'Playlist order updated.'));
        if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
        renderMusicCmsTab(host);
      } catch (err) {
        showToast(err.message);
      }
    };

    host.querySelectorAll('.move-track-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        const dir = btn.getAttribute('data-dir');
        const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= tracks.length) return;
        const reordered = tracks.slice();
        [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];
        persistMusicOrder(reordered);
      });
    });

    let draggedIdx = -1;
    host.querySelectorAll('.music-track-row').forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        if (e.target && e.target.tagName === 'AUDIO') {
          e.preventDefault();
          return;
        }
        draggedIdx = Number(row.getAttribute('data-idx'));
        row.style.opacity = '0.5';
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(draggedIdx));
        }
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        row.style.borderColor = '#C94F36';
      });
      row.addEventListener('dragleave', () => {
        row.style.borderColor = '';
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.style.borderColor = '';
        const dropIdx = Number(row.getAttribute('data-idx'));
        if (draggedIdx < 0 || dropIdx < 0 || draggedIdx === dropIdx) return;
        const reordered = tracks.slice();
        const [moved] = reordered.splice(draggedIdx, 1);
        reordered.splice(dropIdx, 0, moved);
        draggedIdx = -1;
        persistMusicOrder(reordered);
      });
      row.addEventListener('dragend', () => {
        draggedIdx = -1;
        host.querySelectorAll('.music-track-row').forEach((r) => {
          r.style.opacity = '';
          r.style.borderColor = '';
        });
      });
    });

    host.querySelectorAll('.activate-track-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api.adminActivateMusic(btn.getAttribute('data-id'));
          showToast(res.message);
          if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
          renderMusicCmsTab(host);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.del-track-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Lagu', 'Delete Track'),
          message: L(`Hapus permanen lagu "${btn.getAttribute('data-title')}"?`, `Permanently delete track "${btn.getAttribute('data-title')}"?`),
          confirmText: L('Hapus Lagu', 'Delete Track'),
        });
        if (!ok) return;
        try {
          const res = await api.adminDeleteMusic(btn.getAttribute('data-id'));
          showToast(res.message);
          if (typeof window.pjRefreshMusic === 'function') window.pjRefreshMusic();
          renderMusicCmsTab(host);
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // =========================================================================
  // TAB 7E: SUB-GALERI KEGIATAN KOLEKTIF (MASTER & CHILD — MAKS. 10 FOTO)
  // =========================================================================
  async function renderGalleryCmsTab(host) {
    host.innerHTML = `<div class="panel-card"><p style="color:var(--text-muted);margin:0;">${L('Memuat galeri kegiatan kolektif...', 'Loading collective activity gallery...')}</p></div>`;
    let data;
    try {
      data = await api.adminGetGallery(isMaster() ? state.galleryAdminId : '');
    } catch (err) {
      mountZineErrorAlert(host, {
        error: err,
        compact: true,
        onRetry: () => renderGalleryCmsTab(host),
      });
      return;
    }

    const master = isMaster();
    const maxActive = Number(data.max_active || 10);
    const activeCount = Number(data.active_count || 0);
    const photos = Array.isArray(data.photos) ? data.photos : [];
    const activePhotos = photos.filter((p) => !p.is_archived);
    const archivedPhotos = photos.filter((p) => p.is_archived);
    const collectives = Array.isArray(data.collectives) ? data.collectives : [];
    const quotaFull = activeCount >= maxActive;
    const quotaPct = Math.min(100, Math.round((activeCount / maxActive) * 100));

    host.innerHTML = `
      <div class="panel-card" style="margin-bottom:18px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0 0 4px;">${L('Sub-Galeri Kegiatan Kolektif (Photobooth Zine)', 'Collective Activity Gallery (Photobooth Zine)')}</h2>
            <p style="margin:0;color:var(--text-muted);font-size:0.86rem;">
              ${L(
                'Foto dokumentasi hanya tampil di halaman Detail Kolektif (/kolektif/...) sebagai pengenalan kegiatan, maksimal 10 foto aktif.',
                'Photos appear only on the Collective Detail page (/kolektif/...) as a collective showcase, capped at 10 active photos.'
              )}
            </p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            ${
              master && collectives.length > 0
                ? `<select id="gallery-collective-select" class="select-input" style="min-width:210px;">
                     ${collectives
                       .map(
                         (c) => `<option value="${c.id}" ${c.id === data.admin_id ? 'selected' : ''}>${esc(c.name)} (${esc(c.role.toUpperCase())})</option>`
                       )
                       .join('')}
                   </select>`
                : ''
            }
            <a href="/kolektif/${encodeURIComponent(data.collective_name)}?tab=gallery" data-link class="btn btn-sm">
              ${L('Lihat Galeri Publik', 'View Public Gallery')} →
            </a>
          </div>
        </div>

        <div class="gallery-quota-wrap">
          <div class="gallery-quota-head">
            <span class="mono" style="font-size:0.78rem;font-weight:700;">
              ${L(`Kuota Galeri Aktif (${data.collective_name}):`, `Active Gallery Quota (${data.collective_name}):`)}
              <strong style="color:${quotaFull ? '#C94F36' : 'var(--accent)'};">${activeCount} / ${maxActive} ${L('Foto', 'Photos')}</strong>
            </span>
            <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">
              ${L(`Diarsipkan: ${archivedPhotos.length}`, `Archived: ${archivedPhotos.length}`)}
            </span>
          </div>
          <div class="gallery-quota-bar">
            <div class="gallery-quota-fill ${quotaFull ? 'is-full' : ''}" style="width:${quotaPct}%;"></div>
          </div>
          ${
            quotaFull
              ? `<div class="alert-box" style="margin-top:10px;border-color:#C94F36;">
                   <strong>⚠ ${L('Kuota 10 foto aktif penuh.', '10 active photos quota reached.')}</strong>
                   ${L(
                     'Arsipkan atau hapus foto lama agar bisa menampilkan foto baru, atau centang "Simpan ke Arsip" saat mengunggah.',
                     'Archive or delete an existing photo to feature a new one, or check "Save to Archive" while uploading.'
                   )}
                 </div>`
              : ''
          }
        </div>
      </div>

      <div class="admin-accounts-grid">
        <!-- Upload & Auto-Compress Form -->
        <div class="panel-card">
          <h2>${L('Unggah Foto Kegiatan Baru', 'Upload New Activity Photo')}</h2>
          <form id="gallery-upload-form">
            <input type="hidden" name="admin_id" value="${data.admin_id}">
            <div class="form-group">
              <label for="gal-photo-file">${L('Pilih Foto (Otomatis Kompres ke WebP/JPEG Ringan) *', 'Choose Photo (Auto-Compressed Client-Side) *')}</label>
              <input id="gal-photo-file" name="galleryPhoto" type="file" accept="image/*" class="text-input" data-no-editor="1" required>
              <small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.74rem;">
                ${L('Gambar otomatis dikompres di browser sebelum diunggah (maks. 1600px, ≤ 1.2 MB).', 'Image is auto-compressed in your browser before upload (max 1600px, ≤ 1.2 MB).')}
              </small>
              <div id="gal-photo-preview" style="margin-top:8px;"></div>
            </div>
            <div class="form-group">
              <label for="gal-caption">${L('Caption / Keterangan Singkat (Maks. 180 karakter)', 'Short Caption (Max 180 chars)')}</label>
              <input id="gal-caption" name="caption" maxlength="180" class="text-input" placeholder="${L('Contoh: Lapak baca sore di Taman Kota bersama warga.', 'e.g., Afternoon street library session at the park.')}">
            </div>
            <div class="form-grid-2">
              <div class="form-group">
                <label for="gal-date">${L('Tanggal / Bulan Kegiatan', 'Activity Date / Month')}</label>
                <input id="gal-date" name="event_date" maxlength="40" class="text-input" placeholder="${L('Contoh: Des 2026 atau 12/12/2026', 'e.g., Dec 2026 or 2026-12-12')}">
              </div>
              <div class="form-group" style="justify-content:center;">
                <label style="display:flex;align-items:center;gap:8px;font-weight:500;margin-top:18px;">
                  <input type="checkbox" name="is_archived" id="gal-archived-chk" value="1" ${quotaFull ? 'checked' : ''}>
                  ${L('Simpan ke Arsip (tidak tampil di 10 foto publik)', 'Save to Archive (hidden from public 10)')}
                </label>
              </div>
            </div>
            <button type="submit" class="btn btn-primary" id="gal-submit-btn">${L('Unggah Foto Kegiatan', 'Upload Activity Photo')}</button>
          </form>
        </div>

        <!-- Active & Archived Gallery Manager -->
        <div class="panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
            <div>
              <h2 style="margin:0;">${L('Foto Galeri Aktif', 'Active Gallery Photos')} (${activePhotos.length}/${maxActive})</h2>
              <small style="color:var(--text-muted);">${L('Seret baris atau klik ↑ / ↓ lalu klik Simpan Urutan.', 'Drag rows or click ↑ / ↓ then click Save Order.')}</small>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="gal-save-order-btn" disabled>${L('Simpan Urutan', 'Save Order')}</button>
          </div>

          <div class="collective-control-list" id="gal-active-list">
            ${
              activePhotos.length === 0
                ? `<div class="empty-state" style="padding:20px;">${L('Belum ada foto aktif di galeri kolektif ini.', 'No active photos in this collective gallery yet.')}</div>`
                : activePhotos
                    .map(
                      (p, idx) => `
                  <div class="collective-control-row gallery-cms-row" draggable="true" data-gal-id="${p.id}">
                    <div class="collective-row-left">
                      <span title="${L('Geser urutan', 'Drag to reorder')}" style="cursor:grab;color:var(--text-faint);font-size:1.1rem;">⠿</span>
                      <span class="mono gal-pos" style="min-width:22px;font-weight:700;">#${idx + 1}</span>
                      <img src="${esc(p.image_path)}" alt="${esc(p.caption || '')}" class="gallery-cms-thumb">
                      <div style="min-width:0;">
                        <strong style="display:block;font-size:0.88rem;">${esc(p.caption || L('(Tanpa caption)', '(No caption)'))}</strong>
                        <small style="color:var(--text-muted);font-family:var(--font-mono);">${esc(p.event_date || L('Tanpa tanggal', 'No date'))}</small>
                      </div>
                    </div>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                      <button type="button" class="btn btn-sm gal-move-btn" data-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
                      <button type="button" class="btn btn-sm gal-move-btn" data-dir="1" ${idx === activePhotos.length - 1 ? 'disabled' : ''}>↓</button>
                      <button type="button" class="btn btn-sm gal-edit-btn" data-id="${p.id}">Edit</button>
                      <button type="button" class="btn btn-sm gal-toggle-arch-btn" data-id="${p.id}" data-arch="1">${L('Arsipkan', 'Archive')}</button>
                      <button type="button" class="btn btn-danger btn-sm gal-del-btn" data-id="${p.id}">${L('Hapus', 'Delete')}</button>
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>

          <div id="gal-edit-inline-host"></div>

          ${
            archivedPhotos.length > 0
              ? `
            <hr style="border:none;border-top:1px solid var(--border);margin:20px 0;">
            <h3 style="margin:0 0 10px;">${L('Arsip Foto (Disembunyikan dari Galeri Publik)', 'Archived Photos (Hidden from Public)')} (${archivedPhotos.length})</h3>
            <div class="collective-control-list">
              ${archivedPhotos
                .map(
                  (p) => `
                <div class="collective-control-row is-unpinned">
                  <div class="collective-row-left">
                    <img src="${esc(p.image_path)}" alt="" class="gallery-cms-thumb">
                    <div style="min-width:0;">
                      <strong style="display:block;font-size:0.86rem;">${esc(p.caption || L('(Tanpa caption)', '(No caption)'))}</strong>
                      <small style="color:var(--text-muted);font-family:var(--font-mono);">${esc(p.event_date || '-')}</small>
                    </div>
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm btn-primary gal-toggle-arch-btn" data-id="${p.id}" data-arch="0" ${quotaFull ? 'disabled title="Kuota 10 foto aktif sudah penuh"' : ''}>${L('Tampilkan', 'Restore')}</button>
                    <button type="button" class="btn btn-danger btn-sm gal-del-btn" data-id="${p.id}">${L('Hapus', 'Delete')}</button>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;

    document.getElementById('gallery-collective-select')?.addEventListener('change', (e) => {
      state.galleryAdminId = e.currentTarget.value;
      renderGalleryCmsTab(host);
    });

    const galFileInp = document.getElementById('gal-photo-file');
    const galPrevEl = document.getElementById('gal-photo-preview');
    let galPreviewUrl = '';
    let readyGalFile = null;
    let galCompressPromise = null;
    let galSeq = 0;

    galFileInp?.addEventListener('change', () => {
      if (galPreviewUrl) {
        URL.revokeObjectURL(galPreviewUrl);
        galPreviewUrl = '';
      }
      readyGalFile = null;
      galCompressPromise = null;
      const f = galFileInp.files?.[0];
      if (!f) {
        galPrevEl.innerHTML = '';
        return;
      }
      const seq = ++galSeq;
      galPrevEl.innerHTML = `<small style="color:var(--text-muted);font-family:var(--font-mono);font-size:0.75rem;">⏳ ${L('Mengompres foto kegiatan di browser...', 'Auto-compressing photo in browser...')}</small>`;
      galCompressPromise = compressGalleryPhoto(f)
        .then((res) => {
          if (seq !== galSeq) return null;
          readyGalFile = res.file;
          galPreviewUrl = URL.createObjectURL(res.file);
          galPrevEl.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;padding:8px;border:1.5px solid var(--border);background:var(--surface);">
              <img src="${galPreviewUrl}" alt="Pratinjau Foto" style="width:68px;height:52px;object-fit:cover;border:1px solid var(--border);flex-shrink:0;">
              <div style="font-size:0.78rem;line-height:1.4;">
                <strong style="display:block;">${esc(res.file.name)} (${res.format})</strong>
                <span style="color:var(--accent);font-family:var(--font-mono);font-weight:700;">
                  ✓ ${formatBytes(res.originalSize)} → ${formatBytes(res.compressedSize)}${res.savedPct > 0 ? ` (-${res.savedPct}%)` : ''}
                </span>
                <span style="color:var(--text-muted);font-family:var(--font-mono);"> • ${res.width}×${res.height}px</span>
              </div>
            </div>
          `;
          return res.file;
        })
        .catch((err) => {
          if (seq === galSeq) {
            galPrevEl.innerHTML = `<div class="alert-box alert-error" style="padding:8px;font-size:0.8rem;">${esc(err.message)}</div>`;
          }
          return null;
        });
    });

    document.getElementById('gallery-upload-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const btn = document.getElementById('gal-submit-btn');
      btn.disabled = true;
      btn.textContent = L('Mengunggah foto...', 'Uploading photo...');
      try {
        if (!readyGalFile && galCompressPromise) await galCompressPromise;
        const raw = galFileInp?.files?.[0];
        if (!readyGalFile && raw) {
          const res = await compressGalleryPhoto(raw);
          readyGalFile = res.file;
        }
        if (!readyGalFile) {
          throw new Error(L('Pilih file foto terlebih dahulu.', 'Please choose a photo file first.'));
        }
        const fd = new FormData(form);
        fd.set('galleryPhoto', readyGalFile, readyGalFile.name);
        const res = await api.adminUploadGalleryPhoto(fd);
        showToast(res.message);
        if (galPreviewUrl) URL.revokeObjectURL(galPreviewUrl);
        renderGalleryCmsTab(host);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = L('Unggah Foto Kegiatan', 'Upload Activity Photo');
      }
    });

    const activeList = document.getElementById('gal-active-list');
    const saveOrderBtn = document.getElementById('gal-save-order-btn');
    const syncActiveRowStates = () => {
      const rows = Array.from(activeList?.querySelectorAll('.gallery-cms-row') || []);
      rows.forEach((row, idx) => {
        const pos = row.querySelector('.gal-pos');
        if (pos) pos.textContent = `#${idx + 1}`;
        const up = row.querySelector('.gal-move-btn[data-dir="-1"]');
        const down = row.querySelector('.gal-move-btn[data-dir="1"]');
        if (up) up.disabled = idx === 0;
        if (down) down.disabled = idx === rows.length - 1;
      });
      if (saveOrderBtn) saveOrderBtn.disabled = false;
    };

    activeList?.querySelectorAll('.gal-move-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.getAttribute('data-dir'));
        const row = btn.closest('.gallery-cms-row');
        if (!row) return;
        if (dir < 0 && row.previousElementSibling) row.previousElementSibling.before(row);
        else if (dir > 0 && row.nextElementSibling) row.nextElementSibling.after(row);
        else return;
        syncActiveRowStates();
      });
    });

    let dragGalRow = null;
    activeList?.querySelectorAll('.gallery-cms-row[draggable="true"]').forEach((row) => {
      row.addEventListener('dragstart', (e) => {
        dragGalRow = row;
        row.style.opacity = '0.45';
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      row.addEventListener('dragend', () => {
        row.style.opacity = '';
        dragGalRow = null;
      });
      row.addEventListener('dragover', (e) => e.preventDefault());
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!dragGalRow || dragGalRow === row) return;
        const rect = row.getBoundingClientRect();
        if (e.clientY < rect.top + rect.height / 2) row.before(dragGalRow);
        else row.after(dragGalRow);
        syncActiveRowStates();
      });
    });

    saveOrderBtn?.addEventListener('click', async () => {
      const ids = Array.from(activeList?.querySelectorAll('.gallery-cms-row') || []).map((r) =>
        Number(r.getAttribute('data-gal-id'))
      );
      if (ids.length === 0) return;
      saveOrderBtn.disabled = true;
      try {
        const res = await api.adminReorderGallery(ids, data.admin_id);
        showToast(res.message);
        renderGalleryCmsTab(host);
      } catch (err) {
        showToast(err.message);
        saveOrderBtn.disabled = false;
      }
    });

    host.querySelectorAll('.gal-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const photo = photos.find((x) => x.id === Number(btn.getAttribute('data-id')));
        if (!photo) return;
        const editHost = document.getElementById('gal-edit-inline-host');
        editHost.innerHTML = `
          <div class="panel-card" style="margin-top:14px;border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <h3 style="margin:0;">${L('Edit Caption Foto', 'Edit Photo Caption')}</h3>
              <button type="button" class="btn btn-sm" id="gal-edit-cancel">${L('Tutup', 'Close')}</button>
            </div>
            <form id="gal-edit-inline-form">
              <div class="form-group">
                <label>${L('Caption (Maks. 180 karakter)', 'Caption (Max 180 chars)')}</label>
                <input name="caption" maxlength="180" class="text-input" value="${esc(photo.caption || '')}">
              </div>
              <div class="form-group">
                <label>${L('Tanggal / Bulan Kegiatan', 'Activity Date / Month')}</label>
                <input name="event_date" maxlength="40" class="text-input" value="${esc(photo.event_date || '')}">
              </div>
              <button type="submit" class="btn btn-primary btn-sm">${L('Simpan Perubahan', 'Save Changes')}</button>
            </form>
          </div>
        `;
        document.getElementById('gal-edit-cancel')?.addEventListener('click', () => (editHost.innerHTML = ''));
        document.getElementById('gal-edit-inline-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            const res = await api.adminUpdateGalleryPhoto(photo.id, {
              caption: fd.get('caption'),
              event_date: fd.get('event_date'),
            });
            showToast(res.message);
            renderGalleryCmsTab(host);
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    });

    host.querySelectorAll('.gal-toggle-arch-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const archive = btn.getAttribute('data-arch') === '1';
        try {
          const res = await api.adminUpdateGalleryPhoto(btn.getAttribute('data-id'), { is_archived: archive });
          showToast(res.message);
          renderGalleryCmsTab(host);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    host.querySelectorAll('.gal-del-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await showConfirmDialog({
          title: L('Hapus Foto Kegiatan', 'Delete Activity Photo'),
          message: L('Hapus permanen foto ini dari galeri kolektif?', 'Permanently delete this photo from the collective gallery?'),
          confirmText: L('Hapus Foto', 'Delete Photo'),
        });
        if (!ok) return;
        try {
          const res = await api.adminDeleteGalleryPhoto(btn.getAttribute('data-id'));
          showToast(res.message);
          renderGalleryCmsTab(host);
        } catch (err) {
          showToast(err.message);
        }
      });
    });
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
      mountZineErrorAlert(container, {
        error: err,
        wrapContainer: true,
        onRetry: () => init(),
      });
    }
  }

  await init();
}
