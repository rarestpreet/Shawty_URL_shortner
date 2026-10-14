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


  const tabRecent = document.getElementById('tab-recent');
  const tabLookup = document.getElementById('tab-lookup');
  const recentView = document.getElementById('recent-view');
  const lookupView = document.getElementById('lookup-view');
  const recentTableBody = document.getElementById('recent-table-body');
  const lookupInput = document.getElementById('lookup-input');
  const lookupBtn = document.getElementById('lookup-btn');
  const lookupResult = document.getElementById('lookup-result');

  // Auth Header Elements
  const btnOpenAuth = document.getElementById('btn-open-auth');
  const userProfileBadge = document.getElementById('user-profile-badge');
  const headerUsername = document.getElementById('header-username');
  const btnHeaderLogout = document.getElementById('btn-header-logout');

  // Auth Modal Elements
  const authModal = document.getElementById('auth-modal');
  const btnCloseAuthModal = document.getElementById('btn-close-auth-modal');
  const tabLoginBtn = document.getElementById('tab-login-btn');
  const tabRegisterBtn = document.getElementById('tab-register-btn');
  const loginForm = document.getElementById('login-form');
  const registerForm = document.getElementById('register-form');
  const loginUsernameInput = document.getElementById('login-username');
  const registerUsernameInput = document.getElementById('register-username');
  const registerEmailInput = document.getElementById('register-email');
  const loginError = document.getElementById('login-error');
  const registerError = document.getElementById('register-error');
  const btnModalInstallExt = document.getElementById('btn-modal-install-ext');

  // QR Modal Elements
  const qrModal = document.getElementById('qr-modal');
  const btnCloseQrModal = document.getElementById('btn-close-qr-modal');
  const qrModalImg = document.getElementById('qr-modal-img');
  const qrModalLink = document.getElementById('qr-modal-link');
  const qrModalDownload = document.getElementById('qr-modal-download');

  const toast = document.getElementById('toast');
  const toastMessage = document.getElementById('toast-message');

  let currentShortUrl = '';
  let currentUser = null;
  let pendingUrlToShorten = null;
  let cachedRecentLinks = [];

  // Toast Helper
  function showToast(message, isError = false) {
    if (!toast || !toastMessage) return;
    toastMessage.textContent = message;
    toast.className = `alert-toast show ${isError ? 'error' : ''}`;
    setTimeout(() => {
      toast.className = 'alert-toast';
    }, 3200);
  }

  // Get Auth Headers for API requests
  function getAuthHeaders() {
    let guestId = localStorage.getItem('shawty_guest_id');
    if (!guestId) {
      guestId = `guest_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
      localStorage.setItem('shawty_guest_id', guestId);
    }

    const headers = {
      'Content-Type': 'application/json',
      'X-Guest-ID': guestId,
    };

    const token = localStorage.getItem('shawty_session');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    return headers;
  }

  // Check Authentication Status
  async function checkAuthStatus() {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.authenticated && data.user) {
        currentUser = data.user;
        if (data.sessionToken) {
          localStorage.setItem('shawty_session', data.sessionToken);
        }
      } else {
        currentUser = null;
      }
    } catch {
      currentUser = null;
    }
    updateAuthHeaderUI();
    await loadRecentUrls();
  }

  // Update Header UI based on login state
  function updateAuthHeaderUI() {
    if (!btnOpenAuth || !userProfileBadge) return;
    if (currentUser) {
      btnOpenAuth.classList.add('hidden');
      userProfileBadge.classList.remove('hidden');
      if (headerUsername) headerUsername.textContent = `@${currentUser.username}`;
    } else {
      btnOpenAuth.classList.remove('hidden');
      userProfileBadge.classList.add('hidden');
    }
  }

  // Open Auth Modal
  function openAuthModal(mode = 'login') {
    if (!authModal) return;
    authModal.classList.remove('hidden');
    if (mode === 'register') {
      tabRegisterBtn.click();
    } else {
      tabLoginBtn.click();
    }
  }

  // Close Auth Modal
  function closeAuthModal() {
    if (!authModal) return;
    authModal.classList.add('hidden');
    if (loginError) loginError.classList.add('hidden');
    if (registerError) registerError.classList.add('hidden');
  }


  // Options Toggle
  if (optionsToggleBtn && optionsPanel) {
    optionsToggleBtn.addEventListener('click', () => {
      const isHidden = optionsPanel.classList.toggle('hidden');
      optionsToggleBtn.setAttribute('aria-expanded', !isHidden);
    });
  }

  // Shorten Form Submit (Gated behind authentication)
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

    // GATING: Prompt user to log in before shortening via web UI
    if (!currentUser) {
      pendingUrlToShorten = url;
      openAuthModal('login');
      showToast('Please sign in with your username before shortening links', true);
      return;
    }

    const customAlias = customAliasInput ? customAliasInput.value.trim() : '';
    const expiresInHours = expiresInSelect ? expiresInSelect.value : '';

    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.7';

    try {
      const payload = { url };
      if (customAlias) payload.customAlias = customAlias;
      if (expiresInHours) payload.expiresInHours = expiresInHours;

      const res = await fetch('/api/shorten', {
        method: 'POST',
        headers: getAuthHeaders(),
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
        resultExpiryText.textContent = new Date(item.expiresAt).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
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
  if (copyBtn) {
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
  }

  // Load Recent URLs (Clickable original URL & QR Reveal - Authenticated only)
  async function loadRecentUrls() {
    if (!currentUser) {
      recentTableBody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; color: var(--text-subtle); padding: 2.5rem;">
            Please <button type="button" id="prompt-login-table-btn" style="background: none; border: none; color: #ffffff; text-decoration: underline; cursor: pointer; font-size: inherit; font-weight: 600; padding: 0;">sign in</button> to view your account's shortened links.
          </td>
        </tr>
      `;
      cachedRecentLinks = [];
      const promptBtn = document.getElementById('prompt-login-table-btn');
      if (promptBtn) {
        promptBtn.addEventListener('click', () => openAuthModal('login'));
      }
      return;
    }

    try {
      const url = `/api/urls?limit=5&username=${encodeURIComponent(currentUser.username)}`;
      const res = await fetch(url, { headers: getAuthHeaders() });
      const body = await res.json();
      if (!res.ok || !body.data || body.data.length === 0) {
        recentTableBody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-subtle); padding: 2rem;">No shortened URLs found for @${currentUser.username}. Create your first link above!</td>
          </tr>
        `;
        cachedRecentLinks = [];
        return;
      }

      cachedRecentLinks = body.data;

      recentTableBody.innerHTML = body.data
        .map(
          (item) => `
        <tr>
          <td><a href="/${item.code}" target="_blank" class="table-short-code">/${item.code}</a></td>
          <td class="table-orig-url" title="${item.originalUrl}">
            <a href="${item.originalUrl}" target="_blank" rel="noopener noreferrer" style="color: inherit; text-decoration: underline;">
              ${item.originalUrl}
            </a>
          </td>
          <td><span class="badge-clicks ${item.clicks > 0 ? 'has-clicks' : ''}">${item.clicks || 0}</span></td>
          <td style="color: var(--text-subtle); font-size: 0.8rem;">${new Date(item.createdAt).toLocaleDateString()}</td>
          <td>
            <div style="display: flex; align-items: center; gap: 0.4rem;">
              <button class="btn-icon copy-row-btn" data-url="${item.shortUrl || window.location.origin + '/' + item.code}">
                Copy
              </button>
              <button class="btn-icon qr-row-btn" data-code="${item.code}" title="Reveal QR Code">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="7" height="7"></rect>
                  <rect x="14" y="3" width="7" height="7"></rect>
                  <rect x="14" y="14" width="7" height="7"></rect>
                  <rect x="3" y="14" width="7" height="7"></rect>
                </svg>
              </button>
            </div>
          </td>
        </tr>
      `
        )
        .join('');

      // Add click listeners to table copy buttons
      document.querySelectorAll('.copy-row-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const u = btn.getAttribute('data-url');
          try {
            await navigator.clipboard.writeText(u);
            btn.textContent = 'Copied!';
            setTimeout(() => {
              btn.textContent = 'Copy';
            }, 1800);
            showToast('Copied link to clipboard!');
          } catch {}
        });
      });

      // Add click listeners to QR reveal buttons
      document.querySelectorAll('.qr-row-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const code = btn.getAttribute('data-code');
          openQrModal(code);
        });
      });
    } catch {}
  }

  // Reveal QR Modal
  async function openQrModal(code) {
    if (!qrModal) return;
    try {
      const existing = cachedRecentLinks.find((l) => l.code === code);
      let qrCode = existing?.qrCode;
      let shortUrl = existing?.shortUrl || `${window.location.origin}/${code}`;

      if (!qrCode) {
        const res = await fetch(`/api/urls/${encodeURIComponent(code)}`);
        const data = await res.json();
        if (data.data) {
          qrCode = data.data.qrCode;
          shortUrl = data.data.shortUrl;
        }
      }

      if (qrCode) {
        qrModalImg.src = qrCode;
        qrModalLink.textContent = shortUrl;
        qrModalDownload.href = qrCode;
        qrModalDownload.download = `shawty-${code}-qr.png`;
        qrModal.classList.remove('hidden');
      } else {
        showToast('QR Code not available', true);
      }
    } catch {
      showToast('Could not load QR Code', true);
    }
  }

  function closeQrModal() {
    if (qrModal) qrModal.classList.add('hidden');
  }

  if (btnCloseQrModal) btnCloseQrModal.addEventListener('click', closeQrModal);
  if (qrModal) {
    qrModal.addEventListener('click', (e) => {
      if (e.target === qrModal) closeQrModal();
    });
  }

  // Tabs Handling (Recent vs Lookup)
  if (tabRecent && tabLookup) {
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
  }

  // Lookup Short URL Stats (Fixed 'item is not defined' & accepts full URLs)
  lookupBtn.addEventListener('click', async () => {
    const rawInput = lookupInput.value.trim();
    if (!rawInput) return;

    // Support full URLs or raw short codes: strip protocol, domain, port, and path slashes
    const withoutProtocol = rawInput.replace(/^https?:\/\/[^/]+\/?/i, '');
    const cleanPath = withoutProtocol.split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '');
    const code = cleanPath.split('/').pop() || cleanPath;

    lookupBtn.disabled = true;
    lookupBtn.textContent = 'Searching...';

    try {
      const res = await fetch(`/api/urls/${encodeURIComponent(code)}`);
      const body = await res.json();

      if (!res.ok) {
        throw new Error(body.error || 'Short code not found');
      }

      // CRITICAL BUGFIX: item was not defined previously
      const item = body.data;
      const hasClicks = (item.clicks || 0) > 0;
      lookupResult.style.display = 'block';
      lookupResult.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
          <div>
            <h4 style="font-size: 1.15rem; margin-bottom: 0.5rem; color: #ffffff; font-family: var(--font-mono);">/${item.code}</h4>
            <p style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 0.4rem; word-break: break-all;">
              <strong>Target:</strong> <a href="${item.originalUrl}" target="_blank" rel="noopener noreferrer" style="color: #ffffff; text-decoration: underline;">${item.originalUrl}</a>
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle); margin-bottom: 0.25rem;">
              <strong>Created:</strong> ${new Date(item.createdAt).toLocaleString()}
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle); margin-bottom: 0.25rem;">
              <strong>Last Visited:</strong> ${item.lastAccessedAt ? new Date(item.lastAccessedAt).toLocaleString() : 'Never'}
            </p>
            <p style="font-size: 0.85rem; color: var(--text-subtle);">
              <strong>Expires:</strong> ${item.expiresAt ? new Date(item.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never'}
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

  // Auth Modal Controls
  if (btnOpenAuth) {
    btnOpenAuth.addEventListener('click', () => openAuthModal('login'));
  }

  if (btnCloseAuthModal) {
    btnCloseAuthModal.addEventListener('click', closeAuthModal);
  }

  if (authModal) {
    authModal.addEventListener('click', (e) => {
      if (e.target === authModal) closeAuthModal();
    });
  }

  // Tab switching inside Auth Modal
  if (tabLoginBtn && tabRegisterBtn) {
    tabLoginBtn.addEventListener('click', () => {
      tabLoginBtn.classList.add('active');
      tabRegisterBtn.classList.remove('active');
      loginForm.classList.remove('hidden');
      registerForm.classList.add('hidden');
    });

    tabRegisterBtn.addEventListener('click', () => {
      tabRegisterBtn.classList.add('active');
      tabLoginBtn.classList.remove('active');
      registerForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    });
  }

  // Extension Alternative button inside modal
  if (btnModalInstallExt) {
    btnModalInstallExt.addEventListener('click', () => {
      closeAuthModal();
    });
  }

  // Sign In Form Submission
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = loginUsernameInput.value.trim().toLowerCase();
      if (!username) return;

      if (loginError) loginError.classList.add('hidden');

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Login failed');
        }

        if (data.sessionToken) {
          localStorage.setItem('shawty_session', data.sessionToken);
        }

        currentUser = data.user;
        updateAuthHeaderUI();
        closeAuthModal();
        showToast(`Welcome back, @${currentUser.username}!`);
        loadRecentUrls();

        // If user was trying to shorten a link before being prompted, proceed!
        if (pendingUrlToShorten) {
          urlInput.value = pendingUrlToShorten;
          pendingUrlToShorten = null;
          submitBtn.click();
        }
      } catch (err) {
        if (loginError) {
          loginError.textContent = err.message;
          loginError.classList.remove('hidden');
        }
      }
    });
  }

  // Sign Up / Register Form Submission
  if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = registerUsernameInput.value.trim().toLowerCase();
      const email = registerEmailInput.value.trim().toLowerCase();

      if (!username || !email) return;

      if (registerError) registerError.classList.add('hidden');

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, email }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Registration failed');
        }

        if (data.sessionToken) {
          localStorage.setItem('shawty_session', data.sessionToken);
        }

        currentUser = data.user;
        updateAuthHeaderUI();
        closeAuthModal();
        showToast(`Account created! Welcome, @${currentUser.username}!`);
        loadRecentUrls();

        // If user was trying to shorten a link before registering, proceed!
        if (pendingUrlToShorten) {
          urlInput.value = pendingUrlToShorten;
          pendingUrlToShorten = null;
          submitBtn.click();
        }
      } catch (err) {
        if (registerError) {
          registerError.textContent = err.message;
          registerError.classList.remove('hidden');
        }
      }
    });
  }

  // Sign Out Handler
  if (btnHeaderLogout) {
    btnHeaderLogout.addEventListener('click', async () => {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: getAuthHeaders(),
        });
      } catch {}

      localStorage.removeItem('shawty_session');
      currentUser = null;
      updateAuthHeaderUI();
      showToast('Signed out successfully');
      loadRecentUrls();
    });
  }

  // Support URL hashes (e.g. #signup or #login from extension)
  if (window.location.hash === '#signup') {
    openAuthModal('register');
  } else if (window.location.hash === '#login') {
    openAuthModal('login');
  }

  // Initial runs: verify user auth state and render recent links
  checkAuthStatus();
});
