import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { db, uniqueBookSlug, uniqueCategorySlug, uniqueFilmSlug } from './db.js';
import { COVERS_DIR, PDF_DIR } from './config.js';
import { generateBase32Secret, hashPassword } from './auth.js';
import { extractPdfText, saveGeneratedCover } from './pdf.js';

const CATEGORIES = [
  {
    name: 'Teori',
    name_en: 'Theory',
    description: 'Esai kritis, filsafat sosial, ekologi politik, dan kajian struktur kekuasaan.',
    description_en: 'Critical essays, social philosophy, political ecology, and power analysis.',
  },
  {
    name: 'Sejarah',
    name_en: 'History',
    description: 'Sejarah lisan, kronik gerakan rakyat, dan arsip pers independen Nusantara.',
    description_en: 'Oral history, chronicles of popular movements, and independent press archives.',
  },
  {
    name: 'Sastra Perlawanan',
    name_en: 'Resistance Literature',
    description: 'Puisi, prosa pendek, naskah teater jalanan, dan surat-surat dari ruang sunyi.',
    description_en: 'Poetry, short prose, street theater scripts, and letters from quiet margins.',
  },
  {
    name: 'Panduan Organisasi',
    name_en: 'Organizing Guides',
    description: 'Manual praktis pengelolaan perpustakaan jalanan, arsip mandiri, dan kerja kolektif.',
    description_en: 'Practical manuals for street libraries, independent archiving, and collective work.',
  },
  {
    name: 'Zine',
    name_en: 'Zines',
    description: 'Terbitan swadaya, fotokopian, risografi, dan catatan pinggir dari ruang kota.',
    description_en: 'Self-published pamphlets, photocopied editions, risographs, and urban marginalia.',
  },
  {
    name: 'Dokumentasi',
    name_en: 'Documentation',
    description: 'Laporan lapangan, transkrip diskusi publik, kronologi agraria, dan kliping arsip.',
    description_en: 'Field reports, public discussion transcripts, agrarian timelines, and press clippings.',
  },
];

