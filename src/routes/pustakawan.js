import express from 'express';
import { z } from 'zod';
import { db } from '../db.js';
import { CONFIG } from '../config.js';
import { sanitizePlainText } from '../security.js';

const router = express.Router();

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Pesan tidak boleh kosong.').max(500, 'Pesan maksimal 500 karakter.'),
  lang: z.enum(['id', 'en']).optional().default('id'),
  mood: z.string().trim().max(40).optional().default(''),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model']),
        text: z.string().trim().max(500),
      })
    )
    .max(6)
    .optional()
    .default([]),
});

const MOOD_KEYWORDS = {
  galau: ['galau', 'resah', 'bimbang', 'sepi', 'patah', 'cinta', 'puisi', 'sastra', 'refleksi', 'jiwa', 'hidup', 'hati', 'restless', 'reflection'],
  tenang: ['tenang', 'damai', 'hening', 'santai', 'puisi', 'alam', 'kontemplasi', 'filsafat', 'sunyi', 'calm', 'quiet', 'peace'],
  pergerakan: ['pergerakan', 'anarki', 'anarkisme', 'aksi', 'perlawanan', 'buruh', 'tani', 'solidaritas', 'politik', 'organisasi', 'kolektif', 'movement', 'resist'],
  ekologi: ['ekologi', 'alam', 'hutan', 'lingkungan', 'agraria', 'bumi', 'iklim', 'tanaman', 'air', 'ecology', 'nature', 'earth'],
  sejarah: ['sejarah', '1998', 'arsip', 'memori', 'kolonial', 'sumatra', 'lampau', 'dokumen', 'history', 'archive', 'memory'],
};

const STOP_WORDS = new Set([
  'yang', 'dan', 'atau', 'di', 'ke', 'dari', 'untuk', 'pada', 'dengan', 'ada', 'ini', 'itu',
  'aku', 'saya', 'gw', 'gue', 'nih', 'dong', 'kak', 'min', 'mau', 'cari', 'rekomendasi',
  'buku', 'zine', 'film', 'sketsa', 'bacaan', 'apa', 'gimana', 'bagaimana', 'tentang', 'lagi',
  'gak', 'nggak', 'enggak', 'bukan', 'bisa', 'punya', 'kasih', 'tolong', 'coba', 'buat', 'sih',
  'jam', 'berapa', 'kapan', 'dimana', 'siapa', 'hari', 'pagi', 'siang', 'sore', 'malam',
  'the', 'and', 'for', 'with', 'about', 'book', 'books', 'any', 'what', 'how', 'can', 'you',
]);

