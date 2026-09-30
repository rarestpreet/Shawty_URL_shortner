import Redis from 'ioredis';
import { config } from './env.js';

class MemoryStorage {
  constructor() {
    this.store = new Map();
    this.ttls = new Map();
  }

  async get(key) {
    if (this.ttls.has(key)) {
      if (Date.now() > this.ttls.get(key)) {
        this.store.delete(key);
        this.ttls.delete(key);
        return null;
      }
    }
    return this.store.has(key) ? this.store.get(key) : null;
  }

  async set(key, val, exFlag, seconds) {
    this.store.set(key, val);
    if (exFlag === 'EX' && seconds) {
      this.ttls.set(key, Date.now() + seconds * 1000);
    } else {
      this.ttls.delete(key);
    }
    return 'OK';
  }

  async del(key) {
    this.ttls.delete(key);
    return this.store.delete(key) ? 1 : 0;
  }

  async exists(key) {
    const val = await this.get(key);
    return val !== null ? 1 : 0;
  }

  async lpush(key, value) {
    const list = this.store.get(key) || [];
    list.unshift(value);
    // keep max 100 items
    if (list.length > 100) list.pop();
    this.store.set(key, list);
    return list.length;
  }

  async lrange(key, start, stop) {
    const list = this.store.get(key) || [];
    const end = stop === -1 ? list.length : stop + 1;
    return list.slice(start, end);
  }

  async ping() {
    return 'PONG';
  }

  disconnect() {}
}

let redisClient = null;
let isConnected = false;
let fallbackStorage = null;

export function initRedis() {
  if (redisClient) return redisClient;

  try {
    redisClient = new Redis({
      host: config.redis.host,
      port: config.redis.port,
      password: config.redis.password,
      connectTimeout: config.redis.timeout,
      lazyConnect: false,
      maxRetriesPerRequest: 1,
      retryStrategy(times) {
        if (times > 3) {
          // Stop retrying aggressively so fallback can be used smoothly
          return null;
        }
        return Math.min(times * 500, 2000);
      },
    });

    redisClient.on('connect', () => {
      isConnected = true;
      console.log(`[Redis] Connected to ${config.redis.host}:${config.redis.port}`);
    });

    redisClient.on('ready', () => {
      isConnected = true;
    });

    redisClient.on('error', (err) => {
      isConnected = false;
      if (!fallbackStorage) {
        console.warn(`[Redis] Connection error: ${err.message}. Using in-memory fallback store.`);
        fallbackStorage = new MemoryStorage();
      }
    });

    redisClient.on('close', () => {
      isConnected = false;
    });
  } catch (err) {
    console.warn(`[Redis] Initialization error: ${err.message}. Using in-memory fallback store.`);
    fallbackStorage = new MemoryStorage();
  }

  return redisClient;
}

export function getClient() {
  if (!redisClient && !fallbackStorage) {
    initRedis();
  }
  if (isConnected && redisClient) {
    return redisClient;
  }
  if (!fallbackStorage) {
    fallbackStorage = new MemoryStorage();
  }
  return fallbackStorage;
}

export function isRedisReady() {
  return isConnected;
}

export async function closeRedis() {
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    isConnected = false;
  }
}
