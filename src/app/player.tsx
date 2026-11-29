import { EpisodeList } from '@/components/movie/episode-list';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeletons/skeleton';
import { VodInfoSection } from '@/components/movie/vod-info-section';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { PLAYER_AUTO_NEXT_EPISODE_SETTING_KEY, PLAYER_AUTO_PLAY_SETTING_KEY, PLAYER_HEIGHT_SETTING_KEY, PLAYER_RECORD_PROGRESS_SETTING_KEY } from '@/constants/app-settings';
import { Spacing } from '@/constants/theme';
import { useAppDialog } from '@/context/app-dialog-context';
import { useDownloads } from '@/context/download-context';
import { useUserData } from '@/context/user-data-context';
import { useTheme } from '@/hooks/use-theme';
import type { Episode, VodDetail } from '@/models/vod';
import { fetchVodDetail, parseEpisodes } from '@/services/cms-api';
import {
  deleteAppSetting,
  getAppSetting,
  pruneAppSettingsByPrefix,
  setAppSetting,
  updateWatchHistoryProgress as dbUpdateWatchHistoryProgress,
} from '@/services/database';
import { PlaybackCoordinator } from '@/services/playback-coordinator';
import { resolvePlaybackUrl, type PlaybackResolveResult } from '@/services/playback-resolver';
import { bufferPercentFor, buildBufferOptions } from '@/utils/playback';
import {
  formatBufferingLabel,
  PLAYER_BACK_BUTTON_ALIGNMENT,
  PLAYER_CONTROLS_HIDE_MS,
  shouldHideControlsAfterBuffering,
  shouldMarkPlaybackResumePending,
  shouldAutoHidePlayerControls,
} from '@/utils/player-overlay';
import { useEvent } from 'expo';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useVideoPlayer, VideoView, type VideoPlayer, type VideoSource } from 'expo-video';
import { ChevronLeft, ChevronRight, Download, Heart, ListVideo, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Dimensions, Easing, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function playbackErrorMessage(message?: string) {
  const text = message ?? '当前地址无法播放或被站点限制。';
  if (/\b403\b|forbidden/i.test(text)) {
    return '播放地址被资源站拒绝访问（403），通常是防盗链或地址已过期。请点重试重新解析，或切换播放线路/资源站。';
  }
  return `播放器错误：${text}`;
}

function createAbortError() {
  const error = new Error('播放请求已取消');
  error.name = 'AbortError';
  return error;
}

function readablePlaybackError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  const message = String(error);
  return message && message !== '[object Object]' ? message : '播放失败，请重试';
}

async function replaceVideoSourceAndWaitReady(
  player: VideoPlayer,
  source: VideoSource,
  signal: AbortSignal
) {
  if (signal.aborted) throw createAbortError();

  return new Promise<{ duration: number }>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      sourceSubscription.remove();
      statusSubscription.remove();
      signal.removeEventListener('abort', handleAbort);
      if (timer) clearTimeout(timer);
    };
    const finish = (duration: number) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ duration: Number.isFinite(duration) ? Math.max(0, duration) : 0 });
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const handleAbort = () => fail(createAbortError());

    const sourceSubscription = player.addListener('sourceLoad', ({ duration }) => {
      finish(duration);
    });
    const statusSubscription = player.addListener('statusChange', ({ status: nextStatus, error: nextError }) => {
      if (nextStatus === 'error') {
        fail(new Error(nextError?.message || '播放器加载失败'));
      }
    });

    signal.addEventListener('abort', handleAbort, { once: true });
    timer = setTimeout(() => {
      fail(new Error('播放加载超时，请重试'));
    }, 30000);

    player.replaceAsync(source).then(() => {
      const duration = Number(player.duration);
      if (duration > 0) finish(duration);
    }).catch(fail);
  });
}

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const DEFAULT_VIDEO_HEIGHT = Math.min(SCREEN_WIDTH * 0.56, 360);
const MIN_VIDEO_HEIGHT = Math.max(120, DEFAULT_VIDEO_HEIGHT);
const MAX_VIDEO_HEIGHT = SCREEN_HEIGHT * 0.8;

function clampVideoHeight(height: number) {
  return Math.min(MAX_VIDEO_HEIGHT, Math.max(MIN_VIDEO_HEIGHT, height));
}

function settingToBoolean(value: string | null, fallback: boolean) {
  if (value === '1') return true;
  if (value === '0') return false;
  return fallback;
}

const PLAYBACK_PROGRESS_SETTING_PREFIX = 'player.progress.';
const PLAYBACK_PROGRESS_MAX_ENTRIES = 200;
const PLAYBACK_PROGRESS_SAVE_INTERVAL_MS = 5000;
// Matches the restore guards in shouldRestorePlaybackProgress: positions at or below
// the start threshold or within the end guard are never restored, so the saved
// key is removed instead of written.
const PLAYBACK_PROGRESS_START_SECONDS = 3;
const PLAYBACK_PROGRESS_END_GUARD_SECONDS = 10;

function playbackProgressSettingKey(rawUrl: string) {
  return `${PLAYBACK_PROGRESS_SETTING_PREFIX}${rawUrl}`;
}

