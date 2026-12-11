/**
 * Interactive Image Crop, Zoom, Rotate, Flip, Filter & Adjust Modal
 * Zero external dependencies — pure HTML5 Canvas, mirrors LinkedIn-style "Edit gambar" UI.
 * Automatically replaces the <input type="file">'s FileList via DataTransfer on save.
 */

const PRESETS = {
  avatar: { label: 'Profil (1:1 Lingkaran)', aspect: 1, outW: 600, outH: 600, circle: true, mime: 'image/jpeg' },
  logo: { label: 'Logo Situs (1:1)', aspect: 1, outW: 512, outH: 512, circle: false, mime: 'image/png' },
  cover: { label: 'Sampul Buku (7:10)', aspect: 7 / 10, outW: 700, outH: 1000, circle: false, mime: 'image/jpeg' },
  poster: { label: 'Poster Film (16:10)', aspect: 16 / 10, outW: 1120, outH: 700, circle: false, mime: 'image/jpeg' },
};

const FILTERS = [
  { id: 'none', name: 'Asli', css: '' },
  { id: 'mono', name: 'Monokrom', css: 'grayscale(100%) contrast(108%)' },
  { id: 'archive', name: 'Arsip', css: 'sepia(28%) contrast(112%) saturate(85%)' },
  { id: 'warm', name: 'Hangat', css: 'sepia(18%) saturate(125%) brightness(104%)' },
  { id: 'cool', name: 'Dingin', css: 'hue-rotate(12deg) saturate(110%) contrast(105%)' },
  { id: 'vivid', name: 'Tajam', css: 'contrast(118%) saturate(130%)' },
];

function buildFilterString(state) {
  const preset = FILTERS.find((f) => f.id === state.filter)?.css || '';
  const adjust = `brightness(${state.brightness}%) contrast(${state.contrast}%) saturate(${state.saturation}%)`;
  return `${preset} ${adjust}`.trim();
}

