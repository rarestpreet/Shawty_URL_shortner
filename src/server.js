import app from './app.js';
import { config } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { urlCache } from './cache/urlCache.js';
import { logger } from './utils/logger.js';

// Connect to MongoDB
await connectDB();

// Start in-memory cache background worker for atomic click flush & TTL eviction
urlCache.startBackgroundWorker();

const server = app.listen(config.port, () => {
  logger.info('===============================================');
  logger.info('🚀 Shawty URL Shortener running on Express.js');
  logger.info(`📡 URL: ${config.baseUrl}`);
  logger.info(`🩺 Health: ${config.baseUrl}/api/health`);
  logger.info(`⚙️  Environment: ${config.nodeEnv}`);
  logger.info(`🍃 MongoDB: ${logger.sanitizeUri(config.mongodbUri)}`);
  logger.info('⚡ Cache: In-Memory Engine with Background Sync');
  logger.info(`🛡️  RLaaS: ${config.rlaasEnabled ? config.rlaasUrl : 'DISABLED'} (Project: ${config.rlaasProjectId || 'none'})`);
  logger.info('===============================================');
});

// Graceful shutdown
async function gracefulShutdown(signal) {
  logger.info(`\nReceived ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    logger.info('HTTP server closed.');
    await urlCache.stopBackgroundWorker();
    logger.info('Cache worker stopped and clicks flushed.');
    await disconnectDB();
    logger.info('MongoDB connection closed.');
    process.exit(0);
  });

  // Force shutdown if taking longer than 5 seconds
  setTimeout(() => {
    logger.error('Forcefully terminating process after timeout.');
    process.exit(1);
  }, 5000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
