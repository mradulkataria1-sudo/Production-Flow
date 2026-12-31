const API_BASE = '/api';

export async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem('pf_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE}${endpoint}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    // Expired / revoked session: tell the app to sign out instead of showing cryptic errors on every page.
    // (Skip for the login call itself, where 401 just means "wrong password".)
    if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
      window.dispatchEvent(new Event('pf:unauthorized'));
    }
    const error = new Error(data.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.data = data; // e.g. data.needsOverride
    throw error;
  }
  return data;
}

/**
 * Runs a request; if the server says a manager override is possible (skill / capacity / machine type /
 * sprint capacity), asks for confirmation and retries once with override: true.
 */
export async function withOverride(request, confirmFn = window.confirm) {
  try {
    return await request(false);
  } catch (err) {
    if (err.data?.needsOverride && confirmFn(`${err.message}\n\nOverride and continue anyway?`)) {
      return request(true);
    }
    throw err;
  }
}
