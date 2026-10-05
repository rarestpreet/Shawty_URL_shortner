/**
 * Popup Logic for Shawty URL Shortener Extension.
 */

import {
  getLatestUrl,
  getUrlHistory,
  clearUrlHistory,
  getApiBaseUrl,
  setApiBaseUrl,
  isAutoShortenEnabled,
  setAutoShortenEnabled,
  clearBadge,
  saveShortenedUrl,
} from '../utils/storage.js';
import { shortenUrl, pingBackend } from '../services/api.js';
import { validateUrl } from '../utils/url-validator.js';

document.addEventListener('DOMContentLoaded', async () => {
  // Elements
  const backendBadge = document.getElementById('backend-status-badge');
  const backendText = document.getElementById('backend-status-text');
  const settingsToggleBtn = document.getElementById('settings-toggle-btn');
  const settingsPanel = document.getElementById('settings-panel');
  const closeSettingsBtn = document.getElementById('close-settings-btn');
  const autoShortenToggle = document.getElementById('auto-shorten-toggle');
  const backendUrlInput = document.getElementById('backend-url-input');
  const saveBackendUrlBtn = document.getElementById('save-backend-url-btn');
  const clearHistoryBtn = document.getElementById('clear-history-btn');

  const latestCard = document.getElementById('latest-card');
  const latestShortLink = document.getElementById('latest-short-link');
  const copyLatestBtn = document.getElementById('copy-latest-btn');
  const copyLatestText = document.getElementById('copy-latest-text');
  const latestOriginalUrl = document.getElementById('latest-original-url');
  const latestExpiry = document.getElementById('latest-expiry');
  const latestTime = document.getElementById('latest-time');

  const manualForm = document.getElementById('manual-form');
  const manualUrlInput = document.getElementById('manual-url-input');
  const manualShortenBtn = document.getElementById('manual-shorten-btn');

  const historyCount = document.getElementById('history-count');
  const historyEmpty = document.getElementById('history-empty');
  const historyList = document.getElementById('history-list');

  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  let currentLatestShortUrl = '';

  // Clear extension badge now that user has opened the popup
  clearBadge();

  // Toast Helper
  function showToast(message, isError = false) {
    toastMessage.textContent = message;
    toast.className = `toast show ${isError ? 'error' : ''}`;
    setTimeout(() => {
      toast.className = 'toast';
    }, 2400);
  }

  // Copy Helper
  async function copyToClipboard(text, btnElement = null, textElement = null) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied to clipboard!');
      if (textElement) {
        const origText = textElement.textContent;
        textElement.textContent = 'Copied!';
        setTimeout(() => {
          textElement.textContent = origText;
        }, 1800);
      }
    } catch {
      showToast('Could not copy to clipboard', true);
    }
  }

  // Format Expiration Display
  function formatExpiry(expiresAt) {
    if (!expiresAt) return '3 days from creation / last click';
    const date = new Date(expiresAt);
    if (isNaN(date.getTime())) return '3 days from creation / last click';
    return `Expires: ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} (extended on click)`;
  }

  // Format Relative Timestamp
  function formatRelativeTime(isoString) {
    if (!isoString) return 'Recently';
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}h ago`;
    return new Date(isoString).toLocaleDateString();
  }

  // Render Latest Shortened Card
  function renderLatest(record) {
    if (!record || !record.shortUrl) {
      latestCard.classList.add('hidden');
      return;
    }

    currentLatestShortUrl = record.shortUrl;
    latestShortLink.textContent = record.shortUrl;
    latestShortLink.href = record.shortUrl;
    latestOriginalUrl.textContent = record.originalUrl;
    latestOriginalUrl.title = record.originalUrl;
    latestExpiry.textContent = formatExpiry(record.expiresAt);
    latestTime.textContent = formatRelativeTime(record.createdAt);

    latestCard.classList.remove('hidden');
  }

  // Render History List
  function renderHistory(items) {
    historyCount.textContent = items.length;

    if (!items || items.length === 0) {
      historyEmpty.classList.remove('hidden');
      historyList.classList.add('hidden');
      historyList.innerHTML = '';
      return;
    }

    historyEmpty.classList.add('hidden');
    historyList.classList.remove('hidden');
    historyList.innerHTML = '';

    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'history-item';

      const info = document.createElement('div');
      info.className = 'history-info';

      const shortLink = document.createElement('a');
      shortLink.className = 'history-short';
      shortLink.href = item.shortUrl;
      shortLink.target = '_blank';
      shortLink.rel = 'noopener noreferrer';
      shortLink.textContent = item.shortUrl;

      const orig = document.createElement('span');
      orig.className = 'history-orig';
      orig.textContent = item.originalUrl;
      orig.title = item.originalUrl;

      info.appendChild(shortLink);
      info.appendChild(orig);

      const copyBtn = document.createElement('button');
      copyBtn.className = 'btn-icon-copy';
      copyBtn.title = 'Copy short link';
      copyBtn.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
      `;

      copyBtn.addEventListener('click', () => {
        copyToClipboard(item.shortUrl);
      });

      row.appendChild(info);
      row.appendChild(copyBtn);
      historyList.appendChild(row);
    });
  }

  // Load Data
  async function loadData() {
    const [latest, history, isOnline, autoEnabled, apiUrl] = await Promise.all([
      getLatestUrl(),
      getUrlHistory(),
      pingBackend(),
      isAutoShortenEnabled(),
      getApiBaseUrl(),
    ]);

    // Backend status
    if (isOnline) {
      backendBadge.className = 'status-badge online';
      backendText.textContent = 'Online';
      backendBadge.title = `Connected to ${apiUrl}`;
    } else {
      backendBadge.className = 'status-badge offline';
      backendText.textContent = 'Offline';
      backendBadge.title = `Cannot reach ${apiUrl}. Check backend status.`;
    }

    // Auto-shorten checkbox
    autoShortenToggle.checked = autoEnabled;
    backendUrlInput.value = apiUrl;

    renderLatest(latest);
    renderHistory(history);
  }

  // Copy Latest Short Link
  copyLatestBtn.addEventListener('click', () => {
    if (currentLatestShortUrl) {
      copyToClipboard(currentLatestShortUrl, copyLatestBtn, copyLatestText);
    }
  });

  // Settings Drawer Toggles
  settingsToggleBtn.addEventListener('click', () => {
    settingsPanel.classList.toggle('hidden');
  });

  closeSettingsBtn.addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
  });

  autoShortenToggle.addEventListener('change', async (e) => {
    await setAutoShortenEnabled(e.target.checked);
    showToast(e.target.checked ? 'Auto-detection enabled' : 'Auto-detection disabled');
  });

  saveBackendUrlBtn.addEventListener('click', async () => {
    const newUrl = backendUrlInput.value.trim();
    if (!newUrl) return;
    await setApiBaseUrl(newUrl);
    showToast('Backend URL saved!');
    loadData();
  });

  clearHistoryBtn.addEventListener('click', async () => {
    await clearUrlHistory();
    renderHistory([]);
    showToast('History cleared');
  });

  // Manual Shorten Submission
  manualForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const candidate = manualUrlInput.value.trim();

    const validation = validateUrl(candidate, 35);
    if (!validation.isValid) {
      showToast(validation.reason || 'Invalid URL (must be ≥ 35 chars)', true);
      return;
    }

    manualShortenBtn.disabled = true;
    manualShortenBtn.innerHTML = '<span>...</span>';

    try {
      const result = await shortenUrl(validation.normalizedUrl);
      await saveShortenedUrl(result);

      manualUrlInput.value = '';
      showToast('🎉 Link shortened successfully!');

      renderLatest(result);
      const history = await getUrlHistory();
      renderHistory(history);
    } catch (err) {
      showToast(err.message || 'Failed to shorten URL', true);
    } finally {
      manualShortenBtn.disabled = false;
      manualShortenBtn.innerHTML = '<span>Shorten</span>';
    }
  });

  // Listen for real-time background updates if popup is open
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes.latestShortened) {
        renderLatest(changes.latestShortened.newValue);
      }
      if (changes.urlHistory) {
        renderHistory(changes.urlHistory.newValue || []);
      }
    }
  });

  // Initial load
  await loadData();
});
