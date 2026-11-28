import {
  APP_SKIN_DEFAULT,
  APP_SKIN_SETTING_KEY,
  APP_THEME_SETTING_KEY,
  APP_THEME_SYSTEM,
  type AppSkinPreference,
  type AppThemePreference,
} from '@/constants/app-settings';
import type { AppColorScheme, Palette } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getAppSetting, setAppSetting } from '@/services/database';
import {
  normalizeColorScheme,
  normalizeSkinPreference,
  normalizeThemePreference,
  resolvePalette,
  resolveThemeName,
} from '@/utils/app-theme';
import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type AppThemeContextValue = {
  themePreference: AppThemePreference;
  skinPreference: AppSkinPreference;
  themeName: AppColorScheme;
  systemThemeName: AppColorScheme;
  palette: Palette;
  setThemePreference: (preference: AppThemePreference) => Promise<void>;
  setSkinPreference: (skin: AppSkinPreference) => Promise<void>;
};

const AppThemeContext = createContext<AppThemeContextValue | null>(null);

export { normalizeColorScheme } from '@/utils/app-theme';

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const systemThemeName = normalizeColorScheme(useColorScheme());
  const [themePreference, setThemePreferenceState] = useState<AppThemePreference>(APP_THEME_SYSTEM);
  const [skinPreference, setSkinPreferenceState] = useState<AppSkinPreference>(APP_SKIN_DEFAULT);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAppSetting(db, APP_THEME_SETTING_KEY),
      getAppSetting(db, APP_SKIN_SETTING_KEY),
    ]).then(([storedTheme, storedSkin]) => {
      if (cancelled) return;
      setThemePreferenceState(normalizeThemePreference(storedTheme));
      setSkinPreferenceState(normalizeSkinPreference(storedSkin));
    });
    return () => {
      cancelled = true;
    };
  }, [db]);

  const setThemePreference = useCallback(
    async (preference: AppThemePreference) => {
      setThemePreferenceState(preference);
      await setAppSetting(db, APP_THEME_SETTING_KEY, preference);
    },
    [db]
  );

  const setSkinPreference = useCallback(
    async (skin: AppSkinPreference) => {
      setSkinPreferenceState(skin);
      try {
        await setAppSetting(db, APP_SKIN_SETTING_KEY, skin);
      } catch {
        // Keep the in-memory selection for this session.
      }
    },
    [db]
  );

  const themeName = resolveThemeName(themePreference, systemThemeName);
  const palette = resolvePalette(skinPreference, themeName);
  const value = useMemo(
    () => ({
      themePreference,
      skinPreference,
      themeName,
      systemThemeName,
      palette,
      setThemePreference,
      setSkinPreference,
    }),
    [
      palette,
      setSkinPreference,
      setThemePreference,
      skinPreference,
      systemThemeName,
      themeName,
      themePreference,
    ]
  );

  return <AppThemeContext.Provider value={value}>{children}</AppThemeContext.Provider>;
}

export function useAppTheme() {
  const context = useContext(AppThemeContext);
  if (!context) {
    throw new Error('useAppTheme must be used within AppThemeProvider');
  }
  return context;
}
