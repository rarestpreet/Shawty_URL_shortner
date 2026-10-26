import { Router } from 'express';
import { login, getCurrentUser, logout, verifyGithubUser, connectEmail } from '../controllers/auth.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';

const router = Router();

router.get('/verify/:username', verifyGithubUser);
router.post('/verify/:username', verifyGithubUser);
router.post('/verify', verifyGithubUser);

router.post('/login', login);
router.post('/connect-email', requireAuth, connectEmail);
router.get('/me', optionalAuth, getCurrentUser);
router.post('/logout', optionalAuth, logout);

export default router;
