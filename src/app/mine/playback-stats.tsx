import { ScreenHeader } from '@/components/screen-header';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { LiveWatchHistoryRecord, WatchHistoryRecord } from '@/models/user-data';
import {
  buildLiveChannelStats,
  buildPlaybackStats,
  buildRecentActivityDays,
  formatDuration,
  isValidActivityTimestamp,
} from '@/utils/playback-stats';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMemo } from 'react';

function formatTimestamp(timestamp: number) {
  const date = new Date(timestamp * 1000);
  if (!Number.isFinite(date.getTime())) return '未知时间';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hours}:${minutes}`;
}

type TimelineItem =
  | { key: string; kind: 'vod'; record: WatchHistoryRecord; updatedAt: number }
  | { key: string; kind: 'live'; record: LiveWatchHistoryRecord; updatedAt: number };

export default function PlaybackStatsScreen() {
  const router = useRouter();
  const palette = useScreenPalette();
  const { watchHistory, liveWatchHistory } = useUserData();
  const stats = useMemo(() => buildPlaybackStats(watchHistory), [watchHistory]);
  const liveChannels = useMemo(() => buildLiveChannelStats(liveWatchHistory), [liveWatchHistory]);
  const activeDays = useMemo(
    () => buildRecentActivityDays(watchHistory, liveWatchHistory),
    [liveWatchHistory, watchHistory]
  );
  const timeline = useMemo<TimelineItem[]>(() => [
    ...watchHistory
      .filter((item) => isValidActivityTimestamp(item.updatedAt))
      .map((record) => ({ key: `vod-${record.id}`, kind: 'vod' as const, record, updatedAt: record.updatedAt })),
    ...liveWatchHistory
      .filter((item) => isValidActivityTimestamp(item.updatedAt))
      .map((record) => ({ key: `live-${record.id}`, kind: 'live' as const, record, updatedAt: record.updatedAt })),
  ].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30), [liveWatchHistory, watchHistory]);
  const maxActivity = Math.max(1, ...activeDays.map((day) => day.count));

  const handleTimelinePress = (item: TimelineItem) => {
    if (item.kind === 'vod') {
      const record = item.record;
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
      return;
    }

    const record = item.record;
    router.push({
      pathname: '/live-player',
      params: {
        kind: record.kind,
        url: record.kind === 'm3u' ? record.channelUrl : '',
        channelId: record.kind === 'library' ? (record.channelId ?? '') : '',
        name: record.channelName,
        sourceId: record.kind === 'm3u' && record.sourceId != null ? String(record.sourceId) : '',
        sourceName: record.sourceName,
        logo: record.logo,
      },
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader title="播放统计" subtitle="影视进度、直播频道与最近活动" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.statGrid}>
          <View style={styles.statRow}>
            <StatCard label="观看影视" value={`${stats.vodCount}`} detail={`${stats.vodRecordCount} 集记录`} palette={palette} />
            <StatCard label="已完成剧集" value={`${stats.completedEpisodeCount}`} detail={`进行中 ${stats.inProgressEpisodeCount} 集`} palette={palette} />
          </View>
          <View style={styles.statRow}>
            <StatCard label="平均完成度" value={`${stats.averageCompletionPercent}%`} detail="有时长记录的剧集" palette={palette} />
            <StatCard label="已记录时长" value={formatDuration(stats.recordedWatchMillis)} detail="按播放进度估算" palette={palette} />
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: palette.text }]}>近 7 天活动</Text>
        <View style={[styles.activityCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={styles.activityBars}>
            {activeDays.map((day) => (
              <View key={day.key} style={styles.activityColumn}>
                <Text style={[styles.activityCount, { color: palette.secondaryText }]}>{day.count || ''}</Text>
                <View style={[styles.activityTrack, { backgroundColor: palette.track }]}>
                  <View
                    style={[
                      styles.activityBar,
                      {
                        backgroundColor: palette.accent,
                        height: day.count > 0 ? Math.max(6, (day.count / maxActivity) * 56) : 0,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.activityLabel, { color: palette.secondaryText }]}>{day.label}</Text>
              </View>
            ))}
          </View>
          <Text style={[styles.activityHint, { color: palette.secondaryText }]}>影视和直播观看记录合计</Text>
        </View>

        <Text style={[styles.sectionTitle, { color: palette.text }]}>最常看的影视</Text>
        {stats.topVods.length === 0 ? (
          <Text style={[styles.empty, { color: palette.secondaryText }]}>暂无影视播放记录</Text>
        ) : (
          <View style={[styles.topList, { borderColor: palette.border }]}>
            {stats.topVods.map((item, index) => (
              <View key={item.key} style={[styles.topRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.topRank, { color: palette.secondaryText }]}>{index + 1}</Text>
                <View style={styles.topText}>
                  <Text style={[styles.topName, { color: palette.text }]} numberOfLines={1}>{item.name}</Text>
                  <Text style={[styles.topMeta, { color: palette.secondaryText }]} numberOfLines={1}>
                    {item.latestEpisodeName || '影视'} · 最近进度 {item.latestProgress}%
                  </Text>
                </View>
                <Text style={[styles.topCount, { color: palette.secondaryText }]}>{item.count} 集</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={[styles.sectionTitle, { color: palette.text }]}>最常看的直播频道</Text>
        {liveChannels.length === 0 ? (
          <Text style={[styles.empty, { color: palette.secondaryText }]}>暂无直播播放记录</Text>
        ) : (
          <View style={[styles.topList, { borderColor: palette.border }]}>
            {liveChannels.map((item, index) => (
              <View key={item.name} style={[styles.topRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.topRank, { color: palette.secondaryText }]}>{index + 1}</Text>
                <Text style={[styles.topName, { color: palette.text }]} numberOfLines={1}>{item.name}</Text>
                <Text style={[styles.topCount, { color: palette.secondaryText }]}>{item.count} 次</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={[styles.sectionTitle, { color: palette.text }]}>最近观看</Text>
        {timeline.length === 0 ? (
          <Text style={[styles.empty, { color: palette.secondaryText }]}>暂无观看记录</Text>
        ) : (
          <View style={[styles.timeline, { borderColor: palette.border }]}>
            {timeline.map((item) => {
              const isVod = item.kind === 'vod';
              const title = isVod ? item.record.vodName : item.record.channelName;
              const meta = isVod
                ? `${item.record.episodeName || '影视'} · ${item.record.sourceName || '默认线路'}`
                : `直播 · ${item.record.sourceName || '默认直播源'}`;
              return (
                <Pressable
                  key={item.key}
                  style={({ pressed }) => [styles.timelineRow, { borderBottomColor: palette.border }, pressed && styles.pressed]}
                  onPress={() => handleTimelinePress(item)}>
                  <View style={styles.timelineMarker}>
                    <View style={[styles.timelineDot, { backgroundColor: isVod ? palette.accent : palette.secondaryText }]} />
                  </View>
                  <View style={styles.timelineText}>
                    <Text style={[styles.timelineTitle, { color: palette.text }]} numberOfLines={1}>{title}</Text>
                    <Text style={[styles.timelineMeta, { color: palette.secondaryText }]} numberOfLines={1}>{meta}</Text>
                  </View>
                  <Text style={[styles.timelineTime, { color: palette.secondaryText }]}>{formatTimestamp(item.updatedAt)}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function StatCard({
  label,
  value,
  detail,
  palette,
}: {
  label: string;
  value: string;
  detail: string;
  palette: ReturnType<typeof useScreenPalette>;
}) {
  return (
    <View style={[styles.statCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <Text style={[styles.statLabel, { color: palette.secondaryText }]}>{label}</Text>
      <Text style={[styles.statValue, { color: palette.text }]}>{value}</Text>
      <Text style={[styles.statDetail, { color: palette.secondaryText }]} numberOfLines={1}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 48 },
  statGrid: {
    gap: 8,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statCard: {
    flex: 1,
    minHeight: 108,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'space-between',
  },
  statLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  statValue: {
    marginTop: 6,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
  },
  statDetail: {
    marginTop: 3,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
  },
  sectionTitle: {
    marginTop: 22,
    marginBottom: 10,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  activityCard: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
  activityBars: {
    height: 92,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  activityColumn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  activityCount: {
    height: 16,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
  },
  activityTrack: {
    width: 18,
    height: 56,
    justifyContent: 'flex-end',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    overflow: 'hidden',
  },
  activityBar: {
    width: '100%',
    maxHeight: 56,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  activityLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
  },
  activityHint: {
    marginTop: 8,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '500',
  },
  topList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  topRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topRank: {
    width: 20,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
  },
  topText: {
    flex: 1,
    minWidth: 0,
  },
  topName: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  topMeta: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  topCount: {
    minWidth: 42,
    textAlign: 'right',
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  timeline: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  timelineRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  timelineMarker: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  timelineText: {
    flex: 1,
    minWidth: 0,
  },
  timelineTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  timelineMeta: {
    marginTop: 2,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  timelineTime: {
    textAlign: 'right',
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  empty: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.64,
  },
});
