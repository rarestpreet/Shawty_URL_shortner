document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const shortenForm = document.getElementById('shorten-form');
  const urlInput = document.getElementById('url-input');
  const submitBtn = document.getElementById('submit-btn');
  const optionsToggleBtn = document.getElementById('options-toggle-btn');
  const optionsPanel = document.getElementById('options-panel');
  const customAliasInput = document.getElementById('custom-alias');
  const expiresInSelect = document.getElementById('expires-in');

  const resultCard = document.getElementById('result-card');
  const resultShortUrl = document.getElementById('result-short-url');
  const resultOrigUrl = document.getElementById('result-orig-url');
  const resultQrImg = document.getElementById('result-qr-img');
  const downloadQrBtn = document.getElementById('download-qr-btn');
  const copyBtn = document.getElementById('copy-btn');
  const copyBtnText = document.getElementById('copy-btn-text');
  const resultExpiryBadge = document.getElementById('result-expiry-badge');
  const resultExpiryText = document.getElementById('result-expiry-text');

  const serviceDot = document.getElementById('service-dot');
  const serviceStatusText = document.getElementById('service-status-text');
  const cacheDot = document.getElementById('cache-dot');
  const cacheStatusText = document.getElementById('cache-status-text');

  const tabRecent = document.getElementById('tab-recent');
  const tabLookup = document.getElementById('tab-lookup');
  const recentView = document.getElementById('recent-view');
  const lookupView = document.getElementById('lookup-view');
  const recentTableBody = document.getElementById('recent-table-body');
  const lookupInput = document.getElementById('lookup-input');
  const lookupBtn = document.getElementById('lookup-btn');
  const lookupResult = document.getElementById('lookup-result');

  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  let currentShortUrl = '';

  // Toast Helper
  function showToast(message, isError = false) {
    toastMessage.textContent = message;
    toast.className = `alert-toast show ${isError ? 'error' : ''}`;
    setTimeout(() => {
      toast.className = 'alert-toast';
    }, 3200);
  }

  // Health Status Check
  async function checkHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      if (data.status === 'UP') {
        if (serviceDot) serviceDot.classList.add('online');
        if (serviceStatusText) serviceStatusText.textContent = 'Service: Online';
      } else {
        if (serviceDot) serviceDot.classList.remove('online');
        if (serviceStatusText) serviceStatusText.textContent = 'Service: Degraded';
      }

      if (cacheDot && cacheStatusText) {
        if (data.cache && data.cache.status === 'ACTIVE') {
          cacheDot.classList.add('online');
          cacheStatusText.textContent = `Cache: Active (${data.cache.activeCacheEntries || 0} cached)`;
        } else {
          cacheDot.classList.remove('online');
          cacheStatusText.textContent = 'Cache: Idle';
        }
      }
    } catch {
      if (serviceDot) serviceDot.classList.remove('online');
      if (serviceStatusText) serviceStatusText.textContent = 'Service: Offline';
      if (cacheDot) cacheDot.classList.remove('online');
      if (cacheStatusText) cacheStatusText.textContent = 'Cache: Offline';
    }
  }

  // Options Toggle
  optionsToggleBtn.addEventListener('click', () => {
    const isHidden = optionsPanel.classList.toggle('hidden');
    optionsToggleBtn.setAttribute('aria-expanded', !isHidden);
  });

  // Shorten Form Submit
  shortenForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    if (!url) {
      showToast('Please enter a destination URL', true);
      return;
    }

    if (url.length < 35) {
      showToast('URL is too short to be shortened further (minimum 35 characters)', true);
      return;
    }

    const customAlias = customAliasInput.value.trim();
    const expiresInHours = expiresInSelect.value;

    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.7';

    try {
      const payload = { url };
      if (customAlias) payload.customAlias = customAlias;
      if (expiresInHours) payload.expiresInHours = expiresInHours;

      const res = await fetch('/api/shorten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = await res.json();

      if (!res.ok) {
        throw new Error(body.error || 'Failed to shorten URL');
      }

      const item = body.data;
      currentShortUrl = item.shortUrl;

      // Populate Result Card
      resultShortUrl.textContent = item.shortUrl;
      resultShortUrl.href = item.shortUrl;
      resultOrigUrl.textContent = item.originalUrl;
      resultOrigUrl.href = item.originalUrl;
      resultQrImg.src = item.qrCode;
      downloadQrBtn.href = item.qrCode;

      if (item.expiresAt) {
        resultExpiryBadge.style.display = 'inline-flex';
        resultExpiryText.textContent = new Date(item.expiresAt).toLocaleString();
      } else {
        resultExpiryBadge.style.display = 'none';
      }

      resultCard.classList.remove('hidden');
      resultCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      showToast('🎉 Link shortened successfully!');
      loadRecentUrls();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
    }
  });

  // Copy Short Link
  copyBtn.addEventListener('click', async () => {
    if (!currentShortUrl) return;
    try {
      await navigator.clipboard.writeText(currentShortUrl);
      copyBtnText.textContent = 'Copied!';
      copyBtn.style.background = 'rgba(16, 185, 129, 0.2)';
      copyBtn.style.color = '#10b981';
      showToast('Copied to clipboard!');
      setTimeout(() => {
        copyBtnText.textContent = 'Copy';
        copyBtn.style.background = '';
        copyBtn.style.color = '';
      }, 2000);
    } catch {
      showToast('Could not copy to clipboard', true);
    }
  });

  // Load Recent URLs
  async function loadRecentUrls() {
    try {
      const res = await fetch('/api/urls?limit=10');
      const body = await res.json();
      if (!res.ok || !body.data || body.data.length === 0) {
        recentTableBody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-subtle); padding: 2rem;">No shortened URLs yet. Create your first link above!</td>
          </tr>
        `;
        return;
      }

      recentTableBody.innerHTML = body.data
        .map(
          (item) => `
        <tr>
          <td><a href="/${item.code}" target="_blank" class="table-short-code">/${item.code}</a></td>
          <td class="table-orig-url" title="${item.originalUrl}">${item.originalUrl}</td>
          <td><span class="badge-clicks ${item.clicks > 0 ? 'has-clicks' : ''}">${item.clicks || 0}</span></td>
          <td style="color: var(--text-subtle); font-size: 0.8rem;">${new Date(item.createdAt).toLocaleDateString()}</td>
          <td>
            <button class="btn-icon copy-row-btn" data-url="${item.shortUrl || window.location.origin + '/' + item.code}">
              Copy
            </button>
          </td>
        </tr>
      `
        )
        .join('');

      // Add click listeners to table copy buttons
      document.querySelectorAll('.copy-row-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const url = btn.getAttribute('data-url');
          try {
            await navigator.clipboard.writeText(url);
            btn.textContent = 'Copied!';
            setTimeout(() => {
              btn.textContent = 'Copy';
            }, 1800);
            showToast('Copied link to clipboard!');
          } catch {}
        });
      });
    } catch {}
  }

  // Tabs Handling
  tabRecent.addEventListener('click', () => {
    tabRecent.classList.add('active');
    tabLookup.classList.remove('active');
    recentView.style.display = 'block';
    lookupView.style.display = 'none';
  });

  tabLookup.addEventListener('click', () => {
    tabLookup.classList.add('active');
    tabRecent.classList.remove('active');
    lookupView.style.display = 'block';
    recentView.style.display = 'none';
  });

  // Lookup Short URL Stats
  lookupBtn.addEventListener('click', async () => {
    const rawInput = lookupInput.value.trim();
    if (!rawInput) return;

    // Extract code if user pasted a full URL
    const code = rawInput.replace(/^https?:\/\/[^/]+\//, '').replace(/^\//, '');

    lookupBtn.disabled = true;
    lookupBtn.textContent = 'Searching...';

    try {
      const res = await fetch(`/api/urls/${code}`);
      const body = await res.json();

      if (!res.ok) {
        throw new Error(body.error || 'Short code not found');
      }

      const hasClicks = (item.clicks || 0) > 0;
      lookupResult.style.display = 'block';
      lookupResult.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
          <div>
            <h4 style="font-size: 1.15rem; margin-bottom: 0.5rem; color: #ffffff; font-family: var(--font-mono);">/${item.code}</h4>
            <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 0.4rem; word-break: break-all;">
              <strong>Target:</strong> <a href="${item.originalUrl}" target="_blank" style="color: #ffffff; text-decoration: underline;">${item.originalUrl}</a>
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle); margin-bottom: 0.25rem;">
              <strong>Created:</strong> ${new Date(item.createdAt).toLocaleString()}
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle); margin-bottom: 0.25rem;">
              <strong>Last Visited:</strong> ${item.lastAccessedAt ? new Date(item.lastAccessedAt).toLocaleString() : 'Never'}
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle);">
              <strong>Expires:</strong> ${item.expiresAt ? new Date(item.expiresAt).toLocaleString() : 'Never'}
            </p>
          </div>
          <div style="text-align: center; min-width: 100px;">
            <div class="stat-click-pill ${hasClicks ? 'has-clicks' : ''}">
              ${item.clicks || 0}
            </div>
            <div style="font-size: 0.72rem; text-transform: uppercase; color: var(--text-subtle); letter-spacing: 0.05em; margin-top: 0.35rem;">Total Clicks</div>
          </div>
        </div>
      `;
    } catch (err) {
      lookupResult.style.display = 'block';
      lookupResult.innerHTML = `<p style="color: var(--danger); font-size: 0.9rem;">${err.message}</p>`;
    } finally {
      lookupBtn.disabled = false;
      lookupBtn.textContent = 'Inspect';
    }
  });

  // Initial runs
  checkHealth();
  loadRecentUrls();
  setInterval(checkHealth, 30000);
});
