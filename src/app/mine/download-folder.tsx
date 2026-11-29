import { DownloadItem } from '@/components/movie/download-item';
import { ScreenHeader } from '@/components/screen-header';
import { ListSkeleton } from '@/components/skeletons/page-skeletons';
import { useAppDialog } from '@/context/app-dialog-context';
import { useDownloads } from '@/context/download-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { DownloadRecord } from '@/models/download';
import { downloadFolderKey } from '@/utils/media-groups';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pause, Play, Trash2 } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

export default function DownloadFolderScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ key?: string; title?: string }>();
  const palette = useScreenPalette();
  const dialog = useAppDialog();
  const {
    downloads,
    isHydrating,
    pauseDownload,
    resumeDownload,
    cancelDownload,
  } = useDownloads();
  const folderKey = firstParam(params.key) ?? '';
  const title = firstParam(params.title) ?? '下载剧集';

  const folderDownloads = useMemo(() => {
    return downloads.filter((item) => downloadFolderKey(item) === folderKey);
  }, [downloads, folderKey]);
  const [batchBusy, setBatchBusy] = useState(false);

  const handlePlay = useCallback((record: DownloadRecord) => {
    router.push({
      pathname: '/player',
      params: {
        url: record.destPath,
        title: `${record.vodName} - ${record.episodeName}`,
        vodName: record.vodName,
        episodeName: record.episodeName,
      },
    });
  }, [router]);

  const runBatch = useCallback(async (
    records: DownloadRecord[],
    action: (id: string) => Promise<void>
  ) => {
    if (batchBusy || records.length === 0) return;
    setBatchBusy(true);
    try {
      for (const record of records) await action(record.id);
    } finally {
      setBatchBusy(false);
    }
  }, [batchBusy]);

  const handlePauseAll = useCallback(() => {
    void runBatch(
      folderDownloads.filter((item) => item.state === 'queued' || item.state === 'active' || item.state === 'recovering' || item.state === 'idle'),
      pauseDownload
    );
  }, [folderDownloads, pauseDownload, runBatch]);

  const handleResumeAll = useCallback(() => {
    void runBatch(
      folderDownloads.filter((item) => item.state === 'paused' || item.state === 'error'),
      resumeDownload
    );
  }, [folderDownloads, resumeDownload, runBatch]);

  const handleClear = useCallback(() => {
    if (folderDownloads.length === 0) return;
    void dialog.confirm({
      title: '清空下载',
      message: `确定删除「${title}」下的 ${folderDownloads.length} 个下载任务吗？`,
      confirmText: '清空',
      cancelText: '取消',
      destructive: true,
      onConfirm: async () => {
        for (const item of folderDownloads) await cancelDownload(item.id);
      },
    });
  }, [cancelDownload, dialog, folderDownloads, title]);

  const renderItem = ({ item }: { item: DownloadRecord }) => (
    <DownloadItem
      record={item}
      onPause={pauseDownload}
      onResume={resumeDownload}
      onCancel={cancelDownload}
      onPlay={handlePlay}
    />
  );

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader
        title={title}
        subtitle={isHydrating ? undefined : `${folderDownloads.length} 集下载`}
        right={!isHydrating && folderDownloads.length > 0 ? (
          <View style={styles.headerActions}>
            <Pressable
              style={[styles.headerAction, batchBusy && styles.disabled]}
              onPress={handlePauseAll}
              disabled={batchBusy || !folderDownloads.some((item) => item.state === 'queued' || item.state === 'active' || item.state === 'recovering' || item.state === 'idle')}
              hitSlop={8}>
              <Pause size={16} color={palette.secondaryText} strokeWidth={1.8} />
            </Pressable>
            <Pressable
              style={[styles.headerAction, batchBusy && styles.disabled]}
              onPress={handleResumeAll}
              disabled={batchBusy || !folderDownloads.some((item) => item.state === 'paused' || item.state === 'error')}
              hitSlop={8}>
              <Play size={16} color={palette.secondaryText} strokeWidth={1.8} />
            </Pressable>
            <Pressable onPress={handleClear} hitSlop={8}>
              <Trash2 size={17} color={palette.secondaryText} strokeWidth={1.8} />
            </Pressable>
          </View>
        ) : null}
      />
      {isHydrating ? (
        <ListSkeleton rows={3} variant="download" contentContainerStyle={styles.listContent} />
      ) : folderDownloads.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: palette.secondaryText }]}>暂无下载剧集</Text>
        </View>
      ) : (
        <FlashList
          data={folderDownloads}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerAction: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.35,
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
});
