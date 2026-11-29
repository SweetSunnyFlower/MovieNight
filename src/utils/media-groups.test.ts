import type { DownloadRecord } from '@/models/download';
import { describe, expect, it } from 'vitest';
import { downloadFolderKey, groupDownloadFolders } from './media-groups';

function createDownload(state: DownloadRecord['state']): DownloadRecord {
  return {
    id: state,
    space: 'normal',
    vodName: '影片',
    episodeName: '第1集',
    url: 'https://cdn.example/video.m3u8',
    destPath: '/downloads/video.m3u8',
    bytesWritten: 1,
    totalBytes: 2,
    state,
    downloadType: 'hls',
    siteUrl: 'https://site.example',
    detailUrl: 'https://site.example/detail/1',
    sourceName: '线路 A',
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

describe('downloadFolderKey', () => {
  it('keeps same-named videos from different sites in separate folders', () => {
    const first = downloadFolderKey({
      vodName: '同名影片',
      siteUrl: 'https://site-a.example',
      detailUrl: 'https://site-a.example/detail/1',
    });
    const second = downloadFolderKey({
      vodName: '同名影片',
      siteUrl: 'https://site-b.example',
      detailUrl: 'https://site-b.example/detail/1',
    });

    expect(first).not.toBe(second);
  });

  it('counts active, queued, completed, and failed tasks separately', () => {
    const [group] = groupDownloadFolders([
      createDownload('recovering'),
      createDownload('queued'),
      createDownload('completed'),
      createDownload('error'),
    ]);

    expect(group).toMatchObject({ activeCount: 1, queuedCount: 1, completedCount: 1, errorCount: 1 });
  });
});
