# 🔗 Shawty (Express.js + MongoDB + Redis)

**Shawty** is a high-performance, containerized URL Shortener and link analytics platform built with **Node.js**, **Express.js**, **MongoDB**, and **Redis**. It features cryptographically collision-resistant Base62 short IDs, custom aliases, link expiration, instant QR code generation, real-time click tracking, and a modern glassmorphic web dashboard.

---

## 🚀 Tech Stack

- **Runtime**: Node.js (v20+ / v22+ recommended)
- **Framework**: Express.js (v4 / ES Modules)
- **Database**: MongoDB (via `mongoose` for persistent URL records, indexing, and TTL auto-cleanup)
- **Cache**: Redis (via `ioredis` with graceful in-memory fallback)
- **Security & Utilities**: `helmet`, `cors`, `morgan`, `qrcode`
- **Frontend**: Responsive Vanilla HTML5, CSS3 (Glassmorphism & dark theme), JavaScript
- **Containerization**: Docker & Docker Compose (with health checks on all services)
- **Performance & Load Testing**: Grafana k6

---

## 📁 Project Structure

```text
UrlShortner/
├── .dockerignore                 # Exclusions for Docker image builds
├── Dockerfile                    # Production Docker build with healthcheck
├── docker-compose.yml            # Orchestration for Shawty, MongoDB, and Redis
├── .env                          # Local environment variables
├── .env.example                  # Template for environment variables
├── .gitignore                    # Standard git ignore definitions
├── package.json                  # NPM dependencies & test scripts
├── README.md                     # Documentation & benchmarks guide
├── public/                       # Frontend Web UI
│   ├── index.html                # Shawty web dashboard
│   ├── 404.html                  # Standalone 404 error page
│   ├── 500.html                  # Standalone 500 server error page
│   ├── css/
│   │   └── style.css             # Glassmorphic CSS design system
│   └── js/
│       └── app.js                # Frontend client logic & stats inspector
├── src/
│   ├── app.js                    # Express app configuration & middlewares
│   ├── server.js                 # Server entry point & graceful shutdown
│   ├── config/
│   │   ├── db.js                 # MongoDB connection manager
│   │   ├── env.js                # Environment configuration loader
│   │   └── redis.js              # Redis connection manager & memory fallback
│   ├── controllers/
│   │   ├── health.controller.js  # Service, DB, and Redis health status
│   │   └── url.controller.js     # URL shortening, redirect & stats controllers
│   ├── middlewares/
│   │   ├── errorHandler.js       # Centralized error handler & HTML error renderer
│   │   └── rateLimiter.js        # Placeholder for RlaaS rate limiter
│   ├── models/
│   │   └── url.model.js          # Mongoose schema with TTL index
│   ├── routes/
│   │   ├── health.routes.js      # /api/health route
│   │   ├── url.routes.js         # /api/shorten, /api/urls routes
│   │   └── redirect.routes.js    # /:code redirection route
│   ├── services/
│   │   └── url.service.js        # Core URL shortening & analytics service
│   └── utils/
│       └── base62.js             # Base62 code generator and URL validator
└── k6/                           # Performance & Load Testing Suite
    ├── utils/
    │   └── url-generator.js      # Generator for diverse URLs (IPs, paths, query params)
    ├── 01-collision-test.js       # ID collision detection benchmark
    ├── 02-write-load-test.js      # Write capacity benchmark (writes/sec)
    ├── 03-read-load-test.js       # Read capacity benchmark (reads/sec)
    ├── 04-mixed-load-test.js      # Real-life mixed scenario (reads + writes + expires + sleep)
    └── 05-real-life-stress-test.js # Multi-stage stress test (pushing system breaking limits)
```

---

## ⚙️ Configuration & Environment Variables

Copy `.env.example` to `.env`:

| Variable | Description | Default |
|----------|-------------|---------|
| `SERVER_PORT` | HTTP port for the Express application | `8080` |
| `BASE_URL` | Base public URL used for generated short links | `http://localhost:8080` |
| `NODE_ENV` | Environment mode (`development`, `production`, `test`) | `development` |
| `MONGODB_URI` | MongoDB connection URI | `mongodb://localhost:27017/urlshortner` |
| `REDIS_HOST` | Redis server hostname (`localhost` or `redis` in docker) | `localhost` |
| `REDIS_PORT` | Redis server port | `6379` |
| `REDIS_TIMEOUT` | Connection timeout in milliseconds | `5000` |

---

## 🐳 Running with Docker Compose (Recommended)

Start the entire stack (Shawty + MongoDB + Redis) with healthy startup dependencies:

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
- **Node.js**: v18+ (Node 22+ recommended)
- **MongoDB**: Running on `localhost:27017`
- **Redis**: Running on `localhost:6379` (optional; falls back to in-memory store if unavailable)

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
  "service": "urlshortner",
  "database": "CONNECTED",
  "redis": "UP",
  "timestamp": "2026-10-02T16:00:00.000Z",
  "uptime": 120
}
```

### 2. Shorten URL
`POST /api/shorten`

**Payload:**
```json
{
  "url": "https://example.com/very/long/destination/url",
  "customAlias": "my-docs",       // Optional (3-30 chars, alphanumeric/hyphens)
  "expiresInHours": 24            // Optional (hours until link expires)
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
    "createdAt": "2026-10-02T16:00:00.000Z",
    "lastAccessedAt": null,
    "expiresAt": "2026-10-03T16:00:00.000Z",
    "qrCode": "data:image/png;base64,..."
  }
}
```

### 3. Redirect Link
`GET /:code`

- Responds with `302 Found` redirecting to the target URL.
- Automatically increments total click count and updates `lastAccessedAt` in MongoDB.
- Renders [`public/404.html`](public/404.html) if not found or expired.

### 4. Link Analytics & Inspection
`GET /api/urls/:code`

Returns JSON metadata, click counters, timestamps, and QR code.

### 5. Recent Shortened URLs
`GET /api/urls?limit=10`

---

## ⚡ Performance Benchmarks & k6 Testing

Shawty includes an automated load testing suite powered by [Grafana k6](https://k6.io/).

Make sure the server is running on `http://localhost:8080` (or pass `TARGET_URL=http://your-host:8080`).

