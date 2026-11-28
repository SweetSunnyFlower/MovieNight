/**
 * Learn more about light and dark modes:
 * https://docs.expo.dev/guides/color-schemes/
 */

import type { Palette } from '@/constants/theme';
import { useAppTheme } from '@/context/app-theme-context';

export { normalizeColorScheme } from '@/utils/app-theme';

export function useThemeName() {
  return useAppTheme().themeName;
}

export function useTheme(): Palette {
  return useAppTheme().palette;
}

export function useSkinPreference() {
  return useAppTheme().skinPreference;
}

export type ScreenPalette = {
  background: string;
  card: string;
  text: string;
  inverseText: string;
  secondaryText: string;
  border: string;
  skeleton: string;
  segmentBackground: string;
  accent: string;
  primary: string;
  success: string;
  danger: string;
  error: string;
  destructive: string;
  track: string;
  backdrop: string;
  playerOverlay: string;
  ratingHigh: string;
  ratingMid: string;
  ratingLow: string;
};

export function useScreenPalette(): ScreenPalette {
  const { palette, themeName } = useAppTheme();
  const isDark = themeName === 'dark';

  return {
    background: palette.background,
    card: palette.card,
    text: palette.text,
    inverseText: isDark ? palette.background : '#FFFFFF',
    secondaryText: palette.textSecondary,
    border: palette.cardBorder,
    skeleton: palette.backgroundSelected,
    segmentBackground: palette.backgroundSelected,
    accent: palette.accent,
    primary: palette.primary,
    success: isDark ? '#81C784' : '#2E7D32',
    danger: palette.ratingHigh,
    error: palette.ratingHigh,
    destructive: palette.ratingHigh,
    track: palette.progressTrack,
    backdrop: 'rgba(0,0,0,0.58)',
    playerOverlay: 'rgba(0,0,0,0.72)',
    ratingHigh: palette.ratingHigh,
    ratingMid: palette.ratingMid,
    ratingLow: palette.ratingLow,
  };
}
