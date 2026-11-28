import { describe, expect, it } from 'vitest';
import { PREDEFINED_SITES, RETIRED_SITE_URLS } from './sites';

const WORKING_SITE_URLS = [
  'https://api.ffzyapi.com',
  'https://ffzy5.tv',
  'https://www.ffzy.tv',
  'https://www.mdzyapi.com',
];

describe('predefined CMS sites', () => {
  it('uses a verified working site as the default', () => {
    expect(PREDEFINED_SITES[0]?.url).toBe('https://api.ffzyapi.com');
  });

  it('keeps only verified working sites', () => {
    expect(PREDEFINED_SITES.map((site) => site.url)).toEqual(WORKING_SITE_URLS);
  });

  it('does not keep retired sites in the predefined list', () => {
    const activeUrls = new Set(PREDEFINED_SITES.map((site) => site.url));
    for (const retiredUrl of RETIRED_SITE_URLS) {
      expect(activeUrls.has(retiredUrl)).toBe(false);
    }
  });
});
