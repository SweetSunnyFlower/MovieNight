import { describe, expect, it } from 'vitest';
import { scopedSpaceId } from './space';

describe('scopedSpaceId', () => {
  it('keeps normal-space ids unchanged', () => {
    expect(scopedSpaceId('normal', 'site::7')).toBe('site::7');
  });

  it('prefixes hidden-space ids', () => {
    expect(scopedSpaceId('hidden', 'site::7')).toBe('hidden::site::7');
  });
});
