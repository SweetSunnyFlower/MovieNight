import { UpdateDownloadProgressModal } from '@/components/update-download-progress-modal';
import { useAppDialog } from '@/context/app-dialog-context';
import type { AppVersionUpdateInfo } from '@/models/app-version';
import { downloadAndInstallApk } from '@/services/apk-update-service';
import { checkAppVersionUpdate, getCurrentAppVersion } from '@/services/app-version-service';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shouldBlockAppUse } from '@/utils/app-update-policy';
import { useThemeName } from '@/hooks/use-theme';

const FORCE_UPDATE_DIALOG_HEIGHT = Math.min(520, Dimensions.get('window').height * 0.72);

function getUpdateMessage(latestVersion: string, releaseNotes?: string) {
  const currentVersion = getCurrentAppVersion();
  const lines = [`当前版本：${currentVersion}`, `最新版本：${latestVersion}`];

  if (releaseNotes) {
    lines.push('', releaseNotes);
  }

  return lines.join('\n');
}

function getInstallErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return `更新包下载或安装失败，请确认服务已启动、更新包地址可访问，并允许本应用安装未知来源应用。\n\n${message}`;
}

export function AppVersionUpdateChecker() {
  const dialog = useAppDialog();
  const isDark = useThemeName() === 'dark';
  const palette = isDark ? darkPalette : lightPalette;
  const checkedRef = useRef(false);
  const mountedRef = useRef(true);
  const installingRef = useRef(false);
  const [downloadVisible, setDownloadVisible] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [blockingUpdate, setBlockingUpdate] = useState<AppVersionUpdateInfo | null>(null);
  const [blockingError, setBlockingError] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const installUpdate = useCallback(async (updateInfo: AppVersionUpdateInfo) => {
    if (installingRef.current) return;
    installingRef.current = true;
    setBlockingError('');
    setDownloadProgress(null);
    setDownloadVisible(true);
    try {
      await downloadAndInstallApk(updateInfo.updateUrl, {
        version: updateInfo.latestVersion,
        expectedSize: updateInfo.size,
        expectedMd5: updateInfo.md5,
        onProgress: ({ progress }) => {
          if (mountedRef.current) {
            setDownloadProgress(progress);
          }
        },
      });
    } catch (error) {
      console.error('[AppVersion] Install update failed:', error);
      if (mountedRef.current) {
        const message = getInstallErrorMessage(error);
        if (shouldBlockAppUse(updateInfo.forceUpdate)) {
          setBlockingError(message);
        } else {
          await dialog.alert('更新失败', message);
        }
      }
    } finally {
      installingRef.current = false;
      if (mountedRef.current) {
        setDownloadVisible(false);
        setDownloadProgress(null);
      }
    }
  }, [dialog]);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;
    if (Platform.OS !== 'android') return;

    let isMounted = true;

    async function checkUpdate() {
      const updateInfo = await checkAppVersionUpdate();
      if (!isMounted || !updateInfo) return;

      if (shouldBlockAppUse(updateInfo.forceUpdate)) {
        setBlockingUpdate(updateInfo);
        return;
      }

      await dialog.showDialog({
        title: '发现新版本',
        message: getUpdateMessage(updateInfo.latestVersion, updateInfo.releaseNotes),
        cancelable: true,
        scrollable: true,
        buttons: [
          { text: '稍后再说', style: 'cancel' },
          { text: '立即更新', onPress: () => installUpdate(updateInfo) },
        ],
      });
    }

    checkUpdate().catch((error) => {
      console.error('[AppVersion] Check update failed:', error);
    });

    return () => {
      isMounted = false;
    };
  }, [dialog, installUpdate]);

  return (
    <>
      <UpdateDownloadProgressModal visible={downloadVisible} progress={downloadProgress} />
      <Modal
        transparent
        visible={Boolean(blockingUpdate) && !downloadVisible}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {}}>
        <View style={[styles.modalRoot, { backgroundColor: palette.backdrop }]}>
          <View
            style={[
              styles.card,
              styles.forceUpdateCard,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}>
            <Text style={[styles.title, { color: palette.text }]}>发现重要更新</Text>
            <ScrollView
              style={styles.contentScroll}
              contentContainerStyle={styles.contentScrollContent}
              nestedScrollEnabled
              showsVerticalScrollIndicator>
              <Text style={[styles.message, { color: palette.secondaryText }]}>
                {blockingUpdate
                  ? getUpdateMessage(blockingUpdate.latestVersion, blockingUpdate.releaseNotes)
                  : ''}
              </Text>
              {blockingError ? (
                <Text style={[styles.error, { color: palette.danger }]}>{blockingError}</Text>
              ) : null}
            </ScrollView>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: palette.text },
                pressed && styles.buttonPressed,
              ]}
              disabled={downloadVisible}
              onPress={() => {
                if (blockingUpdate) void installUpdate(blockingUpdate);
              }}>
              <Text style={[styles.buttonText, { color: palette.inverseText }]}>
                {downloadVisible ? '正在更新…' : blockingError ? '重试更新' : '立即更新'}
              </Text>
            </Pressable>
            <Text style={[styles.tip, { color: palette.secondaryText }]}>
              此版本必须安装后才能继续使用
            </Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

const lightPalette = {
  backdrop: 'rgba(0,0,0,0.58)',
  card: '#FFFFFF',
  text: '#111111',
  secondaryText: '#737373',
  border: '#E8E8E6',
  danger: '#B43A3A',
  inverseText: '#FAFAFA',
};

const darkPalette = {
  backdrop: 'rgba(0,0,0,0.72)',
  card: '#171717',
  text: '#FAFAFA',
  secondaryText: '#A3A3A3',
  border: '#2A2A2A',
  danger: '#E57373',
  inverseText: '#111111',
};

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 28,
    elevation: 8,
  },
  forceUpdateCard: {
    height: FORCE_UPDATE_DIALOG_HEIGHT,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '900',
    textAlign: 'center',
  },
  message: {
    marginTop: 12,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  contentScroll: {
    flex: 1,
    marginTop: 12,
  },
  contentScrollContent: {
    paddingBottom: 8,
  },
  error: {
    marginTop: 14,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  button: {
    minHeight: 46,
    marginTop: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  buttonPressed: {
    opacity: 0.72,
  },
  buttonText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  tip: {
    marginTop: 12,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    textAlign: 'center',
  },
});
