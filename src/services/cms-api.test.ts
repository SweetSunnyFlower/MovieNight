import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEpisodes, searchVod } from './cms-api';

describe('parseEpisodes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps only m3u8 episodes and preserves source index', () => {
    const result = parseEpisodes(
      '第1集$https://cdn.example/1.m3u8#第2集$https://cdn.example/2.mp4',
      '主线',
      'https://site.example'
    );

    expect(result).toEqual([
      expect.objectContaining({
        name: '第1集',
        kind: 'm3u8',
        source: '主线',
        sourceIndex: 0,
      }),
    ]);
  });

  it('keeps source names aligned when a middle play group is empty', () => {
    const result = parseEpisodes(
      '第1集$https://a.example/1.m3u8$$$$$$第1集$https://c.example/1.m3u8',
      '线A$$$线B$$$线C'
    );

    expect(result).toEqual([
      expect.objectContaining({ source: '线A', sourceIndex: 0 }),
      expect.objectContaining({ source: '线C', sourceIndex: 1 }),
    ]);
  });

  it('surfaces HTTP errors instead of returning an empty result list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));

    await expect(searchVod('https://site.example', '测试')).rejects.toThrow('搜索失败');
  });

  it('rethrows abort errors unchanged so callers can detect cancellation', async () => {
    const abortError = new DOMException('Aborted', 'AbortError');
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw abortError;
    }));

    await expect(searchVod('https://site.example', '测试')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('preserves CMS vod IDs larger than the JavaScript safe integer limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '{"code":1,"msg":"数据列表","page":"1","pagecount":1,"limit":"20","total":1,"list":[{"vod_id":647971966203986181,"vod_name":"永不失联的通讯班","vod_pic":"","vod_year":"2026","vod_area":"","vod_remarks":"","type_name":"内地剧"}]}',
      {
      status: 200,
      headers: { 'content-type': 'application/json' },
      },
    )));

    const result = await searchVod('https://site.example', '永不');

    expect(result.list[0].vod_id).toBe('647971966203986181');
  });
});
