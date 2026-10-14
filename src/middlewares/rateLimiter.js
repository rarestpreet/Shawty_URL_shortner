import crypto from 'crypto';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Extract real client IP address with proxy support.
 */
function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

/**
 * Resolves or establishes a persistent identity for rate limiting.
 * Always resolves to a guestId (from x-guest-id/x-user-id header, cookie, body, or fresh UUID),
 * ensuring the rate limiting configuration consistently tracks by guestId.
 */
function resolveUserId(req, res) {
  // 1. Client-provided guest ID (from extension or web header)
  const headerGuestId = req.headers['x-guest-id'] || req.headers['x-user-id'];
  if (headerGuestId && typeof headerGuestId === 'string' && headerGuestId.trim()) {
    const cleanId = headerGuestId.trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 2. Cookie-persisted guest ID
  if (req.cookies?.shawty_guest_id) {
    const cleanId = String(req.cookies.shawty_guest_id).trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 3. Request body provided guest ID
  const bodyGuestId = req.body?.guestId || req.body?.userId;
  if (bodyGuestId && typeof bodyGuestId === 'string' && bodyGuestId.trim()) {
    const cleanId = bodyGuestId.trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 4. Generate fresh guest UUID
  const newGuestId = `guest_${crypto.randomUUID()}`;
  req.guestId = newGuestId;

  // Persist across browser sessions via cookie & response header
  try {
    res.cookie('shawty_guest_id', newGuestId, {
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      httpOnly: false, // Accessible to client for header synchronization
      sameSite: 'lax',
      path: '/',
    });
    res.setHeader('X-Guest-ID', newGuestId);
  } catch {
    // Ignore header errors if headers already sent
  }

  return newGuestId;
}

/**
 * RLaaS Rate Limiting Middleware.
 * Calls RLaaS (Rate Limiting as a Service) POST /v1/check to inspect quota.
 * Fails open if RLaaS is unreachable to maintain high availability.
 */
export async function rlaasRateLimiter(req, res, next) {
  // If rate limiting is disabled, proceed immediately
  if (!config.rlaasEnabled || !config.rlaasUrl) {
    return next();
  }

  const clientIp = getClientIp(req);
  const userId = resolveUserId(req, res);
  const endpoint = '/api/shorten';

  const payload = {
    projectId: config.rlaasProjectId,
    endpoint,
    userId,
  };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1200); // 1.2s timeout fail-open

    const response = await fetch(`${config.rlaasUrl}/v1/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': config.rlaasApiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    // Forward standard rate limit headers from RLaaS
    const limit = response.headers.get('x-ratelimit-limit');
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = response.headers.get('x-ratelimit-reset');
    const retryAfter = response.headers.get('retry-after');

    if (limit) res.setHeader('X-RateLimit-Limit', limit);
    if (remaining) res.setHeader('X-RateLimit-Remaining', remaining);
    if (reset) res.setHeader('X-RateLimit-Reset', reset);
    if (retryAfter) res.setHeader('Retry-After', retryAfter);

    const data = await response.json().catch(() => ({}));

    // If rate limit exceeded (HTTP 429 or allowed === false)
    if (response.status === 429 || data.allowed === false) {
      logger.warn(`[RLaaS] Rate limit exceeded for ${userId} (${clientIp}) on ${endpoint}`);
      return res.status(429).json({
        success: false,
        error: 'Too many requests. You have exceeded your rate limit. Please try again later.',
        remaining: data.remaining ?? 0,
        resetAfterMs: data.resetAfterMs || (data.retryAfterMs ?? 60000),
        retryAfterMs: data.retryAfterMs || null,
        reason: data.reason || 'RATE_LIMIT_EXCEEDED',
      });
    }

    // Allowed, continue downstream
    return next();
  } catch (err) {
    // Fail-open: log warning and continue so shortener remains functional if RLaaS is offline
    logger.warn(`[RLaaS] Rate limiter service check bypassed: ${err.message}`);
    return next();
  }
}
