import {
  APP_SKIN_BLACK_GOLD,
  APP_SKIN_BLUE_GOLD,
  APP_SKIN_DEFAULT,
  APP_SKIN_ORANGE_RED,
  APP_SKIN_PURPLE_GOLD,
  APP_THEME_DARK,
  APP_THEME_LIGHT,
  APP_THEME_SYSTEM,
  type AppSkinPreference,
  type AppThemePreference,
} from '@/constants/app-settings';
import { SKINS, type AppColorScheme, type Palette } from '@/constants/theme';

const SKIN_VALUES = [
  APP_SKIN_DEFAULT,
  APP_SKIN_BLACK_GOLD,
  APP_SKIN_ORANGE_RED,
  APP_SKIN_BLUE_GOLD,
  APP_SKIN_PURPLE_GOLD,
] as const;

export function normalizeColorScheme(
  scheme: AppColorScheme | 'unspecified' | null | undefined
): AppColorScheme {
  return scheme === APP_THEME_DARK ? APP_THEME_DARK : APP_THEME_LIGHT;
}

export function normalizeThemePreference(value?: string | null): AppThemePreference {
  if (value === APP_THEME_LIGHT || value === APP_THEME_DARK || value === APP_THEME_SYSTEM) {
    return value;
  }
  return APP_THEME_SYSTEM;
}

export function normalizeSkinPreference(value?: string | null): AppSkinPreference {
  return SKIN_VALUES.includes(value as AppSkinPreference)
    ? (value as AppSkinPreference)
    : APP_SKIN_DEFAULT;
}

export function resolveThemeName(
  preference: AppThemePreference,
  systemThemeName: AppColorScheme
): AppColorScheme {
  if (preference === APP_THEME_LIGHT || preference === APP_THEME_DARK) return preference;
  return systemThemeName;
}

export function resolvePalette(
  skin: AppSkinPreference,
  themeName: AppColorScheme
): Palette {
  return SKINS[skin][themeName];
}
