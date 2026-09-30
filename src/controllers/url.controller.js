import path from 'path';
import { fileURLToPath } from 'url';
import { UrlService } from '../services/url.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PAGE_404 = path.resolve(__dirname, '../../public/404.html');

export async function createShortUrl(req, res, next) {
  try {
    const { url, originalUrl, customAlias, expiresInHours } = req.body;
    const targetUrl = url || originalUrl;

    if (!targetUrl) {
      return res.status(400).json({
        error: 'Missing required field: "url"',
      });
    }

    const result = await UrlService.shortenUrl({
      url: targetUrl,
      customAlias,
      expiresInHours,
    });

    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function redirectToOriginal(req, res, next) {
  try {
    const { code } = req.params;

    // Ignore favicon or internal assets
    if (code === 'favicon.ico' || code === 'robots.txt') {
      return res.status(404).end();
    }

    const originalUrl = await UrlService.resolveUrl(code);

    if (!originalUrl) {
      // Check if user requested HTML or JSON
      if (req.accepts('html')) {
        return res.status(404).sendFile(PAGE_404);
      }
      return res.status(404).json({ error: 'Short URL not found or expired' });
    }

    return res.redirect(302, originalUrl);
  } catch (error) {
    next(error);
  }
}

export async function getUrlStats(req, res, next) {
  try {
    const { code } = req.params;
    const stats = await UrlService.getUrlStats(code);

    if (!stats) {
      return res.status(404).json({ error: 'Short URL not found' });
    }

    res.status(200).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
}

export async function getRecentUrls(req, res, next) {
  try {
    const limit = parseInt(req.query.limit || '10', 10);
    const urls = await UrlService.getRecentUrls(limit);
    res.status(200).json({
      success: true,
      data: urls,
    });
  } catch (error) {
    next(error);
  }
}
