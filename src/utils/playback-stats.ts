import type { LiveWatchHistoryRecord, WatchHistoryRecord } from '@/models/user-data';
import { watchHistoryFolderKey } from '@/utils/media-groups';
import { watchProgressRatio, WATCH_HISTORY_END_GUARD_MILLIS } from '@/utils/watch-history';

export interface PlaybackVodSummary {
  key: string;
  name: string;
  count: number;
  latestEpisodeName: string;
  latestUpdatedAt: number;
  latestProgress: number;
}

export interface PlaybackStats {
  vodRecordCount: number;
  vodCount: number;
  completedEpisodeCount: number;
  inProgressEpisodeCount: number;
  recordedWatchMillis: number;
  averageCompletionPercent: number;
  topVods: PlaybackVodSummary[];
  activeDays: { key: string; label: string; count: number }[];
}

export interface LiveChannelSummary {
  name: string;
  count: number;
  latestUpdatedAt: number;
}

function isValidTimestamp(value: number) {
  return Number.isFinite(value) && value > 0;
}

export function isCompletedWatchRecord(record: Pick<WatchHistoryRecord, 'positionMillis' | 'durationMillis'>) {
  return record.durationMillis > 0
    && record.positionMillis >= Math.max(0, record.durationMillis - WATCH_HISTORY_END_GUARD_MILLIS);
}

export function formatDayKey(timestamp: number) {
  const date = new Date(timestamp * 1000);
  if (!Number.isFinite(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDayLabel(timestamp: number) {
  const date = new Date(timestamp * 1000);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function buildRecentActivityDays(
  vodRecords: Pick<WatchHistoryRecord, 'updatedAt'>[],
  liveRecords: Pick<LiveWatchHistoryRecord, 'updatedAt'>[],
  nowSeconds = Math.floor(Date.now() / 1000)
) {
  const timestamps = [...vodRecords, ...liveRecords];
  return Array.from({ length: 7 }, (_, offset) => {
    const timestamp = nowSeconds - (6 - offset) * 86_400;
    const key = formatDayKey(timestamp);
    return {
      key,
      label: formatDayLabel(timestamp),
      count: timestamps.filter((record) => formatDayKey(record.updatedAt) === key).length,
    };
  });
}

export function buildPlaybackStats(records: WatchHistoryRecord[], nowSeconds = Math.floor(Date.now() / 1000)): PlaybackStats {
  const vodMap = new Map<string, PlaybackVodSummary>();
  let completedEpisodeCount = 0;
  let recordedWatchMillis = 0;
  let completionSum = 0;
  let completionCount = 0;

  for (const record of records) {
    const key = watchHistoryFolderKey(record);
    const current = vodMap.get(key);
    const progress = Math.round(watchProgressRatio(record) * 100);
    if (isCompletedWatchRecord(record)) completedEpisodeCount += 1;
    if (Number.isFinite(record.positionMillis) && record.positionMillis > 0) {
      const cappedPosition = record.durationMillis > 0
        ? Math.min(record.positionMillis, record.durationMillis)
        : record.positionMillis;
      recordedWatchMillis += cappedPosition;
    }
    if (record.durationMillis > 0 && Number.isFinite(record.durationMillis)) {
      completionSum += watchProgressRatio(record);
      completionCount += 1;
    }

    if (!current) {
      vodMap.set(key, {
        key,
        name: record.vodName,
        count: 1,
        latestEpisodeName: record.episodeName,
        latestUpdatedAt: record.updatedAt,
        latestProgress: progress,
      });
    } else {
      current.count += 1;
      if (record.updatedAt > current.latestUpdatedAt) {
        current.latestEpisodeName = record.episodeName;
        current.latestUpdatedAt = record.updatedAt;
        current.latestProgress = progress;
      }
    }
  }

  const activeDays = buildRecentActivityDays(records, [], nowSeconds);

  return {
    vodRecordCount: records.length,
    vodCount: vodMap.size,
    completedEpisodeCount,
    inProgressEpisodeCount: Math.max(0, records.length - completedEpisodeCount),
    recordedWatchMillis,
    averageCompletionPercent: completionCount > 0 ? Math.round((completionSum / completionCount) * 100) : 0,
    topVods: [...vodMap.values()].sort((a, b) => b.count - a.count || b.latestUpdatedAt - a.latestUpdatedAt).slice(0, 8),
    activeDays,
  };
}

export function buildLiveChannelStats(records: LiveWatchHistoryRecord[]) {
  const channels = new Map<string, LiveChannelSummary>();
  for (const record of records) {
    const key = record.channelName.trim() || record.channelUrl;
    const current = channels.get(key);
    if (!current) {
      channels.set(key, { name: record.channelName || '未知频道', count: 1, latestUpdatedAt: record.updatedAt });
      continue;
    }
    current.count += 1;
    current.latestUpdatedAt = Math.max(current.latestUpdatedAt, record.updatedAt);
  }
  return [...channels.values()].sort((a, b) => b.count - a.count || b.latestUpdatedAt - a.latestUpdatedAt).slice(0, 8);
}

export function formatDuration(millis: number) {
  const totalMinutes = Math.max(0, Math.round(millis / 60_000));
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
}

export function isValidActivityTimestamp(value: number) {
  return isValidTimestamp(value);
}
