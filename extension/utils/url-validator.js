/**
 * Production URL Validator for Shawty Chrome Extension.
 *
 * Layered Validation Strategy:
 * 1. Trim whitespace.
 * 2. Reject text with whitespace or newlines.
 * 3. Enforce MIN_URL_LENGTH (default 35).
 * 4. Deterministic parse with URL constructor.
 * 5. Scheme validation (strictly http: or https:; supports scheme-less candidate normalization).
 * 6. Structural hostname validation (valid TLD, IPv4/IPv6, or localhost).
 * 7. Reject plain text with slashes or sentence text.
 */

export const MIN_URL_LENGTH = 35;

// Common public shorteners to avoid recursive shortening
const KNOWN_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
]);

/**
 * Validates a copied string candidate.
 * @param {string} raw
 * @param {number} [minLength=35]
 * @returns {{ isValid: boolean, normalizedUrl?: string, reason?: string }}
 */
export function validateUrl(raw, minLength = MIN_URL_LENGTH) {
  if (!raw || typeof raw !== 'string') {
    return { isValid: false, reason: 'Empty or non-string candidate' };
  }

  const trimmed = raw.trim();

  // Length check: reject short text locally without network calls
  if (trimmed.length < minLength) {
    return { isValid: false, reason: `Length (${trimmed.length}) < minimum threshold (${minLength})` };
  }

  // Reject candidates with internal whitespace (URLs cannot contain unencoded spaces)
  if (/\s/.test(trimmed)) {
    return { isValid: false, reason: 'Contains whitespace or newline characters' };
  }

  // Attempt normalization if scheme is missing
  let candidate = trimmed;
  const hasScheme = /^https?:\/\//i.test(trimmed);

  if (!hasScheme) {
    // Check if it starts with a plausible domain name before prepending https://
    // e.g. domain.com/path or sub.domain.org/path
    const plausibleDomainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+(\/|$)/;
    if (plausibleDomainRegex.test(trimmed)) {
      candidate = `https://${trimmed}`;
    } else {
      return { isValid: false, reason: 'Missing valid http:// or https:// scheme' };
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { isValid: false, reason: 'Malformed URL syntax' };
  }

  // Strictly enforce http or https
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { isValid: false, reason: `Unsupported protocol "${parsed.protocol}"` };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { isValid: false, reason: 'Empty hostname' };
  }

  // Validate hostname structure
  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
  const isIpv6 = hostname.startsWith('[') && hostname.endsWith(']');
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';

  if (!isIpv4 && !isIpv6 && !isLocalhost) {
    if (!hostname.includes('.')) {
      return { isValid: false, reason: 'Missing top-level domain' };
    }

    const labels = hostname.split('.');
    for (const label of labels) {
      if (!label || label.startsWith('-') || label.endsWith('-')) {
        return { isValid: false, reason: `Invalid domain label "${label}"` };
      }
    }

    const tld = labels[labels.length - 1];
    if (tld.length < 2 || !/^[a-zA-Z]+$/.test(tld)) {
      return { isValid: false, reason: `Invalid top-level domain "${tld}"` };
    }
  }

  // Check if it's an existing shortener
  if (KNOWN_SHORTENERS.has(hostname)) {
    return { isValid: false, reason: `Already shortened by ${hostname}` };
  }

  return {
    isValid: true,
    normalizedUrl: parsed.href,
  };
}
