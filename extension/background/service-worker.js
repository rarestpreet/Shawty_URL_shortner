/**
 * Background Service Worker for Shawty URL Shortener Extension (Manifest V3).
 *
 * Responsibilities:
 * 1. Listen for URL_COPIED messages from content scripts.
 * 2. Handle context menu link/selection copy actions.
 * 3. Deduplicate events within an in-memory window.
 * 4. Call backend shortening API.
 * 5. Update extension badge and show non-intrusive notification.
 * 6. Store latest result and history in chrome.storage.local.
 */

import { validateUrl, MIN_URL_LENGTH } from '../utils/url-validator.js';
import { shortenUrl } from '../services/api.js';
import { saveShortenedUrl, setBadge, isAutoShortenEnabled } from '../utils/storage.js';

// In-flight and recent URL deduplication map: [url -> timestamp]
const processedUrls = new Map();
const DEDUPE_WINDOW_MS = 3000;

/**
 * Clean up old entries from deduplication map.
 */
function pruneDedupeMap() {
  const now = Date.now();
  for (const [url, time] of processedUrls.entries()) {
    if (now - time > DEDUPE_WINDOW_MS) {
      processedUrls.delete(url);
    }
  }
}

/**
 * Central Pipeline for processing candidate URLs.
 * @param {string} candidateUrl
 * @param {string} triggerSource 'text_copy' | 'context_menu' | 'manual_popup'
 */
async function processUrlShortening(candidateUrl, triggerSource = 'text_copy') {
  pruneDedupeMap();

  // 1. Layered Validation
  const validation = validateUrl(candidateUrl, MIN_URL_LENGTH);
  if (!validation.isValid || !validation.normalizedUrl) {
    console.debug('[Shawty] Rejected candidate:', candidateUrl, validation.reason);
    if (triggerSource === 'context_menu') {
      showNotification('Shawty Shortener', `Link not shortened: ${validation.reason || 'Invalid URL'}`);
    }
    return;
  }

  const targetUrl = validation.normalizedUrl;

  // 2. In-memory Deduplication Check
  const now = Date.now();
  if (processedUrls.has(targetUrl) && now - processedUrls.get(targetUrl) < DEDUPE_WINDOW_MS) {
    console.debug('[Shawty] Duplicate request ignored for:', targetUrl);
    return;
  }
  processedUrls.set(targetUrl, now);

  try {
    console.debug('[Shawty] Calling backend to shorten:', targetUrl);

    // 3. Call Backend Shortener API
    const result = await shortenUrl(targetUrl);

    // 4. Save to Local Storage & History
    await saveShortenedUrl(result);

    // 5. Update Extension Badge (Visual cue to open popup)
    await setBadge('✓', '#10b981');

    // 6. Non-intrusive Browser Notification
    showNotification(
      "Why don't you try this shortened URL?",
      `${result.shortUrl}\n\nClick the extension icon to view or copy it!`
    );
  } catch (err) {
    console.error('[Shawty] Shortening failed:', err.message);
    if (triggerSource === 'context_menu') {
      showNotification('Shawty Error', `Could not shorten link: ${err.message}`);
    }
  }
}

/**
 * Display non-intrusive browser notification.
 */
function showNotification(title, message) {
  const notificationId = `shawty_${Date.now()}`;
  try {
    chrome.notifications.create(
      notificationId,
      {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title,
        message,
        priority: 1,
        requireInteraction: false,
      },
      () => {
        if (chrome.runtime.lastError) {
          console.debug('[Shawty] Notification note:', chrome.runtime.lastError.message);
        }
      }
    );
  } catch (e) {
    console.debug('[Shawty] Notification error:', e.message);
  }
}

/**
 * Top-level notification click listener (clears badge).
 */
chrome.notifications.onClicked.addListener(() => {
  setBadge('');
});

/**
 * Initialize Context Menus.
 */
function setupContextMenus() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'shawty_shorten_link',
        title: 'Shorten this link with Shawty',
        contexts: ['link'],
      });

      chrome.contextMenus.create({
        id: 'shawty_shorten_selection',
        title: 'Shorten selected URL with Shawty',
        contexts: ['selection'],
      });

      chrome.contextMenus.create({
        id: 'shawty_shorten_page',
        title: 'Shorten current page URL with Shawty',
        contexts: ['page'],
      });
    });
  } catch (e) {
    console.debug('[Shawty] Context menu setup error:', e.message);
  }
}

chrome.runtime.onInstalled.addListener(setupContextMenus);
chrome.runtime.onStartup.addListener(setupContextMenus);

/**
 * Handle Context Menu Clicks.
 */
chrome.contextMenus.onClicked.addListener(async (info) => {
  let targetUrl = '';

  if (info.menuItemId === 'shawty_shorten_link' && info.linkUrl) {
    targetUrl = info.linkUrl;
  } else if (info.menuItemId === 'shawty_shorten_selection' && info.selectionText) {
    targetUrl = info.selectionText.trim();
  } else if (info.menuItemId === 'shawty_shorten_page' && info.pageUrl) {
    targetUrl = info.pageUrl;
  }

  if (targetUrl) {
    await processUrlShortening(targetUrl, 'context_menu');
  }
});

/**
 * Listen for Messages from Content Scripts.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'URL_COPIED' && message.url) {
    isAutoShortenEnabled().then((enabled) => {
      if (enabled) {
        processUrlShortening(message.url, message.source || 'text_copy');
      }
    });
    sendResponse({ received: true });
    return true;
  }

  if (message.type === 'MANUAL_SHORTEN' && message.url) {
    processUrlShortening(message.url, 'manual_popup').then(() => {
      sendResponse({ completed: true });
    });
    return true;
  }
});
