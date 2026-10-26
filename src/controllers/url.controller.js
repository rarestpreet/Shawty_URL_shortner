import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { UrlService } from '../services/url.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PAGE_404 = path.resolve(__dirname, '../../public/404.html');
const PAGE_REDIRECT = path.resolve(__dirname, '../../public/redirect.html');

let redirectTemplate = null;

function renderRedirectPage(targetUrl, code) {
  if (!redirectTemplate) {
    redirectTemplate = fs.readFileSync(PAGE_REDIRECT, 'utf8');
  }
  const safeTargetUrl = targetUrl.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return redirectTemplate
    .replaceAll('{{TARGET_URL}}', safeTargetUrl)
    .replaceAll('{TARGET_URL}', safeTargetUrl)
    .replaceAll('{{TARGET_URL_JSON}}', JSON.stringify(targetUrl))
    .replaceAll('{TARGET_URL_JSON}', JSON.stringify(targetUrl))
    .replaceAll('{{CODE}}', code)
    .replaceAll('{CODE}', code);
}

export async function createShortUrl(req, res, next) {
  try {
    const { url, originalUrl, customAlias, expiresInHours, includeQr } = req.body;
    const targetUrl = url || originalUrl;

    if (!targetUrl) {
      return res.status(400).json({
        success: false,
        error: 'Missing required field: "url"',
      });
    }

    const createdBy = req.user?.username || req.body?.username || null;

    const result = await UrlService.shortenUrl({
      url: targetUrl,
      customAlias,
      expiresInHours,
      includeQr,
      createdBy,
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

    // For browser users requesting HTML (unless ?direct=true is explicitly requested):
    // Show the branded interim redirect page with countdown and destination preview!
    if (req.accepts('html') && req.query.direct !== 'true') {
      return res.status(200).send(renderRedirectPage(originalUrl, code));
    }

    // For APIs, crawlers, or direct redirect requests: send HTTP 302 Found immediately
    return res.redirect(302, originalUrl);
  } catch (error) {
    next(error);
  }
}

export async function getUrlStats(req, res, next) {
  try {
    let rawInput = req.params.code || req.params[0] || req.query.url || req.query.code || '';
    rawInput = decodeURIComponent(rawInput).trim();

    // Strip scheme, host, port, and query string if a full URL was provided
    // e.g. "http://localhost:8080/JStdXq" -> "JStdXq"
    // "https://domain.com/path/JStdXq" -> "JStdXq"
    // "/JStdXq" -> "JStdXq"
    const withoutProtocol = rawInput.replace(/^https?:\/\/[^/]+\/?/i, '');
    const cleanPath = withoutProtocol.split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '');
    const code = cleanPath.split('/').pop() || cleanPath;

    if (!code) {
      return res.status(400).json({ error: 'Missing short code or URL' });
    }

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
    const page = parseInt(req.query.page || '1', 10);
    const limit = parseInt(req.query.limit || '5', 10);
    const username = req.user?.username || req.query.username || null;

    // Recent links should not be displayed for guest users
    if (!username) {
      return res.status(200).json({
        success: true,
        data: [],
        pagination: {
          page: 1,
          limit,
          total: 0,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        },
      });
    }

    const { urls, pagination } = await UrlService.getRecentUrls({ page, limit, username });
    res.status(200).json({
      success: true,
      data: urls,
      pagination,
    });
  } catch (error) {
    next(error);
  }
}

export async function syncUserUrls(req, res, next) {
  try {
    const username = req.user?.username;
    if (!username) {
      return res.status(401).json({ error: 'Authentication required to sync links.' });
    }

    const cleanUsername = String(username).trim().toLowerCase();
    const links = Array.isArray(req.body.links)
      ? req.body.links
      : (Array.isArray(req.body.codes) ? req.body.codes : []);

    if (links.length > 0) {
      await UrlService.syncUserLinks(links, cleanUsername);
    }

    const result = await UrlService.getRecentUrls({ limit: 50, username: cleanUsername });
    res.status(200).json({
      success: true,
      data: result.urls || result,
    });
  } catch (error) {
    next(error);
  }
}
