import { getApiBaseUrl } from '../utils/storage.js';

/**
 * Isolated Shortening API service for interacting with the Shawty backend.
 */

async function tryFetchShorten(endpoint, payload) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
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
  const payload = {
    url,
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
