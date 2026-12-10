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
  const btnConnectEmail = document.getElementById('btn-connect-email');
  const userProfileBadge = document.getElementById('user-profile-badge');
  const headerUsername = document.getElementById('header-username');
  const btnHeaderLogout = document.getElementById('btn-header-logout');

  // Auth Modal Elements (Sign In only)
  const authModal = document.getElementById('auth-modal');
  const btnCloseAuthModal = document.getElementById('btn-close-auth-modal');
  const loginForm = document.getElementById('login-form');
  const loginUsernameInput = document.getElementById('login-username');
  const loginError = document.getElementById('login-error');
  const btnModalInstallExt = document.getElementById('btn-modal-install-ext');

  // Email Modal Elements
  const emailModal = document.getElementById('email-modal');
  const btnCloseEmailModal = document.getElementById('btn-close-email-modal');
  const emailForm = document.getElementById('email-form');
  const emailInput = document.getElementById('email-input');
  const emailError = document.getElementById('email-error');

  // Pagination Element
  const recentPagination = document.getElementById('recent-pagination');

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
  let recentLinksPage = 1;
  const recentLinksLimit = 5;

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
    const headers = { 'Content-Type': 'application/json' };

    const token = localStorage.getItem('shawty_session');
    if (token) {
      // Authenticated: never send a guest identity
      headers['Authorization'] = `Bearer ${token}`;
      return headers;
    }

    let guestId = localStorage.getItem('shawty_guest_id');
    if (!guestId) {
      guestId = `guest_${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
      localStorage.setItem('shawty_guest_id', guestId);
    }
    headers['X-Guest-ID'] = guestId;
    return headers;
  }

  // Remove guest identity (localStorage + cookie) once the user authenticates
  function clearGuestIdentity() {
    localStorage.removeItem('shawty_guest_id');
    document.cookie = 'shawty_guest_id=; Max-Age=0; path=/';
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
        clearGuestIdentity();
      } else {
        currentUser = null;
      }
    } catch {
      currentUser = null;
    }
    updateAuthHeaderUI();
    await loadRecentUrls();
  }

  // Update Header UI based on login state (connect email strictly requires active session token)
  function updateAuthHeaderUI() {
    if (!btnOpenAuth || !userProfileBadge) return;
    const sessionToken = localStorage.getItem('shawty_session') || currentUser?.sessionToken;
    const isAuthWithToken = Boolean(currentUser && sessionToken);

    if (isAuthWithToken) {
      btnOpenAuth.classList.add('hidden');
      userProfileBadge.classList.remove('hidden');
      if (headerUsername) headerUsername.textContent = `@${currentUser.username}`;

      // Render connect email button ONLY for authenticated users with session token, and only if email_connected is false
      if (btnConnectEmail) {
        if (!currentUser.email_connected) {
          btnConnectEmail.classList.remove('hidden');
        } else {
          btnConnectEmail.classList.add('hidden');
        }
      }
    } else {
      btnOpenAuth.classList.remove('hidden');
      userProfileBadge.classList.add('hidden');
      if (btnConnectEmail) {
        btnConnectEmail.classList.add('hidden');
      }
    }
  }

  // Open Auth Modal
  function openAuthModal() {
    if (!authModal) return;
    authModal.classList.remove('hidden');
    if (loginError) loginError.classList.add('hidden');
    if (loginUsernameInput) loginUsernameInput.focus();
  }

  // Close Auth Modal
  function closeAuthModal() {
    if (!authModal) return;
    authModal.classList.add('hidden');
    if (loginError) loginError.classList.add('hidden');
  }

  // Open Email Modal
  function openEmailModal() {
    if (!emailModal) return;
    emailModal.classList.remove('hidden');
    if (emailError) emailError.classList.add('hidden');
    if (emailInput) {
      emailInput.value = currentUser?.email || '';
      emailInput.focus();
    }
  }

  // Close Email Modal
  function closeEmailModal() {
    if (!emailModal) return;
    emailModal.classList.add('hidden');
    if (emailError) emailError.classList.add('hidden');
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
        const failure = new Error(body.error || 'Failed to shorten URL');
        if (res.status === 429) {
          const headerSecs = Number(res.headers.get('Retry-After'));
          failure.retryAfterMs = body.retryAfterMs || (headerSecs > 0 ? headerSecs * 1000 : 0) || body.resetAfterMs || 0;
        }
        throw failure;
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
      loadRecentUrls(1);
    } catch (err) {
      showToast(err.message, true);
      if (err.retryAfterMs) startSubmitCooldown(err.retryAfterMs);
    } finally {
      if (!submitCooldownTimer) {
        submitBtn.disabled = false;
        submitBtn.style.opacity = '1';
      }
    }
  });

  // Disable the submit button with a countdown after a 429 (uses retryAfterMs / Retry-After)
  let submitCooldownTimer = null;
  function startSubmitCooldown(ms) {
    const originalLabel = submitBtn.innerHTML;
    const endAt = Date.now() + Math.min(ms, 5 * 60 * 1000);
    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.7';
    const tick = () => {
      const left = Math.ceil((endAt - Date.now()) / 1000);
      if (left <= 0) {
        clearInterval(submitCooldownTimer);
        submitCooldownTimer = null;
        submitBtn.innerHTML = originalLabel;
        submitBtn.disabled = false;
        submitBtn.style.opacity = '1';
        return;
      }
      submitBtn.textContent = `Try again in ${left}s`;
    };
    tick();
    submitCooldownTimer = setInterval(tick, 500);
  }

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

  // Render Numbered Offset Pagination Controls
  function renderPaginationControls(pagination) {
    if (!recentPagination) return;
    if (!pagination || pagination.totalPages <= 1) {
      recentPagination.classList.add('hidden');
      recentPagination.innerHTML = '';
      return;
    }

    recentPagination.classList.remove('hidden');

    const { page, totalPages } = pagination;
    const buttons = [];

    // Previous Button
    const prevDisabled = page <= 1 ? 'disabled' : '';
    buttons.push(`<button type="button" class="pagination-btn" data-page="${page - 1}" ${prevDisabled}>&larr; Prev</button>`);

    // Numbered Pages array with sliding window / ellipsis
    const pages = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (page > 3) pages.push('...');
      const start = Math.max(2, page - 1);
      const end = Math.min(totalPages - 1, page + 1);
      for (let i = start; i <= end; i++) {
        if (!pages.includes(i)) pages.push(i);
      }
      if (page < totalPages - 2) pages.push('...');
      if (!pages.includes(totalPages)) pages.push(totalPages);
    }

    pages.forEach((p) => {
      if (p === '...') {
        buttons.push(`<span class="pagination-ellipsis">&hellip;</span>`);
      } else {
        const isActive = p === page ? 'active' : '';
        buttons.push(`<button type="button" class="pagination-btn ${isActive}" data-page="${p}">${p}</button>`);
      }
    });

    // Next Button
    const nextDisabled = page >= totalPages ? 'disabled' : '';
    buttons.push(`<button type="button" class="pagination-btn" data-page="${page + 1}" ${nextDisabled}>Next &rarr;</button>`);

    recentPagination.innerHTML = buttons.join('');

    recentPagination.querySelectorAll('.pagination-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const targetPage = parseInt(btn.getAttribute('data-page'), 10);
        if (targetPage && targetPage !== page) {
          loadRecentUrls(targetPage);
        }
      });
    });
  }

  // Load Recent URLs (Clickable original URL & QR Reveal - Authenticated only, Offset paginated)
  async function loadRecentUrls(page = recentLinksPage) {
    recentLinksPage = page;
    if (!currentUser) {
      recentTableBody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; color: var(--text-subtle); padding: 2.5rem;">
            Please <button type="button" id="prompt-login-table-btn" style="background: none; border: none; color: #ffffff; text-decoration: underline; cursor: pointer; font-size: inherit; font-weight: 600; padding: 0;">sign in</button> to view your account's shortened links.
          </td>
        </tr>
      `;
      cachedRecentLinks = [];
      if (recentPagination) {
        recentPagination.classList.add('hidden');
        recentPagination.innerHTML = '';
      }
      const promptBtn = document.getElementById('prompt-login-table-btn');
      if (promptBtn) {
        promptBtn.addEventListener('click', () => openAuthModal());
      }
      return;
    }

    try {
      const url = `/api/urls?limit=${recentLinksLimit}&page=${page}&username=${encodeURIComponent(currentUser.username)}`;
      const res = await fetch(url, { headers: getAuthHeaders() });
      const body = await res.json();
      if (!res.ok || !body.data || body.data.length === 0) {
        recentTableBody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-subtle); padding: 2rem;">No shortened URLs found for @${currentUser.username}. Create your first link above!</td>
          </tr>
        `;
        cachedRecentLinks = [];
        if (recentPagination) {
          recentPagination.classList.add('hidden');
          recentPagination.innerHTML = '';
        }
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

      // Render offset numbered pagination
      renderPaginationControls(body.pagination);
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
    btnOpenAuth.addEventListener('click', () => openAuthModal());
  }

  if (btnCloseAuthModal) {
    btnCloseAuthModal.addEventListener('click', closeAuthModal);
  }

  if (authModal) {
    authModal.addEventListener('click', (e) => {
      if (e.target === authModal) closeAuthModal();
    });
  }

  // Extension Alternative button inside modal
  if (btnModalInstallExt) {
    btnModalInstallExt.addEventListener('click', () => {
      closeAuthModal();
    });
  }

  // Connect Email Modal Controls
  if (btnConnectEmail) {
    btnConnectEmail.addEventListener('click', openEmailModal);
  }

  if (btnCloseEmailModal) {
    btnCloseEmailModal.addEventListener('click', closeEmailModal);
  }

  if (emailModal) {
    emailModal.addEventListener('click', (e) => {
      if (e.target === emailModal) closeEmailModal();
    });
  }

  // Connect Email Form Submission
  if (emailForm) {
    emailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = emailInput.value.trim().toLowerCase();
      if (!email) return;

      if (emailError) emailError.classList.add('hidden');

      try {
        const res = await fetch('/api/auth/connect-email', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ email }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to connect email');
        }

        if (currentUser) {
          currentUser.email = data.user.email;
          currentUser.email_connected = true;
        }

        updateAuthHeaderUI();
        closeEmailModal();
        showToast('Email connected successfully!');
      } catch (err) {
        if (emailError) {
          emailError.textContent = err.message;
          emailError.classList.remove('hidden');
        }
      }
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
        clearGuestIdentity();

        currentUser = data.user;
        updateAuthHeaderUI();
        closeAuthModal();
        showToast(`Welcome back, @${currentUser.username}!`);
        loadRecentUrls(1);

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
      loadRecentUrls(1);
    });
  }

  // Support URL hashes (e.g. #login from extension or external links)
  if (window.location.hash === '#login') {
    openAuthModal();
  }

  // Initial runs: verify user auth state and render recent links
  checkAuthStatus();
});
