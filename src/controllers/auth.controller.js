import { User } from '../models/user.model.js';
import { sessionManager } from '../utils/sessionManager.js';
import { githubService } from '../services/github.service.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (1 week)

const USERNAME_REGEX = /^[a-zA-Z0-9_-]{1,39}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function setSessionCookie(res, token) {
  res.cookie('shawty_session', token, {
    maxAge: COOKIE_MAX_AGE_MS,
    httpOnly: false, // Accessible to client JavaScript for localStorage synchronization
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  });
}

/**
 * Verify GitHub user (starred or forked repo) and issue session token.
 * Can be called with username in URL params: GET/POST /api/auth/verify/:username
 */
export async function verifyGithubUser(req, res, next) {
  try {
    const rawUsername = req.params.username || req.body?.username || req.query?.username;

    if (!rawUsername) {
      return res.status(400).json({
        success: false,
        error: 'GitHub username is required for verification.',
      });
    }

    const trimmedUsername = rawUsername.trim().toLowerCase();

    // Verify against GitHub stargazers and forks
    const verification = await githubService.verifyUser(trimmedUsername);

    if (!verification.verified) {
      return res.status(403).json({
        success: false,
        verified: false,
        error: `GitHub user @${trimmedUsername} has not starred or forked ${config.githubOwner}/${config.githubRepo}. Please star or fork the repository on GitHub to activate cloud sync and account access.`,
        repoUrl: verification.repoUrl,
      });
    }

    // User is verified! Find or create in MongoDB
    let user = await User.findOne({ username: trimmedUsername });
    if (!user) {
      user = await User.create({
        username: trimmedUsername,
      });
    }

    // Create session token
    const { token } = sessionManager.createSession(user.username, user.email || '');
    setSessionCookie(res, token);

    logger.info(`[Auth] Verified GitHub user and created session: @${user.username}`);

    res.status(200).json({
      success: true,
      verified: true,
      message: 'GitHub verification successful',
      user: {
        username: user.username,
        email: user.email,
        email_connected: Boolean(user.email_connected),
      },
      sessionToken: token,
      repoUrl: verification.repoUrl,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Sign in existing user using GitHub username (passwordless, requires star or fork).
 */
export async function login(req, res, next) {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your GitHub username to sign in.',
      });
    }

    const trimmedUsername = username.trim().toLowerCase();

    // Verify against GitHub stargazers and forks
    const verification = await githubService.verifyUser(trimmedUsername);
    if (!verification.verified) {
      return res.status(403).json({
        success: false,
        verified: false,
        error: `GitHub user @${trimmedUsername} has not starred or forked the repository. Please star or fork the repository on GitHub to sign in.`,
        repoUrl: verification.repoUrl,
      });
    }

    let user = await User.findOne({ username: trimmedUsername });
    if (!user) {
      user = await User.create({
        username: trimmedUsername,
      });
    }

    // Create fresh week-long session in hashmap
    const { token } = sessionManager.createSession(user.username, user.email || '');
    setSessionCookie(res, token);

    logger.info(`[Auth] User signed in with verified GitHub account: @${user.username}`);

    res.status(200).json({
      success: true,
      message: 'Signed in successfully',
      user: {
        username: user.username,
        email: user.email,
        email_connected: Boolean(user.email_connected),
      },
      sessionToken: token,
      repoUrl: verification.repoUrl,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Connect email address for authenticated user (strictly requires active session token).
 */
export async function connectEmail(req, res, next) {
  try {
    const username = req.user?.username;
    const sessionToken = req.user?.sessionToken;

    if (!username || !sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required. A valid session token is required to connect an email.',
      });
    }

    const { email } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid email address.',
      });
    }

    const trimmedEmail = email.trim().toLowerCase();

    const user = await User.findOneAndUpdate(
      { username: String(username).trim().toLowerCase() },
      {
        $set: {
          email: trimmedEmail,
          email_connected: true,
        },
      },
      { returnDocument: 'after', upsert: true }
    );

    // Update in-memory session if active
    const session = sessionManager.getSession(sessionToken);
    if (session) {
      session.email = trimmedEmail;
    }

    logger.info(`[Auth] Email connected for user @${user.username}: ${user.email}`);

    res.status(200).json({
      success: true,
      message: 'Email connected successfully',
      user: {
        username: user.username,
        email: user.email,
        email_connected: true,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get current authenticated user details from session and database.
 */
export async function getCurrentUser(req, res, next) {
  try {
    if (req.user) {
      const dbUser = await User.findOne({ username: req.user.username }).lean();
      return res.status(200).json({
        success: true,
        authenticated: true,
        user: {
          username: req.user.username,
          email: dbUser?.email || req.user.email || null,
          email_connected: Boolean(dbUser?.email_connected),
        },
        sessionToken: req.user.sessionToken,
      });
    }

    res.status(200).json({
      success: true,
      authenticated: false,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Logout and invalidate session in hashmap.
 */
export function logout(req, res) {
  const token = req.user?.sessionToken || req.cookies?.shawty_session;
  if (token) {
    sessionManager.deleteSession(token);
  }

  res.clearCookie('shawty_session', { path: '/' });

  res.status(200).json({
    success: true,
    message: 'Signed out successfully',
  });
}
