async function request(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers || {}),
  };

  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Permintaan gagal (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  // Public
  getBranding: () => request('/api/branding'),
  getHomeShowcase: () => request('/api/home-showcase'),
  submitCopyrightReport: (payload) =>
    request('/api/reports/copyright', { method: 'POST', body: JSON.stringify(payload) }),
  getCollectives: () => request('/api/collectives'),
  getCollective: (name) => request(`/api/collectives/${encodeURIComponent(name)}`),
  getSummary: () => request('/api/stats/summary'),
  getCategories: (type = '') => request(`/api/categories${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  getBooks: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return request(`/api/books?${qs.toString()}`);
  },
  getBook: (slug, noTrack = false) =>
    request(`/api/books/${encodeURIComponent(slug)}${noTrack ? '?noTrack=1' : ''}`),
  trackRead: (slug) => request(`/api/books/${encodeURIComponent(slug)}/read`, { method: 'POST' }),
  trackShare: (slug) => request(`/api/books/${encodeURIComponent(slug)}/share`, { method: 'POST' }),

  // Public Films
  getFilms: (params = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    }
    return request(`/api/films?${qs.toString()}`);
  },
  getFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}`),
  watchFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}/watch`, { method: 'POST' }),
  shareFilm: (slug) => request(`/api/films/${encodeURIComponent(slug)}/share`, { method: 'POST' }),

  // Admin Auth & Self Security
  adminMe: () => request('/api/admin/me'),
  adminLogin: (email, password) =>
    request('/api/admin/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  adminVerify2FA: (code) =>
    request('/api/admin/verify-2fa', { method: 'POST', body: JSON.stringify({ code }) }),
  adminLogout: () => request('/api/admin/logout', { method: 'POST' }),
  adminForgotPassword: (email) =>
    request('/api/admin/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  adminResetPassword: (token, newPassword) =>
    request('/api/admin/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) }),
  adminUpdateProfile: (formData) => request('/api/admin/profile', { method: 'PUT', body: formData }),
  adminChangePassword: (currentPassword, newPassword) =>
    request('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  adminSetup2FA: () => request('/api/admin/2fa/setup', { method: 'POST' }),
  adminEnable2FA: (code) =>
    request('/api/admin/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
  adminDisable2FA: (password) =>
    request('/api/admin/2fa/disable', { method: 'POST', body: JSON.stringify({ password }) }),

  // Admin CMS (Master & Child)
  adminDashboard: () => request('/api/admin/dashboard'),
  adminBooks: (params = {}) => {
    const qs = new URLSearchParams(params);
    return request(`/api/admin/books?${qs.toString()}`);
  },
  adminCreateBook: (formData) => request('/api/admin/books', { method: 'POST', body: formData }),
  adminUpdateBook: (id, formData) => request(`/api/admin/books/${id}`, { method: 'PUT', body: formData }),
  adminUpdateStatus: (id, status) =>
    request(`/api/admin/books/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminTransferBookOwner: (id, owner_id) =>
    request(`/api/admin/books/${id}/owner`, { method: 'PATCH', body: JSON.stringify({ owner_id }) }),
  adminUpdateBookStats: (id, payload) =>
    request(`/api/admin/books/${id}/stats`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminDeleteBook: (id) => request(`/api/admin/books/${id}`, { method: 'DELETE' }),

  adminFilms: (params = {}) => {
    const qs = new URLSearchParams(params);
    return request(`/api/admin/films?${qs.toString()}`);
  },
  adminCreateFilm: (formData) => request('/api/admin/films', { method: 'POST', body: formData }),
  adminUpdateFilm: (id, formData) => request(`/api/admin/films/${id}`, { method: 'PUT', body: formData }),
  adminUpdateFilmStatus: (id, status) =>
    request(`/api/admin/films/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  adminTransferFilmOwner: (id, owner_id) =>
    request(`/api/admin/films/${id}/owner`, { method: 'PATCH', body: JSON.stringify({ owner_id }) }),
  adminUpdateFilmStats: (id, payload) =>
    request(`/api/admin/films/${id}/stats`, { method: 'PATCH', body: JSON.stringify(payload) }),
  adminResetAllStats: (target = 'all') =>
    request('/api/admin/stats/reset-all', { method: 'POST', body: JSON.stringify({ target }) }),
  adminDeleteFilm: (id) => request(`/api/admin/films/${id}`, { method: 'DELETE' }),

  // Exclusive Master Endpoints
  adminSettings: (max_upload_mb) =>
    request('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ max_upload_mb }) }),
  adminUpdateBranding: (formData) => request('/api/admin/branding', { method: 'PUT', body: formData }),
  adminUpdateAbout: (payload) =>
    request('/api/admin/about', { method: 'PUT', body: JSON.stringify(payload) }),
  adminUpdateHomeControl: (payload) =>
    request('/api/admin/home-control', { method: 'PUT', body: JSON.stringify(payload) }),
  adminAuditLogs: (limit = 80) => request(`/api/admin/audit-logs?limit=${limit}`),
  adminCreateCategory: (payload) =>
    request('/api/admin/categories', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateCategory: (id, payload) =>
    request(`/api/admin/categories/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  adminReorderCategories: (ids) =>
    request('/api/admin/categories/reorder', { method: 'PUT', body: JSON.stringify({ ids }) }),
  adminDeleteCategory: (id) => request(`/api/admin/categories/${id}`, { method: 'DELETE' }),
  adminAccounts: () => request('/api/admin/accounts'),
  adminCreateAccount: (payload) =>
    request('/api/admin/accounts', { method: 'POST', body: JSON.stringify(payload) }),
  adminUpdateAccount: (id, formData) => request(`/api/admin/accounts/${id}`, { method: 'PUT', body: formData }),
  adminToggleAccountStatus: (id, is_active) =>
    request(`/api/admin/accounts/${id}/status`, { method: 'PATCH', body: JSON.stringify({ is_active }) }),
  adminResetAccountPassword: (id, newPassword) =>
    request(`/api/admin/accounts/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
  adminDeleteAccount: (id) => request(`/api/admin/accounts/${id}`, { method: 'DELETE' }),
};
