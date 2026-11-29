import { WatchHistoryCard } from '@/components/movie/watch-history-card';
import { ScreenHeader } from '@/components/screen-header';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeletons/skeleton';
import { TagSelector } from '@/components/movie/tag-selector';
import { useAppDialog } from '@/context/app-dialog-context';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { LiveWatchHistoryRecord, WatchHistoryRecord } from '@/models/user-data';
import { normalizeImageUrl } from '@/utils/image-url';
import { watchProgressRatio } from '@/utils/watch-history';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

type HistoryTab = 'vod' | 'live';

type HistoryCardItem =
  | { kind: 'vod'; id: string; record: WatchHistoryRecord; updatedAt: number }
  | { kind: 'live'; id: string; record: LiveWatchHistoryRecord; updatedAt: number };

const TAB_LABELS = ['影视', '直播'];
const GRID_GAP = 12;
const PAGE_PADDING = 16;

export default function WatchHistoryScreen() {
  const router = useRouter();
  const palette = useScreenPalette();
  const dialog = useAppDialog();
  const { width: windowWidth } = useWindowDimensions();
  const {
    watchHistory,
    liveWatchHistory,
    deleteWatchHistory,
    deleteLiveWatchHistory,
    clearWatchHistory,
    clearLiveWatchHistory,
    isHydrating,
  } = useUserData();
  const [activeTab, setActiveTab] = useState<HistoryTab>('vod');
  const cardWidth = Math.max(120, (windowWidth - PAGE_PADDING * 2 - GRID_GAP) / 2);

  const items = useMemo<HistoryCardItem[]>(() => (
    activeTab === 'vod'
      ? watchHistory.map((record) => ({
          kind: 'vod' as const,
          id: record.id,
          record,
          updatedAt: record.updatedAt,
        }))
      : liveWatchHistory.map((record) => ({
          kind: 'live' as const,
          id: record.id,
          record,
          updatedAt: record.updatedAt,
        }))
  ), [activeTab, liveWatchHistory, watchHistory]);

  const openVod = useCallback((record: WatchHistoryRecord) => {
    router.push({
      pathname: '/player',
      params: {
        url: record.episodeUrl,
        title: `${record.vodName}${record.episodeName ? ` - ${record.episodeName}` : ''}`,
        vodId: record.vodId ? String(record.vodId) : '',
        siteUrl: record.siteUrl,
        detailUrl: record.detailUrl,
        episodeName: record.episodeName,
        vodName: record.vodName,
        sourceName: record.sourceName,
        sourceIndex: record.sourceIndex === null ? undefined : String(record.sourceIndex),
      },
    });
  }, [router]);

  const openLive = useCallback((record: LiveWatchHistoryRecord) => {
    router.push({
      pathname: '/live-player',
      params: {
        kind: record.kind,
        url: record.kind === 'm3u' ? record.channelUrl : '',
        channelId: record.kind === 'library' ? (record.channelId ?? '') : '',
        name: record.channelName,
        tvgId: record.tvgId ?? '',
        sourceId: record.kind === 'm3u' && record.sourceId != null ? String(record.sourceId) : '',
        sourceName: record.sourceName,
        logo: record.logo,
      },
    });
  }, [router]);

  const clearCurrentHistory = useCallback(async () => {
    if (items.length === 0) return;
    const isVod = activeTab === 'vod';
    const confirmed = await dialog.confirm({
      title: `清空${isVod ? '影视' : '直播'}观看历史`,
      message: `确定删除 ${items.length} 条${isVod ? '影视' : '直播'}观看记录吗？`,
      confirmText: '清空',
      cancelText: '取消',
      destructive: true,
    });
    if (!confirmed) return;
    if (isVod) await clearWatchHistory();
    else await clearLiveWatchHistory();
  }, [activeTab, clearLiveWatchHistory, clearWatchHistory, dialog, items.length]);

  const clearButton = !isHydrating && items.length > 0 ? (
    <Pressable onPress={() => void clearCurrentHistory()} hitSlop={10}>
      <Text style={[styles.clearText, { color: palette.secondaryText }]}>清空</Text>
    </Pressable>
  ) : null;

  const renderItem = useCallback(({ item, index }: { item: HistoryCardItem; index: number }) => {
    const cardStyle = [
      styles.gridCard,
      {
        width: cardWidth,
        marginRight: index % 2 === 0 ? GRID_GAP : 0,
      },
    ];

    if (item.kind === 'live') {
      return (
        <WatchHistoryCard
          imageUrl={item.record.logo ? normalizeImageUrl(item.record.logo) : undefined}
          title={item.record.channelName}
          subtitle={item.record.sourceName || '我的直播源'}
          variant="live"
          style={cardStyle}
          onPress={() => openLive(item.record)}
          onDelete={() => void deleteLiveWatchHistory(item.record.id)}
        />
      );
    }

    const progress = Math.round(watchProgressRatio(item.record) * 100);
    return (
      <WatchHistoryCard
        imageUrl={item.record.vodPic ? normalizeImageUrl(item.record.vodPic, item.record.siteUrl) : undefined}
        title={item.record.vodName}
        subtitle={`${item.record.episodeName || '继续观看'} · ${progress}%`}
        progress={progress}
        style={cardStyle}
        onPress={() => openVod(item.record)}
        onDelete={() => void deleteWatchHistory(item.record.id)}
      />
    );
  }, [cardWidth, deleteLiveWatchHistory, deleteWatchHistory, openLive, openVod]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader
        title="观看历史"
        subtitle={isHydrating ? undefined : `${watchHistory.length} 条影视 · ${liveWatchHistory.length} 条直播`}
        right={clearButton}
      />
      <View style={styles.tabs}>
        <TagSelector
          tags={TAB_LABELS}
          selectedTag={activeTab === 'vod' ? TAB_LABELS[0] : TAB_LABELS[1]}
          onSelectTag={(label) => setActiveTab(label === TAB_LABELS[1] ? 'live' : 'vod')}
        />
      </View>
      {isHydrating ? (
        <HistoryGridSkeleton cardWidth={cardWidth} />
      ) : items.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: palette.secondaryText }]}>
            暂无{activeTab === 'vod' ? '影视' : '直播'}观看历史
          </Text>
        </View>
      ) : (
        <FlashList
          key={`watch-history-${activeTab}-2-columns`}
          data={items}
          extraData={cardWidth}
          keyExtractor={(item) => `${item.kind}-${item.id}`}
          renderItem={renderItem}
          numColumns={2}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}

