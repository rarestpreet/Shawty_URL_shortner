import app from './app.js';
import { config } from './config/env.js';
import { initRedis, closeRedis } from './config/redis.js';
import { connectDB, disconnectDB } from './config/db.js';

// Connect to MongoDB
await connectDB();

// Initialize Redis connection
initRedis();

const server = app.listen(config.port, () => {
  console.log(`===============================================`);
  console.log(`🚀 URL Shortener Service running on Express.js`);
  console.log(`📡 URL: ${config.baseUrl}`);
  console.log(`🩺 Health: ${config.baseUrl}/api/health`);
  console.log(`⚙️  Environment: ${config.nodeEnv}`);
  console.log(`🍃 MongoDB: ${config.mongodbUri}`);
  console.log(`💾 Redis Host: ${config.redis.host}:${config.redis.port}`);
  console.log(`===============================================`);
});

// Graceful shutdown
async function gracefulShutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    console.log('HTTP server closed.');
    await disconnectDB();
    console.log('MongoDB connection closed.');
    await closeRedis();
    console.log('Redis connection closed.');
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
