import { DatabaseSync } from 'node:sqlite';
import { DB_PATH } from './config.js';

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function hasColumn(table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === column);
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'book' CHECK(type IN ('book', 'film', 'sketch')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      description TEXT DEFAULT '',
      description_en TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'child',
      is_active INTEGER NOT NULL DEFAULT 1,
      avatar_path TEXT DEFAULT '',
      totp_secret TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      reset_token TEXT,
      reset_token_expires TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      pending_2fa INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      category_id INTEGER,
      year INTEGER,
      language TEXT NOT NULL DEFAULT 'id',
      description TEXT DEFAULT '',
      cover_path TEXT DEFAULT '',
      file_path TEXT NOT NULL,
      file_type TEXT NOT NULL DEFAULT 'pdf',
      file_size INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'publik' CHECK(status IN ('draft', 'publik', 'tersembunyi')),
      full_text TEXT DEFAULT '',
      pages_json TEXT DEFAULT '[]',
      views INTEGER NOT NULL DEFAULT 0,
      readers INTEGER NOT NULL DEFAULT 0,
      downloads INTEGER NOT NULL DEFAULT 0,
      shares INTEGER NOT NULL DEFAULT 0,
      source_collective TEXT DEFAULT '',
      uploaded_by TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS films (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      alt_title TEXT DEFAULT '',
      youtube_url TEXT NOT NULL,
      youtube_id TEXT NOT NULL,
      poster_path TEXT DEFAULT '',
      category_id INTEGER,
      year INTEGER,
      duration_minutes INTEGER,
      country TEXT DEFAULT '',
      language TEXT NOT NULL DEFAULT 'id',
      director TEXT DEFAULT '',
      producer TEXT DEFAULT '',
      synopsis TEXT DEFAULT '',
      crew_notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'publik' CHECK(status IN ('draft', 'publik', 'tersembunyi')),
      views INTEGER NOT NULL DEFAULT 0,
      shares INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      admin_name TEXT NOT NULL,
      admin_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      entity_title TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS anonymous_stats_dedupe (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      day_key TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(book_id, event_type, visitor_hash, day_key),
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS copyright_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_name TEXT NOT NULL,
      reporter_email TEXT NOT NULL,
      content_url TEXT DEFAULT '',
      content_title TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'baru',
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sketches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      artist TEXT DEFAULT '',
      category_id INTEGER,
      image_path TEXT NOT NULL,
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'publik' CHECK(status IN ('draft', 'publik', 'tersembunyi')),
      views INTEGER NOT NULL DEFAULT 0,
      downloads INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT DEFAULT '',
      created_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS donations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      donor_name TEXT NOT NULL,
      amount INTEGER NOT NULL DEFAULT 0,
      donation_date TEXT NOT NULL DEFAULT (date('now')),
      note TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS music_tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      artist TEXT DEFAULT '',
      file_path TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collective_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      image_path TEXT NOT NULL,
      caption TEXT DEFAULT '',
      event_date TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fatima_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query_text TEXT NOT NULL,
      mood TEXT DEFAULT '',
      lang TEXT DEFAULT 'id',
      mode TEXT NOT NULL DEFAULT 'ai',
      reason TEXT DEFAULT '',
      rec_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_fatima_logs_created ON fatima_logs(created_at DESC);

    -- Composite Performance Indexes for Catalog, Popular Sort, Collectives & Audit Log
    CREATE INDEX IF NOT EXISTS idx_books_status_created ON books(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_books_status_views ON books(status, views DESC);
    CREATE INDEX IF NOT EXISTS idx_books_status_cat ON books(status, category_id);
    CREATE INDEX IF NOT EXISTS idx_books_status_uploader ON books(status, uploaded_by);
    CREATE INDEX IF NOT EXISTS idx_films_status_created ON films(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_films_status_views ON films(status, views DESC);
    CREATE INDEX IF NOT EXISTS idx_films_status_cat ON films(status, category_id);
    CREATE INDEX IF NOT EXISTS idx_films_status_uploader ON films(status, uploaded_by);
    CREATE INDEX IF NOT EXISTS idx_sketches_status_created ON sketches(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sketches_status_cat ON sketches(status, category_id);
    CREATE INDEX IF NOT EXISTS idx_sketches_status_uploader ON sketches(status, uploaded_by);
    CREATE INDEX IF NOT EXISTS idx_collective_photos_admin_order ON collective_photos(admin_id, is_archived, sort_order ASC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
  `);

  // Non-destructive migration: widen categories.type CHECK constraint to support 'sketch'
  const catSchemaRow = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='categories'").get();
  if (catSchemaRow?.sql && !catSchemaRow.sql.includes("'sketch'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      BEGIN;
      CREATE TABLE categories_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        name_en TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'book' CHECK(type IN ('book', 'film', 'sketch')),
        sort_order INTEGER NOT NULL DEFAULT 0,
        description TEXT DEFAULT '',
        description_en TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO categories_new (id, slug, name, name_en, type, sort_order, description, description_en, created_at)
      SELECT id, slug, name, name_en, type, COALESCE(sort_order, 0), COALESCE(description, ''), COALESCE(description_en, ''), created_at FROM categories;
      DROP TABLE categories;
      ALTER TABLE categories_new RENAME TO categories;
      COMMIT;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Non-destructive migrations for existing databases
  if (!hasColumn('categories', 'type')) {
    db.exec(`ALTER TABLE categories ADD COLUMN type TEXT NOT NULL DEFAULT 'book'`);
  }
  if (!hasColumn('categories', 'sort_order')) {
    db.exec(`ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
    // Initialize sequential sort_order per category type based on current alphabetical order
    for (const catType of ['book', 'film']) {
      const rows = db.prepare('SELECT id FROM categories WHERE type = ? ORDER BY name ASC').all(catType);
      const upd = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ?');
      rows.forEach((r, idx) => upd.run(idx + 1, r.id));
    }
  }
  if (!hasColumn('admins', 'is_active')) {
    db.exec(`ALTER TABLE admins ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1`);
  }
  if (!hasColumn('admins', 'avatar_path')) {
    db.exec(`ALTER TABLE admins ADD COLUMN avatar_path TEXT DEFAULT ''`);
  }
  if (!hasColumn('admins', 'bio')) {
    db.exec(`ALTER TABLE admins ADD COLUMN bio TEXT DEFAULT ''`);
  }
  if (!hasColumn('admins', 'instagram_url')) {
    db.exec(`ALTER TABLE admins ADD COLUMN instagram_url TEXT DEFAULT ''`);
  }
  if (!hasColumn('admins', 'threads_url')) {
    db.exec(`ALTER TABLE admins ADD COLUMN threads_url TEXT DEFAULT ''`);
  }
  if (!hasColumn('admins', 'featured_order_json')) {
    db.exec(`ALTER TABLE admins ADD COLUMN featured_order_json TEXT DEFAULT '[]'`);
  }
  if (!hasColumn('admins', 'max_upload_mb')) {
    db.exec(`ALTER TABLE admins ADD COLUMN max_upload_mb INTEGER DEFAULT NULL`);
  }
  if (!hasColumn('books', 'uploaded_by')) {
    db.exec(`ALTER TABLE books ADD COLUMN uploaded_by TEXT DEFAULT ''`);
  }
  if (!hasColumn('music_tracks', 'sort_order')) {
    db.exec(`ALTER TABLE music_tracks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
    const musicRows = db.prepare('SELECT id FROM music_tracks ORDER BY is_active DESC, id DESC').all();
    const setMusicOrder = db.prepare('UPDATE music_tracks SET sort_order = ? WHERE id = ?');
    musicRows.forEach((row, idx) => setMusicOrder.run(idx + 1, row.id));
  }

  // Normalize legacy roles ('superadmin' -> 'master', 'admin' -> 'child')
  db.exec(`UPDATE admins SET role = 'master' WHERE role = 'superadmin'`);
  db.exec(`UPDATE admins SET role = 'child' WHERE role NOT IN ('master', 'child')`);

  // Backfill uploaded_by on existing books from creator name or source_collective
  db.exec(`
    UPDATE books
    SET uploaded_by = COALESCE(
      NULLIF(source_collective, ''),
      (SELECT a.name FROM admins a WHERE a.id = books.created_by),
      'Pengelola Kolektif'
    )
    WHERE uploaded_by IS NULL OR uploaded_by = ''
  `);

  // Indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_categories_type ON categories(type);
    CREATE INDEX IF NOT EXISTS idx_books_status ON books(status);
    CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
    CREATE INDEX IF NOT EXISTS idx_books_year ON books(year);
    CREATE INDEX IF NOT EXISTS idx_books_language ON books(language);
    CREATE INDEX IF NOT EXISTS idx_books_views ON books(views DESC);
    CREATE INDEX IF NOT EXISTS idx_films_status ON films(status);
    CREATE INDEX IF NOT EXISTS idx_films_category ON films(category_id);
    CREATE INDEX IF NOT EXISTS idx_films_year ON films(year);
    CREATE INDEX IF NOT EXISTS idx_films_views ON films(views DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);

  // FTS5 for Books
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(
      title,
      author,
      description,
      full_text,
      content='books',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS books_ai AFTER INSERT ON books BEGIN
      INSERT INTO books_fts(rowid, title, author, description, full_text)
      VALUES (new.id, new.title, new.author, new.description, new.full_text);
    END;

    CREATE TRIGGER IF NOT EXISTS books_ad AFTER DELETE ON books BEGIN
      INSERT INTO books_fts(books_fts, rowid, title, author, description, full_text)
      VALUES ('delete', old.id, old.title, old.author, old.description, old.full_text);
    END;

    CREATE TRIGGER IF NOT EXISTS books_au AFTER UPDATE ON books BEGIN
      INSERT INTO books_fts(books_fts, rowid, title, author, description, full_text)
      VALUES ('delete', old.id, old.title, old.author, old.description, old.full_text);
      INSERT INTO books_fts(rowid, title, author, description, full_text)
      VALUES (new.id, new.title, new.author, new.description, new.full_text);
    END;
  `);

  // FTS5 for Films
  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS films_fts USING fts5(
      title,
      alt_title,
      director,
      producer,
      country,
      synopsis,
      crew_notes,
      uploaded_by,
      content='films',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS films_ai AFTER INSERT ON films BEGIN
      INSERT INTO films_fts(rowid, title, alt_title, director, producer, country, synopsis, crew_notes, uploaded_by)
      VALUES (new.id, new.title, new.alt_title, new.director, new.producer, new.country, new.synopsis, new.crew_notes, new.uploaded_by);
    END;

    CREATE TRIGGER IF NOT EXISTS films_ad AFTER DELETE ON films BEGIN
      INSERT INTO films_fts(films_fts, rowid, title, alt_title, director, producer, country, synopsis, crew_notes, uploaded_by)
      VALUES ('delete', old.id, old.title, old.alt_title, old.director, old.producer, old.country, old.synopsis, old.crew_notes, old.uploaded_by);
    END;

    CREATE TRIGGER IF NOT EXISTS films_au AFTER UPDATE ON films BEGIN
      INSERT INTO films_fts(films_fts, rowid, title, alt_title, director, producer, country, synopsis, crew_notes, uploaded_by)
      VALUES ('delete', old.id, old.title, old.alt_title, old.director, old.producer, old.country, old.synopsis, old.crew_notes, old.uploaded_by);
      INSERT INTO films_fts(rowid, title, alt_title, director, producer, country, synopsis, crew_notes, uploaded_by)
      VALUES (new.id, new.title, new.alt_title, new.director, new.producer, new.country, new.synopsis, new.crew_notes, new.uploaded_by);
    END;
  `);

  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('max_upload_mb', '50')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('site_name', 'Pustaka Jaringan')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('site_tagline', 'Arsip Digital Jejaring Perpustakaan Jalanan')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('site_logo', '/assets/logo-pustaka-jaringan.jpg')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('hero_banner', '/assets/logo-pustaka-jaringan.jpg')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('accent_color', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('header_announcement', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('header_show_search', '1')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('header_nav_json', '["home","films","collections","collectives","about","library"]')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('footer_brand', 'Pustaka Jaringan')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('footer_desc', 'Ruang arsip digital bersama dari jejaring perpustakaan jalanan untuk koleksi e-book, zine, dan film dokumenter/independen. Terbuka tanpa akun wajib.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('footer_desc_en', 'A collaborative open-access digital archive by street library networks for e-books, zines, and independent/documentary films. Free without login.')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('footer_copyright', '')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('footer_links_json', '[{"label":"Buku","url":"/"},{"label":"Film","url":"/film"},{"label":"Koleksi","url":"/koleksi"},{"label":"Kolektif","url":"/kolektif"},{"label":"Tentang","url":"/about"},{"label":"Pustaka Saya","url":"/pustaka"},{"label":"Portal Pengelola","url":"/admin/login"}]')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('hero_eyebrow', 'KOLEKTIF PERPUSTAKAAN JALANAN')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('hero_title', 'Pustaka Jaringan')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('hero_lead', 'Buku, Zine, & Film Dokumenter Independen — Terbuka & Gratis untuk Semua.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('film_hero_title', 'Katalog Film Pustaka Jaringan')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('film_hero_lead', 'Tonton film dokumenter, karya independen, rekaman diskusi, dan arsip audio-visual dari jejaring kolektif secara terbuka tanpa perlu login.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('seo_description', 'Pustaka Jaringan — Ruang arsip digital bersama dari jejaring perpustakaan jalanan untuk koleksi e-book, zine, dan film dokumenter/independen secara terbuka.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('contact_email', ?)`
  ).run(process.env.CONTACT_EMAIL || 'redaksi@pustakajaringan.id');
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_eyebrow', 'TENTANG PLATFORM • OPEN ACCESS')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_title', 'Tentang Pustaka Jaringan')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_lead', 'Ruang arsip digital bersama yang dikelola oleh jejaring teman-teman perpustakaan jalanan dan pegiat literasi untuk merawat bacaan dan sinema independen secara terbuka.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_body', ?)`
  ).run(
    'Pustaka Jaringan adalah inisiatif arsip digital kolaboratif yang lahir dan dikelola bersama oleh jejaring teman-teman perpustakaan jalanan, taman baca swadaya, serta pegiat literasi lintas kota. Platform ini hadir untuk menghubungkan rak-rak buku jalanan, zine fotokopian, catatan lapangan, dan dokumentasi audio-visual agar tidak hilang ditelan waktu maupun terbatasi oleh sekat ruang geografis.\n\nTujuan utama kami adalah menyediakan akses terbuka (open access) bagi siapa saja—tanpa akun wajib dan tanpa pagar komersial—untuk membaca berbagai koleksi buku, zine, dan arsip dalam pembaca 3D Flipbook responsif, serta menonton film dokumenter dan sinema independen. Di saat yang sama, platform ini menjadi wadah pendokumentasian kolektif tempat setiap komunitas dapat menerbitkan dan merawat koleksinya secara mandiri.'
  );
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_copyright_title', 'Hak Cipta & Koreksi')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_copyright_box', 'Kami menyadari bahwa kekeliruan terkait status lisensi maupun hak cipta bisa saja terjadi pada konten yang termuat di situs kami. Jika Anda menemukan hal tersebut, kami sangat terbuka dan berkomitmen penuh untuk segera menangani setiap laporan yang kami terima.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_colophon_title', 'Pustaka Jaringan — ruang arsip digital bersama non-komersial.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_colophon_text', 'Hak cipta (termasuk hak moral) atas pengelolaan, penyuntingan, tata letak, hasil digitalisasi, dan desain situs ini, kecuali dinyatakan sebaliknya, kami tiadakan. Semua publikasi yang ditampilkan di sini tetap menjadi milik pencipta, penerbit, dan kontributor masing-masing. Jika terdapat kekeliruan atau keberatan mengenai hak atas karya, hubungi kami di')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_join_title', 'Gabung Jejaring')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('about_join_text', 'Punya koleksi perpustakaan jalanan atau film independen yang ingin didigitalisasi? Kirim pesan ke email kami untuk mulai mengelola arsip bersama.')`
  ).run();

  // Homepage Curation / Home Control defaults
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_enabled', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_title', 'Buku Pilihan & Terpopuler')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_mode', 'hybrid')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_limit', '8')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_book_ids', '[]')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_films_enabled', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_films_title', 'Film Pilihan & Terpopuler')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_films_mode', 'popular')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_films_limit', '4')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_featured_film_ids', '[]')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('home_default_sort', 'newest')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('auth_enabled', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('music_enabled', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_qris_image', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_title', 'Dukung Pustaka Jaringan')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_title_en', 'Support Pustaka Jaringan')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_desc', 'Donasi kolektif digunakan secara transparan untuk biaya server, digitalisasi arsip perpustakaan jalanan, dan pengadaan bahan bacaan terbuka.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_desc_en', 'Collective donations transparently fund server infrastructure, street library digitization, and open-access reading materials.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_qris_note', 'Pindai kode QRIS di atas melalui aplikasi e-wallet atau mobile banking pilihan Anda.')`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('donate_qris_note_en', 'Scan the QRIS code above using any Indonesian mobile banking or e-wallet app, or download the QRIS image.')`
  ).run();

  // Seed default Sketsa Mewarnai categories if none exist yet
  const sketchCatCount = db.prepare("SELECT COUNT(*) AS c FROM categories WHERE type = 'sketch'").get().c;
  if (sketchCatCount === 0) {
    const insCat = db.prepare(`
      INSERT OR IGNORE INTO categories (slug, name, name_en, type, sort_order, description, description_en)
      VALUES (?, ?, ?, 'sketch', ?, ?, ?)
    `);
    insCat.run(
      'hewan-alam-sketch',
      'Hewan & Alam',
      'Animals & Nature',
      1,
      'Sketsa garis JPG bertema fauna, pepohonan, dan lingkungan untuk aktivitas mewarnai anak.',
      'JPG line-art sketches featuring animals and nature for kids coloring.'
    );
    insCat.run(
      'perpustakaan-baca-sketch',
      'Perpustakaan & Literasi',
      'Library & Literacy',
      2,
      'Sketsa buku, rak baca, dan lapak literasi jalanan siap cetak & mewarnai.',
      'Printable coloring sketches of books, reading spaces, and street libraries.'
    );
  }

  // Rebrand existing default settings from legacy "Arsip Bawah Tanah" to "Pustaka Jaringan"
  db.prepare(`UPDATE settings SET value = 'Pustaka Jaringan' WHERE key IN ('site_name', 'footer_brand') AND value = 'Arsip Bawah Tanah'`).run();
  db.prepare(`UPDATE settings SET value = 'Arsip Digital Jejaring Perpustakaan Jalanan' WHERE key = 'site_tagline' AND value = 'Pustaka Digital Terbuka'`).run();
  db.prepare(`UPDATE settings SET value = 'PUSTAKA JARINGAN • ARSIP DIGITAL TERBUKA' WHERE key = 'hero_eyebrow' AND value = 'ARSIP TERBUKA • TANPA BATAS KOMERSIAL'`).run();
  db.prepare(`UPDATE settings SET value = 'Ruang arsip digital bersama dari jejaring perpustakaan jalanan.' WHERE key = 'hero_title' AND value LIKE 'Ruang baca kolektif%'`).run();
  db.prepare(`UPDATE settings SET value = 'Katalog Film Pustaka Jaringan' WHERE key = 'film_hero_title' AND value = 'Katalog Film Arsip Bawah Tanah'`).run();
  db.prepare(`UPDATE settings SET value = '["home","films","collections","collectives","about","library"]' WHERE key = 'header_nav_json' AND value NOT LIKE '%about%'`).run();
  db.prepare(`UPDATE settings SET value = '[{"label":"Buku","url":"/"},{"label":"Film","url":"/film"},{"label":"Koleksi","url":"/koleksi"},{"label":"Kolektif","url":"/kolektif"},{"label":"Tentang","url":"/about"},{"label":"Pustaka Saya","url":"/pustaka"},{"label":"Portal Pengelola","url":"/admin/login"}]' WHERE key = 'footer_links_json' AND value NOT LIKE '%/about%'`).run();
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'dokumen';
}

