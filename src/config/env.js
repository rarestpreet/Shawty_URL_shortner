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

function normalizeBaseUrl(raw) {
  if (!raw) return `http://localhost:${process.env.SERVER_PORT || '8080'}`;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (/(localhost|127\.0\.0\.1)/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

function resolveRlaasUrl(raw) {
  let url = (raw || 'http://localhost:8081').replace(/\/+$/, '');
  // If running inside Docker, rewrite localhost/127.0.0.1 to host.docker.internal
  if (fs.existsSync('/.dockerenv')) {
    url = url.replace('//localhost', '//host.docker.internal').replace('//127.0.0.1', '//host.docker.internal');
  }
  return url;
}

export const config = {
  port: parseInt(process.env.SERVER_PORT || '8080', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  baseUrl: normalizeBaseUrl(process.env.BASE_URL),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/urlshortner',
  minUrlLength: parseInt(process.env.MIN_URL_LENGTH || '35', 10),
  cacheTtlMs: parseInt(process.env.CACHE_TTL_MS || '600000', 10),
  clickFlushIntervalMs: parseInt(process.env.CLICK_FLUSH_INTERVAL_MS || '5000', 10),
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  githubOwner: process.env.GITHUB_OWNER || 'rarestpreet',
  githubRepo: process.env.GITHUB_REPO || 'shawty-url-shortner-extension',
  githubToken: process.env.GITHUB_TOKEN || '',
  rlaasUrl: resolveRlaasUrl(process.env.RLAAS_URL),
  rlaasApiKey: process.env.RLAAS_API_KEY || 'rlaas_bd7a5b1d6acf6429_da3ccbffd4a2443e126159f65c71821954f2c20c',
  rlaasProjectId: process.env.RLAAS_PROJECT_ID || 'b5ae36d8-6e98-418b-8698-1fa41efbba1f',
  rlaasEnabled: process.env.RLAAS_ENABLED !== 'false',
};
