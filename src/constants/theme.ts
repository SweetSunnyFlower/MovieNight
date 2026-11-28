/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';
import type { AppSkinPreference } from '@/constants/app-settings';

export const Colors = {
  light: {
    text: '#111111',
    background: '#F5F5F7',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#ECEEF2',
    textSecondary: '#6B7078',
    accent: '#E53935',
    primary: '#1976D2',
    card: '#FFFFFF',
    cardBorder: 'transparent',
    ratingHigh: '#E53935',
    ratingMid: '#FF9800',
    ratingLow: '#9E9E9E',
    progressTrack: '#E0E0E0',
    progressFill: '#4CAF50',
  },
  dark: {
    text: '#F7F7F8',
    background: '#111214',
    backgroundElement: '#24262B',
    backgroundSelected: '#30333A',
    textSecondary: '#B0B4BA',
    accent: '#EF5350',
    primary: '#42A5F5',
    card: '#1D1F24',
    cardBorder: 'transparent',
    ratingHigh: '#EF5350',
    ratingMid: '#FFA726',
    ratingLow: '#757575',
    progressTrack: '#333333',
    progressFill: '#66BB6A',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export type AppColorScheme = 'light' | 'dark';
export type Palette = { [Key in ThemeColor]: string };

export const SKINS: Record<AppSkinPreference, Record<AppColorScheme, Palette>> = {
  default: {
    light: Colors.light,
    dark: Colors.dark,
  },
  'black-gold': {
    light: {
      text: '#1A1710',
      background: '#F7F4EC',
      backgroundElement: '#FFFFFF',
      backgroundSelected: '#EFE7D6',
      textSecondary: '#6F6758',
      accent: '#A67C1A',
      primary: '#A67C1A',
      card: '#FFFFFF',
      cardBorder: '#E6DCC4',
      ratingHigh: '#B8891F',
      ratingMid: '#C99A3A',
      ratingLow: '#9A9385',
      progressTrack: '#E6DCC4',
      progressFill: '#A67C1A',
    },
    dark: {
      text: '#F5F0E6',
      background: '#0A0A0B',
      backgroundElement: '#171614',
      backgroundSelected: '#24211A',
      textSecondary: '#A79F90',
      accent: '#D8B45A',
      primary: '#D8B45A',
      card: '#171614',
      cardBorder: '#2C2820',
      ratingHigh: '#E8C76A',
      ratingMid: '#C9A54A',
      ratingLow: '#6E675B',
      progressTrack: '#2C2820',
      progressFill: '#D8B45A',
    },
  },
  'orange-red': {
    light: {
      text: '#24110A',
      background: '#FFF6F2',
      backgroundElement: '#FFFFFF',
      backgroundSelected: '#FFE4D9',
      textSecondary: '#7D5A4E',
      accent: '#D93A18',
      primary: '#D93A18',
      card: '#FFFFFF',
      cardBorder: '#F2CDBD',
      ratingHigh: '#D94A24',
      ratingMid: '#E07A3A',
      ratingLow: '#A3948C',
      progressTrack: '#F2CDBD',
      progressFill: '#D93A18',
    },
    dark: {
      text: '#FFF1EA',
      background: '#120906',
      backgroundElement: '#22110B',
      backgroundSelected: '#331811',
      textSecondary: '#C2A398',
      accent: '#FF5A36',
      primary: '#FF5A36',
      card: '#22110B',
      cardBorder: '#3B1C12',
      ratingHigh: '#FF8A5C',
      ratingMid: '#E8713F',
      ratingLow: '#7A5A4E',
      progressTrack: '#3B1C12',
      progressFill: '#FF5A36',
    },
  },
  'blue-gold': {
    light: {
      text: '#0D1830',
      background: '#F3F7FF',
      backgroundElement: '#FFFFFF',
      backgroundSelected: '#DCE7FF',
      textSecondary: '#5D6B85',
      accent: '#1F5FE0',
      primary: '#1F5FE0',
      card: '#FFFFFF',
      cardBorder: '#C9D8F2',
      ratingHigh: '#B58A1F',
      ratingMid: '#C49A3A',
      ratingLow: '#8B93A3',
      progressTrack: '#C9D8F2',
      progressFill: '#1F5FE0',
    },
    dark: {
      text: '#EEF3FF',
      background: '#070B14',
      backgroundElement: '#101827',
      backgroundSelected: '#18243A',
      textSecondary: '#93A2C0',
      accent: '#3D7BFF',
      primary: '#3D7BFF',
      card: '#101827',
      cardBorder: '#20304C',
      ratingHigh: '#D8B45A',
      ratingMid: '#A98C3E',
      ratingLow: '#5F6B80',
      progressTrack: '#20304C',
      progressFill: '#3D7BFF',
    },
  },
  'purple-gold': {
    light: {
      text: '#1B1029',
      background: '#FAF6FF',
      backgroundElement: '#FFFFFF',
      backgroundSelected: '#EADDFF',
      textSecondary: '#6C5D80',
      accent: '#7A3FE0',
      primary: '#7A3FE0',
      card: '#FFFFFF',
      cardBorder: '#DCCBEE',
      ratingHigh: '#B58A1F',
      ratingMid: '#C49A3A',
      ratingLow: '#8D8598',
      progressTrack: '#DCCBEE',
      progressFill: '#7A3FE0',
    },
    dark: {
      text: '#F4EEFF',
      background: '#0D0814',
      backgroundElement: '#1A1126',
      backgroundSelected: '#271838',
      textSecondary: '#A99ABF',
      accent: '#A66CFF',
      primary: '#A66CFF',
      card: '#1A1126',
      cardBorder: '#322148',
      ratingHigh: '#D8B45A',
      ratingMid: '#A98C3E',
      ratingLow: '#6B5F7A',
      progressTrack: '#322148',
      progressFill: '#A66CFF',
    },
  },
};

export const SKIN_LABELS: Record<AppSkinPreference, string> = {
  default: '默认',
  'black-gold': '黑金',
  'orange-red': '橙红',
  'blue-gold': '蓝金',
  'purple-gold': '紫金',
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
