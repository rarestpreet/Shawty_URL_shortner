import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';

import healthRoutes from './routes/health.routes.js';
import urlRoutes from './routes/url.routes.js';
import authRoutes from './routes/auth.routes.js';
import redirectRoutes from './routes/redirect.routes.js';
import { globalErrorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { botScannerBlocker } from './middlewares/scannerBlocker.js';
import { optionalAuth } from './middlewares/auth.middleware.js';
import { logger } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Production reverse proxy support (ALB, Nginx, Cloudflare)
app.set('trust proxy', 1);
app.disable('x-powered-by');

// 1. Immediately drop common scanner & probe requests (.env, pip, git, wp, etc.) with HTTP 444
app.use(botScannerBlocker);

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// Cross-origin & parsing middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Lightweight zero-dependency cookie parser
app.use((req, res, next) => {
  req.cookies = {};
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    cookieHeader.split(';').forEach((c) => {
      const [rawName, ...rest] = c.split('=');
      const name = rawName?.trim();
      const val = rest.join('=')?.trim();
      if (name) {
        try {
          req.cookies[name] = decodeURIComponent(val || '');
        } catch {
          req.cookies[name] = val || '';
        }
      }
    });
  }
  next();
});

// Resolve authentication early so userId is readily available for all loggers and downstream handlers
app.use(optionalAuth);

// Request telemetry logger: tracks userId, ip, duration (processing time), endpoint, and RLaaS rate limit response
app.use((req, res, next) => {
  const startHrTime = process.hrtime.bigint();

  res.on('finish', () => {
    // Skip noisy health checks and favicon in standard request logs unless error occurs
    if ((req.path === '/api/health' || req.path === '/favicon.ico') && res.statusCode < 400) {
      return;
    }

    const durationMs = (Number(process.hrtime.bigint() - startHrTime) / 1e6).toFixed(2);
    const clientIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const userId = req.user?.username || req.guestId || req.cookies?.shawty_guest_id || req.headers['x-guest-id'] || 'anonymous';
    const endpoint = req.originalUrl || req.url;

    let rlaasInfo = 'none';
    if (req.rlaas) {
      if (req.rlaas.status === 'FAILED') {
        rlaasInfo = `failed (${req.rlaas.error || 'bypassed'})`;
      } else {
        const allowedStr = req.rlaas.allowed ? 'allowed' : 'BLOCKED';
        const remStr = req.rlaas.remaining !== null ? ` rem=${req.rlaas.remaining}` : '';
        const limitStr = req.rlaas.limit !== null ? `/${req.rlaas.limit}` : '';
        rlaasInfo = `HTTP ${req.rlaas.status} [${allowedStr}${remStr}${limitStr}] for policy '${req.rlaas.endpoint}'`;
      }
    }

    const logMsg = `[HTTP] ${req.method} ${endpoint} ${res.statusCode} | duration: ${durationMs}ms | ip: ${clientIp} | userId: ${userId} | rlaas: ${rlaasInfo}`;
    if (res.statusCode >= 500) {
      logger.error(logMsg);
    } else if (res.statusCode >= 400) {
      logger.warn(logMsg);
    } else {
      logger.info(logMsg);
    }
  });

  next();
});

// Serve static frontend assets
const publicPath = path.resolve(__dirname, '../public');
app.use(
  express.static(publicPath, {
    maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
    etag: true,
  })
);

// API routes
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api', urlRoutes);

// Short URL redirection (e.g. /:code)
app.use('/', redirectRoutes);

// 404 & Global error handlers
app.use(notFoundHandler);
app.use(globalErrorHandler);

export default app;
