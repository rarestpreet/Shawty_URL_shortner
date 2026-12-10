import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { generateDiverseUrl } from './utils/url-generator.js';
import { runMeta, resultFile } from './utils/run-meta.js';

// Multiply every VU stage target (e.g. VU_SCALE=4 to look for the ceiling on a bigger box).
const VU_SCALE = parseFloat(__ENV.VU_SCALE || '1');
const scaleVus = (n) => Math.max(1, Math.round(n * VU_SCALE));

// Custom Metrics
const totalRequests = new Counter('stress_total_requests');
const failureRate = new Rate('stress_failure_rate');
const stressLatency = new Trend('stress_latency_ms');
const readCount = new Counter('stress_reads');
const writeCount = new Counter('stress_writes');

export const options = {
  scenarios: {
    stress_scenario: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '15s', target: scaleVus(50) },  // Normal baseline
        { duration: '30s', target: scaleVus(150) }, // Heavy load
        { duration: '30s', target: scaleVus(300) }, // Stress phase (pushing limits)
        { duration: '20s', target: scaleVus(450) }, // Spike limit test
        { duration: '20s', target: scaleVus(50) },  // Recovery phase
        { duration: '10s', target: 0 },   // Cool down
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    stress_failure_rate: ['rate<0.05'], // Keep failure rate below 5% under intense stress
    stress_latency_ms: ['p(95)<800'],   // 95% requests under 800ms during stress
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:8080';

export function setup() {
  const codes = [];
  console.log('[Setup] Pre-populating links for Stress Test...');
  for (let i = 0; i < 50; i++) {
    const targetUrl = generateDiverseUrl(`stress_init_${i}`);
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
  const startTime = Date.now();
  let res;

  if (rand < 0.75 && codes.length > 0) {
    // 75% Reads (Mix of direct 302 and interim landing pages)
    const code = codes[Math.floor(Math.random() * codes.length)];
    const isDirect = Math.random() < 0.5;
    const url = isDirect ? `${BASE_URL}/${code}?direct=true` : `${BASE_URL}/${code}`;
    res = http.get(url, {
      redirects: 0,
      tags: { name: isDirect ? 'Stress_Direct302' : 'Stress_InterimPage' },
    });
    const ok = check(res, {
      'status is valid': (r) => (isDirect ? r.status === 302 : r.status === 200),
    });
    readCount.add(1);
    failureRate.add(ok ? 0 : 1);

  } else if (rand < 0.85 && codes.length > 0) {
    // 10% Stats Inspection
    const code = codes[Math.floor(Math.random() * codes.length)];
    res = http.get(`${BASE_URL}/api/urls/${code}`, {
      tags: { name: 'Stress_Stats' },
    });
    const ok = check(res, { 'status is 200': (r) => r.status === 200 });
    failureRate.add(ok ? 0 : 1);

  } else {
    // 15% Writes (with random expiration 50% of the time)
    const hasExpiry = Math.random() < 0.5;
    const targetUrl = generateDiverseUrl(`stress_${__VU}_${__ITER}`);
    const payload = { url: targetUrl };
    if (hasExpiry) payload.expiresInHours = 24;

    res = http.post(`${BASE_URL}/api/shorten`, JSON.stringify(payload), {
      headers: { 'Content-Type': 'application/json' },
      tags: { name: 'Stress_Write' },
    });

    const ok = check(res, { 'status is 201': (r) => r.status === 201 });
    if (ok) {
      try {
        const body = JSON.parse(res.body);
        if (body.data && body.data.code) codes.push(body.data.code);
      } catch {}
    }
    writeCount.add(1);
    failureRate.add(ok ? 0 : 1);
  }

  stressLatency.add(Date.now() - startTime);
  totalRequests.add(1);

  // Short dynamic pacing between requests under stress (100ms - 500ms)
  sleep(0.1 + Math.random() * 0.4);
}

export function handleSummary(data) {
  const reqTotal = data.metrics.stress_total_requests ? data.metrics.stress_total_requests.values.count : 0;
  const reqRate = data.metrics.stress_total_requests ? data.metrics.stress_total_requests.values.rate : 0;
  const p95 = (data.metrics.stress_latency_ms?.values?.['p(95)'] != null)
    ? data.metrics.stress_latency_ms.values['p(95)'].toFixed(2)
    : 'N/A';
  const p99 = (data.metrics.stress_latency_ms?.values?.['p(99)'] != null)
    ? data.metrics.stress_latency_ms.values['p(99)'].toFixed(2)
    : 'N/A';
  const max = (data.metrics.stress_latency_ms?.values?.max != null)
    ? data.metrics.stress_latency_ms.values.max.toFixed(2)
    : 'N/A';
  const failRate = (data.metrics.stress_failure_rate?.values?.rate != null)
    ? (data.metrics.stress_failure_rate.values.rate * 100).toFixed(2)
    : '0';

  console.log('\n========================================================');
  console.log('   SHAWTY - REAL LIFE STRESS TEST REPORT (PEAK LOAD)    ');
  console.log('========================================================');
  console.log(`Total Requests Handled: ${reqTotal}`);
  console.log(`Peak Sustained RPS: ${reqRate.toFixed(2)} req/sec`);
  console.log(`Failure Rate: ${failRate}%`);
  console.log(`Latency p(95): ${p95} ms`);
  console.log(`Latency p(99): ${p99} ms`);
  console.log(`Max Latency: ${max} ms`);
  console.log('========================================================\n');

  return {
    stdout: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
    ...resultFile('05-stress', data),
  };
}
