import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOnlineSiteSources } from './site-sources';

describe('fetchOnlineSiteSources', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the selected category from SQLite with one request and no refresh', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      category: 'x',
      source: 'https://www.zzzypro.com',
      fetchedAt: '2026-11-28T08:00:00Z',
      items: [],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchOnlineSiteSources('x', new AbortController().signal);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toMatch(/\/api\/site-sources\?category=x$/);
    expect(url).not.toContain('refresh');
    expect(init?.method ?? 'GET').toBe('GET');
  });
});
