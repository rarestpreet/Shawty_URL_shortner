import QRCode from 'qrcode';
import { Url } from '../models/url.model.js';
import { config } from '../config/env.js';
import { generateShortCode, isValidAlias, isValidUrl } from '../utils/base62.js';

export class UrlService {
  /**
   * Shorten a URL with optional custom alias and expiration.
   */
  static async shortenUrl({ url, customAlias, expiresInHours, includeQr = true }) {
    if (!url || !isValidUrl(url)) {
      const error = new Error('Invalid URL. Must be a valid http:// or https:// URL.');
      error.status = 400;
      throw error;
    }

    // Prevent recursive shortening of our own short URLs
    try {
      const parsed = new URL(url);
      const hostUrl = new URL(config.baseUrl);
      if (parsed.host === hostUrl.host) {
        const error = new Error('Cannot shorten an existing short URL from this service.');
        error.status = 400;
        throw error;
      }
    } catch (e) {
      if (e.status) throw e;
    }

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
    let expiresAt = null;
    let ttlSeconds = null;

    if (expiresInHours && Number(expiresInHours) > 0) {
      const hours = Number(expiresInHours);
      ttlSeconds = Math.round(hours * 3600);
      expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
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
          originalUrl: url,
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
   */
  static async resolveUrl(code) {
    if (!code) return null;

    // TODO: Add caching using Redis here (Cache-Aside pattern)
    // 1. Check Redis cache first:
    // const client = getClient();
    // const cached = await client.get(`url:${code}`);
    // if (cached) {
    //   const parsed = JSON.parse(cached);
    //   // Asynchronously increment clicks in MongoDB
    //   Url.updateOne({ code }, { $inc: { clicks: 1 }, $set: { lastAccessedAt: new Date() } }).exec();
    //   return parsed.originalUrl;
    // }

    // Fetch and update click count in MongoDB
    const record = await Url.findOneAndUpdate(
      { code },
      {
        $inc: { clicks: 1 },
        $set: { lastAccessedAt: new Date() },
      },
      { new: true }
    );

    if (!record) return null;

    // Verify expiration in case MongoDB TTL background sweep hasn't run yet
    if (record.expiresAt && new Date() > new Date(record.expiresAt)) {
      return null;
    }

    // TODO: Store / refresh in Redis cache here
    // await client.set(`url:${code}`, JSON.stringify(record));

    return record.originalUrl;
  }

  /**
   * Get metadata and analytics for a short code.
   */
  static async getUrlStats(code) {
    if (!code) return null;

    // TODO: Add caching using Redis here
    // const client = getClient();
    // const cached = await client.get(`url:${code}`);
    // if (cached) return JSON.parse(cached);

    const record = await Url.findOne({ code }).lean();
    if (!record) return null;

    // Check expiration
    if (record.expiresAt && new Date() > new Date(record.expiresAt)) {
      return null;
    }

    const shortUrl = record.shortUrl || `${config.baseUrl}/${record.code}`;
    const qrCode = await QRCode.toDataURL(shortUrl, { width: 300, margin: 2 });

    return {
      ...record,
      shortUrl,
      qrCode,
    };
  }

  /**
   * Get recent shortened URLs list.
   */
  static async getRecentUrls(limit = 10) {
    try {
      // Query MongoDB for recently created links
      return await Url.find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
    } catch {
      return [];
    }
  }
}
