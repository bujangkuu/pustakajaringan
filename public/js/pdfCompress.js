// ============================================================================
// PUSTAKA JARINGAN — Client-Side PDF Auto-Compressor (Canvas + pdfjs + pdf-lib)
// Automatically compresses oversized PDFs (e.g. > 25 MB for Admin Child)
// while keeping zine/book page aspect ratios & text crisp.
// ============================================================================

export function formatMb(bytes) {
  return `${(Number(bytes || 0) / (1024 * 1024)).toFixed(2)} MB`;
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function runCompressionPass(pdfDoc, PDFDocument, { maxWidth, quality, pass, onProgress }) {
  const outDoc = await PDFDocument.create();
  const total = pdfDoc.numPages || 1;

  for (let pageNum = 1; pageNum <= total; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = vp1.width > 0 ? Math.min(1.8, maxWidth / vp1.width) : 1;
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    canvas.width = 0;
    canvas.height = 0;

    const jpgBytes = dataUrlToBytes(dataUrl);
    const embedded = await outDoc.embedJpg(jpgBytes);
    const outPage = outDoc.addPage([vp1.width, vp1.height]);
    outPage.drawImage(embedded, { x: 0, y: 0, width: vp1.width, height: vp1.height });

    if (typeof onProgress === 'function') {
      onProgress({
        page: pageNum,
        total,
        pass,
        percent: Math.round((pageNum / total) * 100),
      });
    }
  }

  return await outDoc.save({ useObjectStreams: true });
}

export async function compressPdfIfNeeded(file, { maxMb = 25, onProgress } = {}) {
  const maxBytes = Math.max(1, Number(maxMb) || 25) * 1024 * 1024;
  if (!file || !/\.pdf$/i.test(file.name || '') || file.size <= maxBytes) {
    return {
      file,
      compressed: false,
      originalSize: file?.size || 0,
      finalSize: file?.size || 0,
      withinLimit: (file?.size || 0) <= maxBytes,
    };
  }

  const [pdfjsLib, pdfLibMod] = await Promise.all([
    import('/vendor/pdfjs/pdf.min.mjs'),
    import('/vendor/pdf-lib/pdf-lib.esm.min.js'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const { PDFDocument } = pdfLibMod;

  const srcBytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await pdfjsLib.getDocument({
    data: srcBytes,
    cMapUrl: '/vendor/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
  }).promise;

  try {
    // Pass 1: Crisp quality for zines & typography
    let bestBytes = await runCompressionPass(pdfDoc, PDFDocument, {
      maxWidth: 1400,
      quality: 0.78,
      pass: 1,
      onProgress,
    });

    // Pass 2: Stronger compression only if Pass 1 still exceeds limit
    if (bestBytes.byteLength > maxBytes) {
      const pass2Bytes = await runCompressionPass(pdfDoc, PDFDocument, {
        maxWidth: 1050,
        quality: 0.62,
        pass: 2,
        onProgress,
      });
      if (pass2Bytes.byteLength < bestBytes.byteLength) {
        bestBytes = pass2Bytes;
      }
    }

    const outName = /\.pdf$/i.test(file.name) ? file.name : `${file.name || 'buku'}.pdf`;
    const compressedFile = new File([bestBytes], outName, { type: 'application/pdf' });
    const finalFile = compressedFile.size < file.size ? compressedFile : file;

    return {
      file: finalFile,
      compressed: finalFile !== file,
      originalSize: file.size,
      finalSize: finalFile.size,
      withinLimit: finalFile.size <= maxBytes,
    };
  } finally {
    pdfDoc.destroy().catch(() => {});
  }
}
