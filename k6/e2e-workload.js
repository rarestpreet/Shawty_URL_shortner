/**
 * End-to-end workload for the Shawty URL shortener.
 *
 * Models production traffic plus abuse: RLaaS tiered policies (guest vs user),
 * identity isolation, concurrency over-admission, input validation, scanner probes,
 * sustained load, spike, optional soak, and RLaaS-down (fail-open) behavior.
 *
 * Run (local stack, never production):
 *   k6 run --env BASE_URL=http://localhost:8080 k6/e2e-workload.js
 *
 * Environment (all optional):
 *   BASE_URL            target (default http://localhost:8080)
 *   RLAAS_MODE          enforce | off | down   (default enforce)
 *                       enforce: app talks to a working RLaaS with the 4 dashboard policies
 *                       off:     app started with RLAAS_ENABLED=false (limit scenarios skipped)
 *                       down:    app started with an unreachable RLAAS_URL (expects fail-open)
 *   GUEST_SHORTEN_LIMIT (5)  GUEST_REDIRECT_LIMIT (10)  USER_SHORTEN_LIMIT (10)  USER_REDIRECT_LIMIT (20)
 *   AUTH_USERNAME       GitHub username that starred/forked the repo; enables authenticated scenarios
 *   SESSION_TOKEN       pre-issued session token (alternative to AUTH_USERNAME, skips GitHub verification)
 *   RPS (30)  DURATION (30s)  PEAK_VUS (200)  SOAK=1  SOAK_DURATION (30m)
 *
 * Authenticated scenarios consume the per-minute user quota of AUTH_USERNAME;
 * wait 60s between runs that use the same account.
 */
import http from 'k6/http';
import exec from 'k6/execution';
import { check, group, sleep, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
const MODE = __ENV.RLAAS_MODE || 'enforce';
const ENFORCE = MODE === 'enforce';
const RPS = parseInt(__ENV.RPS || '30', 10);
const DURATION = __ENV.DURATION || '30s';
const PEAK_VUS = parseInt(__ENV.PEAK_VUS || '200', 10);
const AUTH_USERNAME = __ENV.AUTH_USERNAME || '';
const SESSION_TOKEN = __ENV.SESSION_TOKEN || ''; // pre-issued session; skips GitHub login
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

const LIM = {
  guestShorten: parseInt(__ENV.GUEST_SHORTEN_LIMIT || '5', 10),
  guestRedirect: parseInt(__ENV.GUEST_REDIRECT_LIMIT || '10', 10),
  userShorten: parseInt(__ENV.USER_SHORTEN_LIMIT || '10', 10),
  userRedirect: parseInt(__ENV.USER_REDIRECT_LIMIT || '20', 10),
};

// ---------------------------------------------------------------- metrics
const mAllowed = new Counter('outcome_allowed');
const mLimited = new Counter('outcome_rate_limited');
const mBadRequest = new Counter('outcome_bad_request');
const mUnauthorized = new Counter('outcome_unauthorized');
const mNotFound = new Counter('outcome_not_found');
const mConflict = new Counter('outcome_conflict');
const mDropped = new Counter('outcome_connection_dropped');
const mFailOpen = new Counter('outcome_fail_open_allowed');
const mUnexpected = new Counter('outcome_unexpected_status');
const m5xx = new Counter('status_5xx');
const mMisrouted = new Counter('user_misrouted_to_guest_policy');
const mGuestCookieKept = new Counter('guest_cookie_not_cleared_for_user');
const mConcurrentAdmitted = new Counter('concurrent_admitted');
const mRlHeaders = new Rate('ratelimit_headers_present');
const mRetryAfter = new Rate('retry_after_on_429');
const mRedirectMs = new Trend('redirect_duration_ms', true);
const mShortenMs = new Trend('shorten_duration_ms', true);

// ---------------------------------------------------------------- scenarios
const scenarios = {
  onboarding_and_validation: {
    executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'validationAndSecurity', startTime: '0s', maxDuration: '2m',
  },
  sustained_redirect: {
    executor: 'constant-arrival-rate', rate: RPS, timeUnit: '1s', duration: DURATION,
    preAllocatedVUs: Math.max(20, RPS), maxVUs: Math.max(100, RPS * 4), exec: 'hotPathRedirect', startTime: '5s',
  },
  sustained_shorten: {
    executor: 'constant-arrival-rate', rate: Math.max(1, Math.floor(RPS / 3)), timeUnit: '1s', duration: DURATION,
    preAllocatedVUs: 10, maxVUs: 100, exec: 'hotPathShorten', startTime: '5s',
  },
  spike: {
    executor: 'ramping-arrival-rate', startRate: RPS, timeUnit: '1s',
    preAllocatedVUs: 50, maxVUs: PEAK_VUS, exec: 'hotPathRedirect',
    stages: [
      { target: RPS, duration: '10s' },
      { target: RPS * 5, duration: '5s' },
      { target: RPS * 5, duration: '15s' },
      { target: RPS, duration: '5s' },
      { target: RPS, duration: '15s' },
    ],
    startTime: `${parseInt(DURATION, 10) + 15}s`,
  },
};

if (ENFORCE) {
  Object.assign(scenarios, {
    guest_shorten_limit: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'guestShortenLimit', maxDuration: '2m' },
    guest_redirect_limit: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'guestRedirectLimit', maxDuration: '2m' },
    identity_isolation: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'identityIsolation', maxDuration: '2m' },
    ip_dimension: { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'ipDimension', maxDuration: '2m' },
    concurrent_same_key: {
      executor: 'shared-iterations', vus: 20, iterations: LIM.guestShorten * 8, exec: 'concurrentSameKey', maxDuration: '1m',
    },
  });
  if (AUTH_USERNAME || SESSION_TOKEN) {
    scenarios.user_limits_and_guest_id_regression = {
      executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'userLimits', maxDuration: '3m',
    };
  }
}
if (MODE === 'down') {
  scenarios.fail_open = { executor: 'per-vu-iterations', vus: 1, iterations: 1, exec: 'failOpen', maxDuration: '2m' };
}
if (__ENV.SOAK) {
  scenarios.soak = {
    executor: 'constant-arrival-rate', rate: Math.max(5, Math.floor(RPS / 2)), timeUnit: '1s',
    duration: __ENV.SOAK_DURATION || '30m', preAllocatedVUs: 20, maxVUs: 100, exec: 'hotPathRedirect',
  };
}

