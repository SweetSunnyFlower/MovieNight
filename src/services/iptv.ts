import type { IptvChannel } from '@/models/iptv';
import {
  YANGSHIPIN_CHANNELS,
  YANGSHIPIN_CCTV_SOURCE_URL,
  YANGSHIPIN_SATELLITE_SOURCE_URL,
  isYangshipinChannelUrl,
  yangshipinChannelUrl,
} from '@/constants/yangshipin';
import { fetchTextWithTimeout } from '@/services/http';
import { resolveYangshipinChannel } from '@/services/yangshipin';
import { parseM3U } from '@/utils/iptv';
import type { SQLiteDatabase } from 'expo-sqlite';

function getYangshipinIptvChannels(sourceUrl?: string) {
  const channels = sourceUrl === YANGSHIPIN_SATELLITE_SOURCE_URL
    ? YANGSHIPIN_CHANNELS.filter((channel) => channel.group === '卫视')
    : sourceUrl === YANGSHIPIN_CCTV_SOURCE_URL
      ? YANGSHIPIN_CHANNELS.filter((channel) => channel.group === '央视')
      : YANGSHIPIN_CHANNELS;
  return channels.map((channel) => ({
    name: channel.name,
    url: yangshipinChannelUrl(channel.id),
    group: channel.group,
    tvgId: channel.tvgId,
  }));
}

export async function fetchIptvChannels(url: string, signal?: AbortSignal) {
  if (url.startsWith('yangshipin://')) {
    const channels = getYangshipinIptvChannels(url);
    if (channels.length === 0) throw new Error('未知的央视频频道分类');
    return channels;
  }
  const content = await fetchTextWithTimeout(url, { signal }, 20000);
  const channels = parseM3U(content);
  if (channels.length === 0) {
    throw new Error('直播源中没有解析到任何频道');
  }
  return channels;
}

export async function probeIptvSource(url: string, signal?: AbortSignal) {
  if (url.startsWith('yangshipin://')) {
    const channels = getYangshipinIptvChannels(url);
    if (channels.length === 0) throw new Error('未知的央视频频道分类');
    return channels.length;
  }
  const content = await fetchTextWithTimeout(url, { signal }, 10000);
  const channels = parseM3U(content);
  return channels.length;
}

export async function probeStreamUrl(url: string, externalSignal?: AbortSignal) {
  if (isYangshipinChannelUrl(url)) {
    try {
      await resolveYangshipinChannel(url, { signal: externalSignal });
      return true;
    } catch {
      return false;
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const handleExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', handleExternalAbort, { once: true });

  const request = async (useRange: boolean) => {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: useRange ? { Range: 'bytes=0-0' } : undefined,
    });
    return response;
  };

  const isUsableResponse = (response: Response) => {
    if (!response.ok) return false;
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    return !contentType.includes('text/html');
  };

  try {
    const rangeResponse = await request(true);
    if (isUsableResponse(rangeResponse)) return true;

    if ([400, 403, 405, 416].includes(rangeResponse.status)) {
      const plainResponse = await request(false);
      return isUsableResponse(plainResponse);
    }

    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', handleExternalAbort);
    controller.abort();
  }
}

export async function getCachedIptvChannels(db: SQLiteDatabase, sourceId: number): Promise<IptvChannel[] | null> {
  const rows = await db.getAllAsync<{
    name: string;
    url: string;
    logo: string;
    groupTitle: string;
    tvgId: string;
  }>(
    'SELECT name, url, logo, groupTitle, tvgId FROM iptv_source_channel_cache WHERE sourceId = ? ORDER BY rowid ASC',
    [sourceId]
  );
  if (rows.length === 0) return null;
  return rows.map((row) => ({
    name: row.name,
    url: row.url,
    logo: row.logo || undefined,
    group: row.groupTitle || undefined,
    tvgId: row.tvgId || undefined,
  }));
}

export async function cacheIptvChannels(db: SQLiteDatabase, sourceId: number, channels: IptvChannel[]) {
  // 部分 M3U（尤其是全球全量）会重复列出同一个 URL，
  // 而缓存表以 (sourceId, url) 为主键，先按 URL 去重再写入。
  const uniqueChannels = [...new Map(channels.map((channel) => [channel.url, channel])).values()];
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM iptv_source_channel_cache WHERE sourceId = ?', [sourceId]);
    const statement = await db.prepareAsync(
      'INSERT OR REPLACE INTO iptv_source_channel_cache (sourceId, name, url, logo, groupTitle, tvgId) VALUES (?, ?, ?, ?, ?, ?)'
    );
    try {
      for (const channel of uniqueChannels) {
        await statement.executeAsync(sourceId, channel.name, channel.url, channel.logo ?? '', channel.group ?? '', channel.tvgId ?? '');
      }
    } finally {
      await statement.finalizeAsync();
    }
  });
}
