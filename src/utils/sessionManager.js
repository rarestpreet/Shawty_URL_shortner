import crypto from 'crypto';

/**
 * In-Memory Session Store using Hashmap (Map).
 * Stores active session tokens in-memory without polluting the User database model.
 * Each session is valid for 7 days (1 week).
 */
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (1 week)

class SessionManager {
  constructor() {
    this.sessions = new Map();

    // Periodic sweep for expired sessions every 30 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpired();
    }, 30 * 60 * 1000);

    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }
  }

  /**
   * Create a new session for a username.
   */
  createSession(username, email = null) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const session = {
      username: username.toLowerCase().trim(),
      email: email ? email.toLowerCase().trim() : null,
      createdAt: new Date(now),
      expiresAt: new Date(now + SESSION_TTL_MS),
    };

    this.sessions.set(token, session);
    return { token, session };
  }

  /**
   * Retrieve session by token. Evicts if expired.
   */
  getSession(token) {
    if (!token || typeof token !== 'string') return null;
    const session = this.sessions.get(token);
    if (!session) return null;

    if (Date.now() > session.expiresAt.getTime()) {
      this.sessions.delete(token);
      return null;
    }

    return session;
  }

  /**
   * Delete session on logout.
   */
  deleteSession(token) {
    if (!token) return false;
    return this.sessions.delete(token);
  }

  /**
   * Sweep expired sessions.
   */
  cleanupExpired() {
    const now = Date.now();
    for (const [token, session] of this.sessions.entries()) {
      if (now > session.expiresAt.getTime()) {
        this.sessions.delete(token);
      }
    }
  }

  /**
   * Diagnostic count.
   */
  getActiveCount() {
    return this.sessions.size;
  }
}

export const sessionManager = new SessionManager();
