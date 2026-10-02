/**
 * Utility to generate highly diverse URLs for load and collision testing.
 * Includes:
 * - Recurring/popular URLs to test server handling of duplicate submissions
 * - Diverse hostnames (domains, subdomains, internal hosts)
 * - Raw IPv4 hosts with and without custom ports
 * - Deep paths and nested endpoints
 * - Changing query parameter keys, values, order, and count
 * - URL fragments/hashes
 */

const DOMAINS = [
  'github.com',
  'developer.mozilla.org',
  'stackoverflow.com',
  'en.wikipedia.org',
  'news.ycombinator.com',
  'hub.docker.com',
  'expressjs.com',
  'redis.io',
  'mongodb.com',
  'api.v2.internal-service.net',
  'staging.analytics.platform.io',
  'cdn.assets.delivery.cloud',
];

const IP_HOSTS = [
  '192.168.1.1:8080',
  '10.0.0.15:3000',
  '172.16.254.1',
  '127.0.0.1:9090',
  '169.254.169.254',
  '10.240.12.88:443',
];

const ENDPOINTS = [
  '/api/v1/users',
  '/products/catalog/item',
  '/search/query',
  '/dashboard/analytics/realtime',
  '/articles/2026/10/release-notes',
  '/checkout/payment/confirmation',
  '/media/videos/stream',
  '/v2/oauth/authorize',
  '/settings/profile/security',
  '/download/release.tar.gz',
];

const PARAM_KEYS = [
  'q',
  'query',
  'page',
  'limit',
  'sort',
  'filter',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'ref',
  'token',
  'session_id',
  'lang',
  'theme',
  'v',
  'callback',
];

const FRAGMENTS = [
  '#overview',
  '#section-1',
  '#details',
  '#comments',
  '#pricing-table',
  '#faq',
  '#step-3',
];

// Fixed pool of recurring URLs to simulate repeated submissions of identical URLs
const REPEATED_POPULAR_URLS = [
  'https://github.com/expressjs/express',
  'https://www.mongodb.com/docs/manual/tutorial/',
  'https://redis.io/commands/get/',
  'https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/302',
  'https://en.wikipedia.org/wiki/URL_shortening',
  'https://news.ycombinator.com/item?id=2026',
  'http://192.168.1.1:8080/router/status',
  'https://stackoverflow.com/questions/tagged/javascript?sort=frequent&pageSize=15',
  'https://hub.docker.com/_/node/tags?page=1',
  'https://expressjs.com/en/guide/routing.html#response-methods',
];

function randomChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomString(length = 6) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Generate a realistic URL.
 * ~20% of requests pick from a pool of identical recurring URLs to test duplicate handling.
 * ~80% generate diverse combinations of hosts, endpoints, query parameters, and fragments.
 * 
 * @param {string|number} iterationId Optional seed identifier
 * @param {boolean} allowDuplicates Whether to allow picking from the duplicate pool (default: true)
 */
export function generateDiverseUrl(iterationId = 0, allowDuplicates = true) {
  // 20% of the time, reuse an identical URL from the repeated pool
  if (allowDuplicates && Math.random() < 0.20) {
    return randomChoice(REPEATED_POPULAR_URLS);
  }

  const isIp = Math.random() < 0.25; // 25% IP hosts, 75% domain hosts
  const host = isIp ? randomChoice(IP_HOSTS) : randomChoice(DOMAINS);
  const protocol = isIp && !host.includes(':443') ? 'http' : (Math.random() < 0.85 ? 'https' : 'http');
  const endpoint = randomChoice(ENDPOINTS);
  const pathSuffix = `/${randomInt(1, 500)}/${randomString(4)}`;

  // Construct 1-3 natural query parameters
  const paramCount = randomInt(1, 3);
  const queryParts = [];
  const usedKeys = new Set();

  for (let i = 0; i < paramCount; i++) {
    const key = randomChoice(PARAM_KEYS);
    if (!usedKeys.has(key)) {
      usedKeys.add(key);
      const val = `${randomString(4)}_${randomInt(1, 50)}`;
      queryParts.push(`${key}=${val}`);
    }
  }

  const fragment = Math.random() < 0.25 ? randomChoice(FRAGMENTS) : '';
  const queryString = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';

  return `${protocol}://${host}${endpoint}${pathSuffix}${queryString}${fragment}`;
}
