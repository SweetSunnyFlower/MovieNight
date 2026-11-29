import type { AppSpace } from '@/models/space';
import type { VodClass } from '@/models/vod';
import { getAppSetting, setAppSetting } from '@/services/database';
import type { SQLiteDatabase } from 'expo-sqlite';

const CATEGORY_CACHE_VERSION = 1;
export const CATEGORY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CATEGORY_CACHE_KEY_PREFIX = 'category-cache';

type CategoryCacheIdentity = {
  space: AppSpace;
  siteId: number;
};

type CategoryCachePayload = {
  version: number;
  cachedAt: number;
  siteId: number;
  siteName: string;
  siteUrl: string;
  categories: VodClass[];
};

export type CategoryCacheHit = {
  categories: VodClass[];
  cachedAt: number;
  isFresh: boolean;
  siteId: number;
  siteUrl: string;
};

export function categoryCacheKey({ space, siteId }: CategoryCacheIdentity) {
  return `${CATEGORY_CACHE_KEY_PREFIX}:v${CATEGORY_CACHE_VERSION}:${space}:site:${siteId}`;
}

export function normalizeCachedCategories(value: unknown): VodClass[] {
  if (!Array.isArray(value)) return [];
  const categories: VodClass[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<VodClass>;
    const typeId = Number(candidate.type_id);
    const typeName = typeof candidate.type_name === 'string' ? candidate.type_name.trim() : '';
    if (!Number.isFinite(typeId) || !typeName) continue;
    const rawParentId = candidate.type_pid;
    const parentId = rawParentId == null ? undefined : Number(rawParentId);
    categories.push({
      type_id: typeId,
      type_name: typeName,
      ...(Number.isFinite(parentId) ? { type_pid: parentId } : {}),
    });
  }
  return categories;
}

export function parseCategoryCacheValue(
  value: string | null,
  now = Date.now()
): CategoryCacheHit | null {
  if (!value) return null;
  try {
    const payload = JSON.parse(value) as Partial<CategoryCachePayload>;
    const categories = normalizeCachedCategories(payload.categories);
    if (
      payload.version !== CATEGORY_CACHE_VERSION ||
      !Number.isFinite(payload.cachedAt) ||
      !Number.isFinite(payload.siteId) ||
      typeof payload.siteUrl !== 'string' ||
      categories.length === 0
    ) {
      return null;
    }
    const cachedAt = Number(payload.cachedAt);
    return {
      categories,
      cachedAt,
      isFresh: Math.max(0, now - cachedAt) < CATEGORY_CACHE_TTL_MS,
      siteId: Number(payload.siteId),
      siteUrl: payload.siteUrl,
    };
  } catch {
    return null;
  }
}

export async function readCategoryCache(
  db: SQLiteDatabase,
  key: string,
  expected: { siteId: number; siteUrl: string }
) {
  const hit = parseCategoryCacheValue(await getAppSetting(db, key));
  if (!hit || hit.siteId !== expected.siteId || hit.siteUrl !== expected.siteUrl) return null;
  return hit;
}

export async function writeCategoryCache(
  db: SQLiteDatabase,
  key: string,
  identity: { siteId: number; siteName: string; siteUrl: string },
  categories: VodClass[]
) {
  const normalized = normalizeCachedCategories(categories);
  if (normalized.length === 0) return false;
  const payload: CategoryCachePayload = {
    version: CATEGORY_CACHE_VERSION,
    cachedAt: Date.now(),
    siteId: identity.siteId,
    siteName: identity.siteName,
    siteUrl: identity.siteUrl,
    categories: normalized,
  };
  await setAppSetting(db, key, JSON.stringify(payload));
  return true;
}
