# 🔗 Shawty (Express.js + MongoDB + In-Memory Cache)

**Shawty** is a high-performance, containerized URL Shortener and link analytics platform built with **Node.js**, **Express.js**, and **MongoDB**. It features an ultra-fast in-memory cache with background click synchronization (delta-subtraction), cryptographically collision-resistant Base62 short IDs, custom aliases, link expiration, instant QR code generation, real-time click tracking, and a modern glassmorphic web dashboard.

---

## 🚀 Tech Stack

- **Runtime**: Node.js (v20+ / v22+ recommended)
- **Framework**: Express.js (v4 / ES Modules)
- **Database**: MongoDB (via `mongoose` for persistent URL records, indexing, and TTL auto-cleanup)
- **Cache & Buffer**: Custom in-server HashMap (`UrlCacheManager`) with concurrency-safe queued click flushing and TTL eviction
- **Security & Utilities**: `helmet`, `cors`, `morgan`, `qrcode`
- **Frontend**: Responsive Vanilla HTML5, CSS3 (Glassmorphism & dark theme), JavaScript
- **Containerization**: Docker & Docker Compose (healthy multi-service stack)
- **Performance & Load Testing**: Grafana k6

---

## 📁 Project Structure

```text
UrlShortner/
├── .dockerignore                 # Exclusions for Docker image builds
├── Dockerfile                    # Production Docker build with healthcheck
├── docker-compose.yml            # Orchestration for Shawty and MongoDB
├── .env                          # Local environment variables
├── .env.example                  # Template for environment variables
├── .gitignore                    # Standard git ignore definitions
├── package.json                  # NPM dependencies & test scripts
├── README.md                     # Documentation & benchmarks guide
├── public/                       # Frontend Web UI
│   ├── index.html                # Shawty web dashboard
│   ├── redirect.html             # Branded interim countdown & preview page
│   ├── 404.html                  # Standalone 404 error page
│   ├── 500.html                  # Standalone 500 server error page
│   ├── css/
│   │   └── style.css             # Glassmorphic CSS design system
│   └── js/
│       └── app.js                # Frontend client logic & cache stats inspector
├── src/
│   ├── app.js                    # Express app configuration & middlewares
│   ├── server.js                 # Server entry point, worker lifecycle & graceful shutdown
│   ├── cache/
│   │   └── urlCache.js           # In-memory HashMap cache & atomic click flush worker
│   ├── config/
│   │   ├── db.js                 # MongoDB connection manager
│   │   └── env.js                # Environment configuration loader
│   ├── controllers/
│   │   ├── health.controller.js  # Service, DB, and In-Memory Cache health status
│   │   └── url.controller.js     # URL shortening, redirect & stats controllers
│   ├── middlewares/
│   │   ├── errorHandler.js       # Centralized error handler & HTML error renderer
│   │   └── rateLimiter.js        # Rate limiter placeholder
│   ├── models/
│   │   └── url.model.js          # Mongoose schema with TTL index
│   ├── routes/
│   │   ├── health.routes.js      # /api/health route
│   │   └── url.routes.js         # /api/shorten, /api/urls, and /:code routes
│   ├── services/
│   │   └── url.service.js        # Core URL shortening & in-memory cache lookup service
│   └── utils/
│       └── base62.js             # Base62 code generator and URL validator
└── k6/                           # Performance & Load Testing Suite
    ├── utils/
    │   └── url-generator.js      # Generator for diverse URLs (IPs, paths, query params)
    ├── 01-collision-test.js       # ID collision detection benchmark
    ├── 02-write-load-test.js      # Write capacity benchmark (writes/sec)
    ├── 03-read-load-test.js       # Read capacity benchmark (reads/sec)
    ├── 04-mixed-load-test.js      # Real-life mixed scenario (reads + writes + expires + sleep)
    └── 05-real-life-stress-test.js # Multi-stage stress test (pushing breaking limits)
```

---

## ⚙️ Configuration & Environment Variables

Copy `.env.example` to `.env`:

| Variable | Description | Default |
|----------|-------------|---------|
| `SERVER_PORT` | HTTP port for the Express application | `8080` |
| `BASE_URL` | Base public URL used for generated short links | `http://localhost:8080` |
| `NODE_ENV` | Environment mode (`development`, `production`, `test`) | `development` |
| `MONGODB_URI` | MongoDB connection URI | `mongodb://mongo:27017/urlshortner` |
| `CACHE_TTL_MS` | In-memory cache retention time in milliseconds | `600000` (10 min) |
| `CLICK_FLUSH_INTERVAL_MS` | Background worker interval to flush clicks to MongoDB | `5000` (5 sec) |

---

## 🐳 Running with Docker Compose (Recommended)

Start the entire stack (Shawty + MongoDB) with automated health checks:

```bash
# Build and start services in background
docker compose up -d --build

# View container status and health
docker compose ps

# View real-time logs
docker compose logs -f

# Stop all services
docker compose down

# Stop and remove persistent database volumes
docker compose down -v
```

