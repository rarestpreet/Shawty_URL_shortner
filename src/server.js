import app from './app.js';
import { config } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { urlCache } from './cache/urlCache.js';

// Connect to MongoDB
await connectDB();

// Start in-memory cache background worker for atomic click flush & TTL eviction
urlCache.startBackgroundWorker();

const server = app.listen(config.port, () => {
  console.log(`===============================================`);
  console.log(`🚀 Shawty URL Shortener running on Express.js`);
  console.log(`📡 URL: ${config.baseUrl}`);
  console.log(`🩺 Health: ${config.baseUrl}/api/health`);
  console.log(`⚙️  Environment: ${config.nodeEnv}`);
  console.log(`🍃 MongoDB: ${config.mongodbUri}`);
  console.log(`⚡ Cache: In-Memory Engine with Background Sync`);
  console.log(`===============================================`);
});

// Graceful shutdown
async function gracefulShutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    console.log('HTTP server closed.');
    await urlCache.stopBackgroundWorker();
    console.log('Cache worker stopped and clicks flushed.');
    await disconnectDB();
    console.log('MongoDB connection closed.');
    process.exit(0);
  });

  // Force shutdown if taking longer than 5 seconds
  setTimeout(() => {
    console.error('Forcefully terminating process after timeout.');
    process.exit(1);
  }, 5000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
