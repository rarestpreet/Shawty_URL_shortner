import QRCode from 'qrcode';
import { Url } from '../models/url.model.js';
import { config } from '../config/env.js';
import { generateShortCode, isValidAlias } from '../utils/base62.js';
import { validateUrlToShorten } from '../utils/urlValidator.js';
import { urlCache } from '../cache/urlCache.js';

export class UrlService {
  /**
   * Shorten a URL with optional custom alias and expiration.
   */
  static async shortenUrl({ url, customAlias, expiresInHours, includeQr = true }) {
    const validation = validateUrlToShorten(url);
    if (!validation.isValid) {
      const error = new Error(validation.error);
      error.status = 400;
      throw error;
    }

    const sanitizedUrl = validation.sanitizedUrl;

    let trimmedAlias = null;
    if (customAlias) {
      trimmedAlias = customAlias.trim();
      if (!isValidAlias(trimmedAlias)) {
        const error = new Error('Custom alias must be 3-30 alphanumeric characters, hyphens, or underscores.');
        error.status = 400;
        throw error;
      }
    }

    const now = new Date();
    // Default expiration: 3 days (72 hours) from creation if not explicitly specified
    const hours = (expiresInHours && Number(expiresInHours) > 0) ? Number(expiresInHours) : 72;
    const ttlSeconds = Math.round(hours * 3600);
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    // Deduplication check: if no custom alias was requested, reuse an existing active short link
    if (!trimmedAlias && !expiresInHours) {
      const existing = await Url.findOne({
        originalUrl: sanitizedUrl,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      }).lean();

      if (existing) {
        urlCache.set(existing.code, {
          originalUrl: existing.originalUrl,
          expiresAt: existing.expiresAt,
        });

        const qrCode = includeQr !== false
          ? await QRCode.toDataURL(existing.shortUrl, { width: 140, margin: 1, errorCorrectionLevel: 'L' }).catch(() => null)
          : null;

        return {
          code: existing.code,
          originalUrl: existing.originalUrl,
          shortUrl: existing.shortUrl,
          clicks: existing.clicks,
          createdAt: existing.createdAt,
          lastAccessedAt: existing.lastAccessedAt,
          expiresAt: existing.expiresAt,
          qrCode,
        };
      }
    }

    // Optimistic insert loop (retries only on rare code collision)
    let urlRecord = null;
    let attempts = 0;
    const maxAttempts = trimmedAlias ? 1 : 5;

    while (attempts < maxAttempts) {
      const code = trimmedAlias || (attempts < 4 ? generateShortCode(6) : generateShortCode(7));
      const shortUrl = `${config.baseUrl}/${code}`;

      try {
        urlRecord = await Url.create({
          code,
          originalUrl: sanitizedUrl,
          shortUrl,
          clicks: 0,
          expiresAt,
        });
        break;
      } catch (err) {
        if (err.code === 11000) {
          if (trimmedAlias) {
            const error = new Error('Custom alias is already in use. Please pick another one.');
            error.status = 409;
            throw error;
          }
          attempts++;
          continue;
        }
        throw err;
      }
    }

    if (!urlRecord) {
      const error = new Error('Unable to generate unique short code. Please try again.');
      error.status = 500;
      throw error;
    }

    // Populate in-memory cache immediately
    urlCache.set(urlRecord.code, {
      originalUrl: urlRecord.originalUrl,
      expiresAt: urlRecord.expiresAt,
    });

    let qrCode = null;
    if (includeQr !== false) {
      try {
        qrCode = await QRCode.toDataURL(urlRecord.shortUrl, {
          width: 140,
          margin: 1,
          errorCorrectionLevel: 'L',
        });
      } catch {
        qrCode = null;
      }
    }

    return {
      code: urlRecord.code,
      originalUrl: urlRecord.originalUrl,
      shortUrl: urlRecord.shortUrl,
      clicks: urlRecord.clicks,
      createdAt: urlRecord.createdAt,
      lastAccessedAt: urlRecord.lastAccessedAt,
      expiresAt: urlRecord.expiresAt,
      qrCode,
    };
  }

  /**
   * Resolve short code to original URL and increment click count.
   * Utilizes in-memory UrlCache for sub-millisecond lookups and queued click buffering.
   */
  static async resolveUrl(code) {
    if (!code) return null;

    // 1. Check in-memory cache first (sub-millisecond read, 0 DB roundtrips)
    const cached = urlCache.get(code);
    if (cached) {
      urlCache.incrementClick(code);
      return cached.originalUrl;
    }

    // 2. Cache Miss: Fetch from MongoDB
    const record = await Url.findOne({ code }).lean();
    if (!record) return null;

    // Verify expiration in case MongoDB TTL background sweep hasn't run yet
    if (record.expiresAt && new Date() > new Date(record.expiresAt)) {
      return null;
    }

    // 3. Populate in-memory cache and record buffered click
    urlCache.set(code, {
      originalUrl: record.originalUrl,
      expiresAt: record.expiresAt,
    });
    urlCache.incrementClick(code);

    return record.originalUrl;
  }

  /**
   * Get metadata and analytics for a short code.
   * Merges persisted MongoDB clicks with real-time in-memory buffered clicks.
   */
  static async getUrlStats(code) {
    if (!code) return null;

    const record = await Url.findOne({ code }).lean();
    if (!record) return null;

    // Check expiration
    if (record.expiresAt && new Date() > new Date(record.expiresAt)) {
      return null;
    }

    // Add un-flushed in-memory clicks for real-time accuracy
    const cached = urlCache.get(code);
    const livePendingClicks = cached ? cached.clickCnt : 0;

    const shortUrl = record.shortUrl || `${config.baseUrl}/${record.code}`;
    const qrCode = await QRCode.toDataURL(shortUrl, {
      width: 140,
      margin: 1,
      errorCorrectionLevel: 'L',
    });

    return {
      code: record.code,
      originalUrl: record.originalUrl,
      shortUrl,
      clicks: record.clicks + livePendingClicks,
      createdAt: record.createdAt,
      lastAccessedAt: record.lastAccessedAt,
      expiresAt: record.expiresAt,
      qrCode,
    };
  }

  /**
   * Get recent shortened URLs list.
   */
  static async getRecentUrls(limit = 10) {
    try {
      // Query MongoDB for recently created links, projecting only safe public fields
      const records = await Url.find(
        {},
        {
          _id: 0,
          code: 1,
          originalUrl: 1,
          shortUrl: 1,
          clicks: 1,
          createdAt: 1,
          lastAccessedAt: 1,
          expiresAt: 1,
        }
      )
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

      return records;
    } catch {
      return [];
    }
  }
}
