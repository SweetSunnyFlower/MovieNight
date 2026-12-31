import { getYangshipinChannel, isYangshipinChannelUrl } from '@/constants/yangshipin';
import { fetchJsonWithTimeout, isAbortError } from '@/services/http';

const EPG_API_BASE = 'https://capi.yangshipin.cn/api/yspepg/program/';
const MAX_PROGRAMME_BYTES = 512 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const PAST_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CNTV_FALLBACK_SITE_IDS: Record<string, string> = {
  // 吉林卫视暂时没有央视频静态节目单，但央视网仍提供同一频道的节目数据。
  jlws: 'jilin',
};

export type YangshipinProgramme = {
  start: number;
  stop: number;
  title: string;
};

export type YangshipinGuideDay = {
  dateKey: string;
  timestamp: number;
  label: string;
  weekday: string;
  isToday: boolean;
};

type CacheEntry = {
  programmes: YangshipinProgramme[];
  expiresAt: number;
};

const programmeCache = new Map<string, CacheEntry>();
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const RELATIVE_DAY_LABELS: Record<number, string> = {
  [-2]: '前天',
  [-1]: '昨天',
  0: '今天',
  1: '明天',
  2: '后天',
};

function readVarint(bytes: Uint8Array, start: number): [number, number] {
  let value = 0;
  let scale = 1;
  let offset = start;
  for (let index = 0; index < 10; index += 1) {
    if (offset >= bytes.length) throw new Error('节目单数据不完整');
    const byte = bytes[offset++];
    value += (byte & 0x7f) * scale;
    if ((byte & 0x80) === 0) return [value, offset];
    scale *= 128;
  }
  throw new Error('节目单数据格式异常');
}

type ProtoField = [field: number, value: number | Uint8Array];

function readProtoFields(bytes: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const [tag, nextOffset] = readVarint(bytes, offset);
    offset = nextOffset;
    const field = Math.floor(tag / 8);
    const wireType = tag & 7;
    if (wireType === 0) {
      const [value, valueOffset] = readVarint(bytes, offset);
      fields.push([field, value]);
      offset = valueOffset;
    } else if (wireType === 2) {
      const [length, lengthOffset] = readVarint(bytes, offset);
      offset = lengthOffset;
      if (offset + length > bytes.length) throw new Error('节目单数据不完整');
      fields.push([field, bytes.subarray(offset, offset + length)]);
      offset += length;
    } else if (wireType === 1) {
      if (offset + 8 > bytes.length) throw new Error('节目单数据不完整');
      offset += 8;
    } else if (wireType === 5) {
      if (offset + 4 > bytes.length) throw new Error('节目单数据不完整');
      offset += 4;
    } else {
      throw new Error('节目单数据格式异常');
    }
  }
  return fields;
}

function decodeUtf8(bytes: Uint8Array) {
  let output = '';
  let index = 0;
  while (index < bytes.length) {
    const first = bytes[index++];
    let codePoint = 0xfffd;
    if (first < 0x80) {
      codePoint = first;
    } else if ((first & 0xe0) === 0xc0 && index < bytes.length) {
      const second = bytes[index++];
      if ((second & 0xc0) === 0x80) codePoint = ((first & 0x1f) << 6) | (second & 0x3f);
    } else if ((first & 0xf0) === 0xe0 && index + 1 < bytes.length) {
      const second = bytes[index++];
      const third = bytes[index++];
      if ((second & 0xc0) === 0x80 && (third & 0xc0) === 0x80) {
        codePoint = ((first & 0x0f) << 12) | ((second & 0x3f) << 6) | (third & 0x3f);
      }
    } else if ((first & 0xf8) === 0xf0 && index + 2 < bytes.length) {
      const second = bytes[index++];
      const third = bytes[index++];
      const fourth = bytes[index++];
      if ((second & 0xc0) === 0x80 && (third & 0xc0) === 0x80 && (fourth & 0xc0) === 0x80) {
        codePoint = ((first & 0x07) << 18)
          | ((second & 0x3f) << 12)
          | ((third & 0x3f) << 6)
          | (fourth & 0x3f);
      }
    }
    if (codePoint > 0x10ffff) codePoint = 0xfffd;
    output += String.fromCodePoint(codePoint);
  }
  return output;
}

export function decodeYangshipinProgrammes(bytes: Uint8Array): YangshipinProgramme[] {
  const programmes: YangshipinProgramme[] = [];
  for (const [field, value] of readProtoFields(bytes)) {
    if (field !== 2 || !(value instanceof Uint8Array)) continue;
    let title = '';
    let startSeconds = 0;
    let stopSeconds = 0;
    for (const [innerField, innerValue] of readProtoFields(value)) {
      if (innerField === 2 && innerValue instanceof Uint8Array) {
        title = decodeUtf8(innerValue).trim();
      } else if (innerField === 3 && typeof innerValue === 'number') {
        startSeconds = innerValue;
      } else if (innerField === 4 && typeof innerValue === 'number') {
        stopSeconds = innerValue;
      }
    }
    if (!title || startSeconds <= 0 || stopSeconds <= startSeconds) continue;
    programmes.push({
      title,
      start: startSeconds * 1000,
      stop: stopSeconds * 1000,
    });
  }

  return programmes
    .sort((left, right) => left.start - right.start || left.stop - right.stop)
    .filter((programme, index, all) => index === 0
      || programme.start !== all[index - 1].start
      || programme.title !== all[index - 1].title);
}

