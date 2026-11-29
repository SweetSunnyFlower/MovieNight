import type { AppSpace } from '@/models/space';
import type { WatchHistoryRecord } from '@/models/user-data';
import { scopedSpaceId } from '@/utils/space';
import { watchHistoryFolderKey } from '@/utils/media-groups';

export const WATCH_HISTORY_START_GUARD_MILLIS = 3_000;
export const WATCH_HISTORY_END_GUARD_MILLIS = 10_000;
export const CONTINUE_WATCHING_PREVIEW_LIMIT = 5;

export function canonicalEpisodeUrl(episodeUrl: string) {
  try {
    const url = new URL(episodeUrl);
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return episodeUrl.split(/[?#]/)[0] ?? episodeUrl;
  }
}

export function stableWatchHistoryId(input: {
  siteUrl?: string;
  vodId?: string | null;
  sourceIndex?: number | null;
  sourceName?: string;
  episodeName?: string;
  episodeUrl: string;
  space?: AppSpace;
}) {
  const canonicalUrl = canonicalEpisodeUrl(input.episodeUrl);
  if (input.siteUrl && input.vodId) {
    return scopedSpaceId(input.space ?? 'normal', [
      input.siteUrl,
      input.vodId,
      input.sourceIndex ?? '',
      input.sourceName ?? '',
      input.episodeName ?? '',
      canonicalUrl,
    ].join('::'));
  }
  return scopedSpaceId(input.space ?? 'normal', `local::${canonicalUrl}`);
}

export function watchProgressRatio(record: Pick<WatchHistoryRecord, 'positionMillis' | 'durationMillis'>) {
  if (!Number.isFinite(record.positionMillis) || !Number.isFinite(record.durationMillis)) return 0;
  if (record.positionMillis <= 0 || record.durationMillis <= 0) return 0;
  return Math.min(1, record.positionMillis / record.durationMillis);
}

export function hasResumableWatchProgress(record: Pick<WatchHistoryRecord, 'positionMillis' | 'durationMillis'>) {
  const positionMillis = Math.max(0, record.positionMillis);
  const durationMillis = Math.max(0, record.durationMillis);
  if (durationMillis <= WATCH_HISTORY_START_GUARD_MILLIS) return false;
  return positionMillis > WATCH_HISTORY_START_GUARD_MILLIS
    && positionMillis < Math.max(WATCH_HISTORY_START_GUARD_MILLIS, durationMillis - WATCH_HISTORY_END_GUARD_MILLIS);
}

export function getContinueWatchingRecords(records: WatchHistoryRecord[]) {
  const latestByFolder = new Map<string, WatchHistoryRecord>();
  for (const record of records) {
    if (!hasResumableWatchProgress(record)) continue;
    const key = watchHistoryFolderKey(record);
    const current = latestByFolder.get(key);
    if (!current || record.updatedAt > current.updatedAt) {
      latestByFolder.set(key, record);
    }
  }
  return [...latestByFolder.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getContinueWatchingPreview(records: WatchHistoryRecord[]) {
  return {
    records: records.slice(0, CONTINUE_WATCHING_PREVIEW_LIMIT),
    total: records.length,
    overflowCount: Math.max(0, records.length - CONTINUE_WATCHING_PREVIEW_LIMIT),
  };
}