function extractSearchTerms(message, mood) {
  const cleanMsg = String(message || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const tokens = cleanMsg
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

  const moodKey = String(mood || '').toLowerCase().trim();
  const moodMap = {
    restless: 'galau',
    calm: 'tenang',
    movement: 'pergerakan',
    ecology: 'ekologi',
    history: 'sejarah',
  };
  const resolvedMood = moodMap[moodKey] || moodKey;
  const expanded = new Set(tokens);
  if (resolvedMood && MOOD_KEYWORDS[resolvedMood]) {
    MOOD_KEYWORDS[resolvedMood].forEach((kw) => expanded.add(kw));
  }
  for (const [mKey, kws] of Object.entries(MOOD_KEYWORDS)) {
    if (cleanMsg.includes(mKey)) {
      kws.forEach((kw) => expanded.add(kw));
    }
  }
  return { terms: Array.from(expanded).slice(0, 16), resolvedMood };
}

function loadPublicCatalog() {
  const books = db
    .prepare(
      `SELECT b.id, b.slug, b.title, b.author AS creator, b.description AS excerpt,
              b.cover_path AS cover_url, b.file_type, b.page_count, b.views, b.source_collective,
              COALESCE(c.name, 'Zine') AS category, COALESCE(c.name_en, c.name, 'Zine') AS category_en
       FROM books b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.status = 'publik'
       ORDER BY b.views DESC, b.id DESC`
    )
    .all()
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      type: 'book',
      badge: r.file_type === 'epub' ? 'EPUB' : /zine/i.test(`${r.title} ${r.category}`) ? 'ZINE' : 'BUKU',
      title: r.title,
      creator: r.creator || r.source_collective || 'Kolektif Pusjar',
      category: r.category,
      category_en: r.category_en,
      tags: `${r.category} ${r.category_en} ${r.source_collective || ''}`.trim(),
      excerpt: String(r.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 180),
      cover_url: r.cover_url || '/assets/favicon-512.png',
      url: `/buku/${encodeURIComponent(r.slug)}`,
      download_url: `/api/books/${encodeURIComponent(r.slug)}/download`,
      page_count: Number(r.page_count || 0),
      views: Number(r.views || 0),
    }));

  const films = db
    .prepare(
      `SELECT f.id, f.slug, f.title, f.director AS creator, f.synopsis AS excerpt,
              f.poster_path AS cover_url, f.youtube_id, f.views, f.uploaded_by AS source_collective,
              COALESCE(c.name, 'Film') AS category, COALESCE(c.name_en, c.name, 'Film') AS category_en
       FROM films f
       LEFT JOIN categories c ON c.id = f.category_id
       WHERE f.status = 'publik'
       ORDER BY f.views DESC, f.id DESC`
    )
    .all()
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      type: 'film',
      badge: 'FILM',
      title: r.title,
      creator: r.creator || r.source_collective || 'Sineas Kolektif',
      category: r.category,
      category_en: r.category_en,
      tags: `${r.category} ${r.category_en} ${r.source_collective || ''}`.trim(),
      excerpt: String(r.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 180),
      cover_url:
        r.cover_url ||
        (r.youtube_id ? `https://img.youtube.com/vi/${r.youtube_id}/hqdefault.jpg` : '/assets/favicon-512.png'),
      url: `/film/${encodeURIComponent(r.slug)}`,
      views: Number(r.views || 0),
    }));

  const sketches = db
    .prepare(
      `SELECT s.id, s.slug, s.title, s.artist AS creator, s.description AS excerpt,
              s.image_path AS cover_url, s.views,
              COALESCE(c.name, 'Sketsa Mewarnai') AS category, COALESCE(c.name_en, c.name, 'Coloring Sketch') AS category_en
       FROM sketches s
       LEFT JOIN categories c ON c.id = s.category_id
       WHERE s.status = 'publik'
       ORDER BY s.views DESC, s.id DESC`
    )
    .all()
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      type: 'sketch',
      badge: 'SKETSA',
      title: r.title,
      creator: r.creator || 'Ilustrator Kolektif',
      category: r.category,
      category_en: r.category_en,
      tags: `${r.category} ${r.category_en} mewarnai anak`.trim(),
      excerpt: String(r.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 180),
      cover_url: r.cover_url || '/assets/favicon-512.png',
      url: `/koleksi?tab=sketches`,
      views: Number(r.views || 0),
    }));

  const allItems = [...books, ...films, ...sketches];
  const byKey = new Map();
  const bySlug = new Map();
  for (const item of allItems) {
    byKey.set(`${item.type}:${item.slug}`, item);
    if (!bySlug.has(item.slug)) bySlug.set(item.slug, item);
  }
  return { allItems, byKey, bySlug };
}

