import { describe, expect, it } from 'vitest';
import { CMS_ENDPOINTS, resolveCmsBaseUrl } from './api';

describe('resolveCmsBaseUrl', () => {
  it('keeps the legacy path for a site root URL', () => {
    expect(resolveCmsBaseUrl('https://360zy.com')).toBe(
      'https://360zy.com/api.php/provide/vod/'
    );
  });

  it('uses a complete imported API base', () => {
    expect(resolveCmsBaseUrl('https://api.juliang.live/api/provide/vod/?ac=list')).toBe(
      'https://api.juliang.live/api/provide/vod/'
    );
  });

  it('builds endpoints from a complete API base', () => {
    expect(CMS_ENDPOINTS.categories('https://api.juliang.live/api/provide/vod/')).toBe(
      'https://api.juliang.live/api/provide/vod/?ac=list'
    );
  });
});