### 📊 Benchmark Summary Table

| Benchmark | Target Area | Scale / Concurrency | Throughput | Latency (Avg) | Latency (p95) | Error Rate | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **01. Collision Test** | Base62 ID uniqueness | 5,000–20,000 diverse URLs | **415.3 req/s** | 11.8 ms | 16.0 ms | **0.00%** | **0 Collisions** |
| **02. Write Throughput** | Link shortening (`/api/shorten`) | Up to 80 ramping VUs | **552.3 writes/s** | 75.5 ms | 125.0 ms | **0.00%** | **Passed** |
| **03. Read Throughput** | Redirects & interim pages | Up to 150 ramping VUs | **2,844.0 reads/s** | 27.2 ms | 47.0 ms | **0.00%** | **Passed** |
| **04. Mixed Workload** | Reads, writes, expirations, stats | Up to 60 VUs (human pacing) | **45.9 req/s** | 6.1 ms | 14.8 ms | **0.00%** | **Passed** |
| **05. Peak Stress Test** | Real-life peak traffic | Up to 450 concurrent VUs | **508.9 req/s** | 60.0 ms | 189.0 ms | **0.00%** | **Passed** |

---

### 1. ID Collision Benchmark (`01-collision-test.js`)
Tests how many diverse URLs (varying domains, IP hosts, ports, paths, changing query parameter keys/values, and fragments) can be generated before two URLs end up with the same short code.
```bash
npm run test:k6:collision
# Or directly with k6:
k6 run k6/01-collision-test.js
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
# Or directly with k6:
k6 run k6/02-write-load-test.js
```
**Results:**
```text
========================================================
         SHAWTY - WRITE THROUGHPUT BENCHMARK            
========================================================
Total Writes Completed: 33140
Average Writes Per Second: 552.30 writes/sec
Latency Average: 75.55 ms
Latency p(95): 125.00 ms
Latency p(99): 139.00 ms
Success Rate: 100.00% (33,140 / 33,140)
========================================================
Thresholds: p(95)<300ms [OK], p(99)<600ms [OK], rate>0.99 [OK]
```

---

### 3. Pure Read Throughput (`03-read-load-test.js`)
Pre-populates a pool of short links and runs high-concurrency read requests up to 150 VUs across both direct 302 redirects (`?direct=true`) and interim countdown landing pages (`200 OK`) to measure header speed and rendering throughput.
```bash
npm run test:k6:read
# Or directly with k6:
k6 run k6/03-read-load-test.js
```
**Results:**
```text
========================================================
         SHAWTY - READ THROUGHPUT BENCHMARK             
========================================================
Total Reads Completed: 185499
Average Reads Per Second: 2844.02 reads/sec
• Direct 302 Redirects: 92879
• Interim Redirect Landing Pages: 92620
Latency Average: 27.20 ms
Latency p(95): 47.00 ms
Success Rate: 100.00% (185,499 / 185,499)
========================================================
Thresholds: p(95)<150ms [OK], p(99)<300ms [OK], rate>0.99 [OK]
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
# Or directly with k6:
k6 run k6/04-mixed-load-test.js
```
**Results:**
```text
========================================================
   SHAWTY - REAL LIFE WORKLOAD BENCHMARK (MIXED)        
========================================================
Total Requests Completed: 3244
Average Requests Per Second (RPS): 45.88 req/sec
--------------------------------------------------------
• Reads (Redirects & Interim Pages): 2230
• Writes (Standard): 501
• Writes (With Expiry): 177
• Analytics / Stats Inspections: 336
--------------------------------------------------------
Latency p(95) - Reads: 8.00 ms (avg: 4.57 ms)
Latency p(95) - Writes: 13.00 ms (avg: 8.48 ms)
Latency p(95) - Analytics: 20.00 ms (avg: 13.88 ms)
Overall Success Rate: 100.00% (Checks: 3,421 / 3,421 passed)
========================================================
Thresholds: overall_success_rate>0.98 [OK], read_p95<200ms [OK], write_p95<400ms [OK]
```

---

### 5. Real-Life Peak Stress Test (`05-real-life-stress-test.js`)
Pushes the realistic mixed scenario past capacity up to **450 concurrent virtual users** across 6 stages (baseline, heavy load, peak stress, spike limit, recovery, cool down) to evaluate breaking points and system stability under pressure.
```bash
npm run test:k6:stress
# Or directly with k6:
k6 run k6/05-real-life-stress-test.js
```
**Results:**
```text
========================================================
   SHAWTY - REAL LIFE STRESS TEST REPORT (PEAK LOAD)    
========================================================
Total Requests Handled: 63787
Peak Sustained RPS: 508.92 req/sec
Failure Rate: 0.00% (0 errors across 63,837 requests)
Latency Average: 60.01 ms
Latency p(95): 189.00 ms
Latency p(99): 251.00 ms
Max Latency: 455.00 ms
Max Concurrent VUs: 450
Checks Passed: 63,787 / 63,787 (100%)
========================================================
Thresholds: stress_failure_rate<0.05 [OK], stress_latency_ms p(95)<800ms [OK]
```

---

## 📄 License
ISC