function HistoryGridSkeleton({ cardWidth }: { cardWidth: number }) {
  return (
    <SkeletonGroup>
      <View style={styles.skeletonGrid}>
        {Array.from({ length: 6 }, (_, index) => (
          <View
            key={`history-skeleton-${index}`}
            style={[
              styles.skeletonCard,
              {
                width: cardWidth,
                marginRight: index % 2 === 0 ? GRID_GAP : 0,
              },
            ]}>
            <SkeletonBlock style={styles.skeletonPoster} />
            <SkeletonBlock style={styles.skeletonTitle} />
            <SkeletonBlock style={styles.skeletonSubtitle} />
          </View>
        ))}
      </View>
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabs: {
    paddingBottom: 10,
  },
  clearText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: PAGE_PADDING,
    paddingBottom: 136,
  },
  gridCard: {
    marginBottom: 18,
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
  skeletonGrid: {
    paddingHorizontal: PAGE_PADDING,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  skeletonCard: {
    marginBottom: 18,
  },
  skeletonPoster: {
    width: '100%',
    aspectRatio: 146 / 178,
  },
  skeletonTitle: {
    width: '82%',
    height: 16,
    marginTop: 8,
  },
  skeletonSubtitle: {
    width: '58%',
    height: 12,
    marginTop: 5,
  },
});