Once running:
- **Web Dashboard**: [http://localhost:8080](http://localhost:8080)
- **Health Endpoint**: [http://localhost:8080/api/health](http://localhost:8080/api/health)

---

## 🏃 Running Locally (Without Docker)

### Prerequisites
- **Node.js**: v20+ / v22+
- **MongoDB**: Running on `localhost:27017`

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env

# 3. Start development server with auto-reload
npm run dev

# Or start production server
npm start
```

---

## 🔌 API Endpoints

### 1. Health Check
`GET /api/health`

```json
{
  "status": "UP",
  "service": "shawty",
  "database": "CONNECTED",
  "cache": {
    "status": "ACTIVE",
    "activeCacheEntries": 61,
    "pendingClicksToFlush": 0,
    "totalFlushedClicks": 397085,
    "workerRunning": true,
    "ttlMs": 600000,
    "flushIntervalMs": 5000
  },
  "timestamp": "2026-10-05T10:38:38.385Z",
  "uptime": 103
}
```

### 2. Shorten URL
`POST /api/shorten`

**Payload:**
```json
{
  "url": "https://example.com/very/long/destination/url",
  "customAlias": "my-docs",       // Optional (3-30 chars, alphanumeric/hyphens)
  "expiresInHours": 24,           // Optional (hours until link expires)
  "includeQr": true               // Optional (boolean, defaults to true)
}
```

**Response (201 Created):**
```json
{
  "success": true,
  "data": {
    "code": "my-docs",
    "originalUrl": "https://example.com/very/long/destination/url",
    "shortUrl": "http://localhost:8080/my-docs",
    "clicks": 0,
    "createdAt": "2026-10-05T10:00:00.000Z",
    "lastAccessedAt": null,
    "expiresAt": "2026-10-06T10:00:00.000Z",
    "qrCode": "data:image/png;base64,..."
  }
}
```

#### URL Validation Rules & Constraints:
- **Minimum Length (`length >= X`)**: Destination URLs must have length $\ge 35$ characters (configurable via `MIN_URL_LENGTH`, defaults to 35). URLs shorter than this are rejected with `400 Bad Request` to prevent redundant shortening of already-short links.
- **No Maximum Length Limit**: URLs can be arbitrarily long (e.g. deeply nested paths, tracking UTM parameters, or base64-encoded query parameters) as long as they are syntactically valid `http://` or `https://` URLs.
- **Protocols Supported**: Strictly `http://` and `https://` (disallows `file:`, `javascript:`, `data:`, `ftp:`).
- **Hostname & Domain Validation**: Must contain a valid TLD or valid IPv4/IPv6 host.
- **Self-Shortening Prevention**: Rejects URLs originating from this shortener instance to prevent infinite redirection loops.
- **Shortener Chaining Protection**: Rejects URLs already generated by popular public shorteners (e.g., `bit.ly`, `tinyurl.com`, `t.co`, `goo.gl`, `is.gd`).


### 3. Redirect Link
`GET /:code`

- For browser requests (HTML): renders the branded interim countdown & preview landing page (`200 OK`).
- For crawlers, APIs, or requests with `?direct=true`: responds with immediate `302 Found` redirect.
- Buffered in memory: incrementing clicks executes in sub-millisecond RAM with zero database roundtrips on reads.

### 4. Link Analytics & Inspection
`GET /api/urls/:code`

Returns JSON metadata, real-time click counters (merging persisted database count with active in-memory buffer), timestamps, and QR code.

### 5. Recent Shortened URLs
`GET /api/urls?limit=10`

---

## ⚡ Performance Benchmarks & k6 Testing

Shawty includes an automated load testing suite powered by [Grafana k6](https://k6.io/).

### 📊 Benchmark Summary Table (With In-Memory Cache Engine)

| Benchmark | Target Area | Scale / Concurrency | Throughput | Latency (Avg) | Latency (p95) | Error Rate | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **01. Collision Test** | Base62 ID uniqueness | 5,000–20,000 diverse URLs | **415.3 req/s** | 11.8 ms | 16.0 ms | **0.00%** | **0 Collisions** |
| **02. Write Throughput** | Link shortening (`/api/shorten`) | Up to 80 ramping VUs | **511.0 writes/s** | 81.7 ms | 139.0 ms | **0.00%** | **Passed** |
| **03. Read Throughput** | Redirects & interim pages (Cache Hit) | Up to 150 ramping VUs | **6,083.8 reads/s** | 12.7 ms | 23.0 ms | **0.00%** | **Passed** |
| **04. Mixed Workload** | Reads, writes, expirations, stats | Up to 60 VUs (human pacing) | **45.9 req/s** | 4.4 ms | 11.7 ms | **0.00%** | **Passed** |
| **05. Peak Stress Test** | Real-life peak traffic | Up to 450 concurrent VUs | **598.2 req/s** | 6.8 ms | 24.0 ms | **0.00%** | **Passed** |

---

### 1. ID Collision Benchmark (`01-collision-test.js`)
Tests how many diverse URLs (varying domains, IP hosts, ports, paths, changing query parameter keys/values, and fragments) can be generated before two URLs end up with the same short code.
```bash
npm run test:k6:collision
```
**Results:**
```text
========================================================
         SHAWTY - URL ID COLLISION REPORT               
========================================================
Total URLs Submitted: 5000
Unique Short Codes Generated: 5000
Repeated URL Submissions: 0
True ID Collisions (Different URLs, Same ID): 0
Result: SUCCESS! Zero collisions across 5000 generated URLs.
Base62 6-character space capacity: ~56.8 billion combinations.
========================================================
Checks: 10,000 passes (100%), 0 fails.
Throughput: 415.33 req/sec | Latency Avg: 11.82 ms | p(95): 15.42 ms
```

---

### 2. Pure Write Throughput (`02-write-load-test.js`)
Pushes the write endpoint (`POST /api/shorten`) with up to 80 looping virtual users (VUs) to measure maximum sustained writes per second, p95/p99 latency, and error rate.
```bash
npm run test:k6:write
```
**Results:**
```text
========================================================
         SHAWTY - WRITE THROUGHPUT BENCHMARK            
========================================================
Total Writes Completed: 30662
Average Writes Per Second: 511.03 writes/sec
Latency Average: 81.68 ms
Latency p(95): 139.00 ms
Latency p(99): 151.00 ms
Success Rate: 100.00% (30,662 / 30,662)
========================================================
Thresholds: p(95)<300ms [OK], p(99)<600ms [OK], rate>0.99 [OK]
```

---

### 3. Pure Read Throughput (`03-read-load-test.js`)
Pre-populates a pool of short links and runs high-concurrency read requests up to 150 VUs with in-memory caching and queued click synchronization.
```bash
npm run test:k6:read
```
**Results:**
```text
========================================================
         SHAWTY - READ THROUGHPUT BENCHMARK             
========================================================
Total Reads Completed: 397080
Average Reads Per Second: 6083.85 reads/sec
• Direct 302 Redirects: 198521
• Interim Redirect Landing Pages: 198559
Latency Average: 12.68 ms
Latency p(95): 23.00 ms
Success Rate: 100.00% (397,080 / 397,080)
========================================================
Thresholds: p(95)<150ms [OK], p(99)<300ms [OK], rate>0.99 [OK]
Background Sync: 397,085 clicks queued in memory & atomically flushed to MongoDB. Zero clicks lost.
```

---

### 4. Real-Life Mixed Workload (`04-mixed-load-test.js`)
Simulates realistic production traffic with human-like think times (`0.3s–1.5s` pacing between actions):
- **70%**: Read redirects (`GET /:code`) — split between 302 redirects and interim countdown pages
- **10%**: Analytics inspections (`GET /api/urls/:code`)
- **15%**: Standard permanent link creation (`POST /api/shorten`)
- **5%**: Expiring link creation (`1h`, `24h`, `7d`)
```bash
npm run test:k6:mixed
```
**Results:**
```text
========================================================
   SHAWTY - REAL LIFE WORKLOAD BENCHMARK (MIXED)        
========================================================
Total Requests Completed: 3254
Average Requests Per Second (RPS): 45.85 req/sec
--------------------------------------------------------
• Reads (Redirects & Interim Pages): 2256
• Writes (Standard): 498
• Writes (With Expiry): 190
• Analytics / Stats Inspections: 310
--------------------------------------------------------
Latency p(95) - Reads: 5.00 ms (avg: 2.46 ms)
Latency p(95) - Writes: 14.00 ms (avg: 9.32 ms)
Latency p(95) - Analytics: 14.00 ms (avg: 9.70 ms)
Overall Success Rate: 100.00% (Checks: 3,444 / 3,444 passed)
========================================================
Thresholds: overall_success_rate>0.98 [OK], read_p95<200ms [OK], write_p95<400ms [OK]
```

---

### 5. Real-Life Peak Stress Test (`05-real-life-stress-test.js`)
Pushes the realistic mixed scenario past capacity up to **450 concurrent virtual users** across 6 stages to evaluate breaking points and system stability under pressure.
```bash
npm run test:k6:stress
```
**Results:**
```text
========================================================
   SHAWTY - REAL LIFE STRESS TEST REPORT (PEAK LOAD)    
========================================================
Total Requests Handled: 74909
Peak Sustained RPS: 598.17 req/sec
Failure Rate: 0.00% (0 errors across 74,959 requests)
Latency Average: 6.90 ms
Latency p(95): 24.00 ms
Latency p(99): 48.00 ms
Max Latency: 108.00 ms
Max Concurrent VUs: 450
Checks Passed: 74,909 / 74,909 (100%)
========================================================
Thresholds: stress_failure_rate<0.05 [OK], stress_latency_ms p(95)<800ms [OK]
```

---

## 📄 License
ISC
