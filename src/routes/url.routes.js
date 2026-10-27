import { Router } from 'express';
import { createShortUrl, getUrlStats, getRecentUrls, syncUserUrls } from '../controllers/url.controller.js';
import { optionalAuth } from '../middlewares/auth.middleware.js';
import { shortenRateLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

// POST /api/urls/sync (bidirectional sync & claim local links)
router.post('/urls/sync', optionalAuth, shortenRateLimiter, syncUserUrls);

// POST /api/shorten and POST /api/urls
router.post('/shorten', optionalAuth, shortenRateLimiter, createShortUrl);
router.post('/urls', optionalAuth, shortenRateLimiter, createShortUrl);

// GET /api/urls (with optional ?url= or ?code= query param)
router.get('/urls', optionalAuth, (req, res, next) => {
  if (req.query.url || req.query.code) {
    return getUrlStats(req, res, next);
  }
  return getRecentUrls(req, res, next);
});

// GET /api/urls/:code or /api/urls/:code(*) (accepts short code or full URL)
router.get('/urls/:code(*)', optionalAuth, getUrlStats);

export default router;
