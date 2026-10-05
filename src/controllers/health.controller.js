import { isMongoReady } from '../config/db.js';
import { urlCache } from '../cache/urlCache.js';

export function getHealth(req, res) {
  const mongoConnected = isMongoReady();
  const cacheStats = urlCache.getStats();

  res.status(200).json({
    status: 'UP',
    service: 'shawty',
    database: mongoConnected ? 'CONNECTED' : 'DISCONNECTED',
    cache: {
      status: 'ACTIVE',
      ...cacheStats,
    },
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
}
