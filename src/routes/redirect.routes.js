import { Router } from 'express';
import { redirectToOriginal } from '../controllers/url.controller.js';

const router = Router();

// GET /:code -> Redirect to original URL
router.get('/:code', redirectToOriginal);

export default router;
