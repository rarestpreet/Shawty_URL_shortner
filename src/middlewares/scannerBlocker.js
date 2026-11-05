import { logger } from '../utils/logger.js';

/**
 * High-risk scanner & bot probe patterns commonly targeting exposed environments,
 * framework internals, VCS directories, backup files, configuration leaks, and package managers.
 *
 * Requests matching these paths are immediately terminated with HTTP 444 (No Response / Drop connection).
 */
const SCANNER_PROBE_REGEX = new RegExp(
  '^/(?:' +
    // Environment & credential files
    '\\.env(?:\\.[a-zA-Z0-9._-]+)?|' +
    // Version control & server configuration
    '\\.git(?:/.*)?|\\.svn(?:/.*)?|\\.hg(?:/.*)?|\\.htaccess|\\.htpasswd|' +
    // Python / pip / venv / conda artifacts
    '(?:requirements\\.txt|Pipfile(?:\\.lock)?|setup\\.py|pyproject\\.toml|__pycache__(?:/.*)?|venv(?:/.*)?|\\.venv(?:/.*)?)|' +
    // Node / JS package & lock artifacts
    '(?:package\\.json|package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|node_modules(?:/.*)?)|' +
    // PHP / WordPress / Drupal / Joomla probes
    '(?:wp-config\\.php|wp-login\\.php|wp-admin(?:/.*)?|xmlrpc\\.php|phpinfo(?:\\.php)?|eval-stdin\\.php)|' +
    // Database administration & dumps
    '(?:phpmyadmin(?:/.*)?|pma(?:/.*)?|adminer(?:\\.php)?|dump\\.sql|database\\.sql|backup\\.sql)|' +
    // Framework internals, debuggers, and actuator endpoints
    '(?:actuator(?:/.*)?|_profiler(?:/.*)?|telescope(?:/.*)?|elmah(?:\\.axd)?)|' +
    // Server config & secrets leaks
    '(?:web\\.config|server\\.key|server\\.crt|id_rsa(?:\\.pub)?|\\.aws(?:/.*)?|\\.ssh(?:/.*)?)|' +
    // Shell & CGI exploits
    '(?:cgi-bin(?:/.*)?|shell(?:\\.php|\\.sh|\\.asp|\\.aspx)?|cmd(?:\\.php|\\.sh)?)|' +
    // Common backup and archive files
    '(?:(?:backup|dump|config|db|site|www|root)\\.(?:tar\\.gz|tgz|zip|bak|old|sql|7z))' +
  ')(?=[/?#]|$)',
  'i'
);

/**
 * Middleware that instantly drops suspicious scanning probes and crawler vulnerability exploits
 * with HTTP 444 (Connection closed without response).
 */
export function botScannerBlocker(req, res, next) {
  const urlPath = req.path || '';

  if (SCANNER_PROBE_REGEX.test(urlPath)) {
    const clientIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || req.socket?.remoteAddress || '127.0.0.1';
    logger.warn(`[Security] Blocked scanner probe: ${req.method} ${urlPath} from IP ${clientIp} -> Dropping connection (HTTP 444)`);

    // Terminate connection immediately without returning response body (Nginx-style HTTP 444)
    res.status(444);
    if (res.socket && !res.socket.destroyed) {
      res.socket.destroy();
    } else {
      res.end();
    }
    return;
  }

  next();
}