const thresholds = {
  status_5xx: ['count==0'],
  outcome_unexpected_status: ['count==0'],
  checks: ['rate>0.99'],
};
for (const s of ['sustained_redirect', 'sustained_shorten', 'spike', 'soak']) {
  if (scenarios[s]) {
    thresholds[`http_req_duration{scenario:${s}}`] = ['p(95)<150', 'p(99)<300'];
    thresholds[`checks{scenario:${s}}`] = ['rate>0.99'];
  }
}
if (ENFORCE) {
  thresholds.user_misrouted_to_guest_policy = ['count==0'];
  thresholds.guest_cookie_not_cleared_for_user = ['count==0'];
  thresholds.concurrent_admitted = [`count==${LIM.guestShorten}`];
}

export const options = { scenarios, thresholds, summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'] };

// ---------------------------------------------------------------- helpers
function ip(n) {
  switch (n % 3) {
    case 0: return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${(n % 250) + 1}`;
    case 1: return `${34 + ((n >> 16) % 150)}.${(n >> 8) & 255}.${n & 255}.${(n % 250) + 1}`;
    default: return `2001:db8:${(n >> 16).toString(16)}::${(n & 0xffff).toString(16)}`;
  }
}
let seq = 0;
function guest(tag) {
  seq += 1;
  const n = exec.scenario.iterationInTest * 1000 + seq;
  return { id: `guest_k6_${RUN}_${tag}_${n}`, ip: ip(n) };
}
function longUrl(tag) {
  seq += 1;
  return `https://example.org/k6/${RUN}/${tag}/${exec.vu.idInTest}-${seq}-${Math.random().toString(36).slice(2)}/long-path-segment`;
}
function hdrs(id, clientIp, extra = {}) {
  const h = { 'Content-Type': 'application/json', Accept: 'application/json', ...extra };
  if (id) h['X-Guest-ID'] = id;
  if (clientIp) h['X-Forwarded-For'] = clientIp;
  return h;
}
function expect(...codes) {
  return http.expectedStatuses(...codes);
}

/** Classify a response, bump outcome metrics, return the status. */
function record(res, name, expected = []) {
  const s = res.status;
  if (s >= 500) m5xx.add(1);
  if (s === 429) {
    mLimited.add(1);
    mRetryAfter.add(Boolean(res.headers['Retry-After']));
  } else if (s === 0) mDropped.add(1);
  else if (s === 409) mConflict.add(1);
  else if (s === 400) mBadRequest.add(1);
  else if (s === 401 || s === 403) mUnauthorized.add(1);
  else if (s === 404) mNotFound.add(1);
  else if (s >= 200 && s < 400) {
    mAllowed.add(1);
    if (MODE === 'down') mFailOpen.add(1);
    if (ENFORCE) mRlHeaders.add(Boolean(res.headers['X-RateLimit-Remaining'] || res.headers['X-Ratelimit-Remaining']));
  } else if (!expected.includes(s)) mUnexpected.add(1, { name });
  return s;
}

function shorten(id, clientIp, tag, { extraHeaders = {}, body, expected = [201, 429] } = {}) {
  const payload = body !== undefined ? body : JSON.stringify({ url: longUrl(tag), includeQr: false });
  const res = http.post(`${BASE_URL}/api/shorten`, payload, {
    headers: hdrs(id, clientIp, extraHeaders),
    tags: { endpoint: 'shorten', expected: expected.join('|') },
    responseCallback: expect(...expected),
  });
  mShortenMs.add(res.timings.duration);
  record(res, 'shorten', expected);
  return res;
}

function redirect(code, id, clientIp, { extraHeaders = {}, expected = [302, 429] } = {}) {
  const res = http.get(`${BASE_URL}/${code}`, {
    headers: hdrs(id, clientIp, extraHeaders),
    redirects: 0,
    tags: { endpoint: 'redirect', expected: expected.join('|') },
    responseCallback: expect(...expected),
  });
  mRedirectMs.add(res.timings.duration);
  record(res, 'redirect', expected);
  return res;
}

function check429(res, label) {
  let body = {};
  try { body = res.json(); } catch (e) { /* not json */ }
  return check(res, {
    [`${label}: status 429`]: (r) => r.status === 429,
    [`${label}: body success=false and error text`]: () => body.success === false && typeof body.error === 'string' && body.error.length > 0,
    [`${label}: body carries reason`]: () => typeof body.reason === 'string',
  });
}

// ---------------------------------------------------------------- setup / teardown
export function setup() {
  const h = http.get(`${BASE_URL}/api/health`);
  if (h.status !== 200) fail(`health gate failed: ${h.status}`);
  const health = h.json();
  check(h, { 'health UP': () => health.status === 'UP', 'mongo connected': () => health.database === 'CONNECTED' });

  // Seed links created with a dedicated identity so scenarios never consume their quota.
  const seedIds = [];
  for (let i = 0; i < 5; i++) {
    const id = `guest_k6_${RUN}_seed_${i}`;
    const res = http.post(`${BASE_URL}/api/shorten`, JSON.stringify({ url: `https://example.org/k6/${RUN}/seed/${i}/long-path-segment-for-seed`, includeQr: false }), {
      headers: hdrs(id, `10.250.0.${i + 1}`),
    });
    if (res.status !== 201) fail(`seed link failed: ${res.status} ${res.body}`);
    seedIds.push(res.json().data.code);
  }

  let session = null;
  if (SESSION_TOKEN) {
    session = { token: SESSION_TOKEN, username: 'preissued' };
  } else if (AUTH_USERNAME) {
    const res = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({ username: AUTH_USERNAME }), { headers: hdrs(null, null) });
    if (res.status === 200) {
      session = { token: res.json().sessionToken, username: res.json().user.username };
    } else {
      console.warn(`login for AUTH_USERNAME failed (${res.status}); authenticated scenario will be skipped`);
    }
  }
  return { codes: seedIds, session, run: RUN };
}

export function teardown(data) {
  if (data.session && !SESSION_TOKEN) {
    http.post(`${BASE_URL}/api/auth/logout`, null, { headers: hdrs(null, null, { Authorization: `Bearer ${data.session.token}` }) });
  }
}

// ---------------------------------------------------------------- hot path
export function hotPathRedirect(data) {
  const g = guest('hot');
  const code = data.codes[exec.scenario.iterationInTest % data.codes.length];
  const res = redirect(code, g.id, g.ip, { expected: ENFORCE ? [302, 429] : [302] });
  check(res, {
    'redirect 302 with Location': (r) => r.status === 429 || (r.status === 302 && Boolean(r.headers.Location)),
  });
}

export function hotPathShorten() {
  const g = guest('hotw');
  const res = shorten(g.id, g.ip, 'hotw', { expected: ENFORCE ? [201, 429] : [201] });
  check(res, {
    'shorten 201 with code and shortUrl': (r) => r.status === 429 || (r.status === 201 && Boolean(r.json('data.code')) && Boolean(r.json('data.shortUrl'))),
  });
}

// ---------------------------------------------------------------- limit correctness (guest)
export function guestShortenLimit() {
  const g = guest('gs');
  const total = LIM.guestShorten + 2;
  const statuses = [];
  for (let i = 0; i < total; i++) statuses.push(shorten(g.id, g.ip, 'gs').status);
  check(statuses, {
    [`guest shorten: first ${LIM.guestShorten} allowed (201)`]: (s) => s.slice(0, LIM.guestShorten).every((x) => x === 201),
    'guest shorten: requests beyond limit are 429': (s) => s.slice(LIM.guestShorten).every((x) => x === 429),
  });
  const over = shorten(g.id, g.ip, 'gs');
  check429(over, 'guest shorten over limit');
}

export function guestRedirectLimit(data) {
  const g = guest('gr');
  const statuses = [];
  let last;
  for (let i = 0; i < LIM.guestRedirect + 2; i++) {
    last = redirect(data.codes[0], g.id, g.ip);
    statuses.push(last.status);
  }
  check(statuses, {
    [`guest redirect: first ${LIM.guestRedirect} are 302`]: (s) => s.slice(0, LIM.guestRedirect).every((x) => x === 302),
    'guest redirect: beyond limit 429': (s) => s.slice(LIM.guestRedirect).every((x) => x === 429),
  });
  check429(last, 'guest redirect over limit');
  // Browser navigation gets the HTML 429 page, not JSON.
  const html = http.get(`${BASE_URL}/${data.codes[0]}`, {
    headers: { Accept: 'text/html', 'X-Guest-ID': g.id, 'X-Forwarded-For': g.ip }, redirects: 0, responseCallback: expect(429),
  });
  record(html, 'redirect-html', [429]);
  check(html, { 'redirect over limit as HTML renders 429 page': (r) => r.status === 429 && String(r.headers['Content-Type']).includes('text/html') });
}

export function identityIsolation(data) {
  const a = guest('isoA');
  const b = guest('isoB');
  for (let i = 0; i < LIM.guestShorten + 1; i++) shorten(a.id, a.ip, 'isoA');
  const blocked = shorten(a.id, a.ip, 'isoA');
  const other = shorten(b.id, b.ip, 'isoB');
  const redirectOther = redirect(data.codes[1], b.id, b.ip);
  check(null, {
    'isolation: exhausted guest A is blocked': () => blocked.status === 429,
    'isolation: guest B unaffected on shorten': () => other.status === 201,
    'isolation: guest B unaffected on redirect': () => redirectOther.status === 302,
  });
}

export function ipDimension() {
  // Guest policies count USER_ID + ENDPOINT + IP: same guest id from distinct IPs gets separate counters.
  const id = guest('ipdim').id;
  const statuses = [];
  for (let i = 0; i < LIM.guestShorten + 3; i++) statuses.push(shorten(id, ip(900000 + i), 'ipdim').status);
  check(statuses, { 'same guest id over distinct IPs is counted per IP (all allowed)': (s) => s.every((x) => x === 201) });
}

export function concurrentSameKey(data) {
  const key = exec.scenario.name; // shared identity for every VU in this scenario
  const id = `guest_k6_${data.run}_concurrent`;
  const res = shorten(id, '10.251.0.1', key);
  if (res.status === 201) mConcurrentAdmitted.add(1);
}

// ---------------------------------------------------------------- authenticated policies + guest-id regression
export function userLimits(data) {
  if (!data.session) return;
  const auth = { Authorization: `Bearer ${data.session.token}` };
  const staleGuest = `guest_k6_${RUN}_stale`;
  const clientIp = '10.252.0.1';

  const probe = http.get(`${BASE_URL}/api/auth/me`, { headers: hdrs(null, clientIp, auth) });
  if (!check(probe, { 'session token is valid (authenticated)': (r) => r.status === 200 && r.json('authenticated') === true })) return;

  // Stale guest id + stale guest cookie must be ignored once a session exists.
  const statuses = [];
  let cookieRes = null;
  for (let i = 0; i < LIM.userShorten + 1; i++) {
    const res = shorten(staleGuest, clientIp, 'user', { extraHeaders: { ...auth, Cookie: `shawty_guest_id=${staleGuest}` } });
    statuses.push(res.status);
    if (i === 0) cookieRes = res;
    if (res.status === 429 && i < LIM.userShorten) mMisrouted.add(1);
  }
  check(statuses, {
    [`user shorten: ${LIM.userShorten} allowed (limit is user tier, not guest ${LIM.guestShorten})`]: (s) => s.slice(0, LIM.userShorten).every((x) => x === 201),
    'user shorten: next request 429': (s) => s[LIM.userShorten] === 429,
  });
  const setCookie = String(cookieRes.headers['Set-Cookie'] || '');
  const cleared = /shawty_guest_id=;/.test(setCookie);
  if (!cleared) mGuestCookieKept.add(1);
  check(null, { 'server clears shawty_guest_id cookie for authenticated request': () => cleared });

  // Redirect tier: user_redirect
  const rs = [];
  for (let i = 0; i < LIM.userRedirect + 1; i++) rs.push(redirect(data.codes[2], staleGuest, clientIp, { extraHeaders: auth }).status);
  rs.slice(0, LIM.userRedirect).forEach((s) => { if (s === 429) mMisrouted.add(1); });
  check(rs, {
    [`user redirect: ${LIM.userRedirect} allowed`]: (s) => s.slice(0, LIM.userRedirect).every((x) => x === 302),
    'user redirect: next 429': (s) => s[LIM.userRedirect] === 429,
  });

  // Account endpoints
  const me = http.get(`${BASE_URL}/api/auth/me`, { headers: hdrs(null, clientIp, auth) });
  check(me, { '/auth/me authenticated': (r) => r.status === 200 && r.json('authenticated') === true });
  const list = http.get(`${BASE_URL}/api/urls?page=1&limit=5`, { headers: hdrs(null, clientIp, auth) });
  check(list, { 'recent urls: envelope with pagination': (r) => r.status === 200 && Array.isArray(r.json('data')) && r.json('pagination.page') === 1 });
  const far = http.get(`${BASE_URL}/api/urls?page=99999&limit=5`, { headers: hdrs(null, clientIp, auth) });
  check(far, { 'recent urls: page past the end is empty, not an error': (r) => r.status === 200 && r.json('data').length === 0 });
  const guestList = http.get(`${BASE_URL}/api/urls`, { headers: hdrs(`guest_k6_${RUN}_list`, clientIp) });
  check(guestList, { 'recent urls for guest is empty': (r) => r.status === 200 && r.json('data').length === 0 });
  const sync = http.post(`${BASE_URL}/api/urls/sync`, JSON.stringify({ links: [] }), { headers: hdrs(null, clientIp, auth) });
  check(sync, { 'sync as user 200': (r) => r.status === 200 || r.status === 429 });
}

// ---------------------------------------------------------------- fail-open (RLaaS unreachable)
export function failOpen(data) {
  const g = guest('fo');
  const statuses = [];
  for (let i = 0; i < LIM.guestShorten + 3; i++) statuses.push(shorten(g.id, g.ip, 'fo', { expected: [201] }).status);
  check(statuses, { 'fail-open: no 429 and no 5xx when RLaaS is unreachable': (s) => s.every((x) => x === 201) });
  const r = redirect(data.codes[0], g.id, g.ip, { expected: [302] });
  check(r, { 'fail-open: redirect still served': (x) => x.status === 302 });
}

// ---------------------------------------------------------------- validation + abuse
export function validationAndSecurity(data) {
  const g = guest('val');
  const bad = [
    ['missing url', JSON.stringify({})],
    ['url too short', JSON.stringify({ url: 'https://a.io' })],
    ['js scheme', JSON.stringify({ url: 'javascript:alert(1)//aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })],
    ['file scheme', JSON.stringify({ url: 'file:///etc/passwd/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })],
    ['not a url', JSON.stringify({ url: 'not a url but long enough to pass the length check xx' })],
    ['self shortener domain', JSON.stringify({ url: 'https://bit.ly/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' })],
    ['bad alias', JSON.stringify({ url: longUrl('val'), customAlias: 'a b' })],
    ['alias too short', JSON.stringify({ url: longUrl('val'), customAlias: 'ab' })],
    ['injection alias', JSON.stringify({ url: longUrl('val'), customAlias: "'; DROP TABLE--" })],
  ];
  group('input validation: 400, never 500', () => {
    for (const [name, body] of bad) {
      // Each case uses its own identity so validation traffic never trips the guest limiter.
      const id = guest('val');
      const res = shorten(id.id, id.ip, 'val', { body, expected: [400] });
      check(res, {
        [`${name}: 400 with error text`]: (r) => r.status === 400 && r.json('success') === false && typeof r.json('error') === 'string',
      });
    }
    const oversize = shorten(guest('big').id, '10.253.0.1', 'big', { body: JSON.stringify({ url: `https://example.org/${'a'.repeat(200000)}` }), expected: [201, 400, 413] });
    check(oversize, { 'large URL handled without 5xx': (r) => r.status < 500 });
    const malformed = shorten(guest('mal').id, '10.253.0.2', 'mal', { body: '{"url": ', expected: [400] });
    check(malformed, { 'malformed JSON -> 400': (r) => r.status === 400 });
  });

  group('alias collision', () => {
    const alias = `k6${RUN}`.slice(0, 20);
    const a = guest('alias');
    const first = shorten(a.id, a.ip, 'alias', { body: JSON.stringify({ url: longUrl('alias'), customAlias: alias }), expected: [201] });
    const b = guest('alias2');
    const second = shorten(b.id, b.ip, 'alias', { body: JSON.stringify({ url: longUrl('alias'), customAlias: alias }), expected: [409] });
    check(null, { 'first alias claim 201': () => first.status === 201, 'duplicate alias 409': () => second.status === 409 });
  });

  group('not found and unknown routes', () => {
    const nf = guest('nf');
    const r1 = redirect(`nope${RUN}`.slice(0, 12), nf.id, nf.ip, { expected: [404] });
    check(r1, { 'unknown short code 404 JSON': (r) => r.status === 404 && Boolean(r.json('error')) });
    const r2 = http.get(`${BASE_URL}/api/does-not-exist`, { headers: { Accept: 'application/json' }, responseCallback: expect(404) });
    record(r2, 'route404', [404]);
    check(r2, { 'unknown API route 404 JSON': (r) => r.status === 404 && r.json('success') === false });
    const st = http.get(`${BASE_URL}/api/urls/${data.codes[0]}`, { headers: hdrs(null, null), responseCallback: expect(200) });
    check(st, { 'stats for known code 200': (r) => r.status === 200 && Boolean(r.json('data')) });
  });

  group('protected endpoints without credentials', () => {
    const calls = [
      http.post(`${BASE_URL}/api/auth/connect-email`, JSON.stringify({ email: 'a@b.co' }), { headers: hdrs(null, null), responseCallback: expect(401) }),
      http.post(`${BASE_URL}/api/urls/sync`, JSON.stringify({ links: [] }), { headers: hdrs(`guest_k6_${RUN}_sync`, '10.253.0.3'), responseCallback: expect(401, 429) }),
      http.post(`${BASE_URL}/api/auth/connect-email`, JSON.stringify({ email: 'a@b.co' }), { headers: hdrs(null, null, { Authorization: 'Bearer forged-token' }), responseCallback: expect(401) }),
    ];
    calls.forEach((r) => record(r, 'protected'));
    check(calls, {
      'connect-email without session 401': (c) => c[0].status === 401,
      'sync as guest 401': (c) => c[1].status === 401,
      'forged bearer token 401 (no data leak)': (c) => c[2].status === 401 && !String(c[2].body).includes('username'),
    });
    const me = http.get(`${BASE_URL}/api/auth/me`, { headers: hdrs(null, null, { Authorization: 'Bearer forged-token' }) });
    check(me, { 'forged token on /auth/me is unauthenticated': (r) => r.status === 200 && r.json('authenticated') === false });
    const noUser = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({}), { headers: hdrs(null, null), responseCallback: expect(400) });
    record(noUser, 'login-empty');
    check(noUser, { 'login without username 400': (r) => r.status === 400 });
  });

  group('scanner probes are dropped (HTTP 444)', () => {
    for (const p of ['/.env', '/.git/config', '/wp-login.php', '/phpmyadmin/', '/actuator/health', '/package.json']) {
      const r = http.get(`${BASE_URL}${p}`, { responseCallback: expect(0), tags: { endpoint: 'scanner' } });
      record(r, 'scanner');
      check(r, { [`probe ${p} dropped without response`]: (x) => x.status === 0 });
    }
  });
  sleep(0.1);
}

// ---------------------------------------------------------------- summary
export function handleSummary(data) {
  const m = (name, stat) => (data.metrics[name] && data.metrics[name].values[stat] !== undefined ? data.metrics[name].values[stat] : 0);
  const rows = [
    ['allowed', m('outcome_allowed', 'count')],
    ['rate limited (429)', m('outcome_rate_limited', 'count')],
    ['bad request (400)', m('outcome_bad_request', 'count')],
    ['unauthorized (401/403)', m('outcome_unauthorized', 'count')],
    ['not found (404)', m('outcome_not_found', 'count')],
    ['connection dropped (444)', m('outcome_connection_dropped', 'count')],
    ['unexpected status', m('outcome_unexpected_status', 'count')],
    ['5xx', m('status_5xx', 'count')],
    ['guest cookie not cleared (user)', m('guest_cookie_not_cleared_for_user', 'count')],
    ['user routed to guest policy', m('user_misrouted_to_guest_policy', 'count')],
    ['admitted on shared key (limit ' + LIM.guestShorten + ')', m('concurrent_admitted', 'count')],
  ];
  const lat = ['redirect_duration_ms', 'shorten_duration_ms'].map(
    (n) => `${n.padEnd(22)} p50=${m(n, 'med').toFixed(1)}ms p95=${m(n, 'p(95)').toFixed(1)}ms p99=${m(n, 'p(99)').toFixed(1)}ms max=${m(n, 'max').toFixed(1)}ms`
  );
  const failed = Object.entries(data.metrics).flatMap(([name, v]) =>
    Object.entries(v.thresholds || {}).filter(([, t]) => !t.ok).map(([expr]) => `FAIL ${name} ${expr}`));
  const text = [
    `\nE2E summary (mode=${MODE}, run=${RUN})`,
    '-------------------------------------',
    ...rows.map(([k, v]) => `${k.padEnd(40)} ${v}`),
    '',
    ...lat,
    `ratelimit headers present: ${(m('ratelimit_headers_present', 'rate') * 100).toFixed(0)}% | Retry-After on 429: ${(m('retry_after_on_429', 'rate') * 100).toFixed(0)}%`,
    `http reqs: ${m('http_reqs', 'count')} (${m('http_reqs', 'rate').toFixed(1)}/s) | checks passed: ${(m('checks', 'rate') * 100).toFixed(2)}%`,
    failed.length ? `Thresholds failed:\n  ${failed.join('\n  ')}` : 'All thresholds passed',
    '',
  ].join('\n');
  return { stdout: text, 'k6/results/e2e-summary.json': JSON.stringify(data, null, 2) };
}
