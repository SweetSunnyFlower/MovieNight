import { describe, expect, it } from 'vitest';
import { normalizeHttpUrl } from './http-url';

describe('normalizeHttpUrl', () => {
  it('keeps absolute HTTP and HTTPS URLs', () => {
    expect(normalizeHttpUrl('https://site.example/detail/1')).toBe('https://site.example/detail/1');
    expect(normalizeHttpUrl(' http://site.example ')).toBe('http://site.example/');
  });

  it('rejects text that cannot safely be used as a request header', () => {
    expect(normalizeHttpUrl('吉吉资源影视采集，每日更新内容。')).toBe('');
    expect(normalizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(normalizeHttpUrl()).toBe('');
  });
});