const SEED_BOOKS = [
  {
    title: 'Pedoman Perpustakaan Jalanan & Ruang Baca Mandiri',
    author: 'Kolektif Lapak Baca Selatan',
    category: 'Panduan Organisasi',
    year: 2024,
    language: 'id',
    source_collective: 'Perpustakaan Jalanan Bandung',
    views: 842,
    readers: 519,
    downloads: 214,
    shares: 63,
    description:
      'Buku pegangan praktis untuk merintis, merawat, dan mengedarkan perpustakaan jalanan tanpa bergantung pada lembaga komersial. Memuat tata kelola katalog sederhana, keamanan kontributor, dan strategi distribusi literatur alternatif.',
    chapters: [
      {
        heading: 'Bab I: Mengapa Lapak Baca Tetap Penting',
        body: 'Perpustakaan jalanan lahir dari kebutuhan sederhana: mempertemukan teks dengan pembacanya di ruang publik tanpa pagar birokrasi. Di trotoar, taman kota, beranda stasiun, dan halaman kampung, buku tidak lagi menjadi komoditas yang hanya bisa dijangkau oleh segelintir orang.\n\nSetiap koper buku yang digelar pada sore hari adalah pernyataan bahwa pengetahuan dapat dirawat secara gotong royong. Pembaca datang bukan sebagai konsumen, melainkan sebagai kawan dialog yang turut menjaga keberlangsungan arsip bersama.',
      },
      {
        heading: 'Bab II: Katalogisasi Sederhana & Sirkulasi Terbuka',
        body: 'Pengelolaan arsip kolektif tidak membutuhkan perangkat mahal. Cukup catat judul, nama penulis atau nama pena, tahun terbit, kategori, serta kondisi fisik buku. Gunakan sistem peminjaman berbasis saling percaya dengan catatan minimal agar privasi pembaca tetap terlindungi.\n\nJangan mengumpulkan data pribadi yang tidak perlu seperti nomor identitas atau alamat rinci. Arsip yang sehat justru meminimalkan jejak administratif sambil memaksimalkan akses pengetahuan.',
      },
      {
        heading: 'Bab III: Digitalisasi & Pemindaian Dokumen Rapuh',
        body: 'Banyak terbitan zine, selebaran, dan buku stensilan dari dekade 1980-an hingga awal 2000-an mulai lapuk dimakan kelembapan. Pemindaian dengan resolusi minimal 300 DPI dan pengenalan teks optik (OCR) memungkinkan naskah-naskah tersebut dibaca kembali lintas generasi.\n\nSimpan salinan cadangan secara berkala di lebih dari satu media penyimpanan. Distribusikan berkas PDF yang ringan agar tetap cepat dibuka pada jaringan seluler di berbagai daerah.',
      },
      {
        heading: 'Bab IV: Etika Keamanan Kontributor & Sumber',
        body: 'Sebelum menerbitkan dokumen lapangan atau kesaksian lisan secara terbuka, pastikan seluruh nama individu rentan telah disamarkan atas persetujuan narasumber. Metadata berkas digital seperti nama penulis perangkat lunak atau lokasi pemindaian sebaiknya dibersihkan terlebih dahulu.\n\nKolektif arsip wajib memiliki mekanisme penarikan atau penyembunyian dokumen apabila sewaktu-waktu muncul risiko keamanan bagi kontributor.',
      },
    ],
  },
  {
    title: 'Kronik Pers Stensil & Fotokopi 1978–1998',
    author: 'R. Darmawan & Tim Arsip Kota',
    category: 'Sejarah',
    year: 2021,
    language: 'id',
    source_collective: 'Taman Baca Merdeka',
    views: 1120,
    readers: 684,
    downloads: 309,
    shares: 89,
    description:
      'Penelusuran sejarah penerbitan bawah tanah di Indonesia selama dua dekade: dari mesin tik manual, lembaran stensil bertinta ungu, hingga jaringan fotokopi malam di kampus dan kantong buruh.',
    chapters: [
      {
        heading: 'Pengantar: Suara di Balik Kertas Buram',
        body: 'Ketika saluran informasi arus utama berada di bawah pengawasan ketat, kertas buram dan tinta stensil mengambil alih fungsi ruang publik. Di kamar indekos sempit dan gudang belakang rumah, buletin kecil dicetak ratusan eksemplar lalu diedarkan dari tangan ke tangan.\n\nArsip ini merekam jejak distribusi yang nyaris hilang dari buku sejarah resmi. Setiap lipatan kertas menyimpan keberanian redaktur anonim, tukang ketik, hingga kurir sepeda yang menjaga peredaran gagasan.',
      },
      {
        heading: 'Mesin Stensil, Kertas Stensil, dan Sirkulasi Kampus',
        body: 'Pada akhir 1970-an, mesin duplikator manual menjadi perangkat paling berharga bagi kelompok studi mahasiswa. Satu kesalahan ketik di atas master stensil harus diperbaiki dengan cairan koreksi khusus sebelum dicetak berulang kali.\n\nBuletin yang selesai dicetak biasanya dilipat kecil agar mudah diselipkan di dalam buku pelajaran. Distribusi dilakukan secara berantai: setiap pembaca didorong untuk memperbanyak kembali salinan di lingkungan masing-masing.',
      },
      {
        heading: 'Era Fotokopi Malam dan Jaringan Antar-Kota',
        body: 'Memasuki dekade 1990-an, mesin fotokopi mempercepat penggandaan naskah secara drastis. Pamflet tipis, terjemahan esai sosial, hingga laporan peristiwa lokal dapat berpindah dari Yogyakarta ke Jakarta, Surabaya, Makassar, dan Medan hanya dalam hitungan hari.\n\nKualitas cetak yang sering kali miring dan kabur justru melahirkan estetika grafis khas penerbitan bawah tanah yang hingga kini menginspirasi komunitas zine kontemporer.',
      },
      {
        heading: 'Merawat Memori Kolektif Hari Ini',
        body: 'Sebagian besar buletin stensil dicetak di atas kertas koran asam yang mudah menguning dan rapuh. Upaya pengarsipan digital bertujuan menjaga agar saksi sejarah tersebut tidak punah sekaligus membuka ruang kajian bagi peneliti muda dan masyarakat luas.',
      },
    ],
  },
  {
    title: 'Catatan Pinggir Ekologi & Ruang Bersama',
    author: 'Nadia Kusuma',
    category: 'Teori',
    year: 2025,
    language: 'id',
    source_collective: 'Kolektif Riset Agraria',
    views: 675,
    readers: 412,
    downloads: 178,
    shares: 51,
    description:
      'Kumpulan esai teori sosial mengenai tata kelola ruang bersama (commons), kedaulatan pangan, serta hubungan antara memori ekologis warga dan ketahanan komunitas menghadapi krisis iklim.',
    chapters: [
      {
        heading: '1. Pengertian Ruang Bersama (The Commons)',
        body: 'Ruang bersama bukan sekadar tanah kosong tanpa pemilik, melainkan relasi sosial yang hidup antara komunitas dan sumber daya yang dirawat bersama: hutan adat, mata air kampung, benih lokal, hingga pengetahuan kolektif.\n\nKetika ruang bersama dipagari demi kepentingan akumulasi semata, yang hilang bukan hanya akses material, melainkan juga pranata solidaritas yang menopang kehidupan sehari-hari warga.',
      },
      {
        heading: '2. Ekologi Pengetahuan dan Arsip Terbuka',
        body: 'Sama seperti benih yang terus tumbuh bila dibagikan dan ditanam kembali, pengetahuan tumbuh subur dalam ekosistem terbuka. Arsip digital independen berperan sebagai lumbung benih intelektual yang menjaga keragaman gagasan di luar algoritma komersial.\n\nMembaca bersama di taman baca atau lewat perangkat sederhana adalah bentuk perawatan ekologi pengetahuan yang nyata.',
      },
      {
        heading: '3. Dari Pemetaan Partisipatif ke Aksi Kolektif',
        body: 'Warga yang memetakan sendiri sungai, kebun, dan jalur rawan bencana membangun kedaulatan informasi dari bawah. Data yang lahir dari pengalaman hidup sehari-hari sering kali jauh lebih akurat dan bermakna dibandingkan laporan teknokratis dari jauh.',
      },
      {
        heading: '4. Penutup: Merawat Masa Depan yang Layak Huni',
        body: 'Ketahanan komunitas selalu bertumpu pada kemampuan merawat jaringan saling bantu. Dengan mendokumentasikan praktik-praktik baik di tingkat akar rumput, kita meninggalkan peta navigasi yang berguna bagi generasi mendatang.',
      },
    ],
  },
  {
    title: 'Antologi Puisi Trotoar & Lampu Kota',
    author: 'Berbagai Penulis (Ed. S. Pratama)',
    category: 'Sastra Perlawanan',
    year: 2023,
    language: 'id',
    source_collective: 'Sanggar Kata Pinggiran',
    views: 938,
    readers: 601,
    downloads: 245,
    shares: 94,
    description:
      'Empat puluh sajak dan prosa lirik yang ditulis oleh pekerja malam, pengamen, pelajar, dan penulis independen di berbagai sudut kota. Merayakan keteguhan hidup sehari-hari dan imajinasi perubahan.',
    chapters: [
      {
        heading: 'Bagian I: Lampu Merkuri dan Langkah Pulang',
        body: 'Di bawah tiang lampu yang berkedip ragu,\nkita mengeja ulang nama-nama jalan yang diganti tanpa permisi.\nSepatu tua menyimpan debu tiga kecamatan,\nnamun di saku jaket masih terlipat selebaran puisi.\n\nKota boleh membangun menara kaca setinggi awan,\ntetapi percakapan paling jujur tetap tumbuh di bangku kayu warung kopi.',
      },
      {
        heading: 'Bagian II: Surat untuk Perpustakaan Kecil',
        body: 'Terima kasih untuk rak bambu di sudut gang,\ntempat buku-buku tanpa sampul keras saling bersandar.\nDi halaman ketiga puluh dua ada garis pensil pembaca sebelumnya,\nsebuah tanda bahwa kita tidak pernah benar-benar membaca sendirian.\n\nSetiap catatan pinggir adalah jabat tangan melintasi waktu.',
      },
      {
        heading: 'Bagian III: Nyanyian Pekerja Shift Malam',
        body: 'Ketika sebagian besar jendela sudah gelap,\nmesin cetak, dapur roti, dan pelabuhan baru saja memulai babak baru.\nTangan yang berbau tinta dan garam tahu betul,\nbahwa pagi tidak datang dengan sendirinya — pagi selalu dikerjakan bersama.',
      },
      {
        heading: 'Catatan Penyunting',
        body: 'Seluruh karya dalam antologi ini diedarkan di bawah lisensi berbagi bebas non-komersial. Pembaca dipersilakan membacakan ulang di ruang publik, menggandakan untuk taman baca, atau menerjemahkannya ke bahasa daerah masing-masing.',
      },
    ],
  },
  {
    title: 'ZINE #07: Dapur Umum, Solidaritas & Kota yang Lapar',
    author: 'Kolektif Cetak Risograf Timur',
    category: 'Zine',
    year: 2026,
    language: 'id',
    source_collective: 'Ruang Zine Surabaya',
    views: 521,
    readers: 344,
    downloads: 162,
    shares: 72,
    description:
      'Edisi ketujuh zine swadaya yang mendokumentasikan praktik dapur umum warga, kebun pangan perkotaan, resep hemat berbahan lokal, serta wawancara dengan penggerak solidaritas pangan.',
    chapters: [
      {
        heading: 'Editorial: Sepiring Hangat sebagai Politik Sehari-hari',
        body: 'Dapur umum bukan proyek karitas yang memisahkan pemberi dan penerima. Di sekitar tungku dan panci besar, siapa saja ikut memotong sayur, menyeduh teh, berbagi cerita, dan memastikan tidak ada tetangga yang tidur dalam keadaan lapar.\n\nZine ini disusun dari catatan wawancara, sketsa logistik, serta daftar bahan pangan lokal yang mudah diperoleh di pasar tradisional.',
      },
      {
        heading: 'Daftar Periksa Dapur Solidaritas Cepat Tanggap',
        body: '1. Tentukan titik kumpul yang mudah dijangkau kendaraan roda dua dan memiliki sumber air bersih.\n2. Susun pembagian kerja bergilir: belanja bahan, memasak, pengemasan ramah lingkungan, dan distribusi.\n3. Catat kebutuhan khusus seperti makanan lunak untuk lansia dan balita.\n4. Kelola kas secara transparan di papan tulis terbuka agar setiap kontributor mengetahui aliran sumber daya.',
      },
      {
        heading: 'Kebun Pekarangan & Bank Benih Gang',
        body: 'Lahan sempit di sela rumah kontrakan masih bisa dimanfaatkan dengan polybag, ember bekas, dan rak vertikal. Kangkung, bayam, cabai rawit, dan kemangi tumbuh cepat serta mengurangi ketergantungan pada rantai pasok panjang.\n\nSisihkan sebagian tanaman terbaik hingga berbunga dan menghasilkan biji untuk disimpan di bank benih kampung.',
      },
      {
        heading: 'Kolofon & Cara Mencetak Ulang Zine Ini',
        body: 'Zine ini dirancang dalam format A5 agar mudah dicetak bolak-balik pada kertas A4 biasa lalu dilipat dua dan distapler di tengah. Sebarkan secara bebas di kedai kopi, kampus, pos ronda, dan perpustakaan jalanan.',
      },
    ],
  },
  {
    title: 'DIY Archiving & Community Memory Handbook',
    author: 'Southeast Underground Librarians Network',
    category: 'Panduan Organisasi',
    year: 2025,
    language: 'en',
    source_collective: 'Regional Independent Archive Network',
    views: 492,
    readers: 289,
    downloads: 141,
    shares: 48,
    description:
      'An open-access English handbook for grassroots collectives, zine distros, and independent libraries building resilient digital and physical archives with minimal budgets and privacy-first tools.',
    chapters: [
      {
        heading: 'Chapter 1: Archiving from Below',
        body: 'Mainstream institutions rarely preserve pamphlets, street posters, community newsletters, or oral histories produced by marginalized groups. Grassroots archiving fills this gap by treating everyday documentation as living heritage.\n\nAn independent archive does not require massive servers or corporate sponsorships. Consistency, clear metadata, open formats like PDF and plain text, and distributed backups matter far more.',
      },
      {
        heading: 'Chapter 2: Metadata Standards for Small Collectives',
        body: 'Keep metadata lean yet searchable: title, creator or collective name, publication year, language, thematic category, and a short plain-language summary. Extract full text whenever possible so readers can search inside documents, not just by titles.\n\nAlways respect pseudonyms and anonymization requests from contributors.',
      },
      {
        heading: 'Chapter 3: Resilient Storage & Offline Circulation',
        body: 'Follow the 3-2-1 backup principle: maintain at least three copies of your archive, across two different storage media, with one copy stored off-site or with a partner collective. Pair web platforms with offline USB libraries and printable zine editions.',
      },
      {
        heading: 'Chapter 4: Accessible Reading on Any Device',
        body: 'Many readers access community archives on older smartphones over limited mobile data. Optimize PDF sizes, support dark mode for night reading, provide text-to-speech for accessibility, and allow direct downloads without paywalls or mandatory accounts.',
      },
    ],
  },
  {
    title: 'Laporan Lapangan: Peta Konflik & Ketahanan Pesisir Utara',
    author: 'Tim Dokumentasi Pesisir',
    category: 'Dokumentasi',
    year: 2024,
    language: 'id',
    source_collective: 'Forum Dokumentasi Warga Pesisir',
    views: 618,
    readers: 377,
    downloads: 193,
    shares: 57,
    description:
      'Dokumentasi kronologis mengenai abrasi, perubahan mata pencaharian nelayan tradisional, serta inisiatif rehabilitasi mangrove berbasis warga di sepanjang pesisir utara Jawa.',
    chapters: [
      {
        heading: 'Ringkasan Eksekutif',
        body: 'Laporan ini menghimpun hasil wawancara bersama 45 keluarga nelayan tradisional, pemetaan garis pantai selama lima tahun terakhir, serta catatan inisiatif swadaya warga dalam memulihkan sabuk hijau mangrove.\n\nSeluruh nama narasumber dalam laporan publik ini menggunakan inisial guna menjaga keselamatan dan privasi warga.',
      },
      {
        heading: 'Perubahan Garis Pantai dan Dampaknya',
        body: 'Kenaikan muka air laut dan perubahan arus akibat reklamasi mengubah jadwal melaut nelayan perahu kecil. Rob yang dahulu hanya datang pada musim tertentu kini menggenangi permukiman hampir setiap bulan purnama.\n\nWarga secara swadaya meninggikan jalan lingkungan serta membangun sistem peringatan dini pasang surut berbasis grup pesan komunitas.',
      },
      {
        heading: 'Rehabilitasi Mangrove Berbasis Komunitas',
        body: 'Kelompok ibu-ibu pesisir mengembangkan pembibitan mangrove mandiri dengan memanfaatkan botol bekas dan ranting bambu sebagai pemecah ombak sementara. Dalam tiga tahun, tingkat kelangsungan hidup bibit meningkat dari 35 persen menjadi lebih dari 70 persen.',
      },
      {
        heading: 'Rekomendasi & Arsip Terbuka',
        body: 'Dokumen ini diterbitkan secara terbuka agar dapat digunakan sebagai bahan belajar bersama komunitas pesisir lain di Nusantara yang menghadapi tantangan ekologis serupa.',
      },
    ],
  },
  {
    title: 'Letters from the Underground Printing Press',
    author: 'A. S. Kartini Collective (Trans.)',
    category: 'Sejarah',
    year: 1996,
    language: 'en',
    source_collective: 'Archival Translation Working Group',
    views: 410,
    readers: 256,
    downloads: 118,
    shares: 39,
    description:
      'Translated correspondence and essays from independent Indonesian printmakers, student editors, and community librarians active during the late 1980s and 1990s.',
    chapters: [
      {
        heading: 'Translator Preface',
        body: 'These letters were originally collected in a mimeographed booklet circulated among university reading circles in 1996. They offer an intimate look at the daily craft, humor, and quiet determination behind underground publishing.',
      },
      {
        heading: 'Letter I: The Smell of Ink at Midnight',
        body: 'Dear comrade, we finally repaired the second-hand roller with rubber tubing borrowed from a bicycle workshop. Two hundred copies of the peasant chronicle are drying on clotheslines across the courtyard before dawn.\n\nTell the library collective in Solo that the parcel will arrive on the morning economy train.',
      },
      {
        heading: 'Letter II: On Translating Difficult Books',
        body: 'We do not translate philosophy to show off academic vocabulary. We translate slowly in small study circles so every paragraph is tested against real questions from our neighborhoods and workplaces.',
      },
      {
        heading: 'Letter III: Keeping the Archive Alive',
        body: 'If one shelf is lost, another shelf elsewhere still holds the copy. That is the secret strength of decentralized reading rooms: memory survives because it is shared.',
      },
    ],
  },
];

