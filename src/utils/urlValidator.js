import { config } from '../config/env.js';

// Common public shortener domains to prevent recursive redirect chains
const KNOWN_SHORTENER_DOMAINS = new Set([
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
 * Validates a destination URL before shortening.
 *
 * Rules:
 * 1. Must be a non-empty string.
 * 2. Length must not be less than minUrlLength (length < X is rejected).
 * 3. No maximum length limit as long as the URL is valid.
 * 4. Must be a syntactically valid URL parseable by URL constructor.
 * 5. Protocol must strictly be http: or https: (no file:, javascript:, data:, ftp:).
 * 6. Hostname must be present and valid (valid domain, IPv4/IPv6, or localhost).
 * 7. Hostname must not match this shortener service (prevents recursive loops).
 * 8. Hostname must not be a known public URL shortener domain.
 *
 * @param {string} rawUrl
 * @param {object} [options]
 * @param {number} [options.minUrlLength]
 * @param {string} [options.baseUrl]
 * @returns {{ isValid: boolean, error?: string, sanitizedUrl?: string, parsedUrl?: URL }}
 */
export function validateUrlToShorten(rawUrl, options = {}) {
  const minLength = options.minUrlLength ?? config.minUrlLength ?? 35;
  const baseUrl = options.baseUrl ?? config.baseUrl;

  if (!rawUrl || typeof rawUrl !== 'string') {
    return {
      isValid: false,
      error: 'Missing or invalid URL. Destination URL must be a non-empty string.',
    };
  }

  const sanitizedUrl = rawUrl.trim();

  // Rule 2: Minimum length constraint (length < X)
  if (sanitizedUrl.length < minLength) {
    return {
      isValid: false,
      error: `URL is too short to be shortened further. Minimum length is ${minLength} characters (provided URL is ${sanitizedUrl.length} characters).`,
    };
  }

  // Rule 3: Syntactic URL validation (no max length limit)
  let parsedUrl;
  try {
    parsedUrl = new URL(sanitizedUrl);
  } catch {
    return {
      isValid: false,
      error: 'Invalid URL format. Please provide a well-formed URL (e.g., https://example.com/path).',
    };
  }

  // Rule 5: Protocol validation
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      isValid: false,
      error: `Invalid URL protocol "${parsedUrl.protocol}". Only http:// and https:// URLs are supported.`,
    };
  }

  // Rule 6: Hostname validation
  const hostname = parsedUrl.hostname.toLowerCase();
  if (!hostname) {
    return {
      isValid: false,
      error: 'Invalid URL: Hostname cannot be empty.',
    };
  }

  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
  const isIpv6 = hostname.startsWith('[') && hostname.endsWith(']');
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';

  if (!isIpv4 && !isIpv6 && !isLocalhost) {
    // Standard domain validation: must contain at least one dot separating domain and TLD
    if (!hostname.includes('.')) {
      return {
        isValid: false,
        error: 'Invalid URL hostname. Domains must include a valid top-level domain (e.g. .com, .org).',
      };
    }

    const domainLabels = hostname.split('.');
    for (const label of domainLabels) {
      if (!label || label.startsWith('-') || label.endsWith('-')) {
        return {
          isValid: false,
          error: `Invalid URL hostname label "${label}".`,
        };
      }
    }
  }

  // Rule 7: Prevent self-referential / recursive loops
  try {
    const serviceBase = new URL(baseUrl);
    if (parsedUrl.host.toLowerCase() === serviceBase.host.toLowerCase()) {
      return {
        isValid: false,
        error: 'Cannot shorten an existing short URL from this service.',
      };
    }
  } catch {
    // If baseUrl is malformed for some reason, continue
  }

  // Rule 8: Prevent chaining known URL shorteners
  if (KNOWN_SHORTENER_DOMAINS.has(hostname)) {
    return {
      isValid: false,
      error: `Cannot shorten a URL that has already been shortened by another service (${hostname}).`,
    };
  }

  return {
    isValid: true,
    sanitizedUrl,
    parsedUrl,
  };
}
