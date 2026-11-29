import type { DownloadRecord } from '@/models/download';
import { describe, expect, it } from 'vitest';
import { getEpisodeDownloadStatus, isEpisodeDownloadSelectable } from './download-selection';

function record(state: DownloadRecord['state']): DownloadRecord {
  return {
    id: state,
    space: 'normal',
    vodName: '影片',
    episodeName: '第 1 集',
    url: 'https://cdn.example/1.m3u8',
    destPath: '/downloads/1.m3u8',
    bytesWritten: 0,
    totalBytes: 10,
    state,
    downloadType: 'hls',
    siteUrl: '',
    detailUrl: '',
    sourceName: '',
    headersJson: '',
    hlsDirPath: '',
    hlsManifestJson: '',
    requestedState: 'running',
    leaseOwner: '',
    leaseUntil: 0,
    lastError: '',
    retryCount: 0,
    queueOrder: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('episode download selection', () => {
  it('keeps completed, downloading, and queued episodes out of a batch', () => {
    for (const state of ['completed', 'active', 'recovering', 'queued'] as const) {
      const status = getEpisodeDownloadStatus([record(state)], record(state).url);
      expect(isEpisodeDownloadSelectable(status)).toBe(false);
    }
  });

  it('allows new, paused, and failed episodes to be selected', () => {
    expect(isEpisodeDownloadSelectable(getEpisodeDownloadStatus([], 'new.m3u8'))).toBe(true);
    expect(isEpisodeDownloadSelectable(getEpisodeDownloadStatus([record('paused')], record('paused').url))).toBe(true);
    expect(isEpisodeDownloadSelectable(getEpisodeDownloadStatus([record('error')], record('error').url))).toBe(true);
  });
});
