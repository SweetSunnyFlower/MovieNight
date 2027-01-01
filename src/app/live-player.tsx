import { getIptvLibraryStreams, getSortedIptvLibraryStreams } from '@/services/iptv-library';
import { fetchIptvChannels, getCachedIptvChannels } from '@/services/iptv';
import {
  YANGSHIPIN_CCTV_SOURCE_URL,
  YANGSHIPIN_SATELLITE_SOURCE_URL,
  getYangshipinChannel,
  isYangshipinChannelUrl,
} from '@/constants/yangshipin';
import {
  fetchYangshipinProgrammes,
  getCurrentProgramme,
  getShanghaiDateKey,
  getYangshipinGuideDays,
  type YangshipinProgramme,
} from '@/services/yangshipin-epg';
import type { IptvChannel, IptvLibraryStream } from '@/models/iptv';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import { useEvent } from 'expo';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import { WebView } from 'react-native-webview';
import { CalendarDays, ChevronLeft, Heart, List, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { liveFavoriteChannelKey } from '@/utils/live-favorite';

const SCREEN_WIDTH = Dimensions.get('window').width;
const SIDE_PANEL_WIDTH = Math.min(SCREEN_WIDTH * 0.78, 360);
const GUIDE_ROW_HEIGHT = 62;
const OFFICIAL_DESKTOP_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OFFICIAL_PLAYER_CSS = `
html, body { margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; overflow: hidden !important; background: #000 !important; }
#app, .tv-home, .tv-home-list, .tv, .tv-main, .tv-main-con, .tv-main-con-l { width: 100% !important; height: 100% !important; max-width: none !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }
.header, .tv-main-con-r, .tv-zhan { display: none !important; }
.tv-main-con-l-vid { position: fixed !important; top: 0 !important; right: 0 !important; bottom: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; z-index: 10 !important; }
.tv-main-con-l-vid > div, [id^="vodbox"], .video-con { width: 100% !important; height: 100% !important; max-width: none !important; max-height: none !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; }
video { width: 100% !important; height: 100% !important; object-fit: contain !important; background: #000 !important; }
`;
const OFFICIAL_PLAYER_BOOTSTRAP = `
(function () {
  if (window.__movienightYangshipinBootstrap) return true;
  window.__movienightYangshipinBootstrap = true;
  var css = ${JSON.stringify(OFFICIAL_PLAYER_CSS)};
  var notified = false;
  function install() {
    if (!document.getElementById('movienight-yangshipin-player')) {
      var style = document.createElement('style');
      style.id = 'movienight-yangshipin-player';
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    }
  }
  function notifyWhenPlaying() {
    install();
    if (notified) return;
    var video = document.querySelector('video');
    if (!video) return;
    var rect = video.getBoundingClientRect();
    var fillsPlayer = rect.width >= window.innerWidth * 0.5 && rect.height >= window.innerHeight * 0.5;
    var hasFrames = video.readyState >= 2 && video.currentTime > 0;
    if (!fillsPlayer || !hasFrames) return;
    notified = true;
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage('MOVIENIGHT_PLAYER_READY');
    }
  }
  install();
  document.addEventListener('DOMContentLoaded', install);
  new MutationObserver(install).observe(document.documentElement || document, { childList: true, subtree: true });
  setInterval(notifyWhenPlaying, 120);
})();
true;
`;

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function prepareNativeLiveSource(url: string) {
  return { source: { uri: url } as VideoSource };
}

function officialYangshipinPlayerUrl(channelUrl: string) {
  const channel = getYangshipinChannel(channelUrl);
  return channel ? `https://www.yangshipin.cn/tv/home?pid=${channel.livePid}` : '';
}

export default function LivePlayerScreen() {
  const router = useRouter();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const palette = useScreenPalette();
  const params = useLocalSearchParams<{
    kind?: string;
    url?: string;
    name?: string;
    channelId?: string;
    country?: string;
    sourceId?: string;
    sourceUrl?: string;
    sourceName?: string;
    logo?: string;
    tvgId?: string;
  }>();

  const kind = firstParam(params.kind);
  const {
    addLiveWatchHistory,
    isLiveFavorite,
    toggleLiveFavorite,
  } = useUserData();
  const [channelName, setChannelName] = useState(firstParam(params.name) ?? '直播');
  const [channelLogo, setChannelLogo] = useState(firstParam(params.logo) ?? '');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [currentUrl, setCurrentUrl] = useState(firstParam(params.url) ?? '');
  const [currentSource, setCurrentSource] = useState<VideoSource | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const [webPlayerReady, setWebPlayerReady] = useState(false);
  const [webError, setWebError] = useState('');
  const [webReloadNonce, setWebReloadNonce] = useState(0);
  const [reconnecting, setReconnecting] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerChannels, setDrawerChannels] = useState<IptvChannel[]>([]);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideDays, setGuideDays] = useState(() => getYangshipinGuideDays());
  const [guideDate, setGuideDate] = useState(() => getShanghaiDateKey(Date.now()));
  const [guideProgrammes, setGuideProgrammes] = useState<YangshipinProgramme[]>([]);
  const [guideLoading, setGuideLoading] = useState(false);
  const [guideError, setGuideError] = useState('');
  const [guideRetryNonce, setGuideRetryNonce] = useState(0);
  const [guideNowMs, setGuideNowMs] = useState(() => Date.now());
  const [guideX] = useState(() => new Animated.Value(SIDE_PANEL_WIDTH));
  const guideRequestRef = useRef(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [drawerX] = useState(() => new Animated.Value(SIDE_PANEL_WIDTH));
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  const libraryStreamsRef = useRef<IptvLibraryStream[]>([]);
  const libraryStreamIndexRef = useRef(0);
  const officialChannel = getYangshipinChannel(currentUrl);
  const useOfficialWebPlayer = Boolean(officialChannel);
  const officialPlayerUrl = useOfficialWebPlayer ? officialYangshipinPlayerUrl(currentUrl) : '';
  // 每次加载/切台递增；异步结果返回时若代数已变化则丢弃。
  const loadGenRef = useRef(0);
  // 串行化 replaceAsync，保证最后发起的源最后生效。
  const replaceChainRef = useRef<Promise<void>>(Promise.resolve());
  const channelNameRef = useRef(channelName);
  useEffect(() => {
    channelNameRef.current = channelName;
  }, [channelName]);

  const player = useVideoPlayer(null, () => {});
  const replaceSource = useCallback((source: VideoSource) => {
    const run = replaceChainRef.current
      .catch(() => {})
      .then(() => player.replaceAsync(source));
    replaceChainRef.current = run;
    return run;
  }, [player]);
  const { status } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });
  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  useEffect(() => {
    Animated.timing(drawerX, {
      toValue: drawerOpen ? 0 : SIDE_PANEL_WIDTH,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [drawerOpen, drawerX]);

  useEffect(() => {
    Animated.timing(guideX, {
      toValue: guideOpen ? 0 : SIDE_PANEL_WIDTH,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [guideOpen, guideX]);

  useEffect(() => {
    if (!guideOpen) return;
    const timer = setInterval(() => setGuideNowMs(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, [guideOpen]);

  useEffect(() => {
    if (!guideOpen || !isYangshipinChannelUrl(currentUrl)) return;
    const requestId = ++guideRequestRef.current;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开面板或切换日期后立即展示加载态，旧请求由 AbortController 取消
    setGuideLoading(true);
    setGuideError('');
    setGuideProgrammes([]);
    void fetchYangshipinProgrammes(currentUrl, guideDate, { signal: controller.signal })
      .then((programmes) => {
        if (requestId !== guideRequestRef.current) return;
        setGuideProgrammes(programmes);
      })
      .catch((reason) => {
        if (requestId !== guideRequestRef.current) return;
        if (reason instanceof Error && reason.name === 'AbortError') return;
        setGuideError(reason instanceof Error ? reason.message : '节目单加载失败');
      })
      .finally(() => {
        if (requestId === guideRequestRef.current) setGuideLoading(false);
      });
    return () => controller.abort();
  }, [currentUrl, guideDate, guideOpen, guideRetryNonce]);

  useEffect(() => {
    if (kind !== 'm3u') return;
    const sourceId = Number(firstParam(params.sourceId));
    const channelUrl = firstParam(params.url) ?? '';
    const explicitSourceUrl = firstParam(params.sourceUrl);
    const builtinSourceUrl = isYangshipinChannelUrl(channelUrl)
      ? (getYangshipinChannel(channelUrl)?.group === '卫视'
        ? YANGSHIPIN_SATELLITE_SOURCE_URL
        : YANGSHIPIN_CCTV_SOURCE_URL)
      : '';
    const sourceUrl = explicitSourceUrl || builtinSourceUrl;
    let cancelled = false;
    (async () => {
      try {
        let channels = sourceId ? await getCachedIptvChannels(db, sourceId) : null;
        if ((!channels || channels.length === 0) && sourceUrl) {
          channels = await fetchIptvChannels(sourceUrl);
        }
        if (!cancelled) setDrawerChannels(channels ?? []);
      } catch (error) {
        console.warn('[LivePlayer] Failed to load channel list:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, kind, params.sourceId, params.sourceUrl, params.url]);

  useEffect(() => {
    const gen = ++loadGenRef.current;
    let cancelled = false;
    let nativePlayback = true;
    const isStale = () => cancelled || gen !== loadGenRef.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 异步加载开始前置 loading，随后 await 换源
    setLoading(true);
    setErrorMsg('');

    const prepare = async () => {
      try {
        if (kind === 'm3u') {
          libraryStreamsRef.current = [];
          libraryStreamIndexRef.current = 0;
          const channelUrl = firstParam(params.url) ?? '';
          if (!channelUrl) throw new Error('缺少播放地址');
          const isOfficialWebChannel = Boolean(getYangshipinChannel(channelUrl));
          if (isOfficialWebChannel) {
            nativePlayback = false;
            if (isStale()) return;
            setCurrentUrl(channelUrl);
            setChannelName(firstParam(params.name) ?? '直播');
            setChannelLogo(firstParam(params.logo) ?? '');
            setCurrentSource(null);
            setWebError('');
            setWebLoading(true);
              setWebPlayerReady(false);
            retryCountRef.current = 0;
            const sourceId = Number(firstParam(params.sourceId));
            void addLiveWatchHistory({
              kind: 'm3u',
              channelId: null,
              channelName: firstParam(params.name) ?? '直播',
              channelUrl,
              tvgId: firstParam(params.tvgId) ?? null,
              sourceId: Number.isFinite(sourceId) && sourceId > 0 ? sourceId : null,
              sourceName: firstParam(params.sourceName) ?? '',
              logo: firstParam(params.logo) ?? '',
            });
          } else {
            const prepared = prepareNativeLiveSource(channelUrl);
            if (isStale()) return;
            await replaceSource(prepared.source);
            if (!isStale()) {
              setCurrentUrl(channelUrl);
              setChannelName(firstParam(params.name) ?? '直播');
              setChannelLogo(firstParam(params.logo) ?? '');
              setCurrentSource(prepared.source);
              retryCountRef.current = 0;
              const sourceId = Number(firstParam(params.sourceId));
              void addLiveWatchHistory({
                kind: 'm3u',
                channelId: null,
                channelName: firstParam(params.name) ?? '直播',
                channelUrl,
                tvgId: firstParam(params.tvgId) ?? null,
                sourceId: Number.isFinite(sourceId) && sourceId > 0 ? sourceId : null,
                sourceName: firstParam(params.sourceName) ?? '',
                logo: firstParam(params.logo) ?? '',
              });
            }
          }
        } else {
          const channelId = firstParam(params.channelId) ?? '';
          if (!channelId) throw new Error('缺少频道 ID');
          const streams = await getIptvLibraryStreams(db, channelId);
          const candidates = getSortedIptvLibraryStreams(streams);
          if (candidates.length === 0) throw new Error('该频道暂无可用播放源');
          libraryStreamsRef.current = candidates;
          libraryStreamIndexRef.current = 0;
          const stream = candidates[0];

          const headers: Record<string, string> = {};
          if (stream.referrer) headers.Referer = stream.referrer;
          if (stream.userAgent) headers['User-Agent'] = stream.userAgent;

          if (isStale()) return;
          const source: VideoSource = Object.keys(headers).length > 0
            ? { uri: stream.url, headers }
            : { uri: stream.url };
          await replaceSource(source);
          if (!isStale()) {
            setCurrentUrl(stream.url);
            setChannelName(stream.title || firstParam(params.name) || '直播');
            setChannelLogo('');
            setCurrentSource(source);
            retryCountRef.current = 0;
            void addLiveWatchHistory({
              kind: 'library',
              channelId: firstParam(params.channelId) ?? null,
              channelName: stream.title || firstParam(params.name) || '直播',
              channelUrl: stream.url,
              tvgId: null,
              sourceId: null,
              sourceName: '在线频道库',
              logo: '',
            });
          }
        }

        if (!isStale()) {
          if (nativePlayback) player.play();
          setLoading(false);
          setPlaybackFailed(false);
        }
      } catch (error) {
        if (!isStale()) {
          setErrorMsg(error instanceof Error ? error.message : '播放失败');
          setLoading(false);
        }
      }
    };

    void prepare();
    return () => {
      cancelled = true;
    };
  }, [addLiveWatchHistory, db, kind, params.channelId, params.name, params.logo, params.sourceId, params.sourceName, params.tvgId, params.url, player, replaceSource, retryNonce]);

  const showLoading = !useOfficialWebPlayer && (loading || (!isPlaying && status !== 'error' && !errorMsg));

  useEffect(() => {
    if (status !== 'error' || !currentSource || errorMsg) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 响应原生播放器 status 变化（外部系统）
      if (status !== 'error') setPlaybackFailed(false);
      return;
    }

    if (kind === 'library') {
      const nextIndex = libraryStreamIndexRef.current + 1;
      if (nextIndex >= libraryStreamsRef.current.length) {
        setPlaybackFailed(true);
        setReconnecting(false);
        return;
      }

      const gen = loadGenRef.current;
      const streams = libraryStreamsRef.current;
      const tryStream = async (index: number): Promise<void> => {
        const stream = streams[index];
        const headers: Record<string, string> = {};
        if (stream.referrer) headers.Referer = stream.referrer;
        if (stream.userAgent) headers['User-Agent'] = stream.userAgent;
        const source: VideoSource = Object.keys(headers).length > 0
          ? { uri: stream.url, headers }
          : { uri: stream.url };
        libraryStreamIndexRef.current = index;
        try {
          await replaceSource(source);
          if (gen !== loadGenRef.current) return;
          player.play();
          const name = stream.title || channelNameRef.current;
          setCurrentUrl(stream.url);
          setChannelName(name);
          setCurrentSource(source);
          void addLiveWatchHistory({
            kind: 'library',
            channelId: firstParam(params.channelId) ?? null,
            channelName: name,
            channelUrl: stream.url,
            tvgId: null,
            sourceId: null,
            sourceName: '在线频道库',
            logo: '',
          });
        } catch (error) {
          console.warn('[LivePlayer] Library stream fallback failed:', error);
          if (gen !== loadGenRef.current) return;
          if (index + 1 < streams.length) return tryStream(index + 1);
          setPlaybackFailed(true);
        }
      };

      libraryStreamIndexRef.current = nextIndex;
      setPlaybackFailed(false);
      setReconnecting(true);
      const timer = setTimeout(() => {
        void tryStream(nextIndex).finally(() => {
          if (gen === loadGenRef.current) setReconnecting(false);
        });
      }, 1400);
      return () => clearTimeout(timer);
    }

    if (retryCountRef.current >= 3) {
      setPlaybackFailed(true);
      setReconnecting(false);
      return;
    }
    setPlaybackFailed(false);
    setReconnecting(true);
    retryCountRef.current += 1;
    const retryGen = loadGenRef.current;
    const timer = setTimeout(async () => {
      if (retryGen !== loadGenRef.current) return;
      try {
        await replaceSource(currentSource);
        if (retryGen !== loadGenRef.current) return;
        player.play();
      } catch (error) {
        console.warn('[LivePlayer] Retry failed:', error);
        if (retryGen !== loadGenRef.current) return;
        // replaceSource rejected without a player status transition, so this
        // effect won't re-run; surface the failed/retry UI instead of a black screen.
        setPlaybackFailed(true);
      }
      setReconnecting(false);
    }, 1600);
    return () => clearTimeout(timer);
  }, [status, currentSource, currentUrl, errorMsg, player, kind, addLiveWatchHistory, params.channelId, replaceSource]);

  const switchChannel = useCallback(async (channel: IptvChannel) => {
    setDrawerOpen(false);
    setGuideOpen(false);
    setErrorMsg('');
    const gen = ++loadGenRef.current;
    try {
      if (getYangshipinChannel(channel.url)) {
        if (gen !== loadGenRef.current) return;
        player.pause();
        setCurrentUrl(channel.url);
        setChannelName(channel.name);
        setChannelLogo(channel.logo ?? '');
        setCurrentSource(null);
        setWebError('');
        setWebLoading(true);
        setWebReloadNonce((value) => value + 1);
        setControlsVisible(true);
        retryCountRef.current = 0;
        const sourceId = Number(firstParam(params.sourceId));
        void addLiveWatchHistory({
          kind: 'm3u',
          channelId: null,
          channelName: channel.name,
          channelUrl: channel.url,
          tvgId: channel.tvgId ?? null,
          sourceId: Number.isFinite(sourceId) && sourceId > 0 ? sourceId : null,
          sourceName: firstParam(params.sourceName) ?? '',
          logo: channel.logo ?? '',
        });
        return;
      }
      const prepared = prepareNativeLiveSource(channel.url);
      await replaceSource(prepared.source);
      if (gen !== loadGenRef.current) return;
      player.play();
      setCurrentUrl(channel.url);
      setChannelName(channel.name);
      setChannelLogo(channel.logo ?? '');
      setCurrentSource(prepared.source);
      retryCountRef.current = 0;
      const sourceId = Number(firstParam(params.sourceId));
      void addLiveWatchHistory({
        kind: 'm3u',
        channelId: null,
        channelName: channel.name,
        channelUrl: channel.url,
        tvgId: channel.tvgId ?? null,
        sourceId: Number.isFinite(sourceId) && sourceId > 0 ? sourceId : null,
        sourceName: firstParam(params.sourceName) ?? '',
        logo: channel.logo ?? '',
      });
    } catch (error) {
      console.warn('[LivePlayer] Failed to switch channel:', error);
      if (gen !== loadGenRef.current) return;
      setErrorMsg(error instanceof Error ? error.message : '切换失败');
    }
  }, [addLiveWatchHistory, params.sourceId, params.sourceName, player, replaceSource]);

  const retryPlayback = useCallback(async () => {
    if (!currentSource) return;
    retryCountRef.current = 0;
    setPlaybackFailed(false);
    setReconnecting(true);
    try {
      await replaceSource(currentSource);
      player.play();
    } catch (error) {
      console.warn('[LivePlayer] Manual retry failed:', error);
    }
    setReconnecting(false);
  }, [currentSource, player, replaceSource]);

  const favoriteKind = kind === 'library' ? 'library' : 'm3u';
  const favoriteChannelId = favoriteKind === 'library'
    ? (firstParam(params.channelId) ?? null)
    : null;
  const favoriteKey = liveFavoriteChannelKey(favoriteKind, favoriteChannelId, currentUrl);
  const favorite = isLiveFavorite(favoriteKind, favoriteKey);

  const handleToggleFavorite = useCallback(async () => {
    if (!favoriteKey) return;
    const sourceId = Number(firstParam(params.sourceId));
    try {
      await toggleLiveFavorite({
        kind: favoriteKind,
        channelId: favoriteChannelId,
        channelName,
        channelUrl: currentUrl,
        sourceId: favoriteKind === 'm3u' && Number.isFinite(sourceId) && sourceId > 0
          ? sourceId
          : null,
        sourceName: favoriteKind === 'm3u'
          ? (firstParam(params.sourceName) ?? '')
          : '在线频道库',
        logo: favoriteKind === 'm3u' ? channelLogo : '',
      });
    } catch (error) {
      console.warn('[LivePlayer] Failed to toggle favorite:', error);
    }
  }, [
    channelLogo,
    channelName,
    currentUrl,
    favoriteChannelId,
    favoriteKind,
    favoriteKey,
    params.sourceId,
    params.sourceName,
    toggleLiveFavorite,
  ]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    if (useOfficialWebPlayer) return;
    controlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      controlsTimerRef.current = null;
    }, 5000);
  }, [useOfficialWebPlayer]);

  useEffect(() => {
    if (useOfficialWebPlayer) {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
      return;
    }
    // controlsVisible 初始即为 true，挂载时只需启动自动隐藏计时器。
    controlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      controlsTimerRef.current = null;
    }, 5000);
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [showControls, useOfficialWebPlayer]);

  const handleBack = useCallback(() => {
    if (guideOpen) {
      setGuideOpen(false);
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/tv');
    }
  }, [guideOpen, router]);

  const openProgrammeGuide = useCallback(() => {
    if (!isYangshipinChannelUrl(currentUrl)) return;
    showControls();
    setDrawerOpen(false);
    if (guideOpen) {
      setGuideOpen(false);
      return;
    }
    const now = Date.now();
    const days = getYangshipinGuideDays(now);
    const today = days.find((day) => day.isToday)?.dateKey ?? days[0].dateKey;
    setGuideDays(days);
    setGuideNowMs(now);
    if (!days.some((day) => day.dateKey === guideDate)) setGuideDate(today);
    setGuideOpen(true);
  }, [currentUrl, guideDate, guideOpen, showControls]);

  const guideCurrentProgramme = getCurrentProgramme(guideProgrammes, guideNowMs);
  const guideNextProgramme = guideProgrammes.find((programme) => programme.start > guideNowMs) ?? null;
  const guideCurrentIndex = guideCurrentProgramme
    ? guideProgrammes.findIndex((programme) => programme.start === guideCurrentProgramme.start)
    : -1;
  const guideSelectedDay = guideDays.find((day) => day.dateKey === guideDate) ?? guideDays[0];

  return (
    <View style={styles.container}>
      <StatusBar hidden />
      {useOfficialWebPlayer ? (
        <View style={styles.officialWebContainer}>
          {officialPlayerUrl ? (
            <WebView
              key={`${currentUrl}-${webReloadNonce}`}
              source={{ uri: officialPlayerUrl }}
              userAgent={OFFICIAL_DESKTOP_USER_AGENT}
              originWhitelist={['https://*', 'http://*', 'about:blank']}
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              sharedCookiesEnabled
              mediaPlaybackRequiresUserAction={false}
              allowsInlineMediaPlayback
              allowsFullscreenVideo
              mixedContentMode="always"
              androidLayerType="hardware"
              pointerEvents={drawerOpen || guideOpen ? 'none' : 'auto'}
              scrollEnabled={false}
              overScrollMode="never"
              bounces={false}
              setSupportMultipleWindows={false}
              injectedJavaScript={OFFICIAL_PLAYER_BOOTSTRAP}
              onLoadStart={() => {
                setWebLoading(true);
                setWebPlayerReady(false);
                setWebError('');
              }}
              injectedJavaScriptBeforeContentLoaded={OFFICIAL_PLAYER_BOOTSTRAP}
              onMessage={(event) => {
                if (event.nativeEvent.data !== 'MOVIENIGHT_PLAYER_READY') return;
                setWebPlayerReady(true);
                setWebLoading(false);
              }}
              onError={(event) => {
                setWebLoading(false);
                setWebPlayerReady(false);
                setWebError(event.nativeEvent.description || '官方播放器加载失败');
              }}
              onHttpError={(event) => {
                if (event.nativeEvent.statusCode >= 400) {
                  setWebLoading(false);
                  setWebPlayerReady(false);
                  setWebError(`官方播放器返回 HTTP ${event.nativeEvent.statusCode}`);
                }
              }}
              style={[styles.officialWebView, !webPlayerReady && styles.officialWebViewHidden]}
            />
          ) : null}
          {webLoading && !webError ? (
            <View style={styles.webLoadingOverlay} pointerEvents="none">
              <DotsLoading />
              <Text style={styles.loadingText}>正在加载央视频官方播放器…</Text>
            </View>
          ) : null}
          {webError ? (
            <View style={styles.errorOverlay}>
              <Text style={styles.errorText}>官方播放器加载失败</Text>
              <Text style={styles.webErrorDetail}>{webError}</Text>
              <Pressable
                style={styles.retryButton}
                onPress={() => {
                  setWebError('');
                  setWebLoading(true);
                  setWebPlayerReady(false);
                  setWebReloadNonce((value) => value + 1);
                }}>
                <Text style={styles.retryText}>重新加载</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : !errorMsg ? (
        <VideoView
          player={player}
          nativeControls={false}
          pointerEvents="none"
          contentFit="contain"
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {!useOfficialWebPlayer ? <Pressable style={styles.tapOverlay} onPress={showControls} /> : null}

      {showLoading && !errorMsg ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <DotsLoading />
          <Text style={styles.loadingText}>正在加载直播…</Text>
        </View>
      ) : null}

      {reconnecting && !errorMsg ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <DotsLoading />
          <Text style={styles.loadingText}>正在重连…</Text>
        </View>
      ) : null}

      {playbackFailed && !errorMsg ? (
        <View style={styles.errorOverlay}>
          <Text style={styles.errorText}>播放失败，请重试</Text>
          <Pressable style={styles.retryButton} onPress={retryPlayback}>
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {errorMsg ? (
        <View style={styles.errorOverlay}>
          <Text style={styles.errorText}>{errorMsg}</Text>
          <Pressable style={styles.retryButton} onPress={() => setRetryNonce((value) => value + 1)}>
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        </View>
      ) : null}

      {controlsVisible ? (
        <View style={[styles.topLeftControls, { top: insets.top + 8 }]}>
          <Pressable
            style={styles.backButton}
            onPress={handleBack}
            hitSlop={8}
            accessibilityLabel="返回">
            <ChevronLeft size={27} color="#fff" strokeWidth={2.15} />
          </Pressable>
          <Text style={styles.channelName} numberOfLines={1}>{channelName}</Text>
        </View>
      ) : null}

      {controlsVisible ? (
        <View style={[styles.topRightControls, { top: insets.top + 8 }]}>
          {kind === 'm3u' ? (
            <Pressable
              style={styles.controlButton}
              onPress={() => {
                showControls();
                setDrawerOpen(true);
              }}
              hitSlop={8}
              accessibilityLabel="频道列表">
              <List size={20} color="#fff" strokeWidth={2} />
            </Pressable>
          ) : null}
          {isYangshipinChannelUrl(currentUrl) ? (
            <Pressable
              style={styles.controlButton}
              onPress={openProgrammeGuide}
              hitSlop={8}
              accessibilityLabel="节目单">
              <CalendarDays size={20} color="#fff" strokeWidth={2} />
            </Pressable>
          ) : null}
          <Pressable
            style={[styles.controlButton, styles.favoriteButton]}
            collapsable={false}
            onPress={() => {
              showControls();
              void handleToggleFavorite();
            }}
            hitSlop={8}
            accessibilityLabel={favorite ? '取消收藏' : '收藏频道'}
            accessibilityState={{ selected: favorite }}>
            <Heart
              size={21}
              color="#fff"
              strokeWidth={2}
              fill={favorite ? '#fff' : 'transparent'}
              pointerEvents="none"
            />
          </Pressable>
        </View>
      ) : null}

      {drawerOpen ? <Pressable style={styles.drawerBackdrop} onPress={() => setDrawerOpen(false)} /> : null}
      <Animated.View style={[styles.channelDrawer, { transform: [{ translateX: drawerX }] }]}>
        <View style={styles.drawerHeader}>
          <Text style={styles.drawerTitle}>频道列表</Text>
          <Pressable onPress={() => setDrawerOpen(false)} hitSlop={10}>
            <X size={20} color="#fff" strokeWidth={1.8} />
          </Pressable>
        </View>
        <FlatList
          data={drawerChannels}
          keyExtractor={(item) => item.url}
          renderItem={({ item }) => {
            const isActive = item.url === currentUrl;
            return (
              <Pressable
                style={[styles.drawerChannel, isActive && styles.drawerChannelActive]}
                onPress={() => switchChannel(item)}>
                <Text style={[styles.drawerChannelText, isActive && styles.drawerChannelTextActive]} numberOfLines={1}>
                  {item.name}
                </Text>
              </Pressable>
            );
          }}
          showsVerticalScrollIndicator={false}
        />
      </Animated.View>

      {guideOpen ? (
        <Pressable style={styles.guideBackdrop} onPress={() => setGuideOpen(false)} />
      ) : null}
      <Animated.View
        pointerEvents={guideOpen ? 'auto' : 'none'}
        style={[styles.guidePanel, { transform: [{ translateX: guideX }] }]}>
        <View style={[styles.guideHeader, { paddingTop: Math.max(insets.top, 10) }]}>
          <View style={styles.guideHeaderText}>
            <Text style={styles.drawerTitle}>节目单</Text>
            <Text style={styles.guideChannel} numberOfLines={1}>{channelName} · 北京时间</Text>
          </View>
          <Pressable onPress={() => setGuideOpen(false)} hitSlop={10} accessibilityLabel="关闭节目单">
            <X size={20} color="#FFFFFF" strokeWidth={1.9} />
          </Pressable>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.guideDays}>
          {guideDays.map((day) => {
            const selected = day.dateKey === guideDate;
            return (
              <Pressable
                key={day.dateKey}
                onPress={() => setGuideDate(day.dateKey)}
                style={styles.guideDayTab}>
                <Text style={[styles.guideDayLabel, { color: selected ? palette.accent : day.isToday ? '#FFFFFF' : 'rgba(255,255,255,0.58)' }]}>{day.label}</Text>
                <Text style={[styles.guideDayDate, { color: selected ? palette.accent : 'rgba(255,255,255,0.42)' }]}>
                  {day.dateKey.slice(4, 6)}/{day.dateKey.slice(6, 8)}
                </Text>
                <View style={[styles.guideDayIndicator, { backgroundColor: selected ? palette.accent : 'transparent' }]} />
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.guideSummary}>
          <Text style={styles.guideSummaryDay}>
            {guideSelectedDay.label} · {guideSelectedDay.dateKey.slice(4, 6)}/{guideSelectedDay.dateKey.slice(6, 8)} {guideSelectedDay.weekday}
          </Text>
          <Text style={styles.guideSummaryCount}>
            {guideLoading ? '加载中' : `${guideProgrammes.length} 档`}
          </Text>
        </View>

        {guideLoading ? (
          <View style={styles.guideState}>
            <ActivityIndicator size="small" color="rgba(255,255,255,0.6)" />
            <Text style={styles.guideStateText}>正在加载节目单…</Text>
          </View>
        ) : guideError ? (
          <View style={styles.guideState}>
            <Text style={styles.guideStateText}>{guideError}</Text>
            <Pressable onPress={() => setGuideRetryNonce((value) => value + 1)} style={styles.guideRetry}>
              <Text style={styles.guideRetryText}>重试</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            key={`${currentUrl}-${guideDate}-${guideProgrammes.length > 0 ? 'ready' : 'empty'}`}
            data={guideProgrammes}
            keyExtractor={(item, index) => `${item.start}-${index}`}
            showsVerticalScrollIndicator={false}
            initialScrollIndex={guideSelectedDay.isToday && guideCurrentIndex >= 0 ? Math.max(0, guideCurrentIndex - 2) : undefined}
            getItemLayout={(_, index) => ({ length: GUIDE_ROW_HEIGHT, offset: GUIDE_ROW_HEIGHT * index, index })}
            ListEmptyComponent={(
              <View style={styles.guideState}>
                <Text style={styles.guideStateText}>当天暂无节目单</Text>
              </View>
            )}
            ListFooterComponent={guideProgrammes.length > 0 ? <View style={styles.guideListFooter} /> : undefined}
            renderItem={({ item }) => {
              const current = guideSelectedDay.isToday && guideNowMs >= item.start && guideNowMs < item.stop;
              const finished = guideNowMs >= item.stop;
              const isNext = guideSelectedDay.isToday && guideNextProgramme?.start === item.start;
              const progress = current
                ? Math.max(0, Math.min(1, (guideNowMs - item.start) / (item.stop - item.start)))
                : 0;
              const primaryColor = current ? palette.accent : finished ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.92)';
              return (
                <View style={styles.guideRow}>
                  <View style={styles.guideTimeColumn}>
                    <Text style={[styles.guideRowTime, { color: primaryColor }]}>{formatShanghaiClock(item.start)}</Text>
                    <Text style={[styles.guideRowEnd, { color: current ? palette.accent : 'rgba(255,255,255,0.38)' }]}>
                      {formatShanghaiClock(item.stop)} 结束
                    </Text>
                  </View>
                  <View style={styles.guideAxisColumn}>
                    <View style={styles.guideAxisLine} />
                    {current ? (
                      <View style={[styles.guideCurrentDot, { borderColor: palette.accent }]}>
                        <View style={[styles.guideCurrentDotCore, { backgroundColor: palette.accent }]} />
                      </View>
                    ) : (
                      <View style={[styles.guideDot, { borderColor: isNext ? palette.accent : 'rgba(255,255,255,0.28)', backgroundColor: isNext ? palette.accent : '#111111' }]} />
                    )}
                  </View>
                  <View style={styles.guideProgrammeText}>
                    <Text numberOfLines={2} style={[styles.guideRowTitle, { color: primaryColor }]}>{item.title}</Text>
                    {current ? (
                      <View style={styles.guideLiveRow}>
                        <Text style={[styles.guideLiveText, { color: palette.accent }]}>正在播出</Text>
                        <View style={styles.guideProgressTrack}>
                          <View style={[styles.guideProgressValue, { backgroundColor: palette.accent, width: `${progress * 100}%` }]} />
                        </View>
                      </View>
                    ) : isNext ? (
                      <Text style={[styles.guideNextText, { color: palette.accent }]}>下一档</Text>
                    ) : null}
                  </View>
                </View>
              );
            }}
          />
        )}
      </Animated.View>
    </View>
  );
}

function formatShanghaiClock(timestampMs: number) {
  const shanghai = new Date(timestampMs + 8 * 60 * 60 * 1000);
  return `${String(shanghai.getUTCHours()).padStart(2, '0')}:${String(shanghai.getUTCMinutes()).padStart(2, '0')}`;
}

function DotsLoading() {
  const [dots] = useState(() => [
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]);

  useEffect(() => {
    const animations = dots.map((dot, index) => Animated.loop(
      Animated.sequence([
        Animated.delay(index * 140),
        Animated.timing(dot, {
          toValue: 1,
          duration: 260,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(dot, {
          toValue: 0,
          duration: 260,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay((2 - index) * 140),
      ])
    ));
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [dots]);

  return (
    <View style={styles.dots}>
      {dots.map((dot, index) => (
        <Animated.View
          key={`live-dot-${index}`}
          style={[
            styles.dot,
            {
              opacity: dot.interpolate({
                inputRange: [0, 1],
                outputRange: [0.35, 1],
              }),
              transform: [{
                translateY: dot.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -6],
                }),
              }],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  officialWebContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000',
  },
  officialWebView: {
    flex: 1,
    backgroundColor: '#000',
  },
  officialWebViewHidden: { opacity: 0 },
  webLoadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  webErrorDetail: {
    maxWidth: 520,
    color: 'rgba(255,255,255,0.6)',
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '500',
    textAlign: 'center',
  },
  tapOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  loadingText: {
    color: '#fff',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  dots: {
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#fff',
  },
  errorOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 28,
  },
  errorText: {
    color: '#fff',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 40,
    paddingHorizontal: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    color: '#fff',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  topLeftControls: {
    position: 'absolute',
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: SCREEN_WIDTH * 0.72,
    zIndex: 2,
    elevation: 2,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  channelName: {
    marginLeft: 8,
    color: '#fff',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  topRightControls: {
    position: 'absolute',
    right: 12,
    flexDirection: 'column',
    gap: 8,
    zIndex: 2,
    elevation: 2,
  },
  controlButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.42)',
  },
  favoriteButton: {
    backgroundColor: 'transparent',
  },
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.42)',
    zIndex: 3,
    elevation: 3,
  },
  channelDrawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: SIDE_PANEL_WIDTH,
    backgroundColor: '#111111',
    zIndex: 4,
    elevation: 4,
  },
  guideBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.24)',
    zIndex: 5,
    elevation: 5,
  },
  guidePanel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: SIDE_PANEL_WIDTH,
    backgroundColor: '#111111',
    zIndex: 6,
    elevation: 6,
  },
  guideHeader: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  guideHeaderText: { flex: 1, minWidth: 0 },
  guideChannel: { marginTop: 1, color: 'rgba(255,255,255,0.52)', fontSize: 10, lineHeight: 14, fontWeight: '600' },
  guideDays: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 5, gap: 18 },
  guideDayTab: {
    width: 40,
    height: 54,
    paddingTop: 4,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  guideDayLabel: { textAlign: 'center', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  guideDayDate: { marginTop: 1, textAlign: 'center', fontSize: 9, lineHeight: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  guideDayIndicator: { width: 12, height: 2, marginTop: 5, borderRadius: 1 },
  guideSummary: {
    minHeight: 30,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  guideSummaryDay: { color: 'rgba(255,255,255,0.52)', fontSize: 10, lineHeight: 14, fontWeight: '700' },
  guideSummaryCount: { color: 'rgba(255,255,255,0.38)', fontSize: 10, lineHeight: 14, fontWeight: '600' },
  guideState: {
    flex: 1,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  guideListFooter: { height: 120 },
  guideStateText: { color: 'rgba(255,255,255,0.56)', textAlign: 'center', fontSize: 12, lineHeight: 17, fontWeight: '600' },
  guideRetry: { paddingHorizontal: 15, paddingVertical: 8, backgroundColor: 'rgba(255,255,255,0.12)' },
  guideRetryText: { color: '#FFFFFF', fontSize: 11, lineHeight: 15, fontWeight: '800' },
  guideRow: {
    height: GUIDE_ROW_HEIGHT,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  guideTimeColumn: { width: 54 },
  guideRowTime: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  guideRowEnd: { marginTop: 2, fontSize: 9, lineHeight: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
  guideAxisColumn: { width: 24, height: '100%', alignItems: 'center', justifyContent: 'center' },
  guideAxisLine: { position: 'absolute', top: 0, bottom: 0, left: 11.5, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  guideCurrentDot: { width: 13, height: 13, borderRadius: 6.5, borderWidth: 1.5, backgroundColor: '#111111', alignItems: 'center', justifyContent: 'center' },
  guideCurrentDotCore: { width: 4, height: 4, borderRadius: 2 },
  guideDot: { width: 6, height: 6, borderRadius: 3, borderWidth: 1 },
  guideProgrammeText: { flex: 1, minWidth: 0, marginLeft: 8 },
  guideRowTitle: { fontSize: 12, lineHeight: 17, fontWeight: '700' },
  guideLiveRow: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  guideLiveText: { fontSize: 8, lineHeight: 11, fontWeight: '800' },
  guideProgressTrack: { width: 44, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' },
  guideProgressValue: { height: 2 },
  guideNextText: { marginTop: 3, fontSize: 8, lineHeight: 11, fontWeight: '800' },
  drawerHeader: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.18)',
  },
  drawerTitle: {
    color: '#fff',
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
  },
  drawerChannel: {
    minHeight: 48,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  drawerChannelActive: {
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  drawerChannelText: {
    color: '#FAFAFA',
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  drawerChannelTextActive: {
    fontWeight: '800',
  },
});
