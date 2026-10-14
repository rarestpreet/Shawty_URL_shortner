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
      },
      sessionToken: token,
      repoUrl: verification.repoUrl,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Register a new user (passwordless, requires GitHub star or fork).
 */
export async function register(req, res, next) {
  try {
    const { username, email } = req.body;

    if (!username || !email) {
      return res.status(400).json({
        success: false,
        error: 'GitHub username and email are required for registration.',
      });
    }

    const trimmedUsername = username.trim().toLowerCase();
    const trimmedEmail = email.trim().toLowerCase();

    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid GitHub username.',
      });
    }

    if (!EMAIL_REGEX.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        error: 'Please provide a valid email address.',
      });
    }

    // Verify against GitHub stargazers and forks
    const verification = await githubService.verifyUser(trimmedUsername);
    if (!verification.verified) {
      return res.status(403).json({
        success: false,
        verified: false,
        error: `GitHub user @${trimmedUsername} has not starred or forked ${config.githubOwner}/${config.githubRepo}. Please star or fork the repository on GitHub to register an account.`,
        repoUrl: verification.repoUrl,
      });
    }

    // Check uniqueness
    const existingUser = await User.findOne({
      $or: [{ username: trimmedUsername }, { email: trimmedEmail }],
    });

    let user;
    if (existingUser) {
      if (existingUser.username === trimmedUsername) {
        existingUser.email = trimmedEmail;
        await existingUser.save();
        user = existingUser;
      } else {
        return res.status(409).json({
          success: false,
          error: 'Email is already associated with another account.',
        });
      }
    } else {
      user = await User.create({
        username: trimmedUsername,
        email: trimmedEmail,
      });
    }

    // Create session in hashmap
    const { token } = sessionManager.createSession(user.username, user.email);
    setSessionCookie(res, token);

    logger.info(`[Auth] Registered GitHub user: @${user.username} (${user.email})`);

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      user: {
        username: user.username,
        email: user.email,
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
        error: `GitHub user @${trimmedUsername} has not starred or forked ${config.githubOwner}/${config.githubRepo}. Please star or fork the repository on GitHub to sign in.`,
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
      },
      sessionToken: token,
      repoUrl: verification.repoUrl,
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