function wrapText(text, font, fontSize, maxWidth) {
  const paragraphs = String(text || '').split('\n');
  const lines = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

async function generateSamplePdf(book, targetFilePath) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(book.title);
  pdfDoc.setAuthor(book.author);
  pdfDoc.setSubject(book.category);
  pdfDoc.setProducer('Arsip Bawah Tanah Digital Press');

  const serifRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const sansRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 64;
  const contentWidth = pageWidth - marginX * 2;

  // Title / Cover Page (Page 1)
  const cover = pdfDoc.addPage([pageWidth, pageHeight]);
  cover.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(0.97, 0.96, 0.94) });
  cover.drawRectangle({ x: 40, y: 40, width: 6, height: pageHeight - 80, color: rgb(0.79, 0.23, 0.17) });

  cover.drawText('ARSIP BAWAH TANAH — EDISI DIGITAL TERBUKA', {
    x: marginX,
    y: pageHeight - 84,
    size: 9,
    font: sansBold,
    color: rgb(0.45, 0.43, 0.4),
  });

  cover.drawText(`${book.category.toUpperCase()}  |  ${book.year}  |  ${book.language.toUpperCase()}`, {
    x: marginX,
    y: pageHeight - 130,
    size: 10,
    font: sansBold,
    color: rgb(0.79, 0.23, 0.17),
  });

  const titleLines = wrapText(book.title, serifBold, 28, contentWidth);
  let y = pageHeight - 185;
  for (const line of titleLines) {
    cover.drawText(line, { x: marginX, y, size: 28, font: serifBold, color: rgb(0.09, 0.09, 0.1) });
    y -= 36;
  }

  y -= 16;
  cover.drawLine({
    start: { x: marginX, y },
    end: { x: marginX + 120, y },
    thickness: 2,
    color: rgb(0.79, 0.23, 0.17),
  });

  y -= 32;
  cover.drawText(book.author, { x: marginX, y, size: 15, font: sansRegular, color: rgb(0.2, 0.2, 0.22) });

  y -= 48;
  const descLines = wrapText(book.description, serifRegular, 12.5, contentWidth);
  for (const line of descLines) {
    cover.drawText(line, { x: marginX, y, size: 12.5, font: serifRegular, color: rgb(0.25, 0.25, 0.27) });
    y -= 19;
  }

  cover.drawText(`Sumber Kolektif: ${book.source_collective}`, {
    x: marginX,
    y: 92,
    size: 10,
    font: sansRegular,
    color: rgb(0.42, 0.4, 0.38),
  });
  cover.drawText('Disediakan bebas untuk dibaca, digandakan, dan diedarkan demi pengetahuan bersama.', {
    x: marginX,
    y: 72,
    size: 9.5,
    font: serifRegular,
    color: rgb(0.45, 0.43, 0.4),
  });

  // Chapter Pages
  for (let i = 0; i < book.chapters.length; i++) {
    const ch = book.chapters[i];
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(0.985, 0.98, 0.965) });

    // Running header
    page.drawText(book.title.slice(0, 68), {
      x: marginX,
      y: pageHeight - 48,
      size: 8.5,
      font: sansRegular,
      color: rgb(0.5, 0.48, 0.46),
    });
    page.drawLine({
      start: { x: marginX, y: pageHeight - 56 },
      end: { x: pageWidth - marginX, y: pageHeight - 56 },
      thickness: 0.6,
      color: rgb(0.84, 0.82, 0.78),
    });

    // Chapter heading
    const headLines = wrapText(ch.heading, serifBold, 18, contentWidth);
    let cy = pageHeight - 102;
    for (const hl of headLines) {
      page.drawText(hl, { x: marginX, y: cy, size: 18, font: serifBold, color: rgb(0.1, 0.1, 0.11) });
      cy -= 25;
    }

    cy -= 14;
    const bodyLines = wrapText(ch.body, serifRegular, 12.5, contentWidth);
    for (const bl of bodyLines) {
      if (cy < 80) break;
      if (bl === '') {
        cy -= 11;
      } else {
        page.drawText(bl, { x: marginX, y: cy, size: 12.5, font: serifRegular, color: rgb(0.15, 0.15, 0.16) });
        cy -= 20;
      }
    }

    // Running footer with page number
    page.drawLine({
      start: { x: marginX, y: 58 },
      end: { x: pageWidth - marginX, y: 58 },
      thickness: 0.6,
      color: rgb(0.84, 0.82, 0.78),
    });
    page.drawText('Arsip Bawah Tanah', {
      x: marginX,
      y: 42,
      size: 8.5,
      font: sansRegular,
      color: rgb(0.5, 0.48, 0.46),
    });
    page.drawText(`Halaman ${i + 2} dari ${book.chapters.length + 1}`, {
      x: pageWidth - marginX - 90,
      y: 42,
      size: 8.5,
      font: sansRegular,
      color: rgb(0.5, 0.48, 0.46),
    });
  }

  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync(targetFilePath, pdfBytes);
  return pdfBytes.length;
}

