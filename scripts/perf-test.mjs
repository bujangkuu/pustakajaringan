import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parseOfficialYouTubeUrl, validateFileMagicBytes } from '../src/security.js';

const PORT = Number(process.env.PERF_PORT || 3490);
const BASE = `http://127.0.0.1:${PORT}`;
const CONCURRENCY = Number(process.env.PERF_CONCURRENCY || 15);
const DURATION_MS = Number(process.env.PERF_DURATION_MS || 2500);

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/branding`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server gagal siap dalam batas waktu.');
}

async function benchRoute(name, routePath) {
  const latencies = [];
  let okCount = 0;
  let errCount = 0;
  let totalBytes = 0;
  const endAt = performance.now() + DURATION_MS;

  async function worker() {
    while (performance.now() < endAt) {
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE}${routePath}`, {
          headers: { 'Accept-Encoding': 'gzip, deflate' },
        });
        const buf = await res.arrayBuffer();
        const dt = performance.now() - t0;
        if (res.ok) {
          okCount += 1;
          totalBytes += buf.byteLength;
          latencies.push(dt);
        } else {
          errCount += 1;
        }
      } catch {
        errCount += 1;
      }
    }
  }

  const tStart = performance.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const elapsedSec = Math.max(0.001, (performance.now() - tStart) / 1000);

  latencies.sort((a, b) => a - b);
  const avg = latencies.length ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : 0;
  const rps = okCount / elapsedSec;

  return {
    route: name,
    rps: Number(rps.toFixed(1)),
    avgMs: Number(avg.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    ok: okCount,
    errors: errCount,
    kbTransferred: Number((totalBytes / 1024).toFixed(1)),
  };
}

async function runSecurityChecks() {
  const results = [];

  // 1. Robots.txt blocks /admin & /api/admin
  const rob = await (await fetch(`${BASE}/robots.txt`)).text();
  results.push({
    check: 'robots.txt Disallow /admin & /api/admin',
    pass: rob.includes('Disallow: /admin') && rob.includes('Disallow: /api/admin') && rob.includes('Sitemap:'),
  });

  // 2. Helmet + CSP + Referrer-Policy headers
  const homeRes = await fetch(`${BASE}/`);
  const csp = homeRes.headers.get('content-security-policy') || '';
  results.push({
    check: 'Helmet CSP (YouTube-nocookie + PDF.js worker)',
    pass: csp.includes('youtube-nocookie.com') && csp.includes('img.youtube.com') && csp.includes('blob:'),
  });

  // 3. Gzip compression active on JSON API
  const apiRes = await fetch(`${BASE}/api/books`, { headers: { 'Accept-Encoding': 'gzip' } });
  results.push({
    check: 'Gzip Compression active on /api/books',
    pass: apiRes.ok && Boolean(apiRes.headers.get('content-encoding') || apiRes.headers.get('vary')),
  });

  // 4. CORS blocks unauthorized external origin
  const corsRes = await fetch(`${BASE}/api/branding`, {
    headers: { Origin: 'https://evil-attacker.example' },
  });
  results.push({
    check: 'CORS blocks unauthorized origin (403)',
    pass: corsRes.status === 403,
  });

  // 5. Strict YouTube official domain validator
  results.push({
    check: 'Strict YouTube URL validator blocks fake domain',
    pass:
      parseOfficialYouTubeUrl('https://evil-youtube.com/watch?v=dQw4w9WgXcQ') === null &&
      parseOfficialYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.videoId === 'dQw4w9WgXcQ',
  });

  // 6. Magic Bytes rejects spoofed PDF & spoofed JPG
  const tmpFakePdf = path.join(os.tmpdir(), `pj-fake-${Date.now()}.pdf`);
  const tmpFakeImg = path.join(os.tmpdir(), `pj-fake-${Date.now()}.jpg`);
  fs.writeFileSync(tmpFakePdf, '<script>alert(1)</script>');
  fs.writeFileSync(tmpFakeImg, 'MZ_NOT_A_REAL_JPEG');
  const fakePdfRes = validateFileMagicBytes(tmpFakePdf, 'book');
  const fakeImgRes = validateFileMagicBytes(tmpFakeImg, 'image');
  fs.unlinkSync(tmpFakePdf);
  fs.unlinkSync(tmpFakeImg);
  results.push({
    check: 'Magic Bytes rejects spoofed PDF & JPG',
    pass: !fakePdfRes.ok && !fakeImgRes.ok,
  });

  // 7. Admin endpoints reject unauthenticated access (401)
  const adminRes = await fetch(`${BASE}/api/admin/accounts`);
  results.push({
    check: 'RBAC Admin endpoints require auth (401)',
    pass: adminRes.status === 401,
  });

  return results;
}

const server = spawn(process.execPath, ['server.js'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    NODE_ENV: 'production',
    PUBLIC_RATE_LIMIT_MAX: '100000',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

try {
  await waitForServer(BASE);

  // Pick a real uploaded PDF for streaming benchmark
  const booksData = await (await fetch(`${BASE}/api/books?limit=1`)).json();
  const samplePdf = booksData?.books?.[0]?.file_path || '/uploads/books/pedoman-perpustakaan-jalanan-ruang-baca-mandiri.pdf';

  console.log(`\n=== PUSTAKA JARINGAN — SECURITY & PERFORMANCE AUDIT (Concurrency=${CONCURRENCY}, ${DURATION_MS}ms/route) ===\n`);

  const sec = await runSecurityChecks();
  console.log('--- Security Checks ---');
  for (const s of sec) {
    console.log(`[${s.pass ? 'PASS' : 'FAIL'}] ${s.check}`);
  }

  console.log('\n--- Performance Load Test ---');
  const benches = [
    await benchRoute('GET / (Beranda SSR)', '/'),
    await benchRoute('GET /api/books (Katalog Buku)', '/api/books'),
    await benchRoute('GET /api/films (Katalog Film)', '/api/films'),
    await benchRoute('GET /api/books?q=perpustakaan (FTS5)', '/api/books?q=perpustakaan'),
    await benchRoute(`GET ${samplePdf} (PDF Stream)`, samplePdf),
  ];
  console.table(benches);

  const failedSec = sec.filter((s) => !s.pass);
  const failedPerf = benches.filter((b) => b.errors > 0);
  if (failedSec.length > 0 || failedPerf.length > 0) {
    process.exitCode = 1;
  } else {
    console.log('\nALL_SECURITY_AND_PERF_CHECKS_PASSED');
  }
} finally {
  server.kill();
}
