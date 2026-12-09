const KEYS = {
  THEME: 'abt_theme',
  PROGRESS: 'abt_reading_progress_v1',
  BOOKMARKS: 'abt_saved_books_v1',
  READER_PREFS: 'abt_reader_prefs_v1',
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function setTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(KEYS.THEME, next);
  } catch {}
  updateThemeIcons();
  return next;
}

export function toggleTheme() {
  return setTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

export function updateThemeIcons() {
  const theme = getTheme();
  const sun = document.getElementById('theme-icon-sun');
  const moon = document.getElementById('theme-icon-moon');
  if (sun && moon) {
    sun.classList.toggle('hidden', theme === 'light');
    moon.classList.toggle('hidden', theme === 'dark');
  }
  const fLight = document.getElementById('footer-theme-light');
  const fDark = document.getElementById('footer-theme-dark');
  if (fLight && fDark) {
    fLight.classList.toggle('active', theme === 'light');
    fLight.setAttribute('aria-pressed', String(theme === 'light'));
    fDark.classList.toggle('active', theme === 'dark');
    fDark.setAttribute('aria-pressed', String(theme === 'dark'));
  }
}

// Last-read page bookmark per book
export function saveReadingProgress(book, page, totalPages) {
  if (!book?.slug) return;
  const all = readJson(KEYS.PROGRESS, {});
  all[book.slug] = {
    slug: book.slug,
    title: book.title,
    author: book.author,
    cover_path: book.cover_path,
    page: Math.max(1, Number(page) || 1),
    totalPages: Math.max(1, Number(totalPages) || Number(book.page_count) || 1),
    updatedAt: Date.now(),
  };
  writeJson(KEYS.PROGRESS, all);
}

export function getReadingProgress(slug) {
  const all = readJson(KEYS.PROGRESS, {});
  return all[slug] || null;
}

export function getAllReadingProgress() {
  const all = readJson(KEYS.PROGRESS, {});
  return Object.values(all).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function removeReadingProgress(slug) {
  const all = readJson(KEYS.PROGRESS, {});
  delete all[slug];
  writeJson(KEYS.PROGRESS, all);
}

// Local Saved Library ("Pustaka Saya")
export function getSavedBooks() {
  const all = readJson(KEYS.BOOKMARKS, {});
  return Object.values(all).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function isBookSaved(slug) {
  const all = readJson(KEYS.BOOKMARKS, {});
  return Boolean(all[slug]);
}

export function toggleSavedBook(book) {
  const all = readJson(KEYS.BOOKMARKS, {});
  if (all[book.slug]) {
    delete all[book.slug];
    writeJson(KEYS.BOOKMARKS, all);
    return false;
  }
  all[book.slug] = {
    slug: book.slug,
    title: book.title,
    author: book.author,
    cover_path: book.cover_path,
    year: book.year,
    category_name: book.category_name,
    page_count: book.page_count,
    savedAt: Date.now(),
  };
  writeJson(KEYS.BOOKMARKS, all);
  return true;
}

export function getReaderPrefs() {
  return {
    zoom: 1.15,
    fontSize: 19,
    viewMode: 'one', // one | two | thumb | text
    darkFilter: true,
    ttsRate: 1.0,
    ...readJson(KEYS.READER_PREFS, {}),
  };
}

export function saveReaderPrefs(partial) {
  const current = getReaderPrefs();
  writeJson(KEYS.READER_PREFS, { ...current, ...partial });
}
