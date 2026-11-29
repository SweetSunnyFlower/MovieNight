import { ScreenHeader } from '@/components/screen-header';
import { ListSkeleton } from '@/components/skeletons/page-skeletons';
import { useAppDialog } from '@/context/app-dialog-context';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { FavoriteRecord, FavoriteWatchStatus, LiveFavoriteRecord } from '@/models/user-data';
import { normalizeImageUrl } from '@/utils/image-url';
import { watchHistoryFolderKey } from '@/utils/media-groups';
import { watchProgressRatio } from '@/utils/watch-history';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { FlashList } from '@shopify/flash-list';
import { Trash2, Tv } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type FavoriteRow =
  | { type: 'vod'; item: FavoriteRecord; updatedAt: number }
  | { type: 'live'; item: LiveFavoriteRecord; updatedAt: number };

type FavoriteFilter = 'all' | FavoriteWatchStatus;

const statusOptions: { value: FavoriteWatchStatus; label: string }[] = [
  { value: 'watching', label: '在追' },
  { value: 'completed', label: '已看完' },
  { value: 'paused', label: '搁置' },
];

function statusLabel(status: FavoriteWatchStatus) {
  return statusOptions.find((item) => item.value === status)?.label ?? '在追';
}

export default function FavoritesScreen() {
  const router = useRouter();
  const palette = useScreenPalette();
  const dialog = useAppDialog();
  const [filter, setFilter] = useState<FavoriteFilter>('all');
  const {
    favorites,
    liveFavorites,
    watchHistory,
    toggleFavorite,
    updateFavoriteStatus,
    toggleLiveFavorite,
    isHydrating,
  } = useUserData();

  const latestWatchByFolder = useMemo(() => {
    const map = new Map<string, typeof watchHistory[number]>();
    for (const record of watchHistory) {
      const key = watchHistoryFolderKey(record);
      const current = map.get(key);
      if (!current || record.updatedAt > current.updatedAt) map.set(key, record);
    }
    return map;
  }, [watchHistory]);

  const rows = useMemo<FavoriteRow[]>(() => {
    const vod = favorites
      .filter((item) => filter === 'all' || item.watchStatus === filter)
      .map((item) => ({ type: 'vod' as const, item, updatedAt: item.updatedAt }));
    const live = filter === 'all'
      ? liveFavorites.map((item) => ({ type: 'live' as const, item, updatedAt: item.updatedAt }))
      : [];
    return [...vod, ...live].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [favorites, filter, liveFavorites]);

  const handleVodPress = useCallback((item: FavoriteRecord) => {
    router.push({
      pathname: '/detail',
      params: { id: String(item.vodId), siteUrl: item.siteUrl, detailUrl: item.detailUrl },
    });
  }, [router]);

  const handleLivePress = useCallback((item: LiveFavoriteRecord) => {
    router.push({
      pathname: '/live-player',
      params: {
        kind: item.kind,
        url: item.kind === 'm3u' ? item.channelUrl : '',
        channelId: item.kind === 'library' ? (item.channelId ?? '') : '',
        name: item.channelName,
        sourceId: item.kind === 'm3u' && item.sourceId != null ? String(item.sourceId) : '',
        sourceName: item.sourceName,
        logo: item.logo,
      },
    });
  }, [router]);

  const removeVod = useCallback((item: FavoriteRecord) => {
    void toggleFavorite({
      siteUrl: item.siteUrl,
      detailUrl: item.detailUrl,
      vodId: item.vodId,
      vodName: item.vodName,
      vodPic: item.vodPic,
      vodYear: item.vodYear,
      vodArea: item.vodArea,
      vodRemarks: item.vodRemarks,
      typeName: item.typeName,
    });
  }, [toggleFavorite]);

  const removeLive = useCallback((item: LiveFavoriteRecord) => {
    void toggleLiveFavorite({
      kind: item.kind,
      channelId: item.channelId,
      channelName: item.channelName,
      channelUrl: item.channelUrl,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      logo: item.logo,
    });
  }, [toggleLiveFavorite]);

  const openStatusPicker = useCallback(async (item: FavoriteRecord) => {
    const selected = await dialog.showDialog({
      title: '追剧状态',
      message: item.vodName,
      buttons: statusOptions.map((option) => ({
        text: option.label,
        style: option.value === item.watchStatus ? 'default' as const : 'cancel' as const,
      })),
    });
    const nextStatus = statusOptions.find((option) => option.label === selected)?.value;
    if (nextStatus && nextStatus !== item.watchStatus) {
      await updateFavoriteStatus(item.siteUrl, item.vodId, nextStatus);
    }
  }, [dialog, updateFavoriteStatus]);

  const renderItem = useCallback(({ item }: { item: FavoriteRow }) => {
    if (item.type === 'live') {
      return (
        <View style={[styles.row, { borderBottomColor: palette.border }]}>
          <View style={[styles.avatar, { backgroundColor: palette.segmentBackground }]}>
            <Tv size={18} color={palette.secondaryText} strokeWidth={1.6} />
          </View>
          <Pressable style={styles.rowMain} onPress={() => handleLivePress(item.item)}>
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>{item.item.channelName}</Text>
            <View style={styles.metaRow}>
              <Text style={[styles.badge, { color: palette.accent, borderColor: palette.accent }]}>直播</Text>
              <Text style={[styles.meta, { color: palette.secondaryText }]} numberOfLines={1}>{item.item.sourceName || '我的直播源'}</Text>
            </View>
          </Pressable>
          <Pressable onPress={() => removeLive(item.item)} hitSlop={8}>
            <Trash2 size={16} color={palette.secondaryText} strokeWidth={1.75} />
          </Pressable>
        </View>
      );
    }

    const latestWatch = latestWatchByFolder.get(watchHistoryFolderKey(item.item));
    const progress = latestWatch ? Math.round(watchProgressRatio(latestWatch) * 100) : 0;

    return (
      <View style={[styles.row, { borderBottomColor: palette.border }]}>
        <View style={[styles.poster, { backgroundColor: palette.segmentBackground }]}>
          {item.item.vodPic ? (
            <Image
              source={{ uri: normalizeImageUrl(item.item.vodPic, item.item.siteUrl) }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
          ) : null}
        </View>
        <View style={styles.rowMain}>
          <Pressable onPress={() => handleVodPress(item.item)}>
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>{item.item.vodName}</Text>
            <View style={styles.metaRow}>
              <Text style={[styles.badge, { color: palette.secondaryText, borderColor: palette.border }]}>影视</Text>
              <Text style={[styles.meta, { color: palette.secondaryText }]} numberOfLines={1}>
                {latestWatch ? `${latestWatch.episodeName || '最近观看'} · ${progress}%` : item.item.vodRemarks || [item.item.typeName, item.item.vodYear, item.item.vodArea].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </Pressable>
          <Pressable
            style={[styles.statusButton, { borderColor: palette.border }]}
            onPress={() => void openStatusPicker(item.item)}>
            <Text style={[styles.statusText, { color: palette.accent }]}>{statusLabel(item.item.watchStatus)}</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => removeVod(item.item)} hitSlop={8}>
          <Trash2 size={16} color={palette.secondaryText} strokeWidth={1.75} />
        </Pressable>
      </View>
    );
  }, [handleLivePress, handleVodPress, latestWatchByFolder, openStatusPicker, palette, removeLive, removeVod]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader title="我的收藏" subtitle={isHydrating ? undefined : `${rows.length} 个收藏`} />
      <View style={styles.filterRow}>
        {(['all', ...statusOptions.map((option) => option.value)] as FavoriteFilter[]).map((value) => {
          const selected = filter === value;
          const label = value === 'all' ? '全部' : statusLabel(value);
          return (
            <Pressable
              key={value}
              style={[styles.filterButton, { borderColor: selected ? palette.text : palette.border, backgroundColor: selected ? palette.text : 'transparent' }]}
              onPress={() => setFilter(value)}>
              <Text style={[styles.filterText, { color: selected ? palette.inverseText : palette.secondaryText }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {isHydrating ? (
        <ListSkeleton rows={5} variant="site" contentContainerStyle={styles.listContent} />
      ) : rows.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: palette.secondaryText }]}>暂无收藏</Text>
        </View>
      ) : (
        <FlashList
          data={rows}
          keyExtractor={(item) => (item.type === 'live' ? `live-${item.item.id}` : `vod-${item.item.id}`)}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { paddingBottom: 136 },
  filterRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    gap: 8,
  },
  filterButton: {
    minHeight: 30,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
  },
  row: {
    minHeight: 72,
    marginHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  poster: {
    width: 44,
    height: 44,
    borderRadius: 0,
    overflow: 'hidden',
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  metaRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 5,
    paddingVertical: 1,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
  },
  meta: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  statusButton: {
    alignSelf: 'flex-start',
    marginTop: 5,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  statusText: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '800',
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
