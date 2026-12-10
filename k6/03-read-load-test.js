import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { generateDiverseUrl } from './utils/url-generator.js';
import { runMeta, resultFile } from './utils/run-meta.js';

// Multiply every VU stage target (e.g. VU_SCALE=4 to look for the ceiling on a bigger box).
const VU_SCALE = parseFloat(__ENV.VU_SCALE || '1');
const scaleVus = (n) => Math.max(1, Math.round(n * VU_SCALE));

// Custom Metrics
const totalReads = new Counter('total_reads');
const direct302Reads = new Counter('direct_302_reads');
const interimPageReads = new Counter('interim_page_reads');
const readSuccess = new Rate('read_success_rate');
const readDuration = new Trend('read_latency_ms');

export const options = {
  scenarios: {
    read_throughput: {
      executor: 'ramping-vus',
      startVUs: 10,
      stages: [
        { duration: '10s', target: scaleVus(30) },  // Warmup
        { duration: '25s', target: scaleVus(100) }, // High read throughput
        { duration: '20s', target: scaleVus(150) }, // Peak read stress
        { duration: '10s', target: 0 },   // Cool down
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    read_success_rate: ['rate>0.99'],          // >99% read success
    read_latency_ms: ['p(95)<150', 'p(99)<300'], // 95% of reads under 150ms
  },
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:8080';
const MODE = __ENV.READ_MODE || 'mixed'; // 'mixed' | 'direct' | 'interim'

// Setup phase: pre-populate a pool of shortened links for reading
export function setup() {
  const codes = [];
  const poolSize = 60;

  console.log(`[Setup] Pre-populating ${poolSize} short links for read test...`);

  for (let i = 0; i < poolSize; i++) {
    const targetUrl = generateDiverseUrl(`seed_${i}`);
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

  console.log(`[Setup] Successfully seeded ${codes.length} links.`);
  return { codes };
}

export default function (data) {
  if (!data || !data.codes || data.codes.length === 0) return;

  const randomCode = data.codes[Math.floor(Math.random() * data.codes.length)];
  const isInterim = MODE === 'interim' || (MODE === 'mixed' && Math.random() < 0.5);

  const startTime = Date.now();
  let res;
  let passed;

  if (isInterim) {
    // Test interim redirect landing page (Browser HTML request)
    res = http.get(`${BASE_URL}/${randomCode}`, {
      headers: { 'Accept': 'text/html' },
      tags: { name: 'InterimRedirectPage' },
    });
    readDuration.add(Date.now() - startTime);

    passed = check(res, {
      'interim page status is 200': (r) => r.status === 200,
      'contains target preview': (r) => r.body.includes('Redirecting You...'),
    });
    interimPageReads.add(1);
  } else {
    // Test raw 302 redirect throughput (redirects: 0 measures Shawty's header speed)
    res = http.get(`${BASE_URL}/${randomCode}?direct=true`, {
      redirects: 0,
      tags: { name: 'Direct302Redirect' },
    });
    readDuration.add(Date.now() - startTime);

    passed = check(res, {
      'is redirect (302)': (r) => r.status === 302,
      'has location header': (r) => r.headers['Location'] !== undefined,
    });
    direct302Reads.add(1);
  }

  totalReads.add(1);
  readSuccess.add(passed ? 1 : 0);
}

export function handleSummary(data) {
  const count = data.metrics.total_reads ? data.metrics.total_reads.values.count : 0;
  const rate = data.metrics.total_reads ? data.metrics.total_reads.values.rate : 0;
  const direct = data.metrics.direct_302_reads ? data.metrics.direct_302_reads.values.count : 0;
  const interim = data.metrics.interim_page_reads ? data.metrics.interim_page_reads.values.count : 0;
  const p95 = data.metrics.read_latency_ms ? data.metrics.read_latency_ms.values['p(95)'].toFixed(2) : 'N/A';
  const avg = data.metrics.read_latency_ms ? data.metrics.read_latency_ms.values.avg.toFixed(2) : 'N/A';

  console.log('\n========================================================');
  console.log('         SHAWTY - READ THROUGHPUT BENCHMARK             ');
  console.log('========================================================');
  console.log(`Total Reads Completed: ${count}`);
  console.log(`Average Reads Per Second: ${rate.toFixed(2)} reads/sec`);
  console.log(`• Direct 302 Redirects: ${direct}`);
  console.log(`• Interim Redirect Landing Pages: ${interim}`);
  console.log(`Latency Average: ${avg} ms`);
  console.log(`Latency p(95): ${p95} ms`);
  console.log('========================================================\n');

  return {
    stdout: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
    ...resultFile('03-read', data),
  };
}
