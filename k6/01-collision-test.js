import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { generateDiverseUrl } from './utils/url-generator.js';
import { runMeta, resultFile } from './utils/run-meta.js';

// Custom Metrics
const totalUrls = new Counter('total_urls_tested');
const uniqueCodes = new Counter('unique_short_codes');
const collisions = new Counter('collisions_detected');
const collisionRate = new Rate('collision_rate');
const repeatedSubmissions = new Counter('repeated_urls_submitted');
const shortenDuration = new Trend('shorten_duration_ms');

// In-memory mapping of shortCode -> originalUrl to accurately differentiate collisions from repeats
const seenCodes = new Map();
let firstCollisionAt = null;

export const options = {
  scenarios: {
    collision_detector: {
      executor: 'shared-iterations',
      vus: 5,
      iterations: 5000,
      maxDuration: '1m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // 99% requests must succeed
    collision_rate: ['rate<0.001'], // Collision rate must be near zero
  },
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:8080';

export default function () {
  const iterationId = `${__VU}_${__ITER}`;
  // generateDiverseUrl now includes ~20% repeated popular URLs and ~80% unique combinations
  const targetUrl = generateDiverseUrl(iterationId, true);

  const payload = JSON.stringify({ url: targetUrl });
  const params = {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'CollisionProbe' },
  };

  const startTime = Date.now();
  const res = http.post(`${BASE_URL}/api/shorten`, payload, params);
  shortenDuration.add(Date.now() - startTime);

  const isSuccess = check(res, {
    'status is 201': (r) => r.status === 201,
    'has short code': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body && body.data && typeof body.data.code === 'string';
      } catch {
        return false;
      }
    },
  });

  if (isSuccess) {
    totalUrls.add(1);
    const body = JSON.parse(res.body);
    const code = body.data.code;

    if (seenCodes.has(code)) {
      const existingUrl = seenCodes.get(code);

      if (existingUrl !== targetUrl) {
        // True ID collision: two DIFFERENT URLs were given the EXACT SAME short code!
        collisions.add(1);
        collisionRate.add(1);
        if (!firstCollisionAt) {
          firstCollisionAt = seenCodes.size + 1;
          console.warn(`[TRUE COLLISION DETECTED] Code "${code}" was assigned to two different URLs:`);
          console.warn(`  URL 1: ${existingUrl}`);
          console.warn(`  URL 2: ${targetUrl}`);
        }
      } else {
        // Same URL was submitted again and returned the same code (deduplication)
        repeatedSubmissions.add(1);
        collisionRate.add(0);
      }
    } else {
      seenCodes.set(code, targetUrl);
      uniqueCodes.add(1);
      collisionRate.add(0);
    }
  }
}

export function handleSummary(data) {
  const tested = data.metrics.total_urls_tested ? data.metrics.total_urls_tested.values.count : seenCodes.size;
  const uniqueCount = data.metrics.unique_short_codes ? data.metrics.unique_short_codes.values.count : tested;
  const collisionCount = data.metrics.collisions_detected ? data.metrics.collisions_detected.values.count : 0;
  const repeatedCount = data.metrics.repeated_urls_submitted ? data.metrics.repeated_urls_submitted.values.count : 0;

  console.log('\n========================================================');
  console.log('         SHAWTY - URL ID COLLISION REPORT               ');
  console.log('========================================================');
  console.log(`Total URLs Submitted: ${tested}`);
  console.log(`Unique Short Codes Generated: ${uniqueCount}`);
  console.log(`Repeated URL Submissions: ${repeatedCount}`);
  console.log(`True ID Collisions (Different URLs, Same ID): ${collisionCount}`);
  if (collisionCount === 0) {
    console.log(`Result: SUCCESS! Zero collisions across ${tested} generated URLs.`);
    console.log(`Base62 6-character space capacity: ~56.8 billion combinations.`);
  } else {
    console.log(`First Collision occurred at URL #${firstCollisionAt}`);
  }
  console.log('========================================================\n');

  return {
    stdout: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
    ...resultFile('01-collision', data),
  };
}
