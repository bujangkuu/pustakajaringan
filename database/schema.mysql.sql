-- MySQL / MariaDB Schema for Hostinger Production Deployment
-- Compatible with MySQL 8.0+ / MariaDB 10.6+ (InnoDB FULLTEXT)

CREATE TABLE IF NOT EXISTS categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  name_en VARCHAR(150) NOT NULL,
  description TEXT,
  description_en TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(191) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'admin',
  totp_secret VARCHAR(128) NULL,
  totp_enabled TINYINT(1) NOT NULL DEFAULT 0,
  reset_token VARCHAR(128) NULL,
  reset_token_expires DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(128) PRIMARY KEY,
  admin_id INT NOT NULL,
  pending_2fa TINYINT(1) NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS books (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(160) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  author VARCHAR(200) NOT NULL,
  category_id INT NULL,
  year SMALLINT UNSIGNED NULL,
  language VARCHAR(16) NOT NULL DEFAULT 'id',
  description TEXT,
  cover_path VARCHAR(255) DEFAULT '',
  file_path VARCHAR(255) NOT NULL,
  file_type ENUM('pdf', 'epub') NOT NULL DEFAULT 'pdf',
  file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  page_count INT UNSIGNED NOT NULL DEFAULT 1,
  status ENUM('draft', 'publik', 'tersembunyi') NOT NULL DEFAULT 'publik',
  full_text LONGTEXT,
  pages_json LONGTEXT,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  readers INT UNSIGNED NOT NULL DEFAULT 0,
  downloads INT UNSIGNED NOT NULL DEFAULT 0,
  shares INT UNSIGNED NOT NULL DEFAULT 0,
  source_collective VARCHAR(200) DEFAULT '',
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_books_status (status),
  INDEX idx_books_category (category_id),
  INDEX idx_books_year (year),
  INDEX idx_books_language (language),
  INDEX idx_books_views (views DESC),
  FULLTEXT INDEX ft_books_search (title, author, description, full_text),
  CONSTRAINT fk_books_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
  CONSTRAINT fk_books_admin FOREIGN KEY (created_by) REFERENCES admins(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS anonymous_stats_dedupe (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  book_id INT NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  visitor_hash CHAR(24) NOT NULL,
  day_key CHAR(10) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_stats_dedupe (book_id, event_type, visitor_hash, day_key),
  CONSTRAINT fk_stats_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  `key` VARCHAR(64) PRIMARY KEY,
  `value` TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
