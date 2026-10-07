import path from 'path';
import { fileURLToPath } from 'url';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PAGE_404 = path.resolve(__dirname, '../../public/404.html');
const PAGE_500 = path.resolve(__dirname, '../../public/500.html');

export function notFoundHandler(req, res) {
  if (req.accepts('html') && !req.path.startsWith('/api')) {
    return res.status(404).sendFile(PAGE_404);
  }
  res.status(404).json({
    success: false,
    error: 'Route not found',
  });
}

export function globalErrorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  const isProduction = process.env.NODE_ENV === 'production';

  // Log internal errors using sanitized logger (never leaks credentials or secrets to console)
  if (status >= 500) {
    logger.error('[GlobalErrorHandler]', err);
  } else {
    logger.warn(`[ClientError] ${status}: ${logger.sanitizeText(err.message)}`);
  }

  // If browser requested HTML and not an API call, serve the separate error page
  if (req.accepts('html') && !req.path.startsWith('/api')) {
    if (status === 404) {
      return res.status(404).sendFile(PAGE_404);
    }
    if (status >= 500) {
      return res.status(status).sendFile(PAGE_500);
    }
  }

  // Hide internal exceptions and system messages from the client response in production
  let clientMessage;
  if (status >= 500) {
    clientMessage = isProduction ? 'Internal Server Error' : (logger.sanitizeText(err.message) || 'Internal Server Error');
  } else {
    clientMessage = logger.sanitizeText(err.message) || 'Request failed';
  }

  const responseBody = {
    success: false,
    error: clientMessage,
  };

  // Stack traces are strictly forbidden in production
  if (!isProduction && process.env.NODE_ENV === 'development' && err.stack) {
    responseBody.stack = logger.sanitizeText(err.stack);
  }

  res.status(status).json(responseBody);
}
