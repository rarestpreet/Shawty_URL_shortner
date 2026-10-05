import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.SERVER_PORT || '8080', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  baseUrl: process.env.BASE_URL || 'http://localhost:8080',
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/urlshortner',
  minUrlLength: parseInt(process.env.MIN_URL_LENGTH || '35', 10),
};