const FILM_CATEGORIES = [
  {
    name: 'Dokumenter',
    name_en: 'Documentary',
    description: 'Film dokumenter lapangan, kesaksian warga, dan rekaman realitas sosial.',
    description_en: 'Field documentaries, community testimonies, and social chronicles.',
  },
  {
    name: 'Fiksi Independen',
    name_en: 'Independent Fiction',
    description: 'Film pendek dan panjang fiksi produksi kolektif sinema independen.',
    description_en: 'Independent collective short and feature fiction cinema.',
  },
  {
    name: 'Arsip Sejarah',
    name_en: 'Historical Archive',
    description: 'Rekaman arsip audio-visual, dokumentasi gerakan, dan memori kota.',
    description_en: 'Audio-visual archival footage, movement records, and urban memory.',
  },
  {
    name: 'Video Seni & Zine',
    name_en: 'Video Art & Zine',
    description: 'Eksperimen visual, animasi swadaya, dan esai video alternatif.',
    description_en: 'Visual experiments, DIY animation, and alternative video essays.',
  },
  {
    name: 'Diskusi & Orasi',
    name_en: 'Talks & Forums',
    description: 'Rekaman bedah buku, forum diskusi publik, dan pembacaan puisi.',
    description_en: 'Recorded book discussions, public forums, and poetry readings.',
  },
];

