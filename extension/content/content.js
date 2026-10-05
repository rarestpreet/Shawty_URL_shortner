/**
 * Resilient Content Script for Shawty URL Shortener Extension.
 *
 * Captures all URL copy actions across webpages:
 * 1. Standard selection copy (Ctrl+C, Cmd+C).
 * 2. Input / Textarea copy (activeElement selection).
 * 3. In-page "Copy Link" buttons (intercepting navigator.clipboard.writeText).
 * 4. Browser right-click -> native "Copy link address" detection.
 */

(function () {
  'use strict';

  // Prevent multiple injections
  if (window.__shawty_content_script_injected__) return;
  window.__shawty_content_script_injected__ = true;

  const MIN_URL_LENGTH = 35;
  let lastDispatchedUrl = '';
  let lastDispatchedTime = 0;
  const DEDUPE_MS = 2500;

  // Track right-clicked link for native "Copy link address" correlation
  let lastRightClickedHref = '';
  let lastRightClickTime = 0;

  /**
   * Deterministic local validation to avoid sending non-URLs to background.
   */
  function validateCandidate(raw) {
    if (!raw || typeof raw !== 'string') return { isValid: false };

    // Strip wrapping quotes or brackets (e.g. <https://...>, "https://...")
    let trimmed = raw.trim().replace(/^["'<(\[]+|[>"')\]]+$/g, '');

    // 1. Minimum length constraint
    if (trimmed.length < MIN_URL_LENGTH) return { isValid: false };

    // 2. Reject internal whitespace
    if (/\s/.test(trimmed)) return { isValid: false };

    // 3. Normalize scheme if missing
    let candidate = trimmed;
    if (!/^https?:\/\//i.test(trimmed)) {
      if (/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+(\/|$)/.test(trimmed)) {
        candidate = `https://${trimmed}`;
      } else {
        return { isValid: false };
      }
    }

    // 4. Parse with URL constructor
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { isValid: false };

      const hostname = parsed.hostname.toLowerCase();
      if (!hostname) return { isValid: false };

      const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
      const isIpv6 = hostname.startsWith('[') && hostname.endsWith(']');
      const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';

      if (!isIpv4 && !isIpv6 && !isLocalhost) {
        if (!hostname.includes('.')) return { isValid: false };
      }

      return { isValid: true, normalizedUrl: parsed.href };
    } catch {
      return { isValid: false };
    }
  }

  /**
   * Send valid URL to background service worker with debouncing.
   */
  function dispatchToBackground(url, source = 'copy_event') {
    const now = Date.now();
    if (url === lastDispatchedUrl && now - lastDispatchedTime < DEDUPE_MS) {
      return;
    }

    lastDispatchedUrl = url;
    lastDispatchedTime = now;

    try {
      chrome.runtime.sendMessage({
        type: 'URL_COPIED',
        url,
        source,
      });
      console.debug('[Shawty] Sent URL to background:', url, `(source: ${source})`);
    } catch (err) {
      console.debug('[Shawty] Background message error:', err.message);
    }
  }

  /**
   * Evaluate candidate text.
   */
  function handleCandidate(text, source) {
    if (!text) return;
    const { isValid, normalizedUrl } = validateCandidate(text);
    if (isValid && normalizedUrl) {
      dispatchToBackground(normalizedUrl, source);
    }
  }

  /**
   * 1. Standard DOM Copy Event Listener
   */
  document.addEventListener(
    'copy',
    (event) => {
      let text = '';

      // Try window selection
      const selection = window.getSelection();
      if (selection && selection.toString()) {
        text = selection.toString();
      }

      // Check input/textarea if window selection was empty
      if (!text && document.activeElement) {
        const el = document.activeElement;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          try {
            text = el.value.substring(el.selectionStart, el.selectionEnd);
          } catch {
            // Ignore input type restriction
          }
        }
      }

      if (text) {
        handleCandidate(text, 'dom_copy_selection');
      }

      // Asynchronously inspect actual clipboard payload in case page modified it
      if (navigator.clipboard && navigator.clipboard.readText) {
        setTimeout(async () => {
          try {
            const clipText = await navigator.clipboard.readText();
            handleCandidate(clipText, 'clipboard_read');
          } catch {
            // Silently ignore clipboard permission errors
          }
        }, 80);
      }
    },
    true
  );

  /**
   * 2. Track right-clicks on links (for native "Copy link address" detection)
   */
  document.addEventListener(
    'contextmenu',
    (event) => {
      const anchor = event.target && event.target.closest ? event.target.closest('a') : null;
      if (anchor && anchor.href) {
        lastRightClickedHref = anchor.href;
        lastRightClickTime = Date.now();
      }
    },
    true
  );

  /**
   * 3. Detect when window regains focus after context menu "Copy link address"
   */
  async function checkClipboardAfterContextMenu() {
    if (!lastRightClickedHref || Date.now() - lastRightClickTime > 4000) return;

    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        const clipText = (await navigator.clipboard.readText()) || '';
        // If clipboard now matches the right-clicked link
        if (clipText.trim() === lastRightClickedHref.trim() || clipText.includes(lastRightClickedHref.trim())) {
          handleCandidate(lastRightClickedHref, 'native_copy_link_address');
          lastRightClickedHref = '';
        }
      } catch {
        // Silently catch clipboard read
      }
    }
  }

  window.addEventListener('focus', checkClipboardAfterContextMenu, true);
  document.addEventListener('pointerdown', checkClipboardAfterContextMenu, true);

  /**
   * 4. Intercept webpage buttons calling navigator.clipboard.writeText
   * Inject small bridge to catch dynamic copy actions (e.g. "Copy Link" buttons)
   */
  try {
    const bridgeScript = document.createElement('script');
    bridgeScript.textContent = `
      (function() {
        if (!navigator.clipboard || !navigator.clipboard.writeText) return;
        const origWrite = navigator.clipboard.writeText;
        navigator.clipboard.writeText = function(text) {
          try {
            window.dispatchEvent(new CustomEvent('__shawty_clipboard_write__', { detail: text }));
          } catch(e) {}
          return origWrite.apply(this, arguments);
        };
      })();
    `;
    (document.head || document.documentElement).appendChild(bridgeScript);
    bridgeScript.remove();

    window.addEventListener('__shawty_clipboard_write__', (e) => {
      if (e.detail && typeof e.detail === 'string') {
        handleCandidate(e.detail, 'page_write_text');
      }
    });
  } catch {
    // Isolated world fallback
  }
})();
