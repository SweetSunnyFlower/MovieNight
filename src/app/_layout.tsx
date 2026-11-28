import '@/tasks/background-download-task';
import { AppVersionUpdateChecker } from '@/components/app-version-update-checker';
import { AppDialogProvider } from '@/context/app-dialog-context';
import { configureDownloadNotificationHandler } from '@/services/download-notification-service';
import { AppThemeProvider } from '@/context/app-theme-context';
import { DownloadProvider } from '@/context/download-context';
import { IptvProvider } from '@/context/iptv-context';
import { SiteProvider } from '@/context/site-context';
import { SpaceProvider } from '@/context/space-context';
import { UserDataProvider } from '@/context/user-data-context';
import { useTheme, useThemeName } from '@/hooks/use-theme';
import { migrateDb } from '@/services/database';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect, useMemo } from 'react';

configureDownloadNotificationHandler();

export default function RootLayout() {
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  return (
    <SQLiteProvider databaseName="movie.db" onInit={migrateDb}>
      <AppThemeProvider>
        <ThemedRoot />
      </AppThemeProvider>
    </SQLiteProvider>
  );
}

function ThemedRoot() {
  const themeName = useThemeName();
  const theme = useTheme();
  const navigationTheme = useMemo(() => {
    const base = themeName === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: themeName === 'dark',
      colors: {
        ...base.colors,
        primary: theme.primary,
        background: theme.background,
        card: theme.card,
        text: theme.text,
        border: theme.cardBorder,
        notification: theme.accent,
      },
    };
  }, [theme, themeName]);

  return (
    <ThemeProvider value={navigationTheme}>
      <AppDialogProvider>
        <AppVersionUpdateChecker />
        <SpaceProvider>
          <SiteProvider>
            <IptvProvider>
              <UserDataProvider>
                <DownloadProvider>
                  <Stack screenOptions={{ headerShown: false }}>
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="search" options={{ animation: 'none' }} />
                    <Stack.Screen name="aggregate-search" options={{ animation: 'none' }} />
                    <Stack.Screen name="detail" />
                    <Stack.Screen name="player" options={{ presentation: 'fullScreenModal', animation: 'none' }} />
                    <Stack.Screen name="live-player" options={{ presentation: 'fullScreenModal', animation: 'none', orientation: 'landscape' }} />
                    <Stack.Screen name="sites" />
                    <Stack.Screen name="live-sources" />
                    <Stack.Screen name="mine" />
                  </Stack>
                </DownloadProvider>
              </UserDataProvider>
            </IptvProvider>
          </SiteProvider>
        </SpaceProvider>
      </AppDialogProvider>
    </ThemeProvider>
  );
}
