import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return pdfjsLibPromise;
}

/**
 * Extracts text per page from a PDF file using pdfjs-dist.
 * Returns { pageCount, pages: string[], fullText: string }
 */
export async function extractPdfText(filePath) {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages || 1;
  const pages = [];

  for (let p = 1; p <= pageCount; p++) {
    try {
      const page = await pdfDoc.getPage(p);
      const textContent = await page.getTextContent();
      let lastY = null;
      let lines = [];
      let currentLine = '';

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
        }
        lastY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
      pages.push(lines.join('\n').replace(/\s+\n/g, '\n').trim());
    } catch {
      pages.push('');
    }
  }

  await pdfDoc.destroy();
  const fullText = pages.filter(Boolean).join('\n\n--- Halaman ---\n\n');
  return { pageCount, pages, fullText };
}

/**
 * Basic EPUB extractor (EPUB is a ZIP archive of XHTML files).
 * Extracts readable text chapters cleanly without external native tools.
 */
export function extractEpubText(filePath) {
  const buf = fs.readFileSync(filePath);
  const pages = [];
  let offset = 0;

  while (offset + 30 < buf.length) {
    // Local file header signature: PK\x03\x04
    if (buf.readUInt32LE(offset) !== 0x04034b50) {
      offset += 1;
      continue;
    }
    const compressionMethod = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const fileNameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const fileName = buf.subarray(offset + 30, offset + 30 + fileNameLen).toString('utf8');
    const dataStart = offset + 30 + fileNameLen + extraLen;
    const dataEnd = dataStart + compressedSize;

    if (compressedSize > 0 && dataEnd <= buf.length && /\.(x?html?|txt)$/i.test(fileName)) {
      try {
        const raw = buf.subarray(dataStart, dataEnd);
        const content = compressionMethod === 8 ? zlib.inflateRawSync(raw).toString('utf8') : raw.toString('utf8');
        const cleaned = content
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<\/(p|div|h[1-6]|li|br)>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/[ \t]+/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        if (cleaned.length > 40) pages.push(cleaned);
      } catch {
        // Ignore unreadable chapter entry
      }
    }
    offset = dataEnd > offset ? dataEnd : offset + 4;
  }

  if (pages.length === 0) {
    pages.push('Dokumen EPUB ini telah diarsipkan. Unduh berkas untuk membukanya pada pembaca EPUB eksternal.');
  }

  return {
    pageCount: pages.length,
    pages,
    fullText: pages.join('\n\n'),
  };
}

/**
 * Generates a stark, editorial monochrome + crimson SVG archival book cover
 * when no custom cover image is uploaded.
 */
export function generateArchivalCoverSvg({ title, author, category, year, indexCode }) {
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const palettes = [
    { bg: '#141416', fg: '#F4F1EA', accent: '#C93B2B', muted: '#8E8A82' },
    { bg: '#1B1917', fg: '#F5F2EB', accent: '#D4523B', muted: '#9A9389' },
    { bg: '#101417', fg: '#EFF2F5', accent: '#C93B2B', muted: '#8A949E' },
    { bg: '#191619', fg: '#F3EFEA', accent: '#CC4B37', muted: '#978F94' },
    { bg: '#171A17', fg: '#F1F2EC', accent: '#C84432', muted: '#8E948C' },
    { bg: '#201B18', fg: '#F7F3EA', accent: '#D14530', muted: '#A0958A' },
  ];

  let hash = 0;
  for (const ch of String(title || 'arsip')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const pal = palettes[hash % palettes.length];

  // Wrap title nicely into lines of ~18 chars
  const words = String(title || 'Tanpa Judul').split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 18 && line) {
      lines.push(line.trim());
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
    if (lines.length >= 4) break;
  }
  if (line && lines.length < 5) lines.push(line.trim());

  const titleTspans = lines
    .map((l, idx) => `<tspan x="40" dy="${idx === 0 ? 0 : 44}">${esc(l)}</tspan>`)
    .join('');

  const code = esc(indexCode || `ABT-${String(year || 2026)}-${String((hash % 900) + 100)}`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 600" width="420" height="600">
  <rect width="420" height="600" fill="${pal.bg}"/>
  <rect x="20" y="20" width="380" height="560" fill="none" stroke="${pal.muted}" stroke-opacity="0.35" stroke-width="1"/>
  <rect x="20" y="20" width="8" height="560" fill="${pal.accent}"/>
  <line x1="40" y1="88" x2="380" y2="88" stroke="${pal.muted}" stroke-opacity="0.3" stroke-width="1"/>
  <text x="40" y="64" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" letter-spacing="2" fill="${pal.muted}">${code}</text>
  <text x="380" y="64" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" fill="${pal.accent}">${esc(year || '')}</text>

  <text x="40" y="138" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" letter-spacing="2.2" fill="${pal.accent}">${esc((category || 'ARSIP').toUpperCase())}</text>

  <text x="40" y="204" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="700" fill="${pal.fg}">
    ${titleTspans}
  </text>

  <line x1="40" y1="448" x2="120" y2="448" stroke="${pal.accent}" stroke-width="3"/>
  <text x="40" y="484" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="500" fill="${pal.fg}">${esc(author || 'Anonim / Kolektif')}</text>
  <text x="40" y="544" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" letter-spacing="2" fill="${pal.muted}">PUSTAKA JARINGAN</text>
  <circle cx="364" cy="540" r="14" fill="none" stroke="${pal.muted}" stroke-opacity="0.4" stroke-width="1.2"/>
  <circle cx="364" cy="540" r="4" fill="${pal.accent}"/>
</svg>`;
}

export function saveGeneratedCover(coversDir, slug, meta) {
  const filename = `${slug}-cover.svg`;
  const fullPath = path.join(coversDir, filename);
  const svg = generateArchivalCoverSvg(meta);
  fs.writeFileSync(fullPath, svg, 'utf8');
  return `/uploads/covers/${filename}`;
}
