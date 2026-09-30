import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.SERVER_PORT, 10),
  nodeEnv: process.env.NODE_ENV,
  baseUrl: process.env.BASE_URL,
  redis: {
    host: process.env.REDIS_HOST,
    port: parseInt(process.env.REDIS_PORT, 10),
    timeout: parseInt(process.env.REDIS_TIMEOUT, 10),
  },
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/urlshortner',
};
