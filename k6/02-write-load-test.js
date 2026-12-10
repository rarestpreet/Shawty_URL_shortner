import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { generateDiverseUrl } from './utils/url-generator.js';
import { runMeta, resultFile } from './utils/run-meta.js';

// Multiply every VU stage target (e.g. VU_SCALE=4 to look for the ceiling on a bigger box).
const VU_SCALE = parseFloat(__ENV.VU_SCALE || '1');
const scaleVus = (n) => Math.max(1, Math.round(n * VU_SCALE));

// Custom Metrics
const totalWrites = new Counter('total_writes');
const writeSuccess = new Rate('write_success_rate');
const writeDuration = new Trend('write_latency_ms');

export const options = {
  scenarios: {
    write_throughput: {
      executor: 'ramping-vus',
      startVUs: 5,
      stages: [
        { duration: '10s', target: scaleVus(20) }, // Warmup ramp-up
        { duration: '20s', target: scaleVus(50) }, // Sustained load
        { duration: '20s', target: scaleVus(80) }, // Peak write stress
        { duration: '10s', target: 0 },  // Cool down
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    write_success_rate: ['rate>0.99'],          // >99% write success
    write_latency_ms: ['p(95)<300', 'p(99)<600'], // 95% of writes under 300ms
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:8080';

export default function () {
  const iterationId = `${__VU}_${__ITER}_${Date.now()}`;
  const targetUrl = generateDiverseUrl(iterationId);

  const payload = JSON.stringify({ url: targetUrl });
  const params = {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'WriteShorten' },
  };

  const startTime = Date.now();
  const res = http.post(`${BASE_URL}/api/shorten`, payload, params);
  writeDuration.add(Date.now() - startTime);

  const passed = check(res, {
    'status is 201': (r) => r.status === 201,
    'has valid json': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body && body.success === true;
      } catch {
        return false;
      }
    },
  });

  totalWrites.add(1);
  writeSuccess.add(passed ? 1 : 0);
}

export function handleSummary(data) {
  const count = data.metrics.total_writes ? data.metrics.total_writes.values.count : 0;
  const rate = data.metrics.total_writes ? data.metrics.total_writes.values.rate : 0;
  const p95 = data.metrics.write_latency_ms ? data.metrics.write_latency_ms.values['p(95)'].toFixed(2) : 'N/A';
  const avg = data.metrics.write_latency_ms ? data.metrics.write_latency_ms.values.avg.toFixed(2) : 'N/A';

  console.log('\n========================================================');
  console.log('         SHAWTY - WRITE THROUGHPUT BENCHMARK            ');
  console.log('========================================================');
  console.log(`Total Writes Completed: ${count}`);
  console.log(`Average Writes Per Second: ${rate.toFixed(2)} writes/sec`);
  console.log(`Latency Average: ${avg} ms`);
  console.log(`Latency p(95): ${p95} ms`);
  console.log('========================================================\n');

  return {
    stdout: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
    ...resultFile('02-write', data),
  };
}
