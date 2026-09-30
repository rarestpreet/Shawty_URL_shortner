import { isRedisReady } from '../config/redis.js';
import { isMongoReady } from '../config/db.js';

export function getHealth(req, res) {
  const redisConnected = isRedisReady();
  const mongoConnected = isMongoReady();

  res.status(200).json({
    status: 'UP',
    service: 'urlshortner',
    database: mongoConnected ? 'CONNECTED' : 'DISCONNECTED',
    redis: redisConnected ? 'UP' : 'DOWN',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
}
