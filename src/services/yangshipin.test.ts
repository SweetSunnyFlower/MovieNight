import { afterEach, describe, expect, it, vi } from 'vitest';
import { YANGSHIPIN_CHANNELS, yangshipinChannelUrl } from '@/constants/yangshipin';
import {
  clearYangshipinResolutionCache,
  generateYangshipinCKey,
  resolveYangshipinChannel,
} from './yangshipin';

function deterministicWords() {
  let state = 0x12345678;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
}

describe('Yangshipin native resolver', () => {
  afterEach(() => {
    clearYangshipinResolutionCache();
    vi.unstubAllGlobals();
  });

  it('generates the signed client key expected by the live-info protocol', () => {
    expect(generateYangshipinCKey('2024078201', 1798722260, deterministicWords())).toEqual({
      cKey: '--01Jcbkevjrc6yPzHJJDuqbfY3bMt-1APh_U949R4b2xxpzYv6Yc6YcOb4b4e4IYTpYqSqj6bHOZFaZUAJqoF6MPRsf7zFGohAsZBsNPAr2u6BV4IT8wX3eGZ_aA3nc-LXuQv0bt4r92L72FomHH8MDGOdayf8meu7qyOphHM9kUNVyw9L5X5griDvPddpIojXKWANiL9aUsMW4wq2RfY7mI9XVhYWYa5gupjjBzjMZnb7pSM_bG8-7V8ZPQsA_zIc4D2xvT7cGoKOCZdzzY-IODVpMDNQDpoNRSWodA2SphRMjTktJy6Hr8f4K5r78bpNZPrJymGy1CVjVlx3FCnJu9ZlJ8QDJG8gCkRFkGrpN703G6zMVwSql2-w6pBFyyj1xZ8jvLxF0t5fNRjxEW_Xe6zx5FeF0FMWMkBymqqFq_Ok4P2UCS7b0t-QzYZpZzf3J5ERoHyMpIvgQEpq4URXhRudipMA',
      guid: '7a1cbe50f29436d87a1cbe50f29436d8',
    });
  });

  it('exposes a unique, stable URL for every bundled public channel', () => {
    expect(YANGSHIPIN_CHANNELS).toHaveLength(63);
    expect(YANGSHIPIN_CHANNELS.filter((channel) => channel.group === '央视')).toHaveLength(30);
    expect(YANGSHIPIN_CHANNELS.filter((channel) => channel.group === '卫视')).toHaveLength(33);
    const urls = YANGSHIPIN_CHANNELS.map((channel) => yangshipinChannelUrl(channel.id));
    expect(new Set(urls).size).toBe(YANGSHIPIN_CHANNELS.length);
    expect(urls.every((url) => url.startsWith('yangshipin://channel/'))).toBe(true);
  });

  it('resolves, upgrades and caches a playable HLS URL', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      iretcode: 0,
      playurl: 'http://hlslive-tx-cdn.ysp.cctv.cn/example/playlist.m3u8?token=ok',
      vkey_renew_interval: 14400,
      http_header: { UID: 'cdn-uid-123', 'User-Agent': 'ignored-source-agent' },
      backurl_list: [{ url: 'http://bktlivecloud-cdn.ysp.cctv.cn/example/playlist.m3u8?token=backup' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const channelUrl = yangshipinChannelUrl('cctv1');
    const first = await resolveYangshipinChannel(channelUrl);
    const cached = await resolveYangshipinChannel(channelUrl);

    expect(first.url).toBe('https://bktlivecloud-cdn.ysp.cctv.cn/example/playlist.m3u8?token=backup');
    expect(first.headers).toEqual({ 'Accept-Encoding': 'identity' });
    expect(first.expiresAt - Date.now()).toBeGreaterThan(14_000_000);
    expect(cached.url).toBe(first.url);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestUrl).toContain('https://bkliveinfo.ysp.cctv.cn/?');
    expect(requestUrl).toContain('cnlid=2024078201');
    expect(requestUrl).toContain('cKey=--01');

    await resolveYangshipinChannel(channelUrl, { force: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports an account-gated channel without exposing an unusable URL', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      iretcode: 25,
      errinfo: '无登录信息',
    }), { status: 200 })));

    await expect(resolveYangshipinChannel(yangshipinChannelUrl('cctv1')))
      .rejects.toThrow('该频道当前需要登录后观看');
  });
});
