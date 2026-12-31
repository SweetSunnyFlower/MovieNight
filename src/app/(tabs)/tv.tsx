import {
  YANGSHIPIN_CCTV_SOURCE_URL,
  YANGSHIPIN_CHANNELS,
  YANGSHIPIN_SATELLITE_SOURCE_URL,
  getYangshipinChannel,
  isYangshipinChannelUrl,
  yangshipinChannelUrl,
} from '@/constants/yangshipin';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { IptvChannel } from '@/models/iptv';
import type { LiveWatchHistoryRecord } from '@/models/user-data';
import {
  clearYangshipinProgrammeCache,
  fetchYangshipinProgrammes,
  getCurrentProgramme,
  getShanghaiDateKey,
  type YangshipinProgramme,
} from '@/services/yangshipin-epg';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  CalendarDays,
  Heart,
  Play,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type TvTab = 'cctv' | 'satellite';

const TAB_ITEMS: { key: TvTab; label: string; shortLabel: string }[] = [
  { key: 'cctv', label: 'CCTV', shortLabel: '央视' },
  { key: 'satellite', label: '卫视', shortLabel: '省级卫视' },
];
const DIAL_CARD_WIDTH = 104;
const DIAL_CARD_GAP = 10;

function toIptvChannel(group: '央视' | '卫视'): IptvChannel[] {
  return YANGSHIPIN_CHANNELS.filter((channel) => channel.group === group).map((channel) => ({
    name: channel.name,
    url: yangshipinChannelUrl(channel.id),
    group: channel.group,
    tvgId: channel.tvgId,
  }));
}

const CHANNELS_BY_TAB: Record<TvTab, IptvChannel[]> = {
  cctv: toIptvChannel('央视'),
  satellite: toIptvChannel('卫视'),
};

function sourceUrlForChannel(channelUrl: string) {
  return getYangshipinChannel(channelUrl)?.group === '卫视'
    ? YANGSHIPIN_SATELLITE_SOURCE_URL
    : YANGSHIPIN_CCTV_SOURCE_URL;
}

function channelBadge(channel: IptvChannel) {
  if (/^CCTV/i.test(channel.tvgId ?? '')) {
    return (channel.tvgId ?? '').replace(/^CCTV/i, '').slice(0, 3) || 'C';
  }
  if (/^CGTN/i.test(channel.tvgId ?? '')) return 'G';
  return channel.name.trim().slice(0, 1) || '台';
}

function formatBeijingTime(timestampMs: number) {
  const date = new Date(timestampMs + 8 * 60 * 60 * 1000);
  return `${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`;
}

function filterChannels(tab: TvTab, value: string) {
  const keyword = value.trim().toLowerCase();
  const source = CHANNELS_BY_TAB[tab];
  if (!keyword) return source;
  return source.filter((channel) => channel.name.toLowerCase().includes(keyword));
}

