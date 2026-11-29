import type { DownloadRecord } from '@/models/download';

export type EpisodeDownloadDisposition = 'available' | 'completed' | 'busy' | 'resumable';

export interface EpisodeDownloadStatus {
  record?: DownloadRecord;
  disposition: EpisodeDownloadDisposition;
  label: string;
}

export function getEpisodeDownloadStatus(
  downloads: DownloadRecord[],
  url: string
): EpisodeDownloadStatus {
  const record = downloads.find((item) => item.url === url);
  if (!record) return { disposition: 'available', label: '' };
  if (record.state === 'paused') return { record, disposition: 'resumable', label: '可继续' };
  if (record.state === 'error') return { record, disposition: 'resumable', label: '可重试' };
  if (record.state === 'completed') return { record, disposition: 'completed', label: '已完成' };
  if (record.state === 'queued') return { record, disposition: 'busy', label: '排队中' };
  if (record.state === 'active' || record.state === 'recovering') {
    return { record, disposition: 'busy', label: '下载中' };
  }
  return { record, disposition: 'busy', label: '处理中' };
}

export function isEpisodeDownloadSelectable(status: EpisodeDownloadStatus) {
  return status.disposition === 'available' || status.disposition === 'resumable';
}
