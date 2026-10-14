import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

class GithubService {
  constructor() {
    this.cachedUsernames = new Set();
    this.cacheExpiresAt = 0;
    this.cacheTtlMs = 2 * 60 * 1000; // 2 minutes cache
    this.isFetching = false;
  }

  /**
   * Fetches all stargazers for the configured repository.
   * Endpoint: GET /repos/{owner}/{repo}/stargazers?per_page=100&page={page}
   * @returns {Promise<string[]>} List of lowercased logins
   */
  async fetchStargazers() {
    const owner = config.githubOwner;
    const repo = config.githubRepo;
    const token = config.githubToken;
    const stargazers = [];

    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Shawty-UrlShortener',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let page = 1;
    const maxPages = 10;

    while (page <= maxPages) {
      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/stargazers?per_page=100&page=${page}`;
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) {
          logger.warn(`[GitHub API] Stargazers request returned HTTP ${res.status} for ${owner}/${repo}`);
          break;
        }
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) {
          break;
        }
        for (const item of data) {
          if (item?.login) {
            stargazers.push(item.login.trim().toLowerCase());
          }
        }
        if (data.length < 100) {
          break;
        }
        page++;
      } catch (err) {
        logger.error(`[GitHub API] Error fetching stargazers: ${err.message}`);
        break;
      }
    }

    return stargazers;
  }

  /**
   * Fetches all fork owners for the configured repository.
   * Endpoint: GET /repos/{owner}/{repo}/forks?sort=newest&per_page=100&page={page}
   * @returns {Promise<string[]>} List of lowercased logins
   */
  async fetchForks() {
    const owner = config.githubOwner;
    const repo = config.githubRepo;
    const token = config.githubToken;
    const forkers = [];

    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Shawty-UrlShortener',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let page = 1;
    const maxPages = 10;

    while (page <= maxPages) {
      const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/forks?sort=newest&per_page=100&page=${page}`;
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) {
          logger.warn(`[GitHub API] Forks request returned HTTP ${res.status} for ${owner}/${repo}`);
          break;
        }
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) {
          break;
        }
        for (const item of data) {
          if (item?.owner?.login) {
            forkers.push(item.owner.login.trim().toLowerCase());
          }
        }
        if (data.length < 100) {
          break;
        }
        page++;
      } catch (err) {
        logger.error(`[GitHub API] Error fetching forks: ${err.message}`);
        break;
      }
    }

    return forkers;
  }

  /**
   * Refreshes the in-memory cache of authorized GitHub usernames (stargazers + fork owners).
   */
  async refreshCache() {
    try {
      const [stargazers, forkers] = await Promise.all([
        this.fetchStargazers(),
        this.fetchForks(),
      ]);

      const newSet = new Set();
      // Add repository owner automatically
      if (config.githubOwner) {
        newSet.add(config.githubOwner.trim().toLowerCase());
      }
      for (const login of stargazers) {
        newSet.add(login);
      }
      for (const login of forkers) {
        newSet.add(login);
      }

      this.cachedUsernames = newSet;
      this.cacheExpiresAt = Date.now() + this.cacheTtlMs;
      logger.info(`[GitHub API] Cached ${this.cachedUsernames.size} authorized usernames for ${config.githubOwner}/${config.githubRepo}`);
    } catch (err) {
      logger.error(`[GitHub API] Failed to refresh username cache: ${err.message}`);
    }
  }

  /**
   * Validates if a given GitHub username has starred or forked the repository.
   * @param {string} username GitHub username to validate
   * @returns {Promise<{ verified: boolean, username: string, reason?: string, repoUrl: string }>}
   */
  async verifyUser(username) {
    if (!username || typeof username !== 'string') {
      return {
        verified: false,
        username: '',
        reason: 'Missing username',
        repoUrl: `https://github.com/${config.githubOwner}/${config.githubRepo}`,
      };
    }

    const cleanUsername = username.trim().toLowerCase();
    const repoUrl = `https://github.com/${config.githubOwner}/${config.githubRepo}`;

    // Always allow repo owner
    if (config.githubOwner && cleanUsername === config.githubOwner.toLowerCase()) {
      return { verified: true, username: cleanUsername, repoUrl };
    }

    // Check existing cache first
    const now = Date.now();
    if (now < this.cacheExpiresAt && this.cachedUsernames.has(cleanUsername)) {
      return { verified: true, username: cleanUsername, repoUrl };
    }

    // Refresh cache from GitHub if not found or cache is expired
    await this.refreshCache();

    if (this.cachedUsernames.has(cleanUsername)) {
      return { verified: true, username: cleanUsername, repoUrl };
    }

    return {
      verified: false,
      username: cleanUsername,
      reason: `GitHub user @${cleanUsername} has not starred or forked the repository yet.`,
      repoUrl,
    };
  }
}

export const githubService = new GithubService();
