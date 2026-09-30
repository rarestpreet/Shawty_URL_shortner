# URL Shortener (Express.js + MongoDB + Redis)

A high-performance, containerized URL Shortener service built with **Node.js**, **Express.js**, **MongoDB**, and **Redis**, featuring custom aliases, click analytics, QR code generation, link expiration, and a modern glassmorphic web dashboard.

---

## 🚀 Tech Stack

- **Runtime**: Node.js (v20+ / v22+ recommended)
- **Framework**: Express.js (v4 / ES Modules)
- **Database**: MongoDB (via `mongoose` for persistent URL records and analytics)
- **Cache**: Redis (via `ioredis` for caching layer)
- **Security & Utilities**: `helmet`, `cors`, `morgan`, `qrcode`
- **Frontend**: Responsive Vanilla HTML5, CSS3 (Glassmorphism & dark theme), JavaScript
- **Containerization**: Docker & Docker Compose
- **Testing**: Native Node.js test runner (`node:test`) & `supertest`

---

## 📁 Project Structure

```text
UrlShortner/
├── .dockerignore            # Exclusions for Docker image builds
├── Dockerfile               # Multi-stage Docker build with Alpine Node 22
├── docker-compose.yml       # Docker orchestration for Express app and Redis
├── .env                     # Local environment variables
├── .env.example             # Template for environment variables
├── .gitignore               # Standard git ignore definitions
├── package.json             # NPM package scripts & dependencies
├── README.md                # Project documentation
├── public/                  # Frontend Web UI
│   ├── index.html           # Main dashboard interface
│   ├── css/
│   │   └── style.css        # Modern glassmorphism CSS design system
│   └── js/
│       └── app.js           # Client-side API interactions & analytics
├── src/
│   ├── app.js               # Express application configuration & middlewares
│   ├── server.js            # Server entry point & graceful shutdown handler
│   ├── config/
│   │   ├── env.js           # Environment variable loader
│   │   └── redis.js         # Redis client connection manager & memory fallback
│   ├── controllers/
│   │   ├── health.controller.js  # Service and Redis health check
│   │   └── url.controller.js     # URL shortening, redirect & stats controllers
│   ├── middlewares/
│   │   ├── errorHandler.js       # Centralized error handler
│   │   └── rateLimiter.js        # Placeholder: implement rate limiter via RlaaS
│   ├── routes/
│   │   ├── health.routes.js      # /api/health route
│   │   ├── url.routes.js         # /api/shorten, /api/urls routes
│   │   └── redirect.routes.js    # /:code redirection route
│   ├── services/
│   │   └── url.service.js        # Core URL shortening & analytics service
│   └── utils/
│       └── base62.js             # Base62 code generator and URL validator
└── test/
    ├── health.test.js       # Health endpoint tests
    └── url.test.js          # Shortening, redirect, and stats tests
```

---

## ⚙️ Configuration & Environment Variables

Variables are configured in `.env` (copy from `.env.example`):

| Variable | Description | Default |
|----------|-------------|---------|
| `SERVER_PORT` | HTTP port for the Express application | `8080` |
| `BASE_URL` | Base public URL used for generated short links | `http://localhost:8080` |
| `NODE_ENV` | Environment mode (`development`, `production`, `test`) | `development` |
| `REDIS_HOST` | Redis server hostname (`localhost` for host, `redis` in docker) | `localhost` |
| `REDIS_PORT` | Redis server port | `6379` |
| `REDIS_PASSWORD` | Optional Redis password | _(empty)_ |
| `REDIS_TIMEOUT` | Connection timeout in milliseconds | `5000` |

---

## 🐳 Running with Docker Compose (Recommended)

Start both Express.js and Redis with a single command:

```bash
# Build and start services in background
docker compose up -d --build

# View running containers and health status
docker compose ps

# View real-time logs
docker compose logs -f

# Stop services
docker compose down

# Stop services and remove persistent Redis data volume
docker compose down -v
```

Once running:
- **Web Dashboard**: [http://localhost:8080](http://localhost:8080)
- **Health Check**: [http://localhost:8080/api/health](http://localhost:8080/api/health)

---

## 🏃 Running Locally (Without Docker)

### Prerequisites

- **Node.js**: v18+ (Node 20+ recommended)
- **Redis Server**: Running on `localhost:6379` (optional; an in-memory fallback will automatically be used if Redis is not running)

### Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env

# 3. Start development server (with auto-reload)
npm run dev

# Or start standard production server
npm start
```

---

## 🧪 Testing

Run automated tests using Node's test runner:

```bash
npm test
```

---

## 🔌 API Endpoints

### 1. Health Check
`GET /api/health`

**Response:**
```json
{
  "status": "UP",
  "service": "urlshortner",
  "redis": "UP",
  "timestamp": "2026-09-30T13:58:00.000Z",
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
    "createdAt": "2026-09-30T13:58:00.000Z",
    "lastAccessedAt": null,
    "expiresAt": "2026-10-01T13:58:00.000Z",
    "qrCode": "data:image/png;base64,..."
  }
}
```

### 3. Redirect Link
`GET /:code`

- Responds with `302 Found` redirecting to the target URL.
- Automatically increments total click count and updates `lastAccessedAt`.
- Returns a custom 404 page if not found or expired.

### 4. Link Analytics & Inspection
`GET /api/urls/:code`

**Response:**
```json
{
  "success": true,
  "data": {
    "code": "my-docs",
    "originalUrl": "https://example.com/very/long/destination/url",
    "shortUrl": "http://localhost:8080/my-docs",
    "clicks": 42,
    "createdAt": "2026-09-30T13:58:00.000Z",
    "lastAccessedAt": "2026-09-30T14:15:30.000Z",
    "expiresAt": null,
    "qrCode": "data:image/png;base64,..."
  }
}
```

### 5. Recent Shortened URLs
`GET /api/urls?limit=10`
