import { Router } from 'express';
import { redirectToOriginal } from '../controllers/url.controller.js';
import { optionalAuth } from '../middlewares/auth.middleware.js';
import { redirectRateLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

// GET /:code -> Redirect to original URL (with auth detection and rate limiting)
router.get('/:code', optionalAuth, redirectRateLimiter, redirectToOriginal);

export default router;
