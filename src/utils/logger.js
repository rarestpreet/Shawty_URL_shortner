/**
 * Production-ready logger with automatic credential & secret redaction.
 * Prevents leakage of passwords, connection strings, auth tokens, and sensitive data
 * into terminal console outputs, log collectors, or application responses.
 */

const SENSITIVE_KEY_PATTERNS = [
  /passw(or)?d/i,
  /secret/i,
  /token/i,
  /auth(orization)?/i,
  /cookie/i,
  /api[_-]?key/i,
  /credential/i,
  /private[_-]?key/i,
  /mongodb_?uri/i,
  /connection[_-]?string/i,
];

/**
 * Redact passwords and credentials from connection URIs (e.g. MongoDB, Redis, HTTP).
 * Example: mongodb+srv://user:secret123@cluster.mongodb.net/db -> mongodb+srv://user:***@cluster.mongodb.net/db
 */
export function sanitizeUri(uri) {
  if (typeof uri !== 'string' || !uri) return '';
  try {
    const parsed = new URL(uri);
    if (parsed.password) {
      parsed.password = '***';
      return parsed.toString();
    }
  } catch {
    // Fall back to regex if URI protocol isn't recognized by URL parser
  }

  try {
    return uri.replace(/(:\/\/[^:\s\/]+:)(.*)(@[^@\s\/]+)/g, '$1***$3');
  } catch {
    return '[REDACTED_URI]';
  }
}

/**
 * Scan arbitrary text and mask connection string passwords and auth tokens.
 */
export function sanitizeText(text) {
  if (typeof text !== 'string') return text;
  
  return text
    // Redact URIs with credentials
    .replace(/(:\/\/[^:\s\/]+:)(.*?)(@[a-zA-Z0-9.\-_]+(?::\d+)?(?=[\/\s\?#]|$))/g, '$1***$3')
    // Redact Bearer tokens
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1***')
    // Redact Basic auth
    .replace(/(Basic\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1***');
}

/**
 * Deeply redact sensitive keys in arbitrary objects or arrays.
 */
export function sanitizeObject(obj, depth = 0) {
  if (depth > 6) return '[MAX_DEPTH]';
  if (obj === null || obj === undefined) return obj;

  if (typeof obj === 'string') {
    return sanitizeText(obj);
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (obj instanceof Error) {
    return {
      name: obj.name,
      message: sanitizeText(obj.message),
      status: obj.status || obj.statusCode,
      ...(process.env.NODE_ENV !== 'production' && { stack: sanitizeText(obj.stack) }),
    };
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeObject(item, depth + 1));
  }

  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    const isSensitive = SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
    if (isSensitive) {
      cleaned[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      cleaned[key] = sanitizeObject(value, depth + 1);
    } else if (typeof value === 'string') {
      cleaned[key] = sanitizeText(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function formatArgs(args) {
  return args.map((arg) => {
    if (typeof arg === 'string') {
      return sanitizeText(arg);
    }
    if (arg instanceof Error) {
      const sanitizedMsg = sanitizeText(arg.message);
      if (process.env.NODE_ENV === 'production') {
        return `[${arg.name || 'Error'}]: ${sanitizedMsg}`;
      }
      return `${arg.stack ? sanitizeText(arg.stack) : `[${arg.name}]: ${sanitizedMsg}`}`;
    }
    if (typeof arg === 'object' && arg !== null) {
      return JSON.stringify(sanitizeObject(arg));
    }
    return arg;
  });
}

export const logger = {
  info(...args) {
    console.log(...formatArgs(args));
  },

  warn(...args) {
    console.warn(...formatArgs(args));
  },

  error(...args) {
    console.error(...formatArgs(args));
  },

  debug(...args) {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(...formatArgs(args));
    }
  },

  sanitizeUri,
  sanitizeText,
  sanitizeObject,
};
