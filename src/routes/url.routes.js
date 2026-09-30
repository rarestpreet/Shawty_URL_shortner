import { Router } from 'express';
import { createShortUrl, getUrlStats, getRecentUrls } from '../controllers/url.controller.js';

const router = Router();

// POST /api/shorten
router.post('/shorten', createShortUrl);

// GET /api/urls
router.get('/urls', getRecentUrls);

// GET /api/urls/:code
router.get('/urls/:code', getUrlStats);

export default router;
