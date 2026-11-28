import { describe, expect, it } from 'vitest';
import { shouldBlockAppUse } from './app-update-policy';

describe('shouldBlockAppUse', () => {
  it('blocks the app for forced updates', () => {
    expect(shouldBlockAppUse(true)).toBe(true);
  });

  it('keeps normal updates dismissible', () => {
    expect(shouldBlockAppUse(false)).toBe(false);
  });
});
