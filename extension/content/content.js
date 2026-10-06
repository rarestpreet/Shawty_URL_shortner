/**
 * Shawty Content Script (Flow 1: Webpage Copy Event).
 *
 * Responsibilities:
 * 1. Listen for standard `copy` events on webpages.
 * 2. Extract copied/selected text from window selection or active input/textarea.
 * 3. Send detected text candidate to the background service worker.
 * 4. Do not handle API calls directly (delegated to background service worker).
 * 5. Do not attempt to monitor browser address-bar copy or DevTools.
 */

(function () {
  'use strict';

  // Prevent duplicate event listeners if injected multiple times
  if (window.__shawty_content_script_active__) return;
  window.__shawty_content_script_active__ = true;

  const MIN_CANDIDATE_LENGTH = 35;
  let lastSentText = '';
  let lastSentTime = 0;
  const DEBOUNCE_MS = 2000;

  /**
   * Fast sanity check to filter out obvious non-URL selections before IPC messaging.
   */
  function isCandidateLikelyUrl(text) {
    if (!text || typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (trimmed.length < MIN_CANDIDATE_LENGTH) return false;
    if (/\s/.test(trimmed)) return false; // URLs cannot contain whitespace
    return true;
  }

  /**
   * Dispatches detected text to the central service worker pipeline.
   */
  function sendCandidateToBackground(text) {
    const trimmed = (text || '').trim();
    if (!isCandidateLikelyUrl(trimmed)) return;

    const now = Date.now();
    if (trimmed === lastSentText && now - lastSentTime < DEBOUNCE_MS) {
      return;
    }
    lastSentText = trimmed;
    lastSentTime = now;

    try {
      chrome.runtime.sendMessage({
        type: 'PAGE_COPY',
        url: trimmed,
        source: 'page_copy',
      });
      console.debug('[Shawty] Sent copy candidate to service worker');
    } catch (err) {
      console.debug('[Shawty] Failed to send message to service worker:', err.message);
    }
  }

  /**
   * Listen for user copy events in the webpage.
   */
  document.addEventListener(
    'copy',
    () => {
      let text = '';

      // 1. Check window selection
      const selection = window.getSelection();
      if (selection && selection.toString()) {
        text = selection.toString();
      }

      // 2. Check active input / textarea if window selection was empty
      if (!text && document.activeElement) {
        const el = document.activeElement;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
          try {
            text = el.value.substring(el.selectionStart, el.selectionEnd);
          } catch {
            // Some input types (e.g. email/number) do not support selectionStart
          }
        }
      }

      if (text) {
        sendCandidateToBackground(text);
      }
    },
    true
  );

  /**
   * Catch in-page "Copy Link" buttons that write directly via navigator.clipboard.writeText.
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
        sendCandidateToBackground(e.detail);
      }
    });
  } catch {
    // Isolated world fallback
  }
})();