const SEED_FILMS = [
  {
    title: 'Perpustakaan di Pinggir Rel: Potret Taman Baca Swadaya',
    alt_title: 'Library by the Tracks',
    youtube_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    youtube_id: 'aqz-KE-bpKQ',
    category: 'Dokumenter',
    year: 2024,
    duration_minutes: 42,
    country: 'Indonesia',
    language: 'id',
    director: 'Raka Suryaputra',
    producer: 'Kolektif Sinema Trotoar',
    synopsis:
      'Dokumenter pendek yang mengikuti keseharian para pegiat taman baca swadaya di tepi jalur kereta api. Dari koper buku bekas hingga ruang belajar anak-anak kampung, film ini merekam bagaimana literasi dirawat tanpa anggaran besar.',
    crew_notes:
      'Sinematografi: Dita Prameswari\nPenyunting Gambar: Bagas Wicaksono\nTata Suara: Studio Gang Sempit\nLisensi: Creative Commons Non-Komersial',
    views: 384,
    shares: 41,
    uploaded_by: 'Perpustakaan Jalanan Bandung',
  },
  {
    title: 'Suara dari Ruang Cetak: Sejarah Risograf & Zine Kota',
    alt_title: 'Voices from the Print Room',
    youtube_url: 'https://youtu.be/YE7VzlLtp-4',
    youtube_id: 'YE7VzlLtp-4',
    category: 'Arsip Sejarah',
    year: 2023,
    duration_minutes: 58,
    country: 'Indonesia',
    language: 'id',
    director: 'Saraswati & Tim Arsip Visual',
    producer: 'Ruang Zine Nusantara',
    synopsis:
      'Menelusuri perkembangan budaya cetak mandiri dari mesin stensil 1980-an hingga bengkel risograf hari ini. Menampilkan wawancara dengan pembuat zine, tukang jilid, dan pengelola arsip bawah tanah di empat kota.',
    crew_notes:
      'Riset Arsip: Kolektif Kertas Buram\nMusik Latar: Orkestra Lorong Timur\nSubtitel: Bahasa Indonesia & Inggris',
    views: 512,
    shares: 67,
    uploaded_by: 'Pengelola Kolektif',
  },
  {
    title: 'Catatan Malam Pesisir: Dokumenter Ketahanan Warga',
    alt_title: 'Night Notes from the Coast',
    youtube_url: 'https://www.youtube.com/embed/ScMzIvxBSi4',
    youtube_id: 'ScMzIvxBSi4',
    category: 'Dokumenter',
    year: 2025,
    duration_minutes: 74,
    country: 'Indonesia',
    language: 'id',
    director: 'Hendra Wijaya',
    producer: 'Forum Dokumentasi Warga Pesisir',
    synopsis:
      'Rekaman mendalam mengenai solidaritas keluarga nelayan di pesisir utara menghadapi rob, perubahan iklim, dan upaya swadaya menanam sabuk hijau mangrove lintas generasi.',
    crew_notes:
      'Kamera Lapangan: Tim Pemuda Pesisir\nNarasi: Ibu Kartini & Komunitas Nelayan\nArsip Digital Terbuka 2025',
    views: 295,
    shares: 34,
    uploaded_by: 'Perpustakaan Jalanan Bandung',
  },
];

