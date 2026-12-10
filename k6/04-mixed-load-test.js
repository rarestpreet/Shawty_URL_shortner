import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { generateDiverseUrl } from './utils/url-generator.js';
import { runMeta, resultFile } from './utils/run-meta.js';

// Custom Metrics
const totalRequests = new Counter('total_requests');
const readCount = new Counter('read_operations');
const writeCount = new Counter('write_operations');
const expiredWriteCount = new Counter('expired_write_operations');
const analyticsCount = new Counter('analytics_operations');

const readLatency = new Trend('read_duration_ms');
const writeLatency = new Trend('write_duration_ms');
const analyticsLatency = new Trend('analytics_duration_ms');
const successRate = new Rate('overall_success_rate');

export const options = {
  scenarios: {
    real_life_mixed: {
      executor: 'ramping-vus',
      startVUs: 5,
      stages: [
        { duration: '10s', target: 25 },  // Morning ramp-up
        { duration: '30s', target: 60 },  // Peak business hours
        { duration: '20s', target: 60 },  // Sustained traffic
        { duration: '10s', target: 0 },   // Evening decline
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    overall_success_rate: ['rate>0.98'],
    read_duration_ms: ['p(95)<200'],
    write_duration_ms: ['p(95)<400'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:8080';

export function setup() {
  const codes = [];
  console.log('[Setup] Seeding initial pool of links for mixed workload...');

  for (let i = 0; i < 40; i++) {
    const targetUrl = generateDiverseUrl(`init_seed_${i}`);
    const res = http.post(
      `${BASE_URL}/api/shorten`,
      JSON.stringify({ url: targetUrl }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    if (res.status === 201) {
      try {
        const body = JSON.parse(res.body);
        codes.push(body.data.code);
      } catch {}
    }
  }

  return { codes };
}

export default function (data) {
  const codes = data.codes;
  const rand = Math.random();

  if (rand < 0.70 && codes.length > 0) {
    // 70% Traffic: Read / Redirect to target URL
    // Mix of direct 302 redirects (?direct=true) and interim landing page (200 OK)
    const code = codes[Math.floor(Math.random() * codes.length)];
    const isDirect = Math.random() < 0.5;
    const url = isDirect ? `${BASE_URL}/${code}?direct=true` : `${BASE_URL}/${code}`;

    const start = Date.now();
    const res = http.get(url, {
      redirects: 0,
      tags: { name: isDirect ? 'Direct302Op' : 'InterimPageOp' },
    });
    readLatency.add(Date.now() - start);

    const ok = check(res, {
      'redirect status is valid': (r) => (isDirect ? r.status === 302 : r.status === 200),
    });
    readCount.add(1);
    totalRequests.add(1);
    successRate.add(ok ? 1 : 0);

  } else if (rand < 0.80 && codes.length > 0) {
    // 10% Traﬃc: Inspect Link Analytics / Stats
    const code = codes[Math.floor(Math.random() * codes.length)];
    const start = Date.now();
    const res = http.get(`${BASE_URL}/api/urls/${code}`, {
      tags: { name: 'AnalyticsOp' },
    });
    analyticsLatency.add(Date.now() - start);

    const ok = check(res, { 'stats is 200': (r) => r.status === 200 });
    analyticsCount.add(1);
    totalRequests.add(1);
    successRate.add(ok ? 1 : 0);

  } else if (rand < 0.95) {
    // 15% Traﬃc: Standard Link Creation (No expiry)
    const targetUrl = generateDiverseUrl(`norm_${__VU}_${__ITER}`);
    const payload = JSON.stringify({ url: targetUrl });
    const start = Date.now();
    const res = http.post(`${BASE_URL}/api/shorten`, payload, {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'CreatePermanent' },
    });
    writeLatency.add(Date.now() - start);

    const ok = check(res, { 'create is 201': (r) => r.status === 201 });
    if (ok) {
      try {
        const body = JSON.parse(res.body);
        if (body.data && body.data.code) codes.push(body.data.code);
      } catch {}
    }
    writeCount.add(1);
    totalRequests.add(1);
    successRate.add(ok ? 1 : 0);

  } else {
    // 5% Traﬃc: Link Creation WITH Expiration (1h, 24h, 168h)
    const expiryChoices = [1, 24, 168];
    const hours = expiryChoices[Math.floor(Math.random() * expiryChoices.length)];
    const targetUrl = generateDiverseUrl(`exp_${hours}h_${__VU}_${__ITER}`);

    const payload = JSON.stringify({
      url: targetUrl,
      expiresInHours: hours,
    });

    const start = Date.now();
    const res = http.post(`${BASE_URL}/api/shorten`, payload, {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'CreateWithExpiry' },
    });
    writeLatency.add(Date.now() - start);

    const ok = check(res, {
      'create with expiry is 201': (r) => r.status === 201,
      'has expiresAt timestamp': (r) => {
        try {
          const body = JSON.parse(r.body);
          return body.data && body.data.expiresAt !== null;
        } catch {
          return false;
        }
      },
    });

    expiredWriteCount.add(1);
    writeCount.add(1);
    totalRequests.add(1);
    successRate.add(ok ? 1 : 0);
  }

  // Realistic human think time / pacing between requests (0.3s to 1.5s)
  sleep(0.3 + Math.random() * 1.2);
}

export function handleSummary(data) {
  const reqTotal = data.metrics.total_requests ? data.metrics.total_requests.values.count : 0;
  const reqRate = data.metrics.total_requests ? data.metrics.total_requests.values.rate : 0;
  const reads = data.metrics.read_operations ? data.metrics.read_operations.values.count : 0;
  const writes = data.metrics.write_operations ? data.metrics.write_operations.values.count : 0;
  const expWrites = data.metrics.expired_write_operations ? data.metrics.expired_write_operations.values.count : 0;
  const analytics = data.metrics.analytics_operations ? data.metrics.analytics_operations.values.count : 0;

  const readP95 = data.metrics.read_duration_ms ? data.metrics.read_duration_ms.values['p(95)'].toFixed(2) : 'N/A';
  const writeP95 = data.metrics.write_duration_ms ? data.metrics.write_duration_ms.values['p(95)'].toFixed(2) : 'N/A';

  console.log('\n========================================================');
  console.log('   SHAWTY - REAL LIFE WORKLOAD BENCHMARK (MIXED)        ');
  console.log('========================================================');
  console.log(`Total Requests Completed: ${reqTotal}`);
  console.log(`Average Requests Per Second (RPS): ${reqRate.toFixed(2)} req/sec`);
  console.log(`--------------------------------------------------------`);
  console.log(`• Reads (302 Redirects): ${reads}`);
  console.log(`• Writes (Standard): ${writes - expWrites}`);
  console.log(`• Writes (With Expiry): ${expWrites}`);
  console.log(`• Analytics / Stats Inspections: ${analytics}`);
  console.log(`--------------------------------------------------------`);
  console.log(`Latency p(95) - Reads: ${readP95} ms`);
  console.log(`Latency p(95) - Writes: ${writeP95} ms`);
  console.log('========================================================\n');

  return {
    stdout: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
    ...resultFile('04-mixed', data),
  };
}
