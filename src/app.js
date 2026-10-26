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
import { logger } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Production reverse proxy support (ALB, Nginx, Cloudflare)
app.set('trust proxy', 1);
app.disable('x-powered-by');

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

// HTTP logging
if (process.env.NODE_ENV !== 'test') {
  if (process.env.NODE_ENV === 'production') {
    // Production: sanitized combined format, skipping routine health checks to reduce log noise
    app.use(
      morgan('combined', {
        skip: (req) => req.url === '/api/health' || req.url === '/favicon.ico',
        stream: {
          write: (message) => logger.info(message.trim()),
        },
      })
    );
  } else {
    app.use(morgan('dev'));
  }
}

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
