import { describe, expect, it } from 'vitest';
import {
  selectSiteSourcesForImport,
  siteSourceCategoryForSpace,
} from './site-auto-import';

describe('site auto import', () => {
  it('imports every parsed site regardless of availability', () => {
    const sites = selectSiteSourcesForImport([
      { id: '1', name: 'A', rootUrl: '', apiBase: 'https://a.example/', description: '', availability: 'unknown' },
      { id: '2', name: 'B', rootUrl: '', apiBase: 'https://b.example/', description: '', availability: 'available' },
      { id: '3', name: 'C', rootUrl: '', apiBase: 'https://c.example/', description: '', availability: 'unavailable' },
      { id: '4', name: 'empty', rootUrl: '', apiBase: '', description: '', availability: 'unknown' },
    ], new Set());

    expect(sites.map((site) => site.name)).toEqual(['A', 'B', 'C']);
  });

  it('deduplicates existing and repeated API addresses', () => {
    const sites = selectSiteSourcesForImport([
      { id: '1', name: 'A', rootUrl: '', apiBase: 'https://a.example/', description: '', availability: 'unknown' },
      { id: '2', name: 'A duplicate', rootUrl: '', apiBase: 'https://a.example/', description: '', availability: 'unknown' },
      { id: '3', name: 'Existing', rootUrl: '', apiBase: 'https://existing.example/', description: '', availability: 'unknown' },
    ], new Set(['https://existing.example/']));

    expect(sites.map((site) => site.name)).toEqual(['A']);
  });

  it('uses video sources in normal space and x sources in hidden space', () => {
    expect(siteSourceCategoryForSpace('normal')).toBe('video');
    expect(siteSourceCategoryForSpace('hidden')).toBe('x');
  });
});
