import { describe, expect, it } from 'vitest';
import {
  getContinueWatchingPreview,
  getContinueWatchingRecords,
  hasResumableWatchProgress,
  stableWatchHistoryId,
} from './watch-history';
import type { WatchHistoryRecord } from '@/models/user-data';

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
    updatedAt: 1,
    ...overrides,
  };
}

describe('stableWatchHistoryId', () => {
  it('ignores temporary query tokens in episode URLs', () => {
    const base = {
      siteUrl: 'https://site.example',
      vodId: '7',
      sourceIndex: 1,
      sourceName: '线路 A',
      episodeName: '第1集',
    };

    expect(stableWatchHistoryId({
      ...base,
      episodeUrl: 'https://cdn.example/1.m3u8?token=a',
    })).toBe(stableWatchHistoryId({
      ...base,
      episodeUrl: 'https://cdn.example/1.m3u8?token=b#fragment',
    }));
  });

  it('keeps local URIs stable without requiring VOD metadata', () => {
    expect(stableWatchHistoryId({
      episodeUrl: 'file:///downloads/episode.m3u8',
    })).toBe('local::file:///downloads/episode.m3u8');
  });

  it('prefixes hidden-space ids', () => {
    const input = {
      siteUrl: 'https://site.example',
      vodId: '7',
      sourceIndex: 1,
      sourceName: '线路 A',
      episodeName: '第1集',
      episodeUrl: 'https://cdn.example/1.m3u8',
    };
    expect(stableWatchHistoryId({ ...input, space: 'hidden' }))
      .toBe(`hidden::${stableWatchHistoryId(input)}`);
  });

  it('only treats meaningful unfinished progress as resumable', () => {
    expect(hasResumableWatchProgress(createRecord({ positionMillis: 3_000 }))).toBe(false);
    expect(hasResumableWatchProgress(createRecord({ positionMillis: 30_000 }))).toBe(true);
    expect(hasResumableWatchProgress(createRecord({ positionMillis: 115_000 }))).toBe(false);
    expect(hasResumableWatchProgress(createRecord({ durationMillis: 0 }))).toBe(false);
  });

  it('keeps the latest unfinished episode for each title', () => {
    const records = [
      createRecord({ id: 'older', episodeName: '第1集', updatedAt: 10 }),
      createRecord({ id: 'latest', episodeName: '第2集', updatedAt: 20, positionMillis: 60_000 }),
      createRecord({ id: 'finished', episodeName: '第3集', updatedAt: 30, positionMillis: 119_000 }),
      createRecord({ id: 'other-title', vodId: '8', vodName: '另一部', updatedAt: 15 }),
    ];

    expect(getContinueWatchingRecords(records).map((item) => item.id)).toEqual(['latest', 'other-title']);
  });

  it('limits the continue watching strip to five cards', () => {
    const records = Array.from({ length: 7 }, (_, index) => createRecord({
      id: `record-${index}`,
      vodId: String(index + 1),
      vodName: `影片 ${index + 1}`,
    }));

    const preview = getContinueWatchingPreview(records);
    expect(preview.records).toHaveLength(5);
    expect(preview.total).toBe(7);
    expect(preview.overflowCount).toBe(2);
  });
});