function readFiniteNumber(read: () => number, fallback: number) {
  try {
    const value = Number(read());
    return Number.isFinite(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function PlayerInfoSkeleton() {
  return (
    <SkeletonGroup>
      <View style={styles.infoSkeleton}>
        <View style={styles.skeletonTitleRow}>
          <SkeletonBlock style={styles.skeletonTitle} />
          <SkeletonBlock style={styles.skeletonAction} />
          <SkeletonBlock style={styles.skeletonAction} />
        </View>
        <SkeletonBlock style={[styles.skeletonMeta, { width: '42%' }]} />
        <SkeletonBlock style={[styles.skeletonMeta, { width: '72%' }]} />
        <View style={styles.skeletonInfoRow}>
          <SkeletonBlock style={styles.skeletonLabel} />
          <SkeletonBlock style={[styles.skeletonLine, { width: '48%' }]} />
        </View>
        <View style={styles.skeletonInfoRow}>
          <SkeletonBlock style={styles.skeletonLabel} />
          <View style={styles.skeletonValueGroup}>
            <SkeletonBlock style={styles.skeletonLine} />
            <SkeletonBlock style={[styles.skeletonLine, { width: '86%' }]} />
            <SkeletonBlock style={[styles.skeletonLine, { width: '58%' }]} />
          </View>
        </View>
        <View style={styles.skeletonInfoRow}>
          <SkeletonBlock style={styles.skeletonLabel} />
          <View style={styles.skeletonValueGroup}>
            <SkeletonBlock style={styles.skeletonLine} />
            <SkeletonBlock style={[styles.skeletonLine, { width: '75%' }]} />
          </View>
        </View>
      </View>
    </SkeletonGroup>
  );
}

function ThreeDotLoading() {
  const [dots] = useState(() => [
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]);

  useEffect(() => {
    const animations = dots.map((dot, index) => Animated.loop(
      Animated.sequence([
        Animated.delay(index * 120),
        Animated.timing(dot, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(dot, {
          toValue: 0,
          duration: 220,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.delay((2 - index) * 120),
      ])
    ));
    animations.forEach((animation) => animation.start());
    return () => animations.forEach((animation) => animation.stop());
  }, [dots]);

  return (
    <View style={styles.loadingDots} accessibilityLabel="正在加载">
      {dots.map((dot, index) => (
        <Animated.View
          key={`loading-dot-${index}`}
          style={[
            styles.loadingDot,
            {
              opacity: dot.interpolate({
                inputRange: [0, 1],
                outputRange: [0.42, 1],
              }),
              transform: [{
                translateY: dot.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -8],
                }),
              }],
            },
          ]}
        />
      ))}
    </View>
  );
}

export default function PlayerScreen() {
  const params = useLocalSearchParams<{
    url: string;
    title?: string;
    vodId?: string;
    siteUrl?: string;
    detailUrl?: string;
    episodeName?: string;
    vodName?: string;
    sourceName?: string;
    sourceIndex?: string;
    autoPlay?: string;
  }>();
  const router = useRouter();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const colors = useTheme();
  const dialog = useAppDialog();
  const { startDownload } = useDownloads();
  const { addWatchHistory, updateWatchHistoryProgress, isFavorite, toggleFavorite } = useUserData();
  const rawUrl = firstParam(params.url) ?? '';
  const title = firstParam(params.title) ?? firstParam(params.vodName) ?? '正在播放';
  const vodId = firstParam(params.vodId);
  const siteUrl = firstParam(params.siteUrl);
  const detailUrl = firstParam(params.detailUrl) || siteUrl;
  const episodeName = firstParam(params.episodeName);
  const sourceName = firstParam(params.sourceName);
  const sourceIndex = firstParam(params.sourceIndex);
  const autoPlayParam = firstParam(params.autoPlay);
  const vodNameParam = firstParam(params.vodName);
  const fallbackTitle = title.replace(/\s+-\s+$/, '').trim() || '正在播放';

  const [detail, setDetail] = useState<VodDetail | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolveResult, setResolveResult] = useState<PlaybackResolveResult | null>(null);
  const [resolveError, setResolveError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [videoHeight, setVideoHeight] = useState(DEFAULT_VIDEO_HEIGHT);
  const [autoPlayEnabled, setAutoPlayEnabled] = useState(true);
  const [autoNextEpisodeEnabled, setAutoNextEpisodeEnabled] = useState(true);
  const [recordProgressEnabled, setRecordProgressEnabled] = useState(true);
  const [showEpisodeDrawer, setShowEpisodeDrawer] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const player = useVideoPlayer(null as VideoSource, () => { });
  const progressSaveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [controlsOpacity] = useState(() => new Animated.Value(1));
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bufferingResumePendingRef = useRef(false);
  const videoHeightRef = useRef(DEFAULT_VIDEO_HEIGHT);
  const dragStartHeightRef = useRef(DEFAULT_VIDEO_HEIGHT);
  const lastResolveAlertRef = useRef('');
  const lastPlayerAlertRef = useRef('');
  const detailRef = useRef<VodDetail | null>(null);
  const currentTimeRef = useRef(0);
  const bufferedPositionRef = useRef(0);
  const bufferingRef = useRef(true);
  const [bufferedPosition, setBufferedPosition] = useState(0);
  const durationRef = useRef(0);
  const recordProgressEnabledRef = useRef(true);
  const playbackContextRef = useRef({
    rawUrl,
    siteUrl,
    detailUrl,
    sourceName,
    title,
  });
  const { status, error } = useEvent(player, 'statusChange', {
    status: player.status,
    error: undefined,
  });
  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });

  // Context callbacks and route-derived metadata are read through this ref so the
  // coordinator (and the resolve effect depending on it) keeps a stable identity
  // when e.g. a space switch swaps the watch-history callbacks.
  const coordinatorDepsRef = useRef({
    addWatchHistory,
    updateWatchHistoryProgress,
    episodeName,
    fallbackTitle,
    sourceIndex,
    vodId,
    vodNameParam,
  });

  useEffect(() => {
    playbackContextRef.current = { rawUrl, siteUrl, detailUrl, sourceName, title };
    detailRef.current = detail;
  }, [detail, detailUrl, rawUrl, siteUrl, sourceName, title]);

  useEffect(() => {
    coordinatorDepsRef.current = {
      addWatchHistory,
      updateWatchHistoryProgress,
      episodeName,
      fallbackTitle,
      sourceIndex,
      vodId,
      vodNameParam,
    };
  }, [addWatchHistory, episodeName, fallbackTitle, sourceIndex, updateWatchHistoryProgress, vodId, vodNameParam]);

  useEffect(() => {
    if (mediaDuration > 0) durationRef.current = mediaDuration;
  }, [mediaDuration]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- expo-video 通过属性赋值配置播放器
    player.timeUpdateEventInterval = 1;
    player.bufferOptions = buildBufferOptions(Platform.OS);
  }, [player]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getAppSetting(db, PLAYER_AUTO_PLAY_SETTING_KEY),
      getAppSetting(db, PLAYER_AUTO_NEXT_EPISODE_SETTING_KEY),
      getAppSetting(db, PLAYER_RECORD_PROGRESS_SETTING_KEY),
    ])
      .then(([autoPlayValue, autoNextEpisodeValue, recordProgressValue]) => {
        if (cancelled) return;
        const nextAutoPlay = settingToBoolean(autoPlayValue, true);
        const nextRecordProgress = settingToBoolean(recordProgressValue, true);
        setAutoPlayEnabled(nextAutoPlay);
        setAutoNextEpisodeEnabled(settingToBoolean(autoNextEpisodeValue, true));
        setRecordProgressEnabled(nextRecordProgress);
        recordProgressEnabledRef.current = nextRecordProgress;
      })
      .catch((error) => {
        console.warn('[Player] Failed to load playback settings, using defaults:', error);
      })
      .finally(() => {
        if (!cancelled) setSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db]);

  // eslint-disable-next-line react-hooks/refs -- ref 仅在 coordinator 的异步回调中读取，渲染期不读
  const coordinator = useMemo(() => new PlaybackCoordinator({
    resolve: async (url, signal) => {
      if (signal.aborted) throw createAbortError();
      const context = playbackContextRef.current;
      return resolvePlaybackUrl({
        url,
        siteUrl: context.siteUrl,
        detailUrl: context.detailUrl,
        sourceName: context.sourceName,
        title: context.title,
        signal,
      });
    },
    adapter: {
      pause: () => player.pause(),
      replaceAndWaitReady: async (source, signal) => {
        const ready = await replaceVideoSourceAndWaitReady(player, source, signal);
        durationRef.current = ready.duration;
        setMediaDuration(ready.duration);
        return ready;
      },
      seek: (positionSeconds) => {
        // eslint-disable-next-line react-hooks/immutability -- expo-video 通过赋值 currentTime 实现 seek（回调内执行）
        player.currentTime = positionSeconds;
      },
      play: () => player.play(),
    },
    loadProgress: async (url) => {
      if (!recordProgressEnabledRef.current) return null;
      try {
        const progressValue = await getAppSetting(db, playbackProgressSettingKey(url));
        const positionSeconds = progressValue ? Number(progressValue) : NaN;
        return Number.isFinite(positionSeconds)
          ? { positionSeconds, durationSeconds: 0 }
          : null;
      } catch (error) {
        console.warn('[Player] Failed to load playback progress:', error);
        return null;
      }
    },
    saveProgress: async (url, positionSeconds, durationSeconds, watchHistoryId, { final }) => {
      if (!recordProgressEnabledRef.current) return;
      const key = playbackProgressSettingKey(url);
      const atStart = positionSeconds <= PLAYBACK_PROGRESS_START_SECONDS;
      const finished = durationSeconds > 0
        && positionSeconds >= durationSeconds - PLAYBACK_PROGRESS_END_GUARD_SECONDS;
      const positionMillis = Math.round(positionSeconds * 1000);
      const durationMillis = Math.round(durationSeconds * 1000);
      const results = await Promise.allSettled([
        // Positions that would never be restored drop the key so an older resume
        // point can't come back after seeking to the start or finishing.
        atStart || finished
          ? deleteAppSetting(db, key)
          : setAppSetting(db, key, String(Math.floor(positionSeconds))),
        watchHistoryId
          ? final
            ? coordinatorDepsRef.current.updateWatchHistoryProgress(watchHistoryId, positionMillis, durationMillis)
            // Periodic saves write the DB only so useUserData consumers don't re-render every few seconds.
            : dbUpdateWatchHistoryProgress(db, watchHistoryId, positionMillis, durationMillis)
          : Promise.resolve(),
        final
          ? pruneAppSettingsByPrefix(db, PLAYBACK_PROGRESS_SETTING_PREFIX, PLAYBACK_PROGRESS_MAX_ENTRIES)
          : Promise.resolve(),
      ]);
      const failure = results.find((result) => result.status === 'rejected');
      if (failure?.status === 'rejected') {
        console.warn('[Player] Failed to save playback progress:', failure.reason);
      }
    },
    recordStarted: async (result) => {
      const context = playbackContextRef.current;
      const currentDetail = detailRef.current;
      const {
        addWatchHistory,
        episodeName,
        fallbackTitle,
        sourceIndex,
        vodId,
        vodNameParam,
      } = coordinatorDepsRef.current;
      try {
        return await addWatchHistory({
          siteUrl: context.siteUrl ?? '',
          detailUrl: context.detailUrl ?? '',
          vodId: vodId ?? null,
          vodName: vodNameParam ?? currentDetail?.vod_name ?? fallbackTitle,
          vodPic: currentDetail?.vod_pic ?? '',
          episodeName: episodeName ?? '',
          sourceName: context.sourceName ?? '',
          sourceIndex: (() => {
            const index = sourceIndex ? Number(sourceIndex) : NaN;
            return Number.isFinite(index) ? index : null;
          })(),
          episodeUrl: context.rawUrl,
          playableUrl: result.playableUrl,
        });
      } catch (error) {
        console.warn('[Player] Failed to record watch history:', error);
        return null;
      }
    },
  }), [db, player]);

  const readPlaybackPosition = useCallback(() => ({
    position: readFiniteNumber(() => player.currentTime, currentTimeRef.current),
    duration: readFiniteNumber(() => player.duration, 0) || durationRef.current,
  }), [player]);

  // Final flush: also updates the shared watch-history state.
  const flushPlaybackProgress = useCallback(async (override?: { position: number; duration: number }) => {
    const { position, duration } = override ?? readPlaybackPosition();
    try {
      await coordinator.flush(position, duration, { final: true });
    } catch (error) {
      console.warn('[Player] Failed to flush playback progress:', error);
    }
  }, [coordinator, readPlaybackPosition]);

  useEffect(() => {
    const subscription = player.addListener('timeUpdate', ({ currentTime, bufferedPosition: nextBuffered }) => {
      currentTimeRef.current = currentTime;
      bufferedPositionRef.current = nextBuffered;
      if (bufferingRef.current) setBufferedPosition(nextBuffered);
    });
    return () => subscription.remove();
  }, [player]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        void flushPlaybackProgress();
      }
    });
    return () => subscription.remove();
  }, [flushPlaybackProgress]);

  useEffect(() => {
    if (!settingsLoaded) return;
    if (!rawUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 解析流程入口：空地址直接置错误态
      setResolving(false);
      setResolveError('播放地址为空');
      return;
    }

    let active = true;
    lastResolveAlertRef.current = '';
    lastPlayerAlertRef.current = '';
    setResolveError('');
    setResolveResult(null);
    setMediaDuration(0);
    setResolving(true);

    void coordinator.start({
      url: rawUrl,
      autoPlay: autoPlayEnabled || autoPlayParam === '1',
    }).then((result) => {
      if (!active || result.status === 'cancelled') return;
      setResolving(false);
      if (result.status === 'error') {
        setResolveError(readablePlaybackError(result.error));
        return;
      }
      console.log('[Player] Resolved source:', {
        kind: result.result.kind,
        playableUrl: result.result.playableUrl,
        diagnostics: result.result.diagnostics,
      });
      setMediaDuration(player.duration || durationRef.current);
      setResolveResult(result.result);
    });

    return () => {
      active = false;
      void flushPlaybackProgress();
      coordinator.cancel();
    };
  }, [
    autoPlayEnabled,
    autoPlayParam,
    coordinator,
    flushPlaybackProgress,
    rawUrl,
    retryNonce,
    settingsLoaded,
  ]);

  const buffering = resolving || status === 'loading';
  useEffect(() => {
    bufferingRef.current = buffering;
    if (buffering) setBufferedPosition(bufferedPositionRef.current);
  }, [buffering]);
  const isMediaBuffering = status === 'loading';
  const realBufferPercent = bufferPercentFor(bufferedPosition, player.duration || mediaDuration);

  const updateVideoHeight = useCallback((height: number) => {
    const nextHeight = clampVideoHeight(height);
    videoHeightRef.current = nextHeight;
    setVideoHeight(nextHeight);
  }, []);

  const saveVideoHeight = useCallback(async () => {
    await setAppSetting(db, PLAYER_HEIGHT_SETTING_KEY, String(Math.round(videoHeightRef.current)));
  }, [db]);

  useEffect(() => {
    let cancelled = false;
    getAppSetting(db, PLAYER_HEIGHT_SETTING_KEY).then((value) => {
      const storedHeight = value ? Number(value) : NaN;
      if (!cancelled && Number.isFinite(storedHeight)) {
        updateVideoHeight(storedHeight);
      }
    }).catch((error) => {
      console.warn('[Player] Failed to load stored player height:', error);
    });
    return () => {
      cancelled = true;
    };
  }, [db, updateVideoHeight]);

  const scheduleControlsHide = useCallback(() => {
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
    if (!shouldAutoHidePlayerControls({
      isPlaying,
      isBuffering: isMediaBuffering,
      resolving,
      playerStatus: status,
      hasResolveError: Boolean(resolveError),
    })) {
      return;
    }
    controlsTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
      controlsTimerRef.current = null;
    }, PLAYER_CONTROLS_HIDE_MS);
  }, [isMediaBuffering, isPlaying, resolveError, resolving, status]);

  const showControlsTemporarily = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);
  const showControlsTemporarilyRef = useRef(showControlsTemporarily);
  useEffect(() => {
    showControlsTemporarilyRef.current = showControlsTemporarily;
  }, [showControlsTemporarily]);

  useEffect(() => {
    Animated.timing(controlsOpacity, {
      toValue: controlsVisible ? 1 : 0,
      duration: controlsVisible ? 150 : 220,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [controlsOpacity, controlsVisible]);

  useEffect(() => {
    if (!shouldAutoHidePlayerControls({
      isPlaying,
      isBuffering: isMediaBuffering,
      resolving,
      playerStatus: status,
      hasResolveError: Boolean(resolveError),
    })) {
      if (controlsTimerRef.current) {
        clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 响应原生播放器状态（缓冲/暂停/出错）强制显示控件
      setControlsVisible(true);
      return;
    }
    scheduleControlsHide();
  }, [isMediaBuffering, isPlaying, resolveError, resolving, scheduleControlsHide, status]);

  useEffect(() => {
    const hasError = Boolean(resolveError) || status === 'error';
    if (
      isMediaBuffering
      || shouldMarkPlaybackResumePending({ isPlaying, hasError, resolving })
    ) {
      bufferingResumePendingRef.current = true;
      return;
    }
    if (shouldHideControlsAfterBuffering({
      bufferingPending: bufferingResumePendingRef.current,
      isBuffering: isMediaBuffering,
      isPlaying,
      hasError,
    })) {
      if (controlsTimerRef.current) {
        clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
      bufferingResumePendingRef.current = false;
      setControlsVisible(false);
      return;
    }
    if (hasError) {
      bufferingResumePendingRef.current = false;
    }
  }, [isMediaBuffering, isPlaying, resolveError, status]);

  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) {
        clearTimeout(controlsTimerRef.current);
      }
    };
  }, []);

  // Periodic (non-final) save while playing: DB only, no shared state updates.
  useEffect(() => {
    if (!recordProgressEnabled || !isPlaying) return;
    const timer = setInterval(() => {
      const { position, duration } = readPlaybackPosition();
      void coordinator.flush(position, duration).catch((error) => {
        console.warn('[Player] Failed to save playback progress:', error);
      });
    }, PLAYBACK_PROGRESS_SAVE_INTERVAL_MS);
    progressSaveTimerRef.current = timer;
    return () => {
      clearInterval(timer);
      if (progressSaveTimerRef.current === timer) progressSaveTimerRef.current = null;
    };
  }, [coordinator, isPlaying, readPlaybackPosition, recordProgressEnabled]);

  // eslint-disable-next-line react-hooks/refs -- ref 仅在手势回调中读写，渲染期不读
  const resizePanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderGrant: () => {
      dragStartHeightRef.current = videoHeightRef.current;
    },
    onPanResponderMove: (_, gestureState) => {
      updateVideoHeight(dragStartHeightRef.current + gestureState.dy);
    },
    onPanResponderRelease: () => {
      void saveVideoHeight();
    },
    onPanResponderTerminate: () => {
      void saveVideoHeight();
    },
  }), [saveVideoHeight, updateVideoHeight]);

  useEffect(() => {
    if (!resolveError || lastResolveAlertRef.current === resolveError) return;
    lastResolveAlertRef.current = resolveError;
    void dialog.alert('播放出错', resolveError);
  }, [dialog, resolveError]);

  useEffect(() => {
    if (resolving || status !== 'error') return;
    const message = playbackErrorMessage(error?.message);
    if (lastPlayerAlertRef.current === message) return;
    lastPlayerAlertRef.current = message;
    void dialog.alert('播放出错', message);
  }, [dialog, error?.message, resolving, status]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    if (!vodId || !siteUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 详情异步加载流程的空参数分支，与 fetch 分支共用状态
      setDetail(null);
      setEpisodes([]);
      setLoadingDetail(false);
      return;
    }

    setLoadingDetail(true);
    fetchVodDetail(siteUrl, vodId, controller.signal)
      .then((data) => {
        if (!cancelled) {
          setDetail(data);
          setEpisodes(data ? parseEpisodes(data.vod_play_url, data.vod_play_from, detailUrl) : []);
        }
      })
      .catch((error) => {
        console.warn('[Player] Failed to load Vod detail:', error);
        if (!cancelled) {
          setDetail(null);
          setEpisodes([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [detailUrl, siteUrl, vodId]);

  const hlsOnWeb = Platform.OS === 'web' && resolveResult?.kind === 'hls';
  const shouldShowDiagnostic = !!resolveError || status === 'error' || hlsOnWeb;
  const activeEpisode = useMemo(() => {
    return episodes.find((episode) => {
      if (episode.url === rawUrl) return true;
      if (episode.name !== episodeName) return false;
      if (sourceIndex && String(episode.sourceIndex ?? 0) !== sourceIndex) return false;
      return !sourceName || episode.source === sourceName;
    }) ?? null;
  }, [episodes, rawUrl, episodeName, sourceIndex, sourceName]);
  const currentSourceEpisodes = useMemo(() => {
    if (!activeEpisode) return [];
    return episodes.filter((episode) => episode.sourceIndex === activeEpisode.sourceIndex);
  }, [activeEpisode, episodes]);
  const currentEpisodeIndex = useMemo(() => {
    if (!activeEpisode) return -1;
    return currentSourceEpisodes.findIndex((episode) => episode.url === activeEpisode.url);
  }, [activeEpisode, currentSourceEpisodes]);
  const previousEpisode = currentEpisodeIndex > 0 ? currentSourceEpisodes[currentEpisodeIndex - 1] : null;
  const nextEpisode = currentEpisodeIndex >= 0 && currentEpisodeIndex < currentSourceEpisodes.length - 1
    ? currentSourceEpisodes[currentEpisodeIndex + 1]
    : null;
  const activeEpisodeUrl = activeEpisode?.url;
  useEffect(() => {
    // 切集后显示控件并启动自动隐藏计时器；通过 ref 调用，避免播放状态变化时重新触发
    showControlsTemporarilyRef.current();
  }, [activeEpisodeUrl, rawUrl]);

  const switchingEpisodeRef = useRef(false);
  useEffect(() => {
    switchingEpisodeRef.current = false;
  }, [rawUrl]);

  const handlePlayEpisode = useCallback(async (episode: Episode) => {
    if (episode.url === rawUrl || switchingEpisodeRef.current) return;
    switchingEpisodeRef.current = true;

    try {
      player.pause();
      await flushPlaybackProgress();
      coordinator.cancel();
    } catch (error) {
      // Callers fire-and-forget (void), so handle here instead of rethrowing.
      console.warn('[Player] Failed to prepare episode switch:', error);
      switchingEpisodeRef.current = false;
      return;
    }
    try {
      await saveVideoHeight();
    } catch (error) {
      // Persisting the player height is non-critical; still switch episodes.
      console.warn('[Player] Failed to save player height:', error);
    }
    router.replace({
      pathname: '/player',
      params: {
        url: episode.url,
        title: `${detail?.vod_name ?? fallbackTitle} - ${episode.name}`,
        vodId: vodId ?? '',
        siteUrl: siteUrl ?? '',
        detailUrl: detailUrl ?? '',
        episodeName: episode.name,
        vodName: detail?.vod_name ?? vodNameParam ?? fallbackTitle,
        sourceName: episode.source ?? '',
        sourceIndex: String(episode.sourceIndex ?? 0),
        autoPlay: '1',
      },
    });
  }, [coordinator, detail, detailUrl, fallbackTitle, flushPlaybackProgress, player, rawUrl, router, saveVideoHeight, siteUrl, vodId, vodNameParam]);

  const handleDrawerPlayEpisode = useCallback((episode: Episode) => {
    setShowEpisodeDrawer(false);
    void handlePlayEpisode(episode);
  }, [handlePlayEpisode]);

  useEffect(() => {
    const subscription = player.addListener('playToEnd', () => {
      void (async () => {
        const { duration } = readPlaybackPosition();
        await flushPlaybackProgress({ position: duration, duration });
        if (autoNextEpisodeEnabled && nextEpisode) {
          await handlePlayEpisode(nextEpisode);
        }
      })();
    });
    return () => subscription.remove();
  }, [autoNextEpisodeEnabled, flushPlaybackProgress, handlePlayEpisode, nextEpisode, player, readPlaybackPosition]);

  const handleDownloadEpisode = useCallback((vodName: string, episode: Episode) => {
    startDownload(vodName, episode.name, episode.url, {
      siteUrl,
      detailUrl,
      sourceName: episode.source,
    });
  }, [startDownload, siteUrl, detailUrl]);

  const handleDownloadCurrent = useCallback(() => {
    const episode = activeEpisode ?? {
      name: episodeName ?? '当前播放',
      url: rawUrl,
      source: sourceName,
    };
    if (!episode.url) {
      void dialog.alert('无法下载', '当前播放地址为空。');
      return;
    }
    startDownload(detail?.vod_name ?? vodNameParam ?? fallbackTitle, episode.name, episode.url, {
      siteUrl,
      detailUrl,
      sourceName: episode.source,
    });
  }, [activeEpisode, detail?.vod_name, detailUrl, dialog, episodeName, fallbackTitle, rawUrl, siteUrl, sourceName, startDownload, vodNameParam]);

  const handleToggleFavorite = useCallback(() => {
    if (!detail || !siteUrl) {
      void dialog.alert('暂时无法收藏', '影片信息还未加载完成。');
      return;
    }
    toggleFavorite({
      siteUrl,
      detailUrl: detailUrl ?? siteUrl,
      vodId: detail.vod_id,
      vodName: detail.vod_name,
      vodPic: detail.vod_pic,
      vodYear: detail.vod_year,
      vodArea: detail.vod_area,
      vodRemarks: detail.vod_remarks,
      typeName: detail.type_name,
    });
  }, [detail, detailUrl, dialog, siteUrl, toggleFavorite]);

  const favoriteActive = detail && siteUrl ? isFavorite(siteUrl, detail.vod_id) : false;

  const handleBack = useCallback(() => {
    player.pause();
    void flushPlaybackProgress();
    coordinator.cancel();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [coordinator, flushPlaybackProgress, player, router]);

  const handleRetry = useCallback(() => {
    player.pause();
    void flushPlaybackProgress();
    coordinator.cancel();
    setRetryNonce((value) => value + 1);
  }, [coordinator, flushPlaybackProgress, player]);

  const playerTitleActions = useMemo(() => (
    <View style={styles.playerActionRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={favoriteActive ? '取消收藏' : '收藏'}
        style={styles.playerActionButton}
        onPress={handleToggleFavorite}
        disabled={!detail || !siteUrl}
        hitSlop={8}>
        <Heart size={20} color={colors.text} fill={favoriteActive ? colors.text : 'transparent'} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="下载当前剧集"
        style={styles.playerActionButton}
        onPress={handleDownloadCurrent}
        disabled={!rawUrl}
        hitSlop={8}>
        <Download size={20} color={colors.text} />
      </Pressable>
    </View>
  ), [colors.text, detail, favoriteActive, handleDownloadCurrent, handleToggleFavorite, rawUrl, siteUrl]);
  const playbackFailed = Boolean(resolveError) || status === 'error';
  const stateOverlayVisible = resolving || playbackFailed;

  return (
    <ThemedView style={styles.container}>
      <View
        style={[styles.videoShell, { height: videoHeight + insets.top, paddingTop: insets.top }]}
        onTouchStart={showControlsTemporarily}>
        <VideoView
          player={player}
          nativeControls={!stateOverlayVisible}
          buttonOptions={{ showPrevious: false, showNext: false }}
          allowsPictureInPicture={true}
          startsPictureInPictureAutomatically={true}
          contentFit="contain"
          fullscreenOptions={{ enable: true, orientation: 'landscape' }}
          style={[styles.video, { height: videoHeight }]}
        />
        {resolving ? (
          <View style={[styles.videoState, styles.videoStateOverlay, { top: insets.top, height: videoHeight }]} />
        ) : playbackFailed ? (
          <View style={[styles.videoState, styles.videoStateOverlay, { top: insets.top, height: videoHeight }]}>
            <ThemedText type="defaultSemiBold" style={styles.videoMessage}>
              播放失败
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重试播放"
              style={({ pressed }) => [styles.retryButton, pressed && styles.retryButtonPressed]}
              onPress={handleRetry}>
              <ThemedText type="smallBold" style={styles.videoMessage}>重试</ThemedText>
            </Pressable>
          </View>
        ) : null}
        <Animated.View
          style={[styles.videoOverlay, { opacity: controlsOpacity }]}
          pointerEvents="none">
          <LinearGradient
            colors={['rgba(0,0,0,0.64)', 'rgba(0,0,0,0)']}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <Animated.View
          style={[
            styles.overlayBackButton,
            {
              top: insets.top + PLAYER_BACK_BUTTON_ALIGNMENT.topGap,
              opacity: controlsOpacity,
            },
          ]}
          pointerEvents={controlsVisible ? 'box-none' : 'none'}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="返回"
            style={styles.overlayBackButtonPress}
            onPress={handleBack}
            hitSlop={8}>
            <ChevronLeft
              size={PLAYER_BACK_BUTTON_ALIGNMENT.iconSize}
              color="#fff"
              strokeWidth={PLAYER_BACK_BUTTON_ALIGNMENT.iconStrokeWidth}
            />
          </Pressable>
        </Animated.View>

        {buffering ? (
          <View style={[styles.bufferingCenter, { top: insets.top }]} pointerEvents="none">
            <View style={styles.bufferingPanel}>
              <ThreeDotLoading />
              {realBufferPercent !== null ? (
                <ThemedText type="smallBold" style={styles.bufferingText}>
                  {formatBufferingLabel(realBufferPercent)}
                </ThemedText>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      <View style={styles.playbackControlBar}>
        <Pressable
          style={[styles.episodeNavButton, !previousEpisode && styles.episodeNavButtonDisabled]}
          onPress={() => {
            showControlsTemporarily();
            if (previousEpisode) void handlePlayEpisode(previousEpisode);
          }}
          disabled={!previousEpisode}
          hitSlop={8}>
          <ChevronLeft size={18} color={colors.text} />
          <ThemedText type="smallBold" themeColor="text">上一集</ThemedText>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开选集"
          style={[styles.episodePickerButton, episodes.length === 0 && styles.episodeNavButtonDisabled]}
          onPress={() => setShowEpisodeDrawer(true)}
          disabled={episodes.length === 0}
          hitSlop={8}>
          <ListVideo size={17} color={colors.text} strokeWidth={1.8} />
          <ThemedText type="smallBold" themeColor="text">选集</ThemedText>
        </Pressable>

        <View style={styles.resizeHandleWrap} {...resizePanResponder.panHandlers}>
          <View style={[styles.resizeHandleBar, { backgroundColor: colors.text }]} />
        </View>

        <Pressable
          style={[styles.episodeNavButton, !nextEpisode && styles.episodeNavButtonDisabled]}
          onPress={() => {
            showControlsTemporarily();
            if (nextEpisode) void handlePlayEpisode(nextEpisode);
          }}
          disabled={!nextEpisode}
          hitSlop={8}>
          <ThemedText type="smallBold" themeColor="text">下一集</ThemedText>
          <ChevronRight size={18} color={colors.text} />
        </Pressable>
      </View>

      <Modal
        transparent
        visible={showEpisodeDrawer}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setShowEpisodeDrawer(false)}>
        <View style={styles.drawerRoot}>
          <Pressable style={styles.drawerBackdrop} onPress={() => setShowEpisodeDrawer(false)} />
          <View style={[styles.drawerSheet, { backgroundColor: colors.backgroundElement }]}>
            <View style={[styles.drawerHeader, { borderBottomColor: colors.textSecondary }]}>
              <View>
                <ThemedText type="subtitle" themeColor="text">选集</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {episodes.length} 集 · 当前 {activeEpisode?.name ?? episodeName ?? '未知'}
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭选集"
                style={styles.drawerCloseButton}
                onPress={() => setShowEpisodeDrawer(false)}
                hitSlop={8}>
                <X size={20} color={colors.text} strokeWidth={1.8} />
              </Pressable>
            </View>
            <ScrollView
              style={styles.drawerScroll}
              contentContainerStyle={styles.drawerContent}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled>
              <EpisodeList
                episodes={episodes}
                vodName={detail?.vod_name ?? vodNameParam ?? fallbackTitle}
                activeEpisode={activeEpisode}
                onPlay={handleDrawerPlayEpisode}
                onDownload={handleDownloadEpisode}
                downloadOptions={{ siteUrl, detailUrl }}
              />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <ScrollView contentContainerStyle={styles.scrollContent} style={styles.contentScroll}>
        {shouldShowDiagnostic ? (
          <View style={[styles.diagnosticBox, { backgroundColor: colors.backgroundElement }]}>
            <ThemedText type="smallBold" themeColor="accent">
              播放提示
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {resolveError
                ? `${resolveError}${resolveResult?.normalizedUrl ? `\n地址：${resolveResult.normalizedUrl}` : ''}`
                : status === 'error'
                  ? playbackErrorMessage(error?.message)
                  : '当前地址是 HLS/m3u8，部分浏览器无法直接播放。建议在 iOS/Android 真机或 Safari 中测试。'}
            </ThemedText>
          </View>
        ) : null}
        {loadingDetail ? (
          <PlayerInfoSkeleton />
        ) : (
          <VodInfoSection
            detail={detail}
            fallbackTitle={fallbackTitle}
            episodeName={episodeName}
            compact
            right={playerTitleActions}
          />
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentScroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing.six,
  },
  drawerRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.56)',
  },
  drawerSheet: {
    maxHeight: '78%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  drawerHeader: {
    minHeight: 66,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  drawerCloseButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerScroll: {
    flexGrow: 0,
  },
  drawerContent: {
    paddingBottom: 24,
  },
  videoShell: {
    width: '100%',
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  video: {
    width: SCREEN_WIDTH,
  },
  videoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 112,
    zIndex: 2,
  },
  overlayBackButton: {
    position: 'absolute',
    left: PLAYER_BACK_BUTTON_ALIGNMENT.left,
    zIndex: 3,
    width: PLAYER_BACK_BUTTON_ALIGNMENT.size,
    height: PLAYER_BACK_BUTTON_ALIGNMENT.size,
    borderRadius: PLAYER_BACK_BUTTON_ALIGNMENT.size / 2,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayBackButtonPress: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bufferingCenter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bufferingPanel: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  loadingDots: {
    height: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 7,
  },
  loadingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#fff',
  },
  bufferingText: {
    color: '#fff',
    textShadowColor: 'rgba(0,0,0,0.72)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  playbackControlBar: {
    minHeight: 42,
    // paddingHorizontal: Spacing.one,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  episodePickerButton: {
    minWidth: 70,
    minHeight: 34,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  episodeNavButton: {
    minWidth: 86,
    minHeight: 34,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  episodeNavButtonDisabled: {
    opacity: 0.36,
  },
  resizeHandleWrap: {
    height: 34,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resizeHandleBar: {
    width: 34,
    height: 5,
    borderRadius: 3,
    opacity: 0.72,
  },
  playerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  playerActionButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoState: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    backgroundColor: '#000',
  },
  videoMessage: {
    color: '#fff',
  },
  videoStateOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1,
  },
  retryButton: {
    minWidth: 88,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  retryButtonPressed: {
    opacity: 0.64,
  },
  diagnosticBox: {
    marginHorizontal: Spacing.three,
    marginTop: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.one,
  },
  infoSkeleton: {
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
  },
  skeletonTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  skeletonTitle: {
    flex: 1,
    height: 24,
    opacity: 0.9,
  },
  skeletonAction: {
    width: 32,
    height: 32,
    opacity: 0.72,
  },
  skeletonMeta: {
    height: 12,
    opacity: 0.72,
  },
  skeletonInfoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  skeletonLabel: {
    width: 34,
    height: 12,
    opacity: 0.72,
  },
  skeletonValueGroup: {
    flex: 1,
    gap: 6,
  },
  skeletonLine: {
    width: '100%',
    height: 12,
    opacity: 0.64,
  },
});
