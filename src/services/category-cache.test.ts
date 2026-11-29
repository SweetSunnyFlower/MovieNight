import { describe, expect, it } from 'vitest';
import {
  CATEGORY_CACHE_TTL_MS,
  categoryCacheKey,
  normalizeCachedCategories,
  parseCategoryCacheValue,
} from './category-cache';

const cachedAt = 1_700_000_000_000;
const validPayload = JSON.stringify({
  version: 1,
  cachedAt,
  siteId: 7,
  siteName: '站点 A',
  siteUrl: 'https://site.example',
  categories: [{ type_id: 1, type_name: '电影', type_pid: 0 }],
});

describe('category cache', () => {
  it('scopes cache keys by space and site id', () => {
    const first = categoryCacheKey({
      space: 'normal',
      siteId: 7,
    });
    const otherSpace = categoryCacheKey({
      space: 'hidden',
      siteId: 7,
    });
    const otherSite = categoryCacheKey({
      space: 'normal',
      siteId: 8,
    });

    expect(first).not.toBe(otherSpace);
    expect(first).not.toBe(otherSite);
  });

  it('treats data as fresh for less than 24 hours', () => {
    const hit = parseCategoryCacheValue(validPayload, cachedAt + CATEGORY_CACHE_TTL_MS - 1);
    expect(hit).toMatchObject({ isFresh: true, cachedAt });
    expect(hit?.categories).toHaveLength(1);
  });

  it('marks data stale after 24 hours', () => {
    const hit = parseCategoryCacheValue(validPayload, cachedAt + CATEGORY_CACHE_TTL_MS);
    expect(hit?.isFresh).toBe(false);
  });

  it('rejects empty, malformed, and unusable cached values', () => {
    expect(parseCategoryCacheValue(null)).toBeNull();
    expect(parseCategoryCacheValue('not-json')).toBeNull();
    expect(parseCategoryCacheValue(JSON.stringify({
      version: 1,
      cachedAt,
      categories: [],
    }))).toBeNull();
    expect(normalizeCachedCategories([{ type_id: '', type_name: '' }])).toEqual([]);
  });
});