export function uniqueBookSlug(title, excludeId = null) {
  const base = slugify(title);
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = excludeId
      ? db.prepare('SELECT id FROM books WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM books WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

export function uniqueFilmSlug(title, excludeId = null) {
  const base = slugify(title);
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = excludeId
      ? db.prepare('SELECT id FROM films WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM films WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

export function uniqueSketchSlug(title, excludeId = null) {
  const base = slugify(title);
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = excludeId
      ? db.prepare('SELECT id FROM sketches WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM sketches WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

export function uniqueCategorySlug(name, excludeId = null) {
  const base = slugify(name);
  let candidate = base;
  let counter = 2;
  while (true) {
    const row = excludeId
      ? db.prepare('SELECT id FROM categories WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM categories WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${counter++}`;
  }
}

/**
 * Extracts YouTube 11-char Video ID from:
 * - https://www.youtube.com/watch?v=VIDEO_ID
 * - https://youtu.be/VIDEO_ID
 * - https://www.youtube.com/embed/VIDEO_ID
 * - https://www.youtube-nocookie.com/embed/VIDEO_ID
 * - https://www.youtube.com/shorts/VIDEO_ID
 * - or raw 11-char ID
 */
export function extractYouTubeId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;

  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'v', 'live'].includes(parts[0])) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    // Fallback regex
    const m = raw.match(/(?:v=|\/embed\/|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
    if (m) return m[1];
  }
  return null;
}

export function logAudit(admin, action, entityType, entityId, entityTitle, details = '') {
  try {
    db.prepare(`
      INSERT INTO audit_logs (admin_id, admin_name, admin_role, action, entity_type, entity_id, entity_title, details)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      admin?.id || null,
      admin?.name || 'Sistem',
      admin?.role || 'master',
      action,
      entityType,
      entityId || null,
      String(entityTitle || '').slice(0, 200),
      String(details || '').slice(0, 400)
    );
  } catch {
    // Never break primary write if audit log fails
  }
}

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

initSchema();
