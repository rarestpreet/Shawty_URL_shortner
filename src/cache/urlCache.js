import { Url } from '../models/url.model.js';
import { logger } from '../utils/logger.js';

/**
 * In-Memory Cache Entry Structure:
 * - originalUrl: string (destination URL)
 * - clickCnt: number (buffered clicks waiting to be flushed to MongoDB)
 * - isOutdated: boolean (flag for background async refresh)
 * - cachedOn: number (Date.now() timestamp when entry was stored/refreshed)
 * - expiresAt: Date | null (optional link expiration timestamp)
 */

class UrlCacheManager {
  constructor() {
    this.cache = new Map();
    this.workerInterval = null;
    this.totalFlushedClicks = 0;
    this.isFlushing = false;

    // Configurable TTL and flush intervals
    this.CACHE_TTL_MS = parseInt(process.env.CACHE_TTL_MS || '600000', 10); // 10 minutes fixed TTL
    this.WORKER_INTERVAL_MS = parseInt(process.env.CLICK_FLUSH_INTERVAL_MS || '5000', 10); // 5 seconds
  }

  /**
   * Retrieve cached URL record by short code.
   * Evicts immediately if expired.
   */
  get(code) {
    if (!code) return null;
    const entry = this.cache.get(code);
    if (!entry) return null;

    const now = Date.now();

    // Check link-specific expiration
    if (entry.expiresAt && now > new Date(entry.expiresAt).getTime()) {
      this.evict(code);
      return null;
    }

    // Check fixed in-memory cache TTL
    if (now - entry.cachedOn > this.CACHE_TTL_MS) {
      this.evict(code);
      return null;
    }

    return entry;
  }

  /**
   * Store or refresh a URL mapping in memory.
   * Preserves existing pending clicks if overwriting an existing entry.
   */
  set(code, { originalUrl, expiresAt }) {
    if (!code || !originalUrl) return;

    const existing = this.cache.get(code);
    const preservedClicks = existing ? existing.clickCnt : 0;

    this.cache.set(code, {
      originalUrl,
      clickCnt: preservedClicks,
      isOutdated: false,
      cachedOn: Date.now(),
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    });
  }

  /**
   * Increment buffered click count in memory (sub-millisecond operation).
   */
  incrementClick(code) {
    const entry = this.cache.get(code);
    if (entry) {
      entry.clickCnt += 1;
    }
  }

  /**
   * Mark an entry as outdated so background worker refreshes it asynchronously.
   */
  markOutdated(code) {
    const entry = this.cache.get(code);
    if (entry) {
      entry.isOutdated = true;
    }
  }

  /**
   * Evict an entry from cache after flushing any pending clicks.
   */
  async evict(code) {
    const entry = this.cache.get(code);
    if (!entry) return;

    if (entry.clickCnt > 0) {
      try {
        await Url.updateOne(
          { code },
          {
            $inc: { clicks: entry.clickCnt },
            $set: { lastAccessedAt: new Date() },
          }
        );
        this.totalFlushedClicks += entry.clickCnt;
      } catch (err) {
        logger.error(`[UrlCache] Failed to flush clicks on evict for code ${code}:`, err.message);
      }
    }

    this.cache.delete(code);
  }

  /**
   * Concurrency-safe click flush using Delta Subtraction:
   * 1. Captures snapshot of pending clicks.
   * 2. Issues MongoDB bulk update ($inc: clicks).
   * 3. Subtracts snapshot from entry.clickCnt.
   * New clicks arriving during DB write are safely retained.
   */
  async flushPendingClicks() {
    if (this.isFlushing || this.cache.size === 0) return;
    this.isFlushing = true;

    try {
      const updates = [];

      for (const [code, entry] of this.cache.entries()) {
        if (entry.clickCnt > 0) {
          updates.push({
            code,
            pending: entry.clickCnt,
          });
        }
      }

      if (updates.length === 0) return;

      const now = Date.now();
      const rollingExpiry = new Date(now + 3 * 24 * 60 * 60 * 1000); // 3 days rolling extension upon successful use

      const bulkOps = updates.map(({ code, pending }) => ({
        updateOne: {
          filter: { code },
          update: {
            $inc: { clicks: pending },
            $set: {
              lastAccessedAt: new Date(now),
              expiresAt: rollingExpiry,
            },
          },
        },
      }));

      await Url.bulkWrite(bulkOps, { ordered: false });

      // Atomic Delta Subtraction & in-memory expiry extension
      for (const { code, pending } of updates) {
        const entry = this.cache.get(code);
        if (entry) {
          entry.clickCnt -= pending;
          entry.expiresAt = rollingExpiry;
          this.totalFlushedClicks += pending;
        }
      }
    } catch (err) {
      logger.error('[UrlCache] Error during click count flush:', err.message);
    } finally {
      this.isFlushing = false;
    }
  }

  /**
   * Process outdated entries and evict expired TTL records.
   */
  async processOutdatedAndExpired() {
    const now = Date.now();

    for (const [code, entry] of this.cache.entries()) {
      // 1. Check TTL or Link Expiry
      const isExpired =
        now - entry.cachedOn > this.CACHE_TTL_MS ||
        (entry.expiresAt && now > new Date(entry.expiresAt).getTime());

      if (isExpired) {
        await this.evict(code);
        continue;
      }

      // 2. Check if marked outdated (async refresh from MongoDB)
      if (entry.isOutdated) {
        try {
          const fresh = await Url.findOne({ code }).lean();
          if (fresh) {
            entry.originalUrl = fresh.originalUrl;
            entry.expiresAt = fresh.expiresAt ? new Date(fresh.expiresAt) : null;
            entry.cachedOn = Date.now();
            entry.isOutdated = false;
          } else {
            // Document was deleted from database
            await this.evict(code);
          }
        } catch (err) {
          logger.error(`[UrlCache] Failed to refresh outdated code ${code}:`, err.message);
        }
      }
    }
  }

  /**
   * Start periodic background worker loop.
   */
  startBackgroundWorker() {
    if (this.workerInterval) return;

    this.workerInterval = setInterval(async () => {
      await this.flushPendingClicks();
      await this.processOutdatedAndExpired();
    }, this.WORKER_INTERVAL_MS);

    // Allow Node.js event loop to exit naturally if unref'd
    if (this.workerInterval.unref) {
      this.workerInterval.unref();
    }

    logger.info(`[UrlCache] In-memory cache background worker started (Interval: ${this.WORKER_INTERVAL_MS}ms, TTL: ${this.CACHE_TTL_MS}ms)`);
  }

  /**
   * Graceful shutdown: stop worker and perform final flush of all pending clicks.
   */
  async stopBackgroundWorker() {
    if (this.workerInterval) {
      clearInterval(this.workerInterval);
      this.workerInterval = null;
    }

    logger.info('[UrlCache] Stopping worker and performing final click flush...');
    await this.flushPendingClicks();
    logger.info('[UrlCache] Final click flush complete.');
  }

  /**
   * Get operational diagnostics for health reporting.
   */
  getStats() {
    let pendingClicks = 0;
    for (const entry of this.cache.values()) {
      pendingClicks += entry.clickCnt;
    }

    return {
      activeCacheEntries: this.cache.size,
      pendingClicksToFlush: pendingClicks,
      totalFlushedClicks: this.totalFlushedClicks,
      workerRunning: !!this.workerInterval,
      ttlMs: this.CACHE_TTL_MS,
      flushIntervalMs: this.WORKER_INTERVAL_MS,
    };
  }
}

export const urlCache = new UrlCacheManager();
