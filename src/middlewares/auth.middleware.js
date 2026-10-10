import { sessionManager } from '../utils/sessionManager.js';

/**
 * Extract token from cookie or Authorization header.
 */
function extractToken(req) {
  // 1. Check shawty_session cookie
  if (req.cookies && req.cookies.shawty_session) {
    return req.cookies.shawty_session;
  }

  // 2. Check Authorization: Bearer <token> header
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  // 3. Fallback to custom x-session-token header
  if (req.headers['x-session-token']) {
    return req.headers['x-session-token'];
  }

  return null;
}

/**
 * Optional authentication: attaches req.user if session is valid.
 */
export function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    const session = sessionManager.getSession(token);
    if (session) {
      req.user = {
        username: session.username,
        email: session.email,
        sessionToken: token,
      };
    }
  }
  next();
}

/**
 * Strict authentication: returns 401 if no valid session found.
 */
export function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in or register.',
    });
  }

  const session = sessionManager.getSession(token);
  if (!session) {
    return res.status(401).json({
      success: false,
      error: 'Session expired or invalid. Please sign in again.',
    });
  }

  req.user = {
    username: session.username,
    email: session.email,
    sessionToken: token,
  };
  next();
}
