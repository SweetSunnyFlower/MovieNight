import { describe, expect, it, vi } from 'vitest';

vi.mock('@/global.css', () => ({}));
vi.mock('react-native', () => ({
  Platform: {
    select: (options: Record<string, unknown>) => options.default ?? options.ios,
  },
}));

import {
  APP_SKIN_BLACK_GOLD,
  APP_SKIN_BLUE_GOLD,
  APP_SKIN_DEFAULT,
  APP_SKIN_ORANGE_RED,
  APP_SKIN_PURPLE_GOLD,
  APP_THEME_DARK,
  APP_THEME_LIGHT,
  APP_THEME_SYSTEM,
} from '@/constants/app-settings';
import { Colors, SKINS } from '@/constants/theme';
import { normalizeSkinPreference, resolvePalette, resolveThemeName } from './app-theme';

const ALL_SKINS = [
  APP_SKIN_DEFAULT,
  APP_SKIN_BLACK_GOLD,
  APP_SKIN_ORANGE_RED,
  APP_SKIN_BLUE_GOLD,
  APP_SKIN_PURPLE_GOLD,
] as const;

describe('normalizeSkinPreference', () => {
  it('keeps every known skin', () => {
    for (const skin of ALL_SKINS) {
      expect(normalizeSkinPreference(skin)).toBe(skin);
    }
  });

  it('falls back to default', () => {
    expect(normalizeSkinPreference(undefined)).toBe(APP_SKIN_DEFAULT);
    expect(normalizeSkinPreference('')).toBe(APP_SKIN_DEFAULT);
    expect(normalizeSkinPreference('unknown')).toBe(APP_SKIN_DEFAULT);
  });
});

describe('resolveThemeName', () => {
  it('honors explicit modes', () => {
    expect(resolveThemeName(APP_THEME_LIGHT, 'dark')).toBe('light');
    expect(resolveThemeName(APP_THEME_DARK, 'light')).toBe('dark');
  });

  it('uses the system mode for system', () => {
    expect(resolveThemeName(APP_THEME_SYSTEM, 'light')).toBe('light');
    expect(resolveThemeName(APP_THEME_SYSTEM, 'dark')).toBe('dark');
  });
});

describe('resolvePalette', () => {
  it('keeps the default palettes identical to Colors', () => {
    expect(SKINS[APP_SKIN_DEFAULT].light).toEqual(Colors.light);
    expect(SKINS[APP_SKIN_DEFAULT].dark).toEqual(Colors.dark);
    expect(resolvePalette(APP_SKIN_DEFAULT, 'light')).toBe(Colors.light);
    expect(resolvePalette(APP_SKIN_DEFAULT, 'dark')).toBe(Colors.dark);
  });

  it('returns distinct light and dark variants for every skin', () => {
    for (const skin of ALL_SKINS) {
      expect(resolvePalette(skin, 'light')).toEqual(SKINS[skin].light);
      expect(resolvePalette(skin, 'dark')).toEqual(SKINS[skin].dark);
    }
  });

  it('provides every palette key for every skin and mode', () => {
    for (const skin of ALL_SKINS) {
      for (const mode of ['light', 'dark'] as const) {
        expect(Object.keys(resolvePalette(skin, mode)).sort()).toEqual(
          Object.keys(Colors.light).sort()
        );
      }
    }
  });
});
