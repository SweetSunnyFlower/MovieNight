import type { DownloadRecord } from '@/models/download';
import { describe, expect, it } from 'vitest';
import {
  countOccupiedDownloadSlots,
  getSchedulableDownloads,
  MAX_CONCURRENT_DOWNLOADS,
} from './download-queue';

function record(
  id: string,
  state: DownloadRecord['state'],
  queueOrder: number,
  leaseUntil = 0
): DownloadRecord {
  return {
    id,
    space: 'normal',
    vodName: '影片',
    episodeName: id,
    url: `https://cdn.example/${id}.m3u8`,
    destPath: `/downloads/${id}.m3u8`,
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
    leaseOwner: leaseUntil > 0 ? 'background:test' : '',
    leaseUntil,
    lastError: '',
    retryCount: 0,
    queueOrder,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('download queue', () => {
  it('uses five global slots and counts valid leases outside this JS runtime', () => {
    const records = Array.from({ length: MAX_CONCURRENT_DOWNLOADS }, (_, index) => (
      record(`active-${index}`, 'recovering', index, 200)
    ));
    expect(countOccupiedDownloadSlots(records, 100, new Set())).toBe(5);
  });

  it('prioritizes unfinished active work, then persists queue order', () => {
    const records = [
      record('queued-later', 'queued', 20),
      record('active', 'recovering', 30),
      record('queued-first', 'queued', 10),
      record('paused', 'paused', 1),
      record('leased', 'active', 2, 200),
    ];

    expect(getSchedulableDownloads(records, 100, new Set()).map((item) => item.id)).toEqual([
      'active',
      'queued-first',
      'queued-later',
    ]);
  });
});