export async function runSeedIfEmpty() {
  // 1. Seed book categories
  const bookCatCount = db.prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE type = 'book'`).get().cnt;
  if (bookCatCount === 0) {
    const stmt = db.prepare(
      `INSERT INTO categories (slug, name, name_en, type, description, description_en) VALUES (?, ?, ?, 'book', ?, ?)`
    );
    for (const c of CATEGORIES) {
      stmt.run(uniqueCategorySlug(c.name), c.name, c.name_en, c.description, c.description_en);
    }
  }

  // 1b. Seed film categories
  const filmCatCount = db.prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE type = 'film'`).get().cnt;
  if (filmCatCount === 0) {
    const stmt = db.prepare(
      `INSERT INTO categories (slug, name, name_en, type, description, description_en) VALUES (?, ?, ?, 'film', ?, ?)`
    );
    for (const c of FILM_CATEGORIES) {
      stmt.run(uniqueCategorySlug(`${c.name} film`), c.name, c.name_en, c.description, c.description_en);
    }
  }

  // 2. Seed default Master Admin + demo Child Admin if missing
  let masterAdmin = db.prepare(`SELECT id, name FROM admins WHERE role = 'master' ORDER BY id ASC LIMIT 1`).get();
  if (!masterAdmin) {
    const secret = generateBase32Secret();
    const res = db
      .prepare(
        `INSERT INTO admins (email, name, password_hash, role, is_active, totp_secret, totp_enabled)
         VALUES (?, ?, ?, 'master', 1, ?, 0)`
      )
      .run('admin@arsipbawahtanah.org', 'Master Arsip Bawah Tanah', hashPassword('Arsip2026!'), secret);
    masterAdmin = { id: Number(res.lastInsertRowid), name: 'Master Arsip Bawah Tanah' };
  }
  const adminId = masterAdmin.id;

  const childExists = db.prepare(`SELECT id FROM admins WHERE role = 'child' LIMIT 1`).get();
  if (!childExists) {
    db.prepare(
      `INSERT OR IGNORE INTO admins (email, name, password_hash, role, is_active, totp_secret, totp_enabled)
       VALUES (?, ?, ?, 'child', 1, ?, 0)`
    ).run(
      'kolektif@arsipbawahtanah.org',
      'Perpustakaan Jalanan Bandung',
      hashPassword('Kolektif2026!'),
      generateBase32Secret()
    );
  }

  // 3. Seed books with genuine multi-page PDFs if catalog is empty
  const bookCount = db.prepare('SELECT COUNT(*) AS cnt FROM books').get().cnt;
  if (bookCount === 0) {
    const categories = db.prepare(`SELECT id, name FROM categories WHERE type = 'book'`).all();
    const catMap = new Map(categories.map((c) => [c.name, c.id]));

    const insertBook = db.prepare(`
      INSERT INTO books (
        slug, title, author, category_id, year, language, description,
        cover_path, file_path, file_type, file_size, page_count, status,
        full_text, pages_json, views, readers, downloads, shares,
        source_collective, uploaded_by, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pdf', ?, ?, 'publik', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < SEED_BOOKS.length; i++) {
      const b = SEED_BOOKS[i];
      const slug = uniqueBookSlug(b.title);
      const pdfFilename = `${slug}.pdf`;
      const pdfFullPath = path.join(PDF_DIR, pdfFilename);
      const fileSize = await generateSamplePdf(b, pdfFullPath);
      const extracted = await extractPdfText(pdfFullPath);
      const coverPath = saveGeneratedCover(COVERS_DIR, slug, {
        title: b.title,
        author: b.author,
        category: b.category,
        year: b.year,
        indexCode: `ABT-${b.year}-00${i + 1}`,
      });

      insertBook.run(
        slug,
        b.title,
        b.author,
        catMap.get(b.category) || null,
        b.year,
        b.language,
        b.description,
        coverPath,
        `/uploads/books/${pdfFilename}`,
        fileSize,
        extracted.pageCount,
        extracted.fullText,
        JSON.stringify(extracted.pages),
        b.views,
        b.readers,
        b.downloads,
        b.shares,
        b.source_collective,
        b.source_collective || masterAdmin.name,
        adminId
      );
    }

    console.log(`[Seed] ${SEED_BOOKS.length} buku arsip PDF & ${CATEGORIES.length} kategori buku berhasil dibuat.`);
  }

  // 4. Seed sample archival Films if films table is empty
  const filmCount = db.prepare('SELECT COUNT(*) AS cnt FROM films').get().cnt;
  if (filmCount === 0) {
    const filmCats = db.prepare(`SELECT id, name FROM categories WHERE type = 'film'`).all();
    const filmCatMap = new Map(filmCats.map((c) => [c.name, c.id]));

    const insertFilm = db.prepare(`
      INSERT INTO films (
        slug, title, alt_title, youtube_url, youtube_id, poster_path,
        category_id, year, duration_minutes, country, language,
        director, producer, synopsis, crew_notes, status,
        views, shares, uploaded_by, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'publik', ?, ?, ?, ?)
    `);

    for (const f of SEED_FILMS) {
      const slug = uniqueFilmSlug(f.title);
      const posterPath = `https://img.youtube.com/vi/${f.youtube_id}/hqdefault.jpg`;
      insertFilm.run(
        slug,
        f.title,
        f.alt_title,
        f.youtube_url,
        f.youtube_id,
        posterPath,
        filmCatMap.get(f.category) || null,
        f.year,
        f.duration_minutes,
        f.country,
        f.language,
        f.director,
        f.producer,
        f.synopsis,
        f.crew_notes,
        f.views,
        f.shares,
        f.uploaded_by,
        adminId
      );
    }

    console.log(`[Seed] ${SEED_FILMS.length} film arsip & ${FILM_CATEGORIES.length} kategori film berhasil dibuat.`);
  }
}

// Allow running directly via `npm run seed`
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  runSeedIfEmpty()
    .then(() => {
      console.log('[Seed] Selesai.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Seed] Gagal:', err);
      process.exit(1);
    });
}
