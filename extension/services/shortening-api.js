import { getApiBaseUrl, getUsername, getSessionToken } from '../utils/storage.js';

/**
 * Isolated Shortening API service for interacting with the Shawty backend.
 */

async function tryFetchShorten(endpoint, payload) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  const sessionToken = await getSessionToken();
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const json = await response.json();
    if (!response.ok) {
      throw new Error(json.error || `Server returned status ${response.status}`);
    }
    return json.data || json;
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

/**
 * Shorten a valid URL candidate using the Shawty backend API.
 * @param {string} url The validated long URL
 * @param {object} [options]
 * @returns {Promise<{ shortUrl: string, originalUrl: string, code: string, expiresAt: string, createdAt: string }>}
 */
export async function shortenUrl(url, options = {}) {
  const baseUrl = await getApiBaseUrl();
  const username = await getUsername();
  const payload = {
    url,
    ...(username && { username }),
    ...(options.customAlias && { customAlias: options.customAlias }),
    ...(options.expiresInHours && { expiresInHours: options.expiresInHours }),
    includeQr: false,
  };

  let result;
  try {
    result = await tryFetchShorten(`${baseUrl}/api/shorten`, payload);
  } catch (firstErr) {
    // If connection failed and baseUrl is localhost:8080, fallback to 127.0.0.1:8080
    if (baseUrl.includes('localhost:8080')) {
      try {
        result = await tryFetchShorten('http://127.0.0.1:8080/api/shorten', payload);
      } catch {
        throw firstErr;
      }
    } else {
      throw firstErr;
    }
  }

  return {
    code: result.code,
    shortUrl: result.shortUrl,
    originalUrl: result.originalUrl || url,
    expiresAt: result.expiresAt || null,
    createdAt: result.createdAt || new Date().toISOString(),
  };
}

/**
 * Health check ping to verify backend connectivity.
 * @returns {Promise<boolean>}
 */
export async function pingBackend() {
  try {
    const baseUrl = await getApiBaseUrl();
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    try {
      const res2 = await fetch('http://127.0.0.1:8080/api/health', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      return res2.ok;
    } catch {
      return false;
    }
  }
}

/**
 * Connect/login username from extension to retrieve session token.
 */
export async function verifyUser(username) {
  const baseUrl = await getApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ username: username.trim().toLowerCase() }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to connect username');
  }
  return data;
}

/**
 * Fetch cloud links for a user to synchronize history.
 */
export async function fetchUserLinks(limit = 25) {
  const baseUrl = await getApiBaseUrl();
  const sessionToken = await getSessionToken();
  const username = await getUsername();
  if (!username) return [];

  const headers = { Accept: 'application/json' };
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  const res = await fetch(`${baseUrl}/api/urls?limit=${limit}&username=${encodeURIComponent(username)}`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) return [];
  const body = await res.json();
  return body.data || [];
}

/**
 * Bidirectional cloud sync: claims local anonymous link codes and returns full user cloud history.
 */
export async function syncCloudLinksWithLocal(localLinks = []) {
  const baseUrl = await getApiBaseUrl();
  const sessionToken = await getSessionToken();
  const username = await getUsername();
  if (!username) return [];

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }

  const res = await fetch(`${baseUrl}/api/urls/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      username,
      links: Array.isArray(localLinks) ? localLinks : [],
    }),
  });
  if (!res.ok) return [];
  const body = await res.json();
  return body.data || [];
}