export function getShanghaiDateKey(timestampMs: number) {
  const shanghai = new Date(timestampMs + SHANGHAI_OFFSET_MS);
  return [
    shanghai.getUTCFullYear(),
    String(shanghai.getUTCMonth() + 1).padStart(2, '0'),
    String(shanghai.getUTCDate()).padStart(2, '0'),
  ].join('');
}

export function getYangshipinGuideDays(nowMs = Date.now()): YangshipinGuideDay[] {
  const shanghai = new Date(nowMs + SHANGHAI_OFFSET_MS);
  const midnightUtc = Date.UTC(
    shanghai.getUTCFullYear(),
    shanghai.getUTCMonth(),
    shanghai.getUTCDate()
  );
  const midnight = midnightUtc - SHANGHAI_OFFSET_MS;

  return [-2, -1, 0, 1, 2, 3, 4].map((offset) => {
    const timestamp = midnight + offset * DAY_MS;
    const shanghaiDay = new Date(timestamp + SHANGHAI_OFFSET_MS);
    return {
      dateKey: getShanghaiDateKey(timestamp),
      timestamp,
      label: RELATIVE_DAY_LABELS[offset] ?? WEEKDAYS[shanghaiDay.getUTCDay()],
      weekday: WEEKDAYS[shanghaiDay.getUTCDay()],
      isToday: offset === 0,
    };
  });
}

export function getCurrentProgramme(programmes: YangshipinProgramme[], nowMs = Date.now()) {
  return programmes.find((programme) => programme.start <= nowMs && programme.stop > nowMs) ?? null;
}

async function fetchProgrammeBytes(url: string, signal?: AbortSignal) {
  if (signal?.aborted) {
    const error = new Error('请求已取消');
    error.name = 'AbortError';
    throw error;
  }
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 10000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/x-protobuf, */*' },
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`节目单请求失败：HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > MAX_PROGRAMME_BYTES) throw new Error('节目单数据过大');
    return new Uint8Array(buffer);
  } catch (error) {
    if (timedOut) throw new Error('节目单请求超时，请稍后重试');
    if (isAbortError(error)) throw error;
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

type CntvEpgResponse = {
  data?: Record<string, { list?: { title?: string; startTime?: number; endTime?: number }[] }>;
};

async function fetchCntvFallback(siteId: string, dateKey: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ serviceId: 'tvcctv', c: siteId, d: dateKey });
  const response = await fetchJsonWithTimeout<CntvEpgResponse>(
    `https://api.cntv.cn/epg/getEpgInfoByChannelNew?${params.toString()}`,
    { signal },
    10000
  );
  return (response.data?.[siteId]?.list ?? [])
    .map((item) => ({
      title: item.title?.trim() ?? '',
      start: Number(item.startTime) * 1000,
      stop: Number(item.endTime) * 1000,
    }))
    .filter((item) => item.title && item.start > 0 && item.stop > item.start)
    .sort((left, right) => left.start - right.start);
}

export async function fetchYangshipinProgrammes(
  channelUrl: string,
  dateKey = getShanghaiDateKey(Date.now()),
  options: { signal?: AbortSignal; force?: boolean } = {}
) {
  if (!isYangshipinChannelUrl(channelUrl)) throw new Error('不是有效的央视频频道地址');
  const channel = getYangshipinChannel(channelUrl);
  if (!channel) throw new Error('未知的央视频频道');
  if (!/^\d{8}$/.test(dateKey)) throw new Error('节目单日期格式无效');

  const cacheKey = `${channel.livePid}:${dateKey}`;
  const cached = programmeCache.get(cacheKey);
  if (!options.force && cached && cached.expiresAt > Date.now()) return cached.programmes;

  const bytes = await fetchProgrammeBytes(`${EPG_API_BASE}${channel.livePid}/${dateKey}`, options.signal);
  let programmes = bytes ? decodeYangshipinProgrammes(bytes) : [];
  const fallbackSiteId = CNTV_FALLBACK_SITE_IDS[channel.id];
  if (programmes.length === 0 && fallbackSiteId) {
    programmes = await fetchCntvFallback(fallbackSiteId, dateKey, options.signal);
  }
  const isPast = dateKey < getShanghaiDateKey(Date.now());
  programmeCache.set(cacheKey, {
    programmes,
    expiresAt: Date.now() + (isPast ? PAST_CACHE_TTL_MS : CACHE_TTL_MS),
  });
  return programmes;
}

export function clearYangshipinProgrammeCache() {
  programmeCache.clear();
}
