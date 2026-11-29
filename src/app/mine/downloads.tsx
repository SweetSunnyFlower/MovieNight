import { DownloadFolderItem } from '@/components/movie/download-folder-item';
import { ScreenHeader } from '@/components/screen-header';
import { ListSkeleton } from '@/components/skeletons/page-skeletons';
import { useAppDialog } from '@/context/app-dialog-context';
import { useDownloads } from '@/context/download-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { DownloadRecord } from '@/models/download';
import { groupDownloadFolders, type DownloadFolderGroup } from '@/utils/media-groups';
import { Directory, File, Paths } from 'expo-file-system';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { Pause, Play, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

function formatBytes(value: number) {
  if (!value) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function getDownloadStorageBytes(record: DownloadRecord) {
  try {
    if (record.downloadType === 'hls' && record.hlsDirPath) {
      return Math.max(0, new Directory(record.hlsDirPath).size ?? 0);
    }
    return Math.max(0, new File(record.destPath).size ?? 0);
  } catch {
    return 0;
  }
}

function calculateDownloadsStorage(records: DownloadRecord[]) {
  return records.reduce((total, record) => total + getDownloadStorageBytes(record), 0);
}

export default function MyDownloadsScreen() {
  const router = useRouter();
  const palette = useScreenPalette();
  const dialog = useAppDialog();
  const {
    downloads,
    isHydrating,
    pauseAllDownloads,
    resumeAllDownloads,
    clearCompletedDownloads,
  } = useDownloads();
  const [availableDiskSpace] = useState<number | null>(() => {
    try {
      const value = Paths.availableDiskSpace;
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  });
  const [batchBusy, setBatchBusy] = useState(false);
  const [occupiedBytes, setOccupiedBytes] = useState<number | null>(null);
  const downloadsRef = useRef(downloads);
  const folders = useMemo(() => groupDownloadFolders(downloads), [downloads]);
  const storageKey = useMemo(
    () => downloads
      .map((record) => [record.id, record.state, record.downloadType, record.hlsDirPath, record.destPath].join('\u0000'))
      .join('\u0001'),
    [downloads]
  );

  useEffect(() => {
    downloadsRef.current = downloads;
  }, [downloads]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const total = calculateDownloadsStorage(downloadsRef.current);
      if (!cancelled) setOccupiedBytes(total);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [storageKey]);

  const stats = useMemo(() => ({
    active: downloads.filter((item) => item.state === 'active' || item.state === 'recovering').length,
    queued: downloads.filter((item) => item.state === 'queued').length,
    completed: downloads.filter((item) => item.state === 'completed').length,
    paused: downloads.filter((item) => item.state === 'paused').length,
    error: downloads.filter((item) => item.state === 'error').length,
  }), [downloads]);

  const handleOpenFolder = useCallback((group: DownloadFolderGroup) => {
    router.push({
      pathname: '/mine/download-folder',
      params: {
        key: group.key,
        title: group.vodName,
      },
    });
  }, [router]);

  const runBatchAction = useCallback(async (action: () => Promise<void>) => {
    if (batchBusy) return;
    setBatchBusy(true);
    try {
      await action();
    } finally {
      setBatchBusy(false);
    }
  }, [batchBusy]);

  const handleClearCompleted = useCallback(async () => {
    if (stats.completed === 0) return;
    const confirmed = await dialog.confirm({
      title: '清理已完成下载',
      message: `确定删除 ${stats.completed} 个已完成任务及其本地文件吗？`,
      confirmText: '清理',
      cancelText: '取消',
      destructive: true,
    });
    if (confirmed) await runBatchAction(clearCompletedDownloads);
  }, [clearCompletedDownloads, dialog, runBatchAction, stats.completed]);

  const renderItem = ({ item }: { item: DownloadFolderGroup }) => (
    <DownloadFolderItem group={item} onPress={handleOpenFolder} />
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader title="我的下载" subtitle={isHydrating ? undefined : `${downloads.length} 个任务`} />
      {isHydrating ? null : (
        <>
          <Text style={[styles.summary, { color: palette.secondaryText }]} numberOfLines={1}>
            下载中 {stats.active} · 排队中 {stats.queued} · 已完成 {stats.completed} · 已暂停 {stats.paused} · 失败 {stats.error}
          </Text>
          <View style={styles.storageRow}>
            <View style={styles.storageItem}>
              <Text style={[styles.storageLabel, { color: palette.secondaryText }]}>已占用</Text>
              <Text style={[styles.storageValue, { color: palette.text }]}>
                {occupiedBytes === null ? '计算中…' : formatBytes(occupiedBytes)}
              </Text>
            </View>
            {availableDiskSpace !== null ? (
              <View style={styles.storageItem}>
                <Text style={[styles.storageLabel, { color: palette.secondaryText }]}>设备可用</Text>
                <Text style={[styles.storageValue, { color: palette.text }]}>{formatBytes(availableDiskSpace)}</Text>
              </View>
            ) : null}
          </View>
          {downloads.length > 0 ? (
            <View style={styles.batchRow}>
              <BatchButton
                icon={Pause}
                label="全部暂停"
                disabled={batchBusy || (stats.active === 0 && stats.queued === 0)}
                color={palette.text}
                onPress={() => void runBatchAction(pauseAllDownloads)}
              />
              <BatchButton
                icon={Play}
                label="继续任务"
                disabled={batchBusy || (stats.paused === 0 && stats.error === 0)}
                color={palette.text}
                onPress={() => void runBatchAction(resumeAllDownloads)}
              />
              <BatchButton
                icon={Trash2}
                label="清理完成"
                disabled={batchBusy || stats.completed === 0}
                color={palette.error}
                onPress={() => void handleClearCompleted()}
              />
            </View>
          ) : null}
        </>
      )}
      {isHydrating ? (
        <ListSkeleton rows={4} variant="download" contentContainerStyle={styles.listContent} />
      ) : downloads.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: palette.secondaryText }]}>暂无下载内容</Text>
          <Text style={[styles.emptyHint, { color: palette.secondaryText }]}>在影视详情页点击下载按钮即可开始</Text>
        </View>
      ) : (
        <FlashList
          data={folders}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

function BatchButton({
  icon: Icon,
  label,
  disabled,
  color,
  onPress,
}: {
  icon: typeof Pause;
  label: string;
  disabled: boolean;
  color: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.batchButton, { borderColor: color }, disabled && styles.batchButtonDisabled, pressed && !disabled && styles.batchButtonPressed]}
      disabled={disabled}
      onPress={onPress}>
      <Icon size={14} color={color} strokeWidth={1.8} />
      <Text style={[styles.batchText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  summary: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  storageRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    gap: 24,
  },
  storageItem: {
    gap: 2,
  },
  storageLabel: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  storageValue: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
  },
  batchRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    gap: 8,
  },
  batchButton: {
    minHeight: 32,
    paddingHorizontal: 9,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  batchButtonDisabled: {
    opacity: 0.34,
  },
  batchButtonPressed: {
    opacity: 0.65,
  },
  batchText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
  },
  listContent: {
    paddingBottom: 136,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  emptyHint: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
});
