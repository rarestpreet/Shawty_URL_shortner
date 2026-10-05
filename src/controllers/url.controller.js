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

    const result = await UrlService.shortenUrl({
      url: targetUrl,
      customAlias,
      expiresInHours,
      includeQr,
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
