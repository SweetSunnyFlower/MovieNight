import { describe, expect, it } from 'vitest';
import type { WatchHistoryRecord } from '@/models/user-data';
import { buildPlaybackStats, isCompletedWatchRecord } from './playback-stats';

function createRecord(overrides: Partial<WatchHistoryRecord>): WatchHistoryRecord {
  return {
    id: 'record',
    siteUrl: 'https://site.example',
    detailUrl: 'https://site.example/detail/7',
    vodId: '7',
    vodName: '影片',
    vodPic: '',
    episodeName: '第1集',
    sourceName: '线路 A',
    sourceIndex: 0,
    episodeUrl: 'https://cdn.example/1.m3u8',
    playableUrl: 'https://cdn.example/1.m3u8',
    positionMillis: 30_000,
    durationMillis: 120_000,
    createdAt: 1,
    updatedAt: 1_700_000_000,
    ...overrides,
  };
}

describe('playback stats', () => {
  it('uses the playback end guard when counting completed episodes', () => {
    expect(isCompletedWatchRecord({ positionMillis: 109_999, durationMillis: 120_000 })).toBe(false);
    expect(isCompletedWatchRecord({ positionMillis: 110_000, durationMillis: 120_000 })).toBe(true);
  });

  it('aggregates titles, progress, duration and recent activity', () => {
    const stats = buildPlaybackStats([
      createRecord({ id: 'one', updatedAt: 1_700_000_000 }),
      createRecord({ id: 'two', episodeName: '第2集', positionMillis: 120_000, updatedAt: 1_700_000_100 }),
      createRecord({ id: 'three', vodId: '8', vodName: '另一部', positionMillis: 60_000, updatedAt: 1_700_000_200 }),
    ], 1_700_000_200);

    expect(stats.vodRecordCount).toBe(3);
    expect(stats.vodCount).toBe(2);
    expect(stats.completedEpisodeCount).toBe(1);
    expect(stats.inProgressEpisodeCount).toBe(2);
    expect(stats.recordedWatchMillis).toBe(210_000);
    expect(stats.averageCompletionPercent).toBe(58);
    expect(stats.topVods[0]).toMatchObject({ name: '影片', count: 2, latestEpisodeName: '第2集', latestProgress: 100 });
    expect(stats.activeDays.reduce((total, day) => total + day.count, 0)).toBe(3);
  });
});
