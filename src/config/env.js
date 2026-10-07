import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// In production, prioritize .env.prod if present, otherwise fall back to .env
const nodeEnv = process.env.NODE_ENV || 'development';
const prodEnvPath = path.resolve(__dirname, '../../.env.prod');
const defaultEnvPath = path.resolve(__dirname, '../../.env');

if (nodeEnv === 'production' && fs.existsSync(prodEnvPath)) {
  dotenv.config({ path: prodEnvPath });
} else if (fs.existsSync(defaultEnvPath)) {
  dotenv.config({ path: defaultEnvPath });
} else {
  // Rely on host environment variables (e.g. Docker, Kubernetes, Cloud container)
  dotenv.config();
}

export const config = {
  port: parseInt(process.env.SERVER_PORT || '8080', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  baseUrl: process.env.BASE_URL || `http://localhost:${process.env.SERVER_PORT || '8080'}`,
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/urlshortner',
  minUrlLength: parseInt(process.env.MIN_URL_LENGTH || '35', 10),
  cacheTtlMs: parseInt(process.env.CACHE_TTL_MS || '600000', 10),
  clickFlushIntervalMs: parseInt(process.env.CLICK_FLUSH_INTERVAL_MS || '5000', 10),
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
};
