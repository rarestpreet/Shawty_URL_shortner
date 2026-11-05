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
 * If user is authenticated, uses their verified GitHub username.
 * For guests, uses client-provided ID, cookie, or generates a fresh persistent guestId.
 */
function resolveUserId(req, res) {
  // 1. Authenticated user (verified GitHub username)
  if (req.user?.username) {
    const cleanUsername = String(req.user.username).trim().toLowerCase();
    req.guestId = null;
    // Drop any leftover guest identity cookie so it can never be reused for this session
    if (req.cookies?.shawty_guest_id) {
      try {
        res.clearCookie('shawty_guest_id', { path: '/' });
      } catch {
        // Ignore if headers already sent
      }
    }
    return cleanUsername;
  }

  // 2. Client-provided guest ID (from extension or web header)
  const headerGuestId = req.headers['x-guest-id'] || req.headers['x-user-id'];
  if (headerGuestId && typeof headerGuestId === 'string' && headerGuestId.trim()) {
    const cleanId = headerGuestId.trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 3. Cookie-persisted guest ID
  if (req.cookies?.shawty_guest_id) {
    const cleanId = String(req.cookies.shawty_guest_id).trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 4. Request body provided guest ID
  const bodyGuestId = req.body?.guestId || req.body?.userId;
  if (bodyGuestId && typeof bodyGuestId === 'string' && bodyGuestId.trim()) {
    const cleanId = bodyGuestId.trim();
    req.guestId = cleanId;
    return cleanId;
  }

  // 5. Generate fresh guest UUID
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
 * Creates an RLaaS Rate Limiting Middleware for a designated route category ('shorten' | 'redirect').
 * Matches the exact RLaaS dashboard policies:
 * - guest_redirect: '/guest/redirect' (10 req/1m by USER_ID + ENDPOINT + IP)
 * - guest_shorten:  '/guest/shorten'  (5 req/1m by USER_ID + ENDPOINT + IP)
 * - user_shorten:   '/user/shorten'   (10 req/1m by USER_ID + ENDPOINT)
 * - user_redirect:  '/user/redirect'  (20 req/1m by USER_ID + ENDPOINT)
 *
 * @param {'shorten' | 'redirect'} routeType - Category of route
 */
export function createRlaasRateLimiter(routeType = 'shorten') {
  return async function (req, res, next) {
    // If rate limiting is disabled, proceed immediately
    if (!config.rlaasEnabled || !config.rlaasUrl) {
      return next();
    }

    const clientIp = getClientIp(req);
    const userId = resolveUserId(req, res);
    const isAuth = Boolean(req.user?.username);

    // Resolve target policy endpoint based on auth state & route type
    let endpoint;
    if (routeType === 'redirect') {
      endpoint = isAuth ? '/user/redirect' : '/guest/redirect';
    } else {
      endpoint = isAuth ? '/user/shorten' : '/guest/shorten';
    }

    const payload = {
      projectId: config.rlaasProjectId,
      endpoint,
      userId,
      clientIp,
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

      logger.info(
        `[RLaaS] Response for policy '${endpoint}' (userId: ${userId}, ip: ${clientIp}) -> HTTP ${response.status} | headers: ${JSON.stringify({ limit, remaining, reset, retryAfter })} | body: ${JSON.stringify(data)}`
      );

      // If rate limit exceeded (HTTP 429 or allowed === false)
      if (response.status === 429 || data.allowed === false) {
        logger.warn(
          `[RLaaS] Rate limit exceeded for ${isAuth ? 'user' : 'guest'} '${userId}' (IP: ${clientIp}) on policy '${endpoint}'`
        );

        // Friendly HTML error page for browser redirect hits
        if (req.accepts('html') && !req.xhr && !req.path.startsWith('/api')) {
          return res.status(429).send(`
            <!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>429 Too Many Requests - Shawty</title>
              <style>
                body { background: #09090b; color: #f4f4f5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; text-align: center; }
                .card { background: #121214; border: 1px solid rgba(255,255,255,0.15); border-radius: 16px; padding: 2.5rem; max-width: 480px; box-shadow: 0 20px 40px rgba(0,0,0,0.8); }
                h1 { color: #f87171; font-size: 1.8rem; margin-top: 0; }
                p { color: #a1a1aa; line-height: 1.6; font-size: 1rem; }
                .retry { display: inline-block; margin-top: 1.5rem; padding: 0.75rem 1.5rem; background: #3b82f6; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600; }
              </style>
            </head>
            <body>
              <div class="card">
                <h1>Rate Limit Exceeded</h1>
                <p>Too many redirect requests. Please wait a moment before trying again.</p>
                <a href="/" class="retry">Return Home</a>
              </div>
            </body>
            </html>
          `);
        }

        return res.status(429).json({
          success: false,
          error: isAuth
            ? 'Too many requests. Your account rate limit has been reached. Please try again shortly.'
            : 'Too many requests. Guest rate limit exceeded. Please sign in with GitHub for higher limits or try again later.',
          remaining: data.remaining ?? 0,
          resetAfterMs: data.resetAfterMs || (data.retryAfterMs ?? 60000),
          retryAfterMs: data.retryAfterMs || null,
          reason: data.reason || 'RATE_LIMIT_EXCEEDED',
        });
      }

      req.rlaas = {
        checked: true,
        endpoint,
        userId,
        clientIp,
        status: response.status,
        allowed: data.allowed !== false && response.status !== 429,
        remaining: data.remaining ?? remaining ?? null,
        limit: data.limit ?? limit ?? null,
        data,
      };

      // Allowed, continue downstream
      return next();
    } catch (err) {
      // Fail-open: log comprehensive diagnostic details so network/DNS/timeout issues are easily diagnosed
      const cause = err.cause;
      const errorDetails = [
        `URL: ${config.rlaasUrl}/v1/check`,
        `policy: '${endpoint}'`,
        `error: ${err.name || 'Error'} (${err.message})`,
      ];

      if (err.name === 'AbortError' || err.code === 20) {
        errorDetails.push('reason: Connection timed out (>1200ms)');
      } else if (cause) {
        const causeCode = cause.code || cause.errno;
        const causeMsg = cause.message || String(cause);
        const causeAddr = cause.address ? ` at ${cause.address}:${cause.port}` : '';
        errorDetails.push(`cause: [${causeCode || 'UNKNOWN'}] ${causeMsg}${causeAddr}`);
      }

      req.rlaas = {
        checked: true,
        endpoint,
        userId,
        clientIp,
        status: 'FAILED',
        error: err.message,
        bypassed: true,
      };

      logger.warn(`[RLaaS] Rate limiter check failed (${errorDetails.join(' | ')}). Failing open.`);
      return next();
    }
  };
}

// Pre-configured rate limiter middleware instances matching RLaaS dashboard
export const shortenRateLimiter = createRlaasRateLimiter('shorten');
export const redirectRateLimiter = createRlaasRateLimiter('redirect');
export const rlaasRateLimiter = shortenRateLimiter;
