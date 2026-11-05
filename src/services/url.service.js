import QRCode from 'qrcode';
import { Url } from '../models/url.model.js';
import { config } from '../config/env.js';
import { generateShortCode, isValidAlias } from '../utils/base62.js';
import { validateUrlToShorten, normalizeShortUrl } from '../utils/urlValidator.js';
import { urlCache } from '../cache/urlCache.js';

export class UrlService {
  /**
   * Shorten a URL with optional custom alias and expiration.
   */
  static async shortenUrl({ url, customAlias, expiresInHours, includeQr = true, createdBy = null }) {
    const validation = validateUrlToShorten(url);
    if (!validation.isValid) {
      const error = new Error(validation.error);
      error.status = 400;
      throw error;
    }

    const sanitizedUrl = validation.sanitizedUrl;
    const author = createdBy ? String(createdBy).trim().toLowerCase() : null;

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
      const query = {
        originalUrl: sanitizedUrl,
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      };
      if (author) {
        query.createdBy = author;
      }

      const existing = await Url.findOne(query).lean();

      if (existing) {
        urlCache.set(existing.code, {
          originalUrl: existing.originalUrl,
          expiresAt: existing.expiresAt,
        });

        const shortUrl = normalizeShortUrl(existing.shortUrl || `${config.baseUrl}/${existing.code}`);
        const qrCode = includeQr !== false
          ? await QRCode.toDataURL(shortUrl, { width: 140, margin: 1, errorCorrectionLevel: 'L' }).catch(() => null)
          : null;

        return {
          code: existing.code,
          originalUrl: existing.originalUrl,
          shortUrl,
          clicks: existing.clicks,
          createdBy: existing.createdBy || null,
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
      const shortUrl = normalizeShortUrl(`${config.baseUrl}/${code}`);

      try {
        urlRecord = await Url.create({
          code,
          originalUrl: sanitizedUrl,
          shortUrl,
          clicks: 0,
          expiresAt,
          createdBy: author,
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
      shortUrl: normalizeShortUrl(urlRecord.shortUrl || `${config.baseUrl}/${urlRecord.code}`),
      clicks: urlRecord.clicks,
      createdBy: urlRecord.createdBy || null,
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

    const shortUrl = normalizeShortUrl(record.shortUrl || `${config.baseUrl}/${record.code}`);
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
      createdBy: record.createdBy || null,
      createdAt: record.createdAt,
      lastAccessedAt: record.lastAccessedAt,
      expiresAt: record.expiresAt,
      qrCode,
    };
  }

  /**
   * Get recent shortened URLs list with offset pagination and optional user filtering.
   */
  static async getRecentUrls({ page = 1, limit = 10, username = null } = {}) {
    try {
      const filter = {};
      if (username) {
        filter.createdBy = String(username).trim().toLowerCase();
      }

      const currentPage = Math.max(1, parseInt(page || '1', 10));
      const pageSize = Math.max(1, Math.min(100, parseInt(limit || '10', 10)));
      const skip = (currentPage - 1) * pageSize;

      const [records, total] = await Promise.all([
        Url.find(
          filter,
          {
            _id: 0,
            code: 1,
            originalUrl: 1,
            shortUrl: 1,
            clicks: 1,
            createdBy: 1,
            createdAt: 1,
            lastAccessedAt: 1,
            expiresAt: 1,
          }
        )
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(pageSize)
          .lean(),
        Url.countDocuments(filter),
      ]);

      const totalPages = Math.ceil(total / pageSize) || 1;

      return {
        urls: records.map((r) => ({
          ...r,
          shortUrl: normalizeShortUrl(r.shortUrl || `${config.baseUrl}/${r.code}`),
        })),
        pagination: {
          page: currentPage,
          limit: pageSize,
          total,
          totalPages,
          hasNext: currentPage < totalPages,
          hasPrev: currentPage > 1,
        },
      };
    } catch {
      return {
        urls: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
      };
    }
  }

  /**
   * Sync and associate extension/local links with a user account in MongoDB.
   * Upserts missing links so wiped or offline databases recover local extension records.
   */
  static async syncUserLinks(links, username) {
    try {
      if (!Array.isArray(links) || links.length === 0 || !username) return;
      const cleanUsername = String(username).trim().toLowerCase();

      for (const item of links) {
        if (!item) continue;
        const code = typeof item === 'string' ? item : item.code;
        if (!code) continue;

        const originalUrl = item.originalUrl || null;
        const shortUrl = normalizeShortUrl(item.shortUrl || `${config.baseUrl}/${code}`);
        const createdAt = item.createdAt ? new Date(item.createdAt) : new Date();
        const expiresAt = item.expiresAt ? new Date(item.expiresAt) : null;

        if (originalUrl) {
          await Url.findOneAndUpdate(
            { code },
            {
              $setOnInsert: {
                code,
                originalUrl,
                shortUrl,
                clicks: item.clicks || 0,
                createdAt,
                expiresAt,
              },
              $set: {
                createdBy: cleanUsername,
              },
            },
            { upsert: true, returnDocument: 'after' }
          );
        } else {
          await Url.updateOne(
            { code },
            { $set: { createdBy: cleanUsername } }
          );
        }
      }
    } catch (err) {
      console.debug('[UrlService] syncUserLinks error:', err.message);
    }
  }
}
