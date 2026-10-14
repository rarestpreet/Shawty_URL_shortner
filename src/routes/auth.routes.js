import { Router } from 'express';
import { register, login, getCurrentUser, logout, verifyGithubUser } from '../controllers/auth.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';

const router = Router();

router.get('/verify/:username', verifyGithubUser);
router.post('/verify/:username', verifyGithubUser);
router.post('/verify', verifyGithubUser);

router.post('/register', register);
router.post('/login', login);
router.get('/me', optionalAuth, getCurrentUser);
router.post('/logout', optionalAuth, logout);

export default router;