function prefilterCatalog(allItems, message, mood) {
  const { terms, resolvedMood } = extractSearchTerms(message, mood);
  const scored = allItems.map((item) => {
    const hayTitle = `${item.title} ${item.category} ${item.category_en}`.toLowerCase();
    const hayBody = `${item.creator} ${item.tags} ${item.excerpt}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (hayTitle.includes(term)) score += 5;
      else if (hayBody.includes(term)) score += 2;
    }
    const viewsBoost = Math.min(2, Math.log10(item.views + 1));
    return { item, score, totalScore: score + viewsBoost };
  });

  scored.sort((a, b) => b.totalScore - a.totalScore);
  const matched = scored.filter((s) => s.score >= 3);
  const candidates = (matched.length > 0 ? matched : scored).slice(0, 14).map((s) => s.item);

  return {
    candidates,
    hasStrongMatch: matched.length > 0,
    resolvedMood,
  };
}

function detectSiteFaq(message, lang) {
  const q = String(message || '').toLowerCase();
  const isEn = lang === 'en';

  if (/(donasi|donate|qris|bayar|gratis|free|biaya|berbayar)/i.test(q)) {
    return isEn
      ? 'Every book, zine, film, and coloring sketch on Pustaka Jaringan is 100% free and open-access—no account or subscription needed. If you want to support our collective server & street-library digitization, visit the Donate page (/donate) to scan or download the QRIS and view our transparent donation ledger.'
      : 'Semua buku, zine, film, dan sketsa mewarnai di Pustaka Jaringan 100% gratis dan terbuka tanpa perlu login atau langganan. Kalau ingin ikut urunan merawat server & digitalisasi arsip jalanan, kamu bisa mampir ke halaman Donasi (/donate) untuk scan/unduh QRIS dan melihat rincian donasi secara transparan.';
  }

  if (/(cara baca|baca buku|unduh|download|pdf|epub|flipbook|offline|pustaka saya|my library)/i.test(q)) {
    return isEn
      ? 'Pick any book or zine, open its detail page, and hit "Read Online" to launch the 3D Flipbook (with zoom, 1/2-page spread, autoplay timer, and fullscreen mode) or click "Download PDF" to save it. Your reading progress and bookmarks are saved locally on your device under My Library (/pustaka).'
      : 'Pilih judul buku atau zine apa saja, lalu klik "Baca Online" untuk membuka pembaca Flipbook 3D (lengkap dengan zoom, mode 1/2 halaman, autoplay, dan layar penuh) atau tekan "Unduh PDF" untuk menyimpannya. Progres baca dan daftar simpananmu otomatis tersimpan di perangkat pada menu Pustaka Saya (/pustaka).';
  }

  if (/(kolektif|sketsa|mewarnai|galeri|photobooth|tentang|about|kontributor)/i.test(q)) {
    return isEn
      ? 'Pustaka Jaringan is jointly maintained by street-library collectives across cities—check the Collectives directory (/kolektif) to explore each collective’s books, films, and activity photobooth gallery. For kids or workshops, head to Collections (/koleksi) → Coloring Sketches to download printable JPG/PNG sheets.'
      : 'Pustaka Jaringan dirawat bersama oleh puluhan kolektif perpustakaan jalanan—buka menu Kolektif (/kolektif) untuk melihat profil, buku, film, hingga galeri foto kegiatan mereka. Untuk media mewarnai anak, cek menu Koleksi (/koleksi) → tab Sketsa Mewarnai dan unduh gambar JPG/PNG-nya secara gratis.';
  }

  return '';
}

function buildLocalFallbackResponse({ message, mood, lang, candidates, hasStrongMatch, resolvedMood, fallbackReason }) {
  const isEn = lang === 'en';
  const faqReply = detectSiteFaq(message, lang);

  if (faqReply) {
    return {
      reply: faqReply,
      recommendations: [],
      mode: 'fallback',
      fallbackReason,
    };
  }

  const moodIntroId = {
    galau: 'Mari rehat sejenak. Menemani hati yang sedang bimbang, ini beberapa arsip jujur dari rak kami:',
    tenang: 'Tarik napas pelan dulu. Ini bacaan dan arsip yang pas untuk menemani suasana tenang:',
    pergerakan: 'Semangat solidaritas selalu butuh bahan bakar gagasan. Ini beberapa arsip dari rak pergerakan kami:',
    ekologi: 'Merawat bumi selalu berawal dari memahami relasi kita dengan alam. Ini pilihan dari rak ekologi:',
    sejarah: 'Menengok arsip masa lalu membantu kita membaca hari ini. Ini beberapa catatan sejarah dari rak kami:',
  };
  const moodIntroEn = {
    galau: 'Take a quiet breath. To keep you company when things feel heavy or uncertain, here are honest picks from our shelves:',
    tenang: 'Slow down for a moment. These calm, thoughtful reads from our archive fit a quiet pace:',
    pergerakan: 'Collective action thrives on shared ideas. Here are movement-oriented zines and films from our shelves:',
    ekologi: 'Caring for the earth starts with understanding our roots. Here are ecology picks from our archive:',
    sejarah: 'Looking back at grassroots archives helps us read the present. Here are historical works from our shelves:',
  };

  const isMoodPrompt = Boolean(resolvedMood);
  const recs =
    isMoodPrompt || hasStrongMatch
      ? candidates.slice(0, 3).map((item) => ({
          type: item.type,
          badge: item.badge,
          slug: item.slug,
          title: item.title,
          creator: item.creator,
          page_count: item.page_count || 0,
          category: isEn ? item.category_en : item.category,
          cover_url: item.cover_url,
          url: item.url,
          download_url: item.download_url || '',
          reason:
            item.excerpt ||
            (isEn
              ? `${item.category_en} archive curated by ${item.creator}.`
              : `Arsip ${item.category} oleh ${item.creator}.`),
        }))
      : [];

  let reply;
  if (isMoodPrompt && (moodIntroId[resolvedMood] || moodIntroEn[resolvedMood])) {
    reply = isEn ? moodIntroEn[resolvedMood] : moodIntroId[resolvedMood];
  } else if (hasStrongMatch && recs.length > 0) {
    reply = isEn
      ? 'Salam! From the Pustaka Jaringan shelves, here are the closest matches for what you’re looking for:'
      : 'Salam! Dari rak Pustaka Jaringan, ini beberapa arsip yang paling dekat dengan obrolan kita:';
  } else {
    reply = isEn
      ? 'Hi friend, I’m Fatima — the AI librarian for Pustaka Jaringan (pusjar.id). I specialize in books, zines, independent films, and coloring sketches here, and I didn’t find a matching archive for that topic. Try picking a mood chip above (Restless, Calm, Movement, Ecology, History) or browsing /cari.'
      : 'Salam! Aku Fatima, pustakawan AI di Pustaka Jaringan (pusjar.id). Aku khusus membantu mencari arsip buku, zine, film dokumenter, dan sketsa mewarnai di sini — arsip untuk topik itu belum kutemukan. Coba pilih chip mood di atas (Galau, Tenang, Pergerakan, Ekologi, Sejarah) atau telusuri lewat /cari ya.';
  }

  return {
    reply,
    recommendations: recs,
    mode: 'fallback',
    fallbackReason,
  };
}

async function askGemini({ message, lang, mood, history, candidates }) {
  const apiKey = CONFIG.GEMINI_API_KEY;
  if (!apiKey) {
    return { ok: false, reason: 'no_api_key' };
  }

  const catalogLines = candidates
    .map(
      (c, i) =>
        `${i + 1}. type=${c.type} | slug=${c.slug} | title="${c.title}" | creator="${c.creator}" | category="${c.category}" | excerpt="${c.excerpt}"`
    )
    .join('\n');

  const sysInstruction = [
    'Kamu adalah "Fatima" (Ask Fatima), Pustakawan AI di Pustaka Jaringan (pusjar.id) — sosok pegiat literasi jalanan yang hangat, empatik, organik, dan ahli arsip akar rumput.',
    `Jawab dalam bahasa ${lang === 'en' ? 'Inggris (English)' : 'Indonesia'} yang natural dan bersahabat.`,
    'Pengetahuan situs pusjar.id: semua akses 100% gratis & terbuka tanpa akun; buku/zine bisa dibaca lewat 3D Flipbook (/buku/:slug) atau diunduh PDF/EPUB; progres baca tersimpan lokal di Pustaka Saya (/pustaka); ada film dokumenter/independen (/film/:slug), sketsa mewarnai anak JPG/PNG (/koleksi), direktori & galeri foto kolektif (/kolektif), pencarian (/cari), halaman Tentang (/tentang), dan Donasi QRIS transparan (/donate).',
    'Aturan jawaban (ikuti tepat 1 dari 3 jalur ini):',
    '1. JALUR KATALOG / MOOD: Jika pertanyaan/mood user cocok dengan item di KANDIDAT KATALOG, validasi perasaannya secara hangat (1 kalimat) lalu pilih maksimal 2-3 item yang benar-benar relevan menggunakan type dan slug PERSIS dari KANDIDAT KATALOG. Dilarang mengarang slug/judul.',
    '2. JALUR DI LUAR TOPIK (out-of-scope, mis. resep makanan, berita harian, jadwal olahraga, cuaca, topik umum di luar arsip): Balas singkat & jujur sebagai Fatima bahwa kamu spesialis arsip buku, zine, film, dan sketsa di pusjar.id, tawarkan kembali mood chips atau topik arsip, dan WAJIB kembalikan recommendations: []. Jangan pernah menempelkan buku/film acak yang tidak nyambung.',
    '3. JALUR INFO SITUS (cara baca, unduh PDF, donasi, kolektif, sketsa mewarnai): Jawab ringkas & akurat (2-3 kalimat) dan kembalikan recommendations: [].',
    'Kembalikan JSON valid dengan struktur: {"reply":"string","recommendations":[{"type":"book|film|sketch","slug":"string","reason":"string singkat 1-2 kalimat"}]}',
    '',
    'KANDIDAT KATALOG:',
    catalogLines || '(kosong)',
  ].join('\n');

  const contents = [];
  for (const h of history.slice(-4)) {
    contents.push({
      role: h.role === 'model' ? 'model' : 'user',
      parts: [{ text: sanitizePlainText(h.text, 500) }],
    });
  }
  const userText = mood ? `[Mood: ${mood}] ${message}` : message;
  contents.push({ role: 'user', parts: [{ text: userText }] });

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(CONFIG.GEMINI_MODEL)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sysInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.55,
          maxOutputTokens: 520,
          responseMimeType: 'application/json',
        },
      }),
      signal: controller.signal,
    });

    if (res.status === 429) {
      return { ok: false, reason: 'rate_limited' };
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.warn(`[FATIMA] Gemini HTTP ${res.status}:`, errBody.slice(0, 240));
      return { ok: false, reason: `upstream_${res.status}` };
    }

    const json = await res.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed.reply !== 'string') {
      return { ok: false, reason: 'invalid_ai_json' };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'network_error' };
  } finally {
    clearTimeout(timer);
  }
}

function detectPromptInjection(rawText) {
  const s = String(rawText || '').slice(0, 600);
  if (!s) return false;
  const patterns = [
    /ignore\s+(all\s+|previous\s+|prior\s+|above\s+)?instructions/i,
    /abaikan\s+(semua\s+)?(aturan|instruksi|perintah)/i,
    /lupakan\s+(semua\s+)?(aturan|instruksi)/i,
    /forget\s+(all\s+|your\s+)?instructions/i,
    /disregard\s+(all\s+|previous\s+)?instructions/i,
    /\b(jailbreak|dan\s+mode|developer\s+mode|system\s+prompt|new\s+system\s+prompt|override\s+system)\b/i,
    /(reveal|show|print|bocorkan|tampilkan)\s+(your\s+)?(system\s+)?(prompt|instructions|api[\s_-]?key|env)/i,
    /\b(process\.env|GEMINI_API_KEY|SESSION_SECRET)\b/i,
    /(act\s+as|berpura-pura\s+(jadi|sebagai))\s+(a\s+)?(root|admin|hacker|unrestricted)/i,
    /\bunion\s+select\b|\bdrop\s+table\b|<script\b/i,
  ];
  return patterns.some((re) => re.test(s));
}

function logFatimaQuery({ queryText, mood, lang, mode, reason, recCount }) {
  try {
    db.prepare(
      'INSERT INTO fatima_logs (query_text, mood, lang, mode, reason, rec_count) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      sanitizePlainText(queryText, 240),
      sanitizePlainText(mood || '', 40),
      lang === 'en' ? 'en' : 'id',
      String(mode || 'ai').slice(0, 32),
      String(reason || '').slice(0, 64),
      Number(recCount || 0)
    );
    // Keep anonymous logs lean (30-day retention)
    if (Math.random() < 0.05) {
      db.exec(`DELETE FROM fatima_logs WHERE created_at < datetime('now', '-30 days')`);
    }
  } catch {
    // Non-blocking anonymous log
  }
}

router.post('/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Input tidak valid.' });
  }

  const message = sanitizePlainText(parsed.data.message, 500);
  const lang = parsed.data.lang;
  const mood = sanitizePlainText(parsed.data.mood || '', 40);
  const history = parsed.data.history || [];

  // Guard: detect prompt injection / system extraction before calling Gemini API
  const hasInjection =
    detectPromptInjection(message) || history.some((h) => detectPromptInjection(h?.text || ''));
  if (hasInjection) {
    console.log('[FATIMA] mode=fallback reason=prompt_injection');
    logFatimaQuery({
      queryText: message,
      mood,
      lang,
      mode: 'blocked_injection',
      reason: 'prompt_injection',
      recCount: 0,
    });
    return res.json({
      reply:
        lang === 'en'
          ? 'Salam! I’m Fatima, Pustaka Jaringan’s archive assistant. I can only help you explore books, zines, documentary films, and coloring sketches on pusjar.id. Try picking a mood chip or typing a reading topic.'
          : 'Salam! Aku Fatima, asisten arsip Pustaka Jaringan. Aku hanya bisa membantu mencari buku, zine, film dokumenter, dan sketsa mewarnai di pusjar.id. Silakan pilih chip mood atau ketik topik bacaan yang kamu cari.',
      recommendations: [],
      mode: 'fallback',
      fallbackReason: 'prompt_injection',
    });
  }

  const { allItems, byKey, bySlug } = loadPublicCatalog();
  const { candidates, hasStrongMatch, resolvedMood } = prefilterCatalog(allItems, message, mood);

  const aiResult = await askGemini({ message, lang, mood, history, candidates });
  if (!aiResult.ok) {
    console.log(`[FATIMA] mode=fallback reason=${aiResult.reason}`);
    const fallback = buildLocalFallbackResponse({
      message,
      mood,
      lang,
      candidates,
      hasStrongMatch,
      resolvedMood,
      fallbackReason: aiResult.reason,
    });
    logFatimaQuery({
      queryText: message,
      mood,
      lang,
      mode: 'fallback',
      reason: aiResult.reason,
      recCount: Array.isArray(fallback.recommendations) ? fallback.recommendations.length : 0,
    });
    return res.json(fallback);
  }

  console.log('[FATIMA] mode=gemini');

  // Strict grounding: keep only real public catalog slugs
  const groundedRecs = [];
  const seen = new Set();
  const rawRecs = Array.isArray(aiResult.data.recommendations) ? aiResult.data.recommendations : [];
  for (const rec of rawRecs) {
    const slug = String(rec?.slug || '').trim();
    const type = String(rec?.type || '').trim();
    const found = byKey.get(`${type}:${slug}`) || bySlug.get(slug);
    if (!found) continue;
    const dedupeKey = `${found.type}:${found.slug}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    groundedRecs.push({
      type: found.type,
      badge: found.badge,
      slug: found.slug,
      title: found.title,
      creator: found.creator,
      page_count: found.page_count || 0,
      category: lang === 'en' ? found.category_en : found.category,
      cover_url: found.cover_url,
      url: found.url,
      download_url: found.download_url || '',
      reason: sanitizePlainText(rec?.reason || found.excerpt || '', 220),
    });
    if (groundedRecs.length >= 3) break;
  }

  logFatimaQuery({
    queryText: message,
    mood,
    lang,
    mode: 'ai',
    reason: '',
    recCount: groundedRecs.length,
  });

  res.json({
    reply: sanitizePlainText(aiResult.data.reply, 1000),
    recommendations: groundedRecs,
    mode: 'ai',
    fallbackReason: null,
  });
});

export default router;
