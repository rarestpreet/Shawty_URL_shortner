/**
 * Storage & State Management helper for Shawty Extension.
 * Wraps chrome.storage.local with clean async methods and default fallbacks.
 */

export const DEFAULT_API_BASE = 'http://localhost:8080';
const MAX_HISTORY_ITEMS = 25;

/**
 * Get configured backend API base URL.
 */
export async function getApiBaseUrl() {
  const data = await chrome.storage.local.get(['apiBaseUrl']);
  return data.apiBaseUrl || DEFAULT_API_BASE;
}

/**
 * Set configured backend API base URL.
 */
export async function setApiBaseUrl(url) {
  const cleanUrl = (url || DEFAULT_API_BASE).replace(/\/+$/, '');
  await chrome.storage.local.set({ apiBaseUrl: cleanUrl });
  return cleanUrl;
}

/**
 * Get latest shortened URL record.
 */
export async function getLatestUrl() {
  const data = await chrome.storage.local.get(['latestShortened']);
  return data.latestShortened || null;
}

/**
 * Store latest shortened URL and add to history.
 */
export async function saveShortenedUrl(urlRecord) {
  const history = await getUrlHistory();

  // Deduplicate in history
  const filtered = history.filter((item) => item.code !== urlRecord.code && item.originalUrl !== urlRecord.originalUrl);
  const updatedHistory = [urlRecord, ...filtered].slice(0, MAX_HISTORY_ITEMS);

  await chrome.storage.local.set({
    latestShortened: urlRecord,
    urlHistory: updatedHistory,
  });
}

/**
 * Get history of shortened URLs.
 */
export async function getUrlHistory() {
  const data = await chrome.storage.local.get(['urlHistory']);
  return data.urlHistory || [];
}

/**
 * Clear stored history.
 */
export async function clearUrlHistory() {
  await chrome.storage.local.set({ urlHistory: [] });
}

/**
 * Get whether auto-copy detection is enabled (default true).
 */
export async function isAutoShortenEnabled() {
  const data = await chrome.storage.local.get(['autoShortenEnabled']);
  return data.autoShortenEnabled !== false; // default true
}

/**
 * Set auto-copy detection toggle.
 */
export async function setAutoShortenEnabled(enabled) {
  await chrome.storage.local.set({ autoShortenEnabled: Boolean(enabled) });
}

/**
 * Clear action badge.
 */
export async function clearBadge() {
  try {
    await chrome.action.setBadgeText({ text: '' });
  } catch {
    // Ignore in contexts without action
  }
}

/**
 * Set action badge text and background color.
 */
export async function setBadge(text, color = '#6366f1') {
  try {
    await chrome.action.setBadgeText({ text: String(text) });
    await chrome.action.setBadgeBackgroundColor({ color });
  } catch {
    // Ignore in contexts without action
  }
}