export default function TvScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const palette = useScreenPalette();
  const { isLiveFavorite, toggleLiveFavorite, liveWatchHistory, clearLiveWatchHistory } = useUserData();
  const [tab, setTab] = useState<TvTab>('cctv');
  const [query, setQuery] = useState('');
  const [selectedUrl, setSelectedUrl] = useState(CHANNELS_BY_TAB.cctv[0].url);
  const [programmesByChannel, setProgrammesByChannel] = useState<Record<string, YangshipinProgramme[]>>({});
  const [guideLoading, setGuideLoading] = useState(true);
  const [guideError, setGuideError] = useState('');
  const [guideRetryNonce, setGuideRetryNonce] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const guideRequestRef = useRef(0);
  const [heroReveal] = useState(() => new Animated.Value(1));
  const [pulse] = useState(() => new Animated.Value(0.35));

  const channels = useMemo(() => filterChannels(tab, query), [query, tab]);
  const selectedChannel = channels.find((channel) => channel.url === selectedUrl) ?? channels[0] ?? null;
  const programmes = useMemo(
    () => (selectedChannel ? (programmesByChannel[selectedChannel.url] ?? []) : []),
    [programmesByChannel, selectedChannel]
  );
  const currentProgramme = useMemo(() => getCurrentProgramme(programmes, nowMs), [nowMs, programmes]);
  const nextProgramme = useMemo(
    () => programmes.find((programme) => programme.start > nowMs) ?? null,
    [nowMs, programmes]
  );
  const recentChannels = useMemo(
    () => liveWatchHistory.filter((item) => isYangshipinChannelUrl(item.channelUrl)).slice(0, 8),
    [liveWatchHistory]
  );

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  useEffect(() => {
    heroReveal.setValue(0);
    Animated.timing(heroReveal, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [heroReveal, selectedChannel?.url]);

  useEffect(() => {
    if (!selectedChannel) return;
    const requestId = ++guideRequestRef.current;
    const controller = new AbortController();
    // 切台时立即展示节目单加载态，上一次请求结果由 requestId 丢弃。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGuideLoading(true);
    setGuideError('');
    void fetchYangshipinProgrammes(selectedChannel.url, getShanghaiDateKey(Date.now()), {
      signal: controller.signal,
    }).then((programmes) => {
      if (requestId !== guideRequestRef.current) return;
      setProgrammesByChannel((previous) => ({ ...previous, [selectedChannel.url]: programmes }));
    }).catch((reason) => {
      if (requestId !== guideRequestRef.current) return;
      if (reason instanceof Error && reason.name === 'AbortError') return;
      setGuideError(reason instanceof Error ? reason.message : '节目单加载失败');
    }).finally(() => {
      if (requestId === guideRequestRef.current) setGuideLoading(false);
    });
    return () => controller.abort();
  }, [guideRetryNonce, selectedChannel]);

  const switchTab = useCallback((nextTab: TvTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    setQuery('');
    setSelectedUrl(CHANNELS_BY_TAB[nextTab][0].url);
  }, [tab]);

  const changeQuery = useCallback((value: string) => {
    setQuery(value);
    const nextChannels = filterChannels(tab, value);
    if (selectedChannel && nextChannels.some((channel) => channel.url === selectedChannel.url)) return;
    setSelectedUrl(nextChannels[0]?.url ?? '');
  }, [selectedChannel, tab]);

  const refreshGuide = useCallback(() => {
    clearYangshipinProgrammeCache();
    setProgrammesByChannel({});
    setNowMs(Date.now());
    setGuideRetryNonce((value) => value + 1);
  }, []);

  const openChannel = useCallback((channel: IptvChannel) => {
    router.push({
      pathname: '/live-player',
      params: {
        kind: 'm3u',
        url: channel.url,
        name: channel.name,
        group: channel.group ?? '',
        tvgId: channel.tvgId ?? '',
        sourceUrl: sourceUrlForChannel(channel.url),
        sourceName: `央视频 · ${channel.group ?? '直播'}`,
      },
    });
  }, [router]);

  const openGuide = useCallback((channel: IptvChannel | null) => {
    if (!channel) return;
    router.push({
      pathname: '/yangshipin-guide',
      params: { channelUrl: channel.url, name: channel.name },
    });
  }, [router]);

  const openRecentLive = useCallback((item: LiveWatchHistoryRecord) => {
    if (!isYangshipinChannelUrl(item.channelUrl)) return;
    router.push({
      pathname: '/live-player',
      params: {
        kind: 'm3u',
        url: item.channelUrl,
        name: item.channelName,
        tvgId: item.tvgId ?? '',
        sourceUrl: sourceUrlForChannel(item.channelUrl),
        sourceName: item.sourceName,
      },
    });
  }, [router]);

  const selectedFavorite = selectedChannel ? isLiveFavorite('m3u', selectedChannel.url) : false;
  const progress = currentProgramme
    ? Math.max(0, Math.min(1, (nowMs - currentProgramme.start) / (currentProgramme.stop - currentProgramme.start)))
    : 0;

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.brandBlock}>
          <View style={styles.liveBrand}>
            <Animated.View style={[styles.livePulse, { backgroundColor: '#FF4D4F', opacity: pulse }]} />
            <Text style={[styles.liveEyebrow, { color: palette.secondaryText }]}>LIVE NOW</Text>
          </View>
          <Text style={[styles.title, { color: palette.text }]}>电视</Text>
        </View>
        <View style={styles.headerRight}>
          <Text style={[styles.clock, { color: palette.text }]}>{formatBeijingTime(nowMs)}</Text>
          <Pressable onPress={refreshGuide} style={[styles.iconButton, { backgroundColor: palette.segmentBackground }]} hitSlop={8} accessibilityLabel="刷新节目单">
            <RefreshCw size={18} color={palette.text} strokeWidth={1.9} />
          </Pressable>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} bounces={false}>
        <View style={[styles.categoryTrack, { backgroundColor: palette.segmentBackground }]}>
          {TAB_ITEMS.map((item) => {
            const selected = item.key === tab;
            return (
              <Pressable
                key={item.key}
                onPress={() => switchTab(item.key)}
                style={[styles.categoryButton, selected && { backgroundColor: palette.text }]}>
                <Text style={[styles.categoryLabel, { color: selected ? palette.inverseText : palette.text }]}>{item.label}</Text>
                <Text style={[styles.categoryMeta, { color: selected ? palette.inverseText : palette.secondaryText }]}>
                  {item.shortLabel} · {CHANNELS_BY_TAB[item.key].length} 台
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.searchWrap, { backgroundColor: palette.segmentBackground }]}>
          <Search size={17} color={palette.secondaryText} strokeWidth={1.9} />
          <TextInput
            style={[styles.searchInput, { color: palette.text }]}
            value={query}
            onChangeText={changeQuery}
            placeholder={tab === 'cctv' ? '搜索 CCTV 频道' : '搜索卫视频道'}
            placeholderTextColor={palette.secondaryText}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query ? (
            <Pressable onPress={() => changeQuery('')} hitSlop={8} accessibilityLabel="清除搜索">
              <X size={17} color={palette.secondaryText} strokeWidth={1.9} />
            </Pressable>
          ) : null}
        </View>

        {selectedChannel ? (
          <Animated.View
            style={{
              opacity: heroReveal,
              transform: [{ translateY: heroReveal.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
            }}>
            <LinearGradient
              colors={['#20232B', '#101217', '#08090C']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.hero}>
              <View style={[styles.heroGlow, { borderColor: palette.accent }]} />
              <Text style={styles.heroWatermark} numberOfLines={1}>{selectedChannel.tvgId}</Text>

              <View style={styles.heroTopRow}>
                <View style={styles.onAirChip}>
                  <Animated.View style={[styles.onAirDot, { opacity: pulse }]} />
                  <Text style={styles.onAirText}>直播中</Text>
                </View>
                <View style={styles.heroActions}>
                  <Pressable
                    onPress={() => {
                      void toggleLiveFavorite({
                        kind: 'm3u',
                        channelId: null,
                        channelName: selectedChannel.name,
                        channelUrl: selectedChannel.url,
                        sourceId: null,
                        sourceName: '央视频',
                        logo: '',
                      });
                    }}
                    style={styles.heroIconButton}
                    hitSlop={6}
                    accessibilityLabel={selectedFavorite ? '取消收藏' : '收藏频道'}>
                    <Heart
                      size={19}
                      color="#FFFFFF"
                      fill={selectedFavorite ? '#FFFFFF' : 'transparent'}
                      strokeWidth={1.9}
                    />
                  </Pressable>
                  <Pressable
                    onPress={() => openGuide(selectedChannel)}
                    style={styles.guideButton}
                    hitSlop={6}
                    accessibilityLabel="查看完整节目单">
                    <CalendarDays size={17} color="#FFFFFF" strokeWidth={1.9} />
                    <Text style={styles.guideButtonText}>节目单</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.heroChannelRow}>
                <View style={[styles.heroBadge, { backgroundColor: palette.accent }]}>
                  <Text style={styles.heroBadgeText}>{channelBadge(selectedChannel)}</Text>
                </View>
                <View style={styles.heroChannelText}>
                  <Text style={styles.heroChannelName} numberOfLines={1}>{selectedChannel.name}</Text>
                  <Text style={styles.heroChannelMeta}>央视频 · {selectedChannel.group} · 高清直播</Text>
                </View>
              </View>

              <View style={styles.programmePanel}>
                {guideLoading && programmes.length === 0 ? (
                  <View>
                    <Text style={styles.programmeEyebrow}>正在获取节目单</Text>
                    <View style={styles.loadingLineWide} />
                    <View style={styles.loadingLineShort} />
                  </View>
                ) : guideError && programmes.length === 0 ? (
                  <View>
                    <Text style={styles.programmeEyebrow}>节目单暂时不可用</Text>
                    <Text style={styles.programmeFallback}>仍可继续观看直播</Text>
                  </View>
                ) : currentProgramme || nextProgramme ? (
                  <View>
                    <View style={styles.programmeTitleRow}>
                      <Text style={styles.programmeEyebrow}>{currentProgramme ? '正在播出' : '即将播出'}</Text>
                      {(currentProgramme ?? nextProgramme) ? (
                        <Text style={styles.programmeTime}>
                          {formatBeijingTime((currentProgramme ?? nextProgramme)!.start)} - {formatBeijingTime((currentProgramme ?? nextProgramme)!.stop)}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.programmeTitle} numberOfLines={2}>
                      {(currentProgramme ?? nextProgramme)!.title}
                    </Text>
                    {currentProgramme ? (
                      <View style={styles.heroProgressTrack}>
                        <View style={[styles.heroProgressValue, { backgroundColor: palette.accent, width: `${progress * 100}%` }]} />
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View>
                    <Text style={styles.programmeEyebrow}>今日节目</Text>
                    <Text style={styles.programmeFallback}>当天暂无节目单</Text>
                  </View>
                )}
              </View>

              <View style={styles.heroFooter}>
                <View style={styles.nextBlock}>
                  <Text style={styles.nextLabel}>下一档</Text>
                  <Text style={styles.nextTitle} numberOfLines={2}>
                    {nextProgramme ? `${formatBeijingTime(nextProgramme.start)} ${nextProgramme.title}` : '今天节目已结束'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => openChannel(selectedChannel)}
                  style={({ pressed }) => [styles.playButton, { backgroundColor: palette.accent }, pressed && { opacity: 0.78 }]}>
                  <Play size={18} color="#FFFFFF" fill="#FFFFFF" strokeWidth={1.5} />
                  <Text style={styles.playButtonText}>观看直播</Text>
                </Pressable>
              </View>
            </LinearGradient>
          </Animated.View>
        ) : (
          <View style={[styles.emptyHero, { backgroundColor: palette.segmentBackground }]}>
            <Search size={28} color={palette.secondaryText} strokeWidth={1.6} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>没有找到这个频道</Text>
            <Text style={[styles.emptyMeta, { color: palette.secondaryText }]}>换个关键词，或清空搜索继续拨台</Text>
          </View>
        )}

        {channels.length > 0 ? (
          <>
            <View style={styles.sectionHeader}>
              <View>
                <Text style={[styles.sectionEyebrow, { color: palette.accent }]}>CHANNEL DIAL</Text>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>频道旋钮</Text>
              </View>
              <Text style={[styles.sectionCount, { color: palette.secondaryText }]}>{channels.length} 个频道</Text>
            </View>
            <FlatList
              horizontal
              data={channels}
              keyExtractor={(item) => item.url}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dialContent}
              decelerationRate="fast"
              renderItem={({ item, index }) => {
                const selected = item.url === selectedChannel?.url;
                return (
                  <Pressable
                    onPress={() => setSelectedUrl(item.url)}
                    style={[
                      styles.dialCard,
                      {
                        backgroundColor: selected ? palette.text : palette.segmentBackground,
                        borderColor: selected ? palette.accent : 'transparent',
                      },
                      selected && styles.dialCardSelected,
                    ]}>
                    <View style={styles.dialTopRow}>
                      <Text style={[styles.dialNumber, { color: selected ? palette.inverseText : palette.secondaryText }]}>
                        {String(index + 1).padStart(2, '0')}
                      </Text>
                      {selected ? <View style={[styles.dialLiveDot, { backgroundColor: palette.accent }]} /> : null}
                    </View>
                    <Text style={[styles.dialBadge, { color: selected ? palette.inverseText : palette.text }]}>
                      {channelBadge(item)}
                    </Text>
                    <Text style={[styles.dialName, { color: selected ? palette.inverseText : palette.text }]} numberOfLines={2}>
                      {item.name}
                    </Text>
                  </Pressable>
                );
              }}
            />
          </>
        ) : null}

        {recentChannels.length > 0 ? (
          <View style={styles.recentBlock}>
            <View style={styles.recentHeader}>
              <Text style={[styles.recentLabel, { color: palette.secondaryText }]}>接着看</Text>
              <Pressable onPress={() => void clearLiveWatchHistory()} hitSlop={8}>
                <Text style={[styles.recentClear, { color: palette.secondaryText }]}>清空记录</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentContent}>
              {recentChannels.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => openRecentLive(item)}
                  style={({ pressed }) => [styles.recentChip, { backgroundColor: palette.segmentBackground }, pressed && { opacity: 0.65 }]}>
                  <View style={[styles.recentDot, { backgroundColor: palette.accent }]} />
                  <Text style={[styles.recentChipText, { color: palette.text }]} numberOfLines={1}>{item.channelName}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  brandBlock: { gap: 2 },
  liveBrand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  livePulse: { width: 6, height: 6, borderRadius: 3 },
  liveEyebrow: { fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 1.8 },
  title: { fontSize: 29, lineHeight: 35, fontWeight: '900', letterSpacing: -0.8 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clock: { fontSize: 17, lineHeight: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 118 },
  categoryTrack: { marginHorizontal: 16, padding: 4, flexDirection: 'row', gap: 4, borderRadius: 16 },
  categoryButton: { flex: 1, minHeight: 52, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 12 },
  categoryLabel: { fontSize: 15, lineHeight: 20, fontWeight: '900', letterSpacing: 0.2 },
  categoryMeta: { marginTop: 1, fontSize: 10, lineHeight: 14, fontWeight: '600' },
  searchWrap: {
    marginHorizontal: 16,
    marginTop: 10,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, height: 40, paddingVertical: 0, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  hero: {
    minHeight: 312,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 16,
    borderRadius: 24,
    overflow: 'hidden',
  },
  heroGlow: {
    position: 'absolute',
    right: -68,
    top: -86,
    width: 230,
    height: 230,
    borderRadius: 115,
    borderWidth: 34,
    opacity: 0.18,
  },
  heroWatermark: {
    position: 'absolute',
    right: -4,
    bottom: 36,
    maxWidth: 300,
    color: 'rgba(255,255,255,0.035)',
    fontSize: 86,
    lineHeight: 94,
    fontWeight: '900',
    letterSpacing: -4,
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  onAirChip: {
    height: 27,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.09)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onAirDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF4D4F' },
  onAirText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  heroActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroIconButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideButton: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.09)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  guideButtonText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  heroChannelRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroBadge: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heroBadgeText: { color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '900' },
  heroChannelText: { flex: 1, minWidth: 0 },
  heroChannelName: { color: '#FFFFFF', fontSize: 21, lineHeight: 27, fontWeight: '900', letterSpacing: -0.3 },
  heroChannelMeta: { marginTop: 2, color: 'rgba(255,255,255,0.56)', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  programmePanel: { marginTop: 14, minHeight: 82, justifyContent: 'center' },
  programmeTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  programmeEyebrow: { color: 'rgba(255,255,255,0.56)', fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 0.5 },
  programmeTime: { color: 'rgba(255,255,255,0.55)', fontSize: 10, lineHeight: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  programmeTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 22, lineHeight: 28, fontWeight: '900', letterSpacing: -0.4 },
  programmeFallback: { marginTop: 4, color: '#FFFFFF', fontSize: 17, lineHeight: 23, fontWeight: '800' },
  heroProgressTrack: { height: 3, marginTop: 9, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  heroProgressValue: { height: 3, borderRadius: 2 },
  loadingLineWide: { width: '72%', height: 18, marginTop: 8, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.10)' },
  loadingLineShort: { width: '42%', height: 5, marginTop: 13, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)' },
  heroFooter: { marginTop: 13, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  nextBlock: { flex: 1, minWidth: 0 },
  nextLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 9, lineHeight: 13, fontWeight: '800', letterSpacing: 0.5 },
  nextTitle: { marginTop: 2, color: 'rgba(255,255,255,0.78)', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  playButton: { height: 42, paddingHorizontal: 16, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 7 },
  playButtonText: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '900' },
  emptyHero: {
    minHeight: 230,
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800' },
  emptyMeta: { fontSize: 12, lineHeight: 17, fontWeight: '500' },
  sectionHeader: {
    marginTop: 18,
    marginBottom: 9,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  sectionEyebrow: { fontSize: 9, lineHeight: 13, fontWeight: '900', letterSpacing: 1.6 },
  sectionTitle: { marginTop: 1, fontSize: 19, lineHeight: 25, fontWeight: '900', letterSpacing: -0.3 },
  sectionCount: { paddingBottom: 2, fontSize: 11, lineHeight: 15, fontWeight: '600' },
  dialContent: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4 },
  dialCard: {
    width: DIAL_CARD_WIDTH,
    height: 112,
    marginRight: DIAL_CARD_GAP,
    padding: 11,
    borderRadius: 18,
    borderWidth: 1.5,
    justifyContent: 'space-between',
  },
  dialCardSelected: { transform: [{ translateY: -4 }] },
  dialTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dialNumber: { fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 1.2, fontVariant: ['tabular-nums'] },
  dialLiveDot: { width: 7, height: 7, borderRadius: 3.5 },
  dialBadge: { fontSize: 28, lineHeight: 32, fontWeight: '900', letterSpacing: -1 },
  dialName: { fontSize: 11, lineHeight: 15, fontWeight: '800' },
  recentBlock: { marginTop: 16 },
  recentHeader: { paddingHorizontal: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentLabel: { fontSize: 11, lineHeight: 15, fontWeight: '800', letterSpacing: 0.4 },
  recentClear: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  recentContent: { paddingHorizontal: 16, gap: 8 },
  recentChip: { height: 34, maxWidth: 156, paddingHorizontal: 11, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 7 },
  recentDot: { width: 5, height: 5, borderRadius: 2.5 },
  recentChipText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
});
