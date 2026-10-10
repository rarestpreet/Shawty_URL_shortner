import { User } from '../models/user.model.js';
import { sessionManager } from '../utils/sessionManager.js';
import { logger } from '../utils/logger.js';

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (1 week)

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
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
 * Register a new user (passwordless).
 */
export async function register(req, res, next) {
  try {
    const { username, email } = req.body;

    if (!username || !email) {
      return res.status(400).json({
        success: false,
        error: 'Username and email are required for registration.',
      });
    }

    const trimmedUsername = username.trim().toLowerCase();
    const trimmedEmail = email.trim().toLowerCase();

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username must be 3-30 characters (letters, numbers, and underscores only).',
      });
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid email address.',
      });
    }

    // Check uniqueness
    const existingUser = await User.findOne({
      $or: [{ username: trimmedUsername }, { email: trimmedEmail }],
    }).lean();

    if (existingUser) {
      if (existingUser.username === trimmedUsername) {
        return res.status(409).json({
          success: false,
          error: 'Username is already taken. Please choose another username.',
        });
      }
      return res.status(409).json({
        success: false,
        error: 'Email is already registered. Please sign in with your username.',
      });
    }

    // Create user in database
    const user = await User.create({
      username: trimmedUsername,
      email: trimmedEmail,
    });

    // Create week-long session in hashmap
    const { token } = sessionManager.createSession(user.username, user.email);
    setSessionCookie(res, token);

    logger.info(`[Auth] Registered new user: @${user.username}`);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      user: {
        username: user.username,
        email: user.email,
      },
      sessionToken: token,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Sign in existing user using only username (passwordless).
 */
export async function login(req, res, next) {
  try {
    const { username } = req.body;

    if (!username) {
      return res.status(400).json({
        success: false,
        error: 'Please enter your username to sign in.',
      });
    }

    const trimmedUsername = username.trim().toLowerCase();
    const user = await User.findOne({ username: trimmedUsername }).lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        error: `Username "${trimmedUsername}" was not found. Please register an account first.`,
      });
    }

    // Create fresh week-long session in hashmap
    const { token } = sessionManager.createSession(user.username, user.email);
    setSessionCookie(res, token);

    logger.info(`[Auth] User signed in: @${user.username}`);

    res.status(200).json({
      success: true,
      message: 'Signed in successfully',
      user: {
        username: user.username,
        email: user.email,
      },
      sessionToken: token,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get current authenticated user details from session.
 */
export function getCurrentUser(req, res) {
  if (req.user) {
    return res.status(200).json({
      success: true,
      authenticated: true,
      user: {
        username: req.user.username,
        email: req.user.email,
      },
      sessionToken: req.user.sessionToken,
    });
  }

  res.status(200).json({
    success: true,
    authenticated: false,
  });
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