export function openImageEditor(file, presetKey = 'avatar') {
  const preset = PRESETS[presetKey] || PRESETS.avatar;

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => mountModal(img, file, preset, resolve);
      img.onerror = () => resolve(null);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function mountModal(img, originalFile, preset, resolve) {
  const state = {
    tab: 'crop', // crop | filter | adjust
    zoom: 1,
    rotate90: 0, // multiples of 90
    straighten: 0, // -45..45
    flipH: 1,
    flipV: 1,
    panX: 0,
    panY: 0,
    filter: 'none',
    brightness: 100,
    contrast: 100,
    saturation: 100,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop img-editor-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');

  backdrop.innerHTML = `
    <div class="img-editor-card">
      <div class="img-editor-header">
        <div style="display:flex;align-items:center;gap:10px;">
          <h2>Edit gambar</h2>
          <span class="status-badge status-publik">${preset.label}</span>
        </div>
        <button type="button" class="icon-btn" id="ie-close" aria-label="Tutup">&times;</button>
      </div>

      <div class="img-editor-body">
        <!-- Left Interactive Canvas -->
        <div class="img-editor-stage" id="ie-stage">
          <canvas id="ie-canvas" width="520" height="440"></canvas>
          <span class="ie-drag-hint">Geser gambar untuk atur posisi • Scroll untuk zoom</span>
        </div>

        <!-- Right Controls Panel (Potong / Filter / Atur) -->
        <div class="img-editor-sidebar">
          <div class="ie-tabs" role="tablist">
            <button type="button" class="ie-tab active" data-ie-tab="crop">Potong</button>
            <button type="button" class="ie-tab" data-ie-tab="filter">Filter</button>
            <button type="button" class="ie-tab" data-ie-tab="adjust">Atur</button>
          </div>

          <div class="ie-tab-panel" id="ie-panel-crop">
            <div class="ie-action-icons">
              <button type="button" class="icon-btn" id="ie-rot-left" title="Putar Kiri 90°">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>
              </button>
              <button type="button" class="icon-btn" id="ie-rot-right" title="Putar Kanan 90°">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
              </button>
              <button type="button" class="icon-btn" id="ie-flip-h" title="Balik Horizontal">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><path d="M12 20v2"/><path d="M12 14v2"/><path d="M12 8v2"/><path d="M12 2v2"/></svg>
              </button>
              <button type="button" class="icon-btn" id="ie-flip-v" title="Balik Vertikal">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3"/><path d="M4 12H2"/><path d="M10 12H8"/><path d="M16 12h-2"/><path d="M22 12h-2"/></svg>
              </button>
            </div>

            <div class="ie-slider-group">
              <div class="ie-slider-label"><span>Zoom</span><strong id="ie-zoom-val">100%</strong></div>
              <input type="range" id="ie-zoom" min="1" max="3" step="0.02" value="1">
            </div>

            <div class="ie-slider-group">
              <div class="ie-slider-label"><span>Putar</span><strong id="ie-rot-val">0°</strong></div>
              <input type="range" id="ie-straighten" min="-45" max="45" step="1" value="0">
            </div>

            <button type="button" class="btn btn-sm" id="ie-reset" style="margin-top:8px;">Reset Posisi</button>
          </div>

          <div class="ie-tab-panel hidden" id="ie-panel-filter">
            <div class="ie-filter-grid">
              ${FILTERS.map(
                (f) => `
                <button type="button" class="ie-filter-btn ${f.id === 'none' ? 'active' : ''}" data-ie-filter="${f.id}">
                  ${f.name}
                </button>
              `
              ).join('')}
            </div>
          </div>

          <div class="ie-tab-panel hidden" id="ie-panel-adjust">
            <div class="ie-slider-group">
              <div class="ie-slider-label"><span>Kecerahan</span><strong id="ie-bright-val">100%</strong></div>
              <input type="range" id="ie-bright" min="50" max="150" step="1" value="100">
            </div>
            <div class="ie-slider-group">
              <div class="ie-slider-label"><span>Kontras</span><strong id="ie-contrast-val">100%</strong></div>
              <input type="range" id="ie-contrast" min="50" max="150" step="1" value="100">
            </div>
            <div class="ie-slider-group">
              <div class="ie-slider-label"><span>Saturasi</span><strong id="ie-sat-val">100%</strong></div>
              <input type="range" id="ie-sat" min="0" max="200" step="1" value="100">
            </div>
          </div>
        </div>
      </div>

      <div class="img-editor-footer">
        <button type="button" class="btn" id="ie-cancel">Batal</button>
        <button type="button" class="btn btn-primary" id="ie-save">Simpan perubahan</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const canvas = backdrop.querySelector('#ie-canvas');
  const ctx = canvas.getContext('2d');

  // Compute crop box rectangle centered inside the preview canvas
  function getCropRect() {
    const pad = 26;
    const maxW = canvas.width - pad * 2;
    const maxH = canvas.height - pad * 2;
    let w = maxW;
    let h = w / preset.aspect;
    if (h > maxH) {
      h = maxH;
      w = h * preset.aspect;
    }
    return {
      x: (canvas.width - w) / 2,
      y: (canvas.height - h) / 2,
      w,
      h,
    };
  }

  function getBaseCoverScale(cropW, cropH) {
    const isSwapped = Math.abs(state.rotate90) % 180 === 90;
    const iw = isSwapped ? img.naturalHeight : img.naturalWidth;
    const ih = isSwapped ? img.naturalWidth : img.naturalHeight;
    return Math.max(cropW / iw, cropH / ih);
  }

  function drawPreview() {
    const crop = getCropRect();
    const baseScale = getBaseCoverScale(crop.w, crop.h);
    const scale = baseScale * state.zoom;
    const totalAngle = ((state.rotate90 + state.straighten) * Math.PI) / 180;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#7a7a7e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw transformed image
    ctx.save();
    ctx.filter = buildFilterString(state);
    ctx.translate(canvas.width / 2 + state.panX, canvas.height / 2 + state.panY);
    ctx.rotate(totalAngle);
    ctx.scale(state.flipH * scale, state.flipV * scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();

    // Draw outside dark overlay with transparent cutout
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    if (preset.circle) {
      ctx.arc(crop.x + crop.w / 2, crop.y + crop.h / 2, crop.w / 2, 0, Math.PI * 2, true);
    } else {
      ctx.rect(crop.x + crop.w, crop.y, -crop.w, crop.h);
    }
    ctx.fill('evenodd');

    // Crisp white border around crop area
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (preset.circle) {
      ctx.arc(crop.x + crop.w / 2, crop.y + crop.h / 2, crop.w / 2, 0, Math.PI * 2);
    } else {
      ctx.rect(crop.x, crop.y, crop.w, crop.h);
    }
    ctx.stroke();

    // Subtle rule-of-thirds grid for rectangular covers/posters
    if (!preset.circle) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(crop.x + (crop.w * i) / 3, crop.y);
        ctx.lineTo(crop.x + (crop.w * i) / 3, crop.y + crop.h);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(crop.x, crop.y + (crop.h * i) / 3);
        ctx.lineTo(crop.x + crop.w, crop.y + (crop.h * i) / 3);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function exportCroppedFile() {
    return new Promise((done) => {
      const crop = getCropRect();
      const outCanvas = document.createElement('canvas');
      outCanvas.width = preset.outW;
      outCanvas.height = preset.outH;
      const octx = outCanvas.getContext('2d');

      if (preset.mime === 'image/jpeg') {
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      }

      const ratio = preset.outW / crop.w;
      const baseScale = getBaseCoverScale(crop.w, crop.h);
      const scale = baseScale * state.zoom * ratio;
      const totalAngle = ((state.rotate90 + state.straighten) * Math.PI) / 180;

      octx.save();
      octx.filter = buildFilterString(state);
      octx.translate(outCanvas.width / 2 + state.panX * ratio, outCanvas.height / 2 + state.panY * ratio);
      octx.rotate(totalAngle);
      octx.scale(state.flipH * scale, state.flipV * scale);
      octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      octx.restore();

      const ext = preset.mime === 'image/png' ? 'png' : 'jpg';
      const baseName = (originalFile.name || 'image').replace(/\.[^.]+$/, '');
      outCanvas.toBlob(
        (blob) => {
          if (!blob) return done(null);
          done(new File([blob], `${baseName}-edited.${ext}`, { type: preset.mime }));
        },
        preset.mime,
        0.92
      );
    });
  }

  function closeWith(result) {
    backdrop.remove();
    resolve(result);
  }

  // Pointer drag-to-pan on canvas
  const onPointerDown = (e) => {
    state.dragging = true;
    const pt = e.touches ? e.touches[0] : e;
    state.lastX = pt.clientX;
    state.lastY = pt.clientY;
    canvas.style.cursor = 'grabbing';
  };
  const onPointerMove = (e) => {
    if (!state.dragging) return;
    const pt = e.touches ? e.touches[0] : e;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    state.panX += (pt.clientX - state.lastX) * scaleX;
    state.panY += (pt.clientY - state.lastY) * scaleY;
    state.lastX = pt.clientX;
    state.lastY = pt.clientY;
    drawPreview();
  };
  const onPointerUp = () => {
    state.dragging = false;
    canvas.style.cursor = 'grab';
  };

  canvas.style.cursor = 'grab';
  canvas.addEventListener('mousedown', onPointerDown);
  canvas.addEventListener('touchstart', onPointerDown, { passive: true });
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('touchmove', onPointerMove, { passive: true });
  window.addEventListener('mouseup', onPointerUp);
  window.addEventListener('touchend', onPointerUp);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      state.zoom = Math.max(1, Math.min(3, Number((state.zoom + (e.deltaY < 0 ? 0.08 : -0.08)).toFixed(2))));
      zoomInput.value = String(state.zoom);
      zoomVal.textContent = `${Math.round(state.zoom * 100)}%`;
      drawPreview();
    },
    { passive: false }
  );

  // Tabs
  backdrop.querySelectorAll('[data-ie-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-ie-tab');
      backdrop.querySelectorAll('[data-ie-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      backdrop.querySelector('#ie-panel-crop').classList.toggle('hidden', target !== 'crop');
      backdrop.querySelector('#ie-panel-filter').classList.toggle('hidden', target !== 'filter');
      backdrop.querySelector('#ie-panel-adjust').classList.toggle('hidden', target !== 'adjust');
    });
  });

  const zoomInput = backdrop.querySelector('#ie-zoom');
  const zoomVal = backdrop.querySelector('#ie-zoom-val');
  const straightenInput = backdrop.querySelector('#ie-straighten');
  const rotVal = backdrop.querySelector('#ie-rot-val');

  zoomInput.addEventListener('input', () => {
    state.zoom = Number(zoomInput.value);
    zoomVal.textContent = `${Math.round(state.zoom * 100)}%`;
    drawPreview();
  });

  straightenInput.addEventListener('input', () => {
    state.straighten = Number(straightenInput.value);
    rotVal.textContent = `${state.straighten}°`;
    drawPreview();
  });

  backdrop.querySelector('#ie-rot-left').addEventListener('click', () => {
    state.rotate90 = (state.rotate90 - 90) % 360;
    drawPreview();
  });
  backdrop.querySelector('#ie-rot-right').addEventListener('click', () => {
    state.rotate90 = (state.rotate90 + 90) % 360;
    drawPreview();
  });
  backdrop.querySelector('#ie-flip-h').addEventListener('click', () => {
    state.flipH *= -1;
    drawPreview();
  });
  backdrop.querySelector('#ie-flip-v').addEventListener('click', () => {
    state.flipV *= -1;
    drawPreview();
  });

  backdrop.querySelector('#ie-reset').addEventListener('click', () => {
    state.zoom = 1;
    state.rotate90 = 0;
    state.straighten = 0;
    state.flipH = 1;
    state.flipV = 1;
    state.panX = 0;
    state.panY = 0;
    zoomInput.value = '1';
    zoomVal.textContent = '100%';
    straightenInput.value = '0';
    rotVal.textContent = '0°';
    drawPreview();
  });

  // Filters
  backdrop.querySelectorAll('[data-ie-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.getAttribute('data-ie-filter');
      backdrop.querySelectorAll('[data-ie-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      drawPreview();
    });
  });

  // Adjustments
  const bindAdjust = (id, valId, key) => {
    const el = backdrop.querySelector(id);
    const lbl = backdrop.querySelector(valId);
    el.addEventListener('input', () => {
      state[key] = Number(el.value);
      lbl.textContent = `${state[key]}%`;
      drawPreview();
    });
  };
  bindAdjust('#ie-bright', '#ie-bright-val', 'brightness');
  bindAdjust('#ie-contrast', '#ie-contrast-val', 'contrast');
  bindAdjust('#ie-sat', '#ie-sat-val', 'saturation');

  const cleanupEvents = () => {
    window.removeEventListener('mousemove', onPointerMove);
    window.removeEventListener('touchmove', onPointerMove);
    window.removeEventListener('mouseup', onPointerUp);
    window.removeEventListener('touchend', onPointerUp);
  };

  backdrop.querySelector('#ie-close').addEventListener('click', () => {
    cleanupEvents();
    closeWith(null);
  });
  backdrop.querySelector('#ie-cancel').addEventListener('click', () => {
    cleanupEvents();
    closeWith(null);
  });
  backdrop.querySelector('#ie-save').addEventListener('click', async () => {
    const edited = await exportCroppedFile();
    cleanupEvents();
    closeWith(edited);
  });

  drawPreview();
}

/**
 * Automatically enhances all image <input type="file" accept="image/*"> elements
 * inside a container so picking an image opens the interactive Crop/Rotate/Filter editor
 * and displays a live preview + "Edit Ulang" button.
 */
export function attachImageEditors(rootEl) {
  if (!rootEl) return;
  const inputs = rootEl.querySelectorAll('input[type="file"][accept*="image"]');

  inputs.forEach((input) => {
    if (input.dataset.ieBound === '1') return;
    if (input.dataset.noEditor === '1') return;

    const fieldName = input.getAttribute('name') || '';
    if (!PRESETS[fieldName]) return;
    input.dataset.ieBound = '1';

    const presetKey = fieldName;
    let lastRawFile = null;

    const previewRow = document.createElement('div');
    previewRow.className = 'ie-inline-preview hidden';
    input.insertAdjacentElement('afterend', previewRow);

    async function launchEditor(fileToEdit) {
      const editedFile = await openImageEditor(fileToEdit, presetKey);
      if (!editedFile) return;

      const dt = new DataTransfer();
      dt.items.add(editedFile);
      input.files = dt.files;

      const previewUrl = URL.createObjectURL(editedFile);
      const isCircle = PRESETS[presetKey].circle;
      previewRow.classList.remove('hidden');
      previewRow.innerHTML = `
        <img src="${previewUrl}" alt="Pratinjau gambar" style="${isCircle ? 'border-radius:50%;width:54px;height:54px;' : 'border-radius:6px;height:58px;width:auto;max-width:96px;'}object-fit:cover;border:1px solid var(--border);">
        <div style="font-size:0.8rem;color:var(--text-muted);flex:1;">
          <strong style="color:var(--text);">Gambar siap diunggah</strong><br>
          ${PRESETS[presetKey].label}
        </div>
        <button type="button" class="btn btn-sm ie-reedit-btn">Atur Ulang</button>
      `;

      previewRow.querySelector('.ie-reedit-btn').addEventListener('click', () => {
        if (lastRawFile) launchEditor(lastRawFile);
      });
    }

    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file || !file.type.startsWith('image/')) return;
      lastRawFile = file;
      launchEditor(file);
    });
  });
}
