import { afterEach, describe, expect, it, vi } from 'vitest';
import { yangshipinChannelUrl } from '@/constants/yangshipin';
import {
  clearYangshipinProgrammeCache,
  decodeYangshipinProgrammes,
  fetchYangshipinProgrammes,
  getCurrentProgramme,
  getShanghaiDateKey,
  getYangshipinGuideDays,
} from './yangshipin-epg';

function concat(...parts: Uint8Array[]) {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function varint(value: number) {
  const output: number[] = [];
  let remaining = value;
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) byte |= 0x80;
    output.push(byte);
  } while (remaining > 0);
  return Uint8Array.from(output);
}

function numberField(field: number, value: number) {
  return concat(varint(field * 8), varint(value));
}

function bytesField(field: number, value: Uint8Array) {
  return concat(varint(field * 8 + 2), varint(value.length), value);
}

function programme(title: string, start: number, stop: number) {
  return concat(
    numberField(1, 1),
    bytesField(2, new TextEncoder().encode(title)),
    numberField(3, start),
    numberField(4, stop),
    concat(varint(5 * 8 + 1), new Uint8Array(8)),
    concat(varint(6 * 8 + 5), new Uint8Array(4))
  );
}

describe('Yangshipin programme protobuf decoder', () => {
  it('decodes UTF-8 titles and ignores unknown protobuf fields', () => {
    const bytes = concat(
      numberField(1, 7),
      bytesField(2, programme('新闻联播', 200, 300)),
      concat(varint(3 * 8 + 1), new Uint8Array(8)),
      bytesField(2, programme('🎬 晚间新闻', 100, 200)),
      concat(varint(4 * 8 + 5), new Uint8Array(4))
    );

    expect(decodeYangshipinProgrammes(bytes)).toEqual([
      { title: '🎬 晚间新闻', start: 100_000, stop: 200_000 },
      { title: '新闻联播', start: 200_000, stop: 300_000 },
    ]);
  });

  it('skips programmes with missing titles or invalid time ranges', () => {
    const invalid = concat(
      bytesField(2, concat(numberField(3, 100), numberField(4, 200))),
      bytesField(2, programme('时长无效', 200, 100)),
      bytesField(2, programme('有效节目', 100, 200))
    );
    expect(decodeYangshipinProgrammes(invalid)).toEqual([
      { title: '有效节目', start: 100_000, stop: 200_000 },
    ]);
  });
});

describe('programme dates and current show', () => {
  it('builds seven Shanghai calendar days around today', () => {
    const days = getYangshipinGuideDays(Date.UTC(2026, 11, 31, 12, 0));
    expect(days.map((day) => day.dateKey)).toEqual([
      '20261229', '20261230', '20261231', '20270101', '20270102', '20270103', '20270104',
    ]);
    expect(days.map((day) => day.label)).toEqual(['前天', '昨天', '今天', '明天', '后天', '周日', '周一']);
    expect(days.filter((day) => day.isToday)).toHaveLength(1);
    expect(days[2].isToday).toBe(true);
  });

  it('uses Beijing midnight at the UTC date boundary', () => {
    const now = Date.UTC(2026, 11, 31, 16, 30);
    expect(getShanghaiDateKey(now)).toBe('20270101');
    const days = getYangshipinGuideDays(now);
    expect(days[2]).toMatchObject({ dateKey: '20270101', label: '今天', isToday: true });
    expect(days[0].dateKey).toBe('20261230');
  });

  it('finds the programme currently on air', () => {
    const list = [
      { title: '上一档', start: 1000, stop: 2000 },
      { title: '正在播', start: 2000, stop: 3000 },
    ];
    expect(getCurrentProgramme(list, 1999)?.title).toBe('上一档');
    expect(getCurrentProgramme(list, 2000)?.title).toBe('正在播');
    expect(getCurrentProgramme(list, 3000)).toBeNull();
  });
});

describe('fetchYangshipinProgrammes', () => {
  afterEach(() => {
    clearYangshipinProgrammeCache();
    vi.unstubAllGlobals();
  });

  it('requests the channel livePid and caches the decoded day', async () => {
    const bytes = bytesField(2, programme('东方新闻', 100, 200));
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(bytes, {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const channelUrl = yangshipinChannelUrl('dfws');
    const first = await fetchYangshipinProgrammes(channelUrl, '20261231');
    const cached = await fetchYangshipinProgrammes(channelUrl, '20261231');
    expect(first).toEqual([{ title: '东方新闻', start: 100_000, stop: 200_000 }]);
    expect(cached).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://capi.yangshipin.cn/api/yspepg/program/600002483/20261231');

    await fetchYangshipinProgrammes(channelUrl, '20261231', { force: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('treats a missing daily file as an empty schedule', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    await expect(fetchYangshipinProgrammes(yangshipinChannelUrl('gxpd'), '20261231')).resolves.toEqual([]);
  });

  it('uses the CNTV schedule when Jilin has no Yangshipin daily file', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).includes('capi.yangshipin.cn')) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify({
        data: {
          jilin: {
            list: [
              { title: '晚间节目', startTime: 200, endTime: 300 },
              { title: '电视剧', startTime: 100, endTime: 200 },
            ],
          },
        },
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const programmes = await fetchYangshipinProgrammes(yangshipinChannelUrl('jlws'), '20261231');
    expect(programmes.map((item) => item.title)).toEqual(['电视剧', '晚间节目']);
    expect(programmes[0]).toMatchObject({ start: 100_000, stop: 200_000 });
    expect(String(fetchMock.mock.calls[1][0])).toContain('c=jilin');
  });

  it('rejects HTTP failures and invalid dates', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('error', { status: 502 })));
    await expect(fetchYangshipinProgrammes(yangshipinChannelUrl('cctv1'), '20261231'))
      .rejects.toThrow('HTTP 502');
    await expect(fetchYangshipinProgrammes(yangshipinChannelUrl('cctv1'), 'bad'))
      .rejects.toThrow('日期格式无效');
  });
});
