import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PAGE_404 = path.resolve(__dirname, '../../public/404.html');
const PAGE_500 = path.resolve(__dirname, '../../public/500.html');

export function notFoundHandler(req, res) {
  if (req.accepts('html')) {
    return res.status(404).sendFile(PAGE_404);
  }
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function globalErrorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal Server Error';

  if (status >= 500) {
    console.error('[Error]', err);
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

  res.status(status).json({
    success: false,
    error: message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}
