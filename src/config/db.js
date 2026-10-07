import mongoose from 'mongoose';
import { config } from './env.js';
import { logger } from '../utils/logger.js';

let isConnected = false;

export async function connectDB() {
  if (isConnected) return;

  try {
    const conn = await mongoose.connect(config.mongodbUri);
    isConnected = true;
    logger.info(`[MongoDB] Connected to database: ${conn.connection.host}`);
  } catch (err) {
    logger.error(`[MongoDB] Connection error: ${logger.sanitizeText(err.message)}`);
  }
}

mongoose.connection.on('connected', () => {
  isConnected = true;
});

mongoose.connection.on('error', (err) => {
  isConnected = false;
  logger.error(`[MongoDB] Runtime error: ${logger.sanitizeText(err.message)}`);
});

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  logger.warn('[MongoDB] Disconnected');
});

export function isMongoReady() {
  return mongoose.connection.readyState === 1;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}
