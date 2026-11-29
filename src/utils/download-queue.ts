import type { DownloadRecord } from '@/models/download';

export const MAX_CONCURRENT_DOWNLOADS = 5;

export function countOccupiedDownloadSlots(
  records: DownloadRecord[],
  nowSeconds: number,
  locallyActiveIds: ReadonlySet<string>
) {
  let occupied = locallyActiveIds.size;
  records.forEach((record) => {
    if (!locallyActiveIds.has(record.id) && record.leaseOwner && record.leaseUntil > nowSeconds) {
      occupied += 1;
    }
  });
  return occupied;
}

export function getSchedulableDownloads(
  records: DownloadRecord[],
  nowSeconds: number,
  locallyActiveIds: ReadonlySet<string>
) {
  return records
    .filter((record) => (
      record.requestedState === 'running' &&
      record.state !== 'paused' &&
      record.state !== 'completed' &&
      record.state !== 'error' &&
      !locallyActiveIds.has(record.id) &&
      !(record.leaseOwner && record.leaseUntil > nowSeconds)
    ))
    .sort((a, b) => {
      const aQueued = a.state === 'queued' ? 1 : 0;
      const bQueued = b.state === 'queued' ? 1 : 0;
      return aQueued - bQueued || a.queueOrder - b.queueOrder;
    });
}
