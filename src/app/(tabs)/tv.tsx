import {
  YANGSHIPIN_CCTV_SOURCE_URL,
  YANGSHIPIN_CHANNELS,
  YANGSHIPIN_SATELLITE_SOURCE_URL,
  getYangshipinChannel,
  isYangshipinChannelUrl,
  yangshipinChannelUrl,
} from '@/constants/yangshipin';
import { useUserData } from '@/context/user-data-context';
import { useSpace } from '@/context/space-context';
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
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

const HERO_HEIGHT = 276;
const HERO_GAP = 12;

const ALL_CHANNELS: IptvChannel[] = YANGSHIPIN_CHANNELS.map((channel) => ({
    name: channel.name,
    url: yangshipinChannelUrl(channel.id),
    group: channel.group,
    tvgId: channel.tvgId,
  }));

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

function filterChannels(value: string) {
  const keyword = value.trim().toLowerCase();
  if (!keyword) return ALL_CHANNELS;
  return ALL_CHANNELS.filter((channel) => channel.name.toLowerCase().includes(keyword));
}

export default function TvScreen() {
  const { isHidden } = useSpace();
  return isHidden ? <HiddenSpaceTvWebView /> : <NormalTvScreen />;
}

function HiddenSpaceTvWebView() {
  const insets = useSafeAreaInsets();
  const palette = useScreenPalette();

  return (
    <View style={[styles.hiddenWebContainer, { paddingTop: insets.top, backgroundColor: palette.background }]}>
      <WebView
        source={{ uri: 'https://zh.stripchat.com/' }}
        style={styles.hiddenWebView}
        containerStyle={styles.hiddenWebView}
        originWhitelist={['https://*', 'about:blank']}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        allowsFullscreenVideo
        mixedContentMode="always"
        androidLayerType="hardware"
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        bounces={false}
        overScrollMode="never"
        onShouldStartLoadWithRequest={(request) => {
          if (request.url === 'about:blank') return true;
          try {
            const host = new URL(request.url).hostname.toLowerCase();
            return host === 'stripchat.com' || host.endsWith('.stripchat.com');
          } catch {
            return false;
          }
        }}
      />
    </View>
  );
}

function NormalTvScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const palette = useScreenPalette();
  const { width: windowWidth } = useWindowDimensions();
  const heroCardWidth = Math.max(280, windowWidth - 32);
  const carouselInset = Math.max(0, (windowWidth - heroCardWidth) / 2);
  const snapInterval = heroCardWidth + HERO_GAP;
  const { isLiveFavorite, toggleLiveFavorite, liveWatchHistory, clearLiveWatchHistory } = useUserData();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedUrl, setSelectedUrl] = useState(ALL_CHANNELS[0].url);
  const [programmesByChannel, setProgrammesByChannel] = useState<Record<string, YangshipinProgramme[]>>({});
  const [guideLoading, setGuideLoading] = useState(true);
  const [guideError, setGuideError] = useState('');
  const [guideRetryNonce, setGuideRetryNonce] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const guideRequestRef = useRef(0);
  const programmeRequestsRef = useRef<Set<string>>(new Set());
  const programmesByChannelRef = useRef<Record<string, YangshipinProgramme[]>>({});
  const [carouselX] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0.35));

  const channels = useMemo(() => filterChannels(query), [query]);
  const selectedChannel = channels.find((channel) => channel.url === selectedUrl) ?? channels[0] ?? null;
  const recentChannels = useMemo(
    () => liveWatchHistory.filter((item) => isYangshipinChannelUrl(item.channelUrl)).slice(0, 8),
    [liveWatchHistory]
  );

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    programmesByChannelRef.current = programmesByChannel;
  }, [programmesByChannel]);

  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  useEffect(() => {
    if (!selectedChannel) return;
    const requestId = ++guideRequestRef.current;
    const selectedMissing = programmesByChannelRef.current[selectedChannel.url] === undefined;
    // 切台时只有尚未预取到数据的频道才进入加载态；后台预取结果直接写入缓存。
    setGuideLoading(selectedMissing);
    setGuideError('');
    const start = Math.max(0, activeIndex - 2);
    const end = Math.min(channels.length, activeIndex + 3);
    for (const channel of channels.slice(start, end)) {
      if (programmesByChannelRef.current[channel.url] !== undefined) continue;
      if (programmeRequestsRef.current.has(channel.url)) continue;
      programmeRequestsRef.current.add(channel.url);
      void fetchYangshipinProgrammes(channel.url, getShanghaiDateKey(Date.now()))
        .then((programmes) => {
          programmesByChannelRef.current[channel.url] = programmes;
          setProgrammesByChannel((previous) => ({ ...previous, [channel.url]: programmes }));
          if (channel.url === selectedChannel.url && requestId === guideRequestRef.current) {
            setGuideLoading(false);
          }
        })
        .catch((reason) => {
          if (channel.url === selectedChannel.url && requestId === guideRequestRef.current) {
            if (reason instanceof Error && reason.name === 'AbortError') return;
            setGuideError(reason instanceof Error ? reason.message : '节目单加载失败');
            setGuideLoading(false);
          }
        })
        .finally(() => {
          programmeRequestsRef.current.delete(channel.url);
        });
    }
  }, [activeIndex, channels, guideRetryNonce, selectedChannel]);

  const changeQuery = useCallback((value: string) => {
    carouselX.stopAnimation();
    carouselX.setValue(0);
    setActiveIndex(0);
    setQuery(value);
    const nextChannels = filterChannels(value);
    setSelectedUrl(nextChannels[0]?.url ?? '');
  }, [carouselX]);

  const panResponder = useMemo(() => {
    const dragState = { start: 0, value: 0 };
    const settle = (requestedIndex: number) => {
      const target = Math.max(0, Math.min(channels.length - 1, requestedIndex));
      const targetOffset = target * snapInterval;
      dragState.value = targetOffset;
      setActiveIndex(target);
      const channel = channels[target];
      if (channel) setSelectedUrl(channel.url);
      Animated.spring(carouselX, {
        toValue: targetOffset,
        stiffness: 190,
        damping: 24,
        mass: 0.9,
        overshootClamping: true,
        useNativeDriver: true,
      }).start();
    };

    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 6
        && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
      onMoveShouldSetPanResponderCapture: (_, gesture) => Math.abs(gesture.dx) > 6
        && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
      onPanResponderGrant: () => {
        dragState.start = dragState.value;
        carouselX.stopAnimation((value) => {
          dragState.start = value;
          dragState.value = value;
        });
      },
      onPanResponderMove: (_, gesture) => {
        const minimum = 0;
        const maximum = Math.max(0, (channels.length - 1) * snapInterval);
        // carouselX 表示内容向右滚过的距离，轨道本身取反平移，因此这里要减去手势位移。
        let value = dragState.start - gesture.dx * 0.9;
        if (value < minimum) value = minimum + (value - minimum) * 0.25;
        if (value > maximum) value = maximum + (value - maximum) * 0.25;
        dragState.value = value;
        carouselX.setValue(value);
      },
      onPanResponderRelease: (_, gesture) => {
        const current = activeIndex;
        const shouldSwitch = Math.abs(gesture.dx) > snapInterval * 0.18 || Math.abs(gesture.vx) > 0.32;
        const direction = gesture.dx < 0 ? 1 : -1;
        settle(shouldSwitch ? current + direction : current);
      },
      onPanResponderTerminate: () => settle(activeIndex),
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    });
  }, [activeIndex, carouselX, channels, snapInterval]);

  const refreshGuide = useCallback(() => {
    clearYangshipinProgrammeCache();
    programmeRequestsRef.current.clear();
    programmesByChannelRef.current = {};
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

  const renderStageFace = (channel: IptvChannel) => {
    const channelProgrammes = programmesByChannel[channel.url] ?? [];
    const current = getCurrentProgramme(channelProgrammes, nowMs);
    const next = channelProgrammes.find((programme) => programme.start > nowMs) ?? null;
    const favorite = isLiveFavorite('m3u', channel.url);
    const isSelected = channel.url === selectedUrl;
    const progress = current
      ? Math.max(0, Math.min(1, (nowMs - current.start) / (current.stop - current.start)))
      : 0;

    return (
      <LinearGradient
        colors={['#20232B', '#101217', '#08090C']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}>
        <View style={[styles.heroGlow, { borderColor: palette.accent }]} />
        <Text style={styles.heroWatermark} numberOfLines={1}>{channel.tvgId}</Text>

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
                  channelName: channel.name,
                  channelUrl: channel.url,
                  sourceId: null,
                  sourceName: '央视频',
                  logo: '',
                });
              }}
              style={styles.heroIconButton}
              hitSlop={6}
              accessibilityLabel={favorite ? '取消收藏' : '收藏频道'}>
              <Heart size={19} color="#FFFFFF" fill={favorite ? '#FFFFFF' : 'transparent'} strokeWidth={1.9} />
            </Pressable>
            <Pressable
              onPress={() => openGuide(channel)}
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
            <Text style={styles.heroBadgeText}>{channelBadge(channel)}</Text>
          </View>
          <View style={styles.heroChannelText}>
            <Text style={styles.heroChannelName} numberOfLines={1}>{channel.name}</Text>
            <Text style={styles.heroChannelMeta}>央视频 · {channel.group} · 高清直播</Text>
          </View>
        </View>

        <View style={styles.programmePanel}>
          {isSelected && guideError && channelProgrammes.length === 0 ? (
            <View>
              <Text style={styles.programmeEyebrow}>节目单暂时不可用</Text>
              <Text style={styles.programmeFallback}>仍可继续观看直播</Text>
            </View>
          ) : channelProgrammes.length === 0
            && programmesByChannel[channel.url] === undefined
            && (!isSelected || guideLoading) ? (
            <View>
              <Text style={styles.programmeEyebrow}>正在获取节目单</Text>
              <View style={styles.loadingLineWide} />
              <View style={styles.loadingLineShort} />
            </View>
          ) : current || next ? (
            <View>
              <View style={styles.programmeTitleRow}>
                <Text style={styles.programmeEyebrow}>{current ? '正在播出' : '即将播出'}</Text>
                <Text style={styles.programmeTime}>
                  {formatBeijingTime((current ?? next)!.start)} - {formatBeijingTime((current ?? next)!.stop)}
                </Text>
              </View>
              <Text style={styles.programmeTitle} numberOfLines={2}>{(current ?? next)!.title}</Text>
              {current ? (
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
              {next ? `${formatBeijingTime(next.start)} ${next.title}` : '今天节目已结束'}
            </Text>
          </View>
          <Pressable
            onPress={() => openChannel(channel)}
            style={({ pressed }) => [styles.playButton, { backgroundColor: palette.accent }, pressed && { opacity: 0.78 }]}>
            <Play size={18} color="#FFFFFF" fill="#FFFFFF" strokeWidth={1.5} />
            <Text style={styles.playButtonText}>观看直播</Text>
          </Pressable>
        </View>
      </LinearGradient>
    );
  };

  const safeActiveIndex = Math.min(activeIndex, Math.max(0, channels.length - 1));
  const renderStart = Math.max(0, safeActiveIndex - 2);
  const renderEnd = Math.min(channels.length - 1, safeActiveIndex + 2);
  const renderedChannels = channels.slice(renderStart, renderEnd + 1).map((channel, offset) => ({
    channel,
    index: renderStart + offset,
  }));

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
        <View style={[styles.searchWrap, { backgroundColor: palette.segmentBackground }]}>
          <Search size={17} color={palette.secondaryText} strokeWidth={1.9} />
          <TextInput
            style={[styles.searchInput, { color: palette.text }]}
            value={query}
            onChangeText={changeQuery}
            placeholder="搜索 CCTV、卫视或频道名"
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

        {channels.length > 0 ? (
          <View style={styles.carouselViewport} {...panResponder.panHandlers}>
            <Animated.View
              style={[
                styles.carouselTrack,
                {
                  paddingLeft: carouselInset,
                  transform: [
                    {
                      translateX: Animated.add(
                        Animated.multiply(carouselX, -1),
                        renderStart * snapInterval
                      ),
                    },
                  ],
                },
              ]}>
              {renderedChannels.map(({ channel, index }) => {
                const position = index * snapInterval;
                return (
                  <Animated.View
                    key={channel.url}
                    style={[
                      styles.carouselCard,
                      {
                        width: heroCardWidth,
                        marginRight: HERO_GAP,
                        opacity: carouselX.interpolate({
                          inputRange: [position - snapInterval, position, position + snapInterval],
                          outputRange: [0.5, 1, 0.5],
                          extrapolate: 'clamp',
                        }),
                        transform: [
                          { perspective: 900 },
                          {
                            rotateY: carouselX.interpolate({
                              inputRange: [position - snapInterval, position, position + snapInterval],
                              outputRange: ['28deg', '0deg', '-28deg'],
                              extrapolate: 'clamp',
                            }),
                          },
                          {
                            scale: carouselX.interpolate({
                              inputRange: [position - snapInterval, position, position + snapInterval],
                              outputRange: [0.9, 1, 0.9],
                              extrapolate: 'clamp',
                            }),
                          },
                          {
                            translateY: carouselX.interpolate({
                              inputRange: [position - snapInterval, position, position + snapInterval],
                              outputRange: [10, 0, 10],
                              extrapolate: 'clamp',
                            }),
                          },
                        ],
                      },
                    ]}>
                    {renderStageFace(channel)}
                  </Animated.View>
                );
              })}
            </Animated.View>
          </View>
        ) : (
          <View style={[styles.emptyHero, { backgroundColor: palette.segmentBackground }]}>
            <Search size={28} color={palette.secondaryText} strokeWidth={1.6} />
            <Text style={[styles.emptyTitle, { color: palette.text }]}>没有找到这个频道</Text>
            <Text style={[styles.emptyMeta, { color: palette.secondaryText }]}>试试 CCTV 频道号或卫视名称</Text>
          </View>
        )}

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
  hiddenWebContainer: { flex: 1 },
  hiddenWebView: { flex: 1, backgroundColor: 'transparent' },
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
  carouselViewport: { height: HERO_HEIGHT, marginTop: 12, overflow: 'hidden' },
  carouselTrack: { height: HERO_HEIGHT, flexDirection: 'row' },
  carouselCard: { height: HERO_HEIGHT, backfaceVisibility: 'hidden' },
  hero: {
    width: '100%',
    height: '100%',
    padding: 16,
    borderRadius: 24,
    overflow: 'hidden',
    justifyContent: 'space-between',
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
  heroChannelRow: { marginTop: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroBadge: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heroBadgeText: { color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontWeight: '900' },
  heroChannelText: { flex: 1, minWidth: 0 },
  heroChannelName: { color: '#FFFFFF', fontSize: 21, lineHeight: 27, fontWeight: '900', letterSpacing: -0.3 },
  heroChannelMeta: { marginTop: 2, color: 'rgba(255,255,255,0.56)', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  programmePanel: { marginTop: 10, minHeight: 78, justifyContent: 'center' },
  programmeTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  programmeEyebrow: { color: 'rgba(255,255,255,0.56)', fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 0.5 },
  programmeTime: { color: 'rgba(255,255,255,0.55)', fontSize: 10, lineHeight: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  programmeTitle: { marginTop: 3, color: '#FFFFFF', fontSize: 22, lineHeight: 28, fontWeight: '900', letterSpacing: -0.4 },
  programmeFallback: { marginTop: 4, color: '#FFFFFF', fontSize: 17, lineHeight: 23, fontWeight: '800' },
  heroProgressTrack: { height: 3, marginTop: 9, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.15)', overflow: 'hidden' },
  heroProgressValue: { height: 3, borderRadius: 2 },
  loadingLineWide: { width: '72%', height: 18, marginTop: 8, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.10)' },
  loadingLineShort: { width: '42%', height: 5, marginTop: 13, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)' },
  heroFooter: { marginTop: 8, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  nextBlock: { flex: 1, minWidth: 0 },
  nextLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 9, lineHeight: 13, fontWeight: '800', letterSpacing: 0.5 },
  nextTitle: { marginTop: 2, color: 'rgba(255,255,255,0.78)', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  playButton: { height: 42, paddingHorizontal: 16, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 7 },
  playButtonText: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontWeight: '900' },
  emptyHero: {
    height: HERO_HEIGHT,
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800' },
  emptyMeta: { fontSize: 12, lineHeight: 17, fontWeight: '500' },
  recentBlock: { marginTop: 16 },
  recentHeader: { paddingHorizontal: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentLabel: { fontSize: 11, lineHeight: 15, fontWeight: '800', letterSpacing: 0.4 },
  recentClear: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  recentContent: { paddingHorizontal: 16, gap: 8 },
  recentChip: { height: 34, maxWidth: 156, paddingHorizontal: 11, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 7 },
  recentDot: { width: 5, height: 5, borderRadius: 2.5 },
  recentChipText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
});
