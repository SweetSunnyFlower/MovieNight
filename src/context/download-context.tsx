import { useAppDialog } from '@/context/app-dialog-context';
import { useSpace } from '@/context/space-context';
import type { DownloadRecord } from '@/models/download';
import { getAllDownloads, getDownloadById } from '@/services/database';
import {
  cancelDownloadRecord,
  isDownloadSupported,
  looksLikePlayerPage,
  isHlsUrl,
  pauseDownloadRecord,
  queueDownloadForResume,
  resumeDownloadRecord,
  scheduleQueuedDownloads,
  startDownloadRecord,
  suspendForegroundDownloadsForAppState,
  type StartDownloadOptions,
} from '@/services/download-service';
import { ensureDownloadNotificationPermissionsAsync } from '@/services/download-notification-service';
import { registerBackgroundDownloadTaskAsync } from '@/tasks/background-download-task';
import { useSQLiteContext } from 'expo-sqlite';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

type BatchDownloadEpisode = { episodeName: string; url: string; sourceName?: string };

interface DownloadContextValue {
  isHydrating: boolean;
  downloads: DownloadRecord[];
  startDownload: (vodName: string, episodeName: string, url: string, options?: StartDownloadOptions) => Promise<void>;
  startDownloadBatch: (
    vodName: string,
    episodes: BatchDownloadEpisode[],
    options?: StartDownloadOptions
  ) => Promise<{ accepted: number; skipped: number }>;
  pauseDownload: (id: string) => Promise<void>;
  resumeDownload: (id: string) => Promise<void>;
  pauseAllDownloads: () => Promise<void>;
  resumeAllDownloads: () => Promise<void>;
  clearCompletedDownloads: () => Promise<void>;
  cancelDownload: (id: string) => Promise<void>;
}

const DownloadContext = createContext<DownloadContextValue>({
  isHydrating: true,
  downloads: [],
  startDownload: async () => {},
  startDownloadBatch: async () => ({ accepted: 0, skipped: 0 }),
  pauseDownload: async () => {},
  resumeDownload: async () => {},
  pauseAllDownloads: async () => {},
  resumeAllDownloads: async () => {},
  clearCompletedDownloads: async () => {},
  cancelDownload: async () => {},
});

export function DownloadProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const dialog = useAppDialog();
  const { space } = useSpace();
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [isHydrating, setIsHydrating] = useState(true);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appStateRef = useRef<string | null>(Platform.OS === 'web' ? 'active' : AppState.currentState);
  const spaceRef = useRef(space);
  const refreshInFlight = useRef(false);
  const resumeInFlight = useRef(false);

  const upsertDownload = useCallback((record: DownloadRecord | null) => {
    // 用 ref 读当前空间：长时间运行的下载任务持有的是旧闭包。
    if (!record || record.space !== spaceRef.current) return;
    setDownloads((prev) => {
      const exists = prev.some((item) => item.id === record.id);
      if (!exists) return [record, ...prev];
      return prev.map((item) => (item.id === record.id ? record : item));
    });
  }, []);

  const refreshDownloads = useCallback(async () => {
    if (refreshInFlight.current) return;
    const requestSpace = space;
    refreshInFlight.current = true;
    try {
      const all = await getAllDownloads(db, requestSpace);
      if (spaceRef.current !== requestSpace) return;
      setDownloads(all);
    } catch (error) {
      // SQLite 在前后台切换时可能短暂 busy。这里保留旧列表，避免因为一次刷新失败
      // 把下载页清空并触发额外重渲染；下一轮前台轮询或 listener 会继续同步。
      console.warn('[Download] Refresh downloads failed:', error);
    } finally {
      refreshInFlight.current = false;
    }
  }, [db, space]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      void refreshDownloads();
    }, 1200);
  }, [refreshDownloads]);

  const clearPollTimer = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  useEffect(() => {
    spaceRef.current = space;
    refreshInFlight.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the previous space's downloads immediately
    setDownloads([]);
    setIsHydrating(true);
  }, [space]);

  useEffect(() => {
    let mounted = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refreshDownloads sets state only after awaiting SQLite queries, not synchronously
    refreshDownloads().finally(() => {
      if (mounted) setIsHydrating(false);
    });
    return () => {
      mounted = false;
    };
  }, [refreshDownloads]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    registerBackgroundDownloadTaskAsync().catch((error: unknown) => {
      console.warn('[Download] Register background task failed:', error);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      if (pollTimer.current) clearTimeout(pollTimer.current);
      if (resumeTimer.current) clearTimeout(resumeTimer.current);
    };
  }, []);

  const handleRecordChanged = useCallback((record: DownloadRecord | null) => {
    if (record) {
      upsertDownload(record);
      return;
    }
    scheduleRefresh();
  }, [scheduleRefresh, upsertDownload]);

  const resumeForegroundDownloads = useCallback(async () => {
    if (Platform.OS === 'web' || resumeInFlight.current) return;
    resumeInFlight.current = true;
    try {
      await scheduleQueuedDownloads(db, handleRecordChanged);
    } finally {
      resumeInFlight.current = false;
    }
  }, [db, handleRecordChanged]);

  const schedulePollRefresh = useCallback(() => {
    const schedule = () => {
      if (Platform.OS === 'web' || appStateRef.current !== 'active') return;
      clearPollTimer();
      pollTimer.current = setTimeout(() => {
        pollTimer.current = null;
        void refreshDownloads()
          .then(() => scheduleQueuedDownloads(db, handleRecordChanged))
          .finally(schedule);
      }, 5000);
    };
    schedule();
  }, [clearPollTimer, db, handleRecordChanged, refreshDownloads]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    schedulePollRefresh();
    return clearPollTimer;
  }, [clearPollTimer, schedulePollRefresh]);

  useEffect(() => {
    if (Platform.OS === 'web' || appStateRef.current !== 'active') return;
    const timer = setTimeout(() => {
      void resumeForegroundDownloads();
    }, 600);
    return () => clearTimeout(timer);
  }, [resumeForegroundDownloads]);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const handleAppStateChange = (nextState: AppStateStatus) => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;

      if (nextState === 'active' && previousState !== 'active') {
        void refreshDownloads().finally(schedulePollRefresh);
        if (resumeTimer.current) clearTimeout(resumeTimer.current);
        resumeTimer.current = setTimeout(() => {
          resumeTimer.current = null;
          void resumeForegroundDownloads();
        }, 600);
        return;
      }

      if (previousState === 'active' && nextState !== 'active') {
        clearPollTimer();
        if (resumeTimer.current) {
          clearTimeout(resumeTimer.current);
          resumeTimer.current = null;
        }
        // 退后台时不能调用 pauseDownloadRecord：那代表用户主动暂停，会把
        // requestedState 写成 paused，后台 worker 就无法继续处理。这里仅挂起
        // 前台 JS 下载循环，保留 running 意图，等系统后台时间片或回前台后继续。
        void suspendForegroundDownloadsForAppState(db, handleRecordChanged).catch((error: unknown) => {
          console.warn('[Download] Suspend foreground downloads failed:', error);
        });
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [clearPollTimer, db, handleRecordChanged, refreshDownloads, resumeForegroundDownloads, schedulePollRefresh]);

  const startDownload = useCallback(
    async (vodName: string, episodeName: string, url: string, options?: StartDownloadOptions) => {
      if (!isDownloadSupported()) {
        void dialog.alert('暂不支持下载', 'Web 端暂不支持离线下载，请在 iOS 或 Android 使用。');
        return;
      }

      if (looksLikePlayerPage(url) && !isHlsUrl(url)) {
        void dialog.alert('暂不支持离线下载', '当前播放地址是网页播放页，暂不能直接保存为本地视频，请在线播放。');
        return;
      }

      try {
        void ensureDownloadNotificationPermissionsAsync({ request: true });
        const record = await startDownloadRecord(db, vodName, episodeName, url, { ...options, space });
        upsertDownload(record);
        await scheduleQueuedDownloads(db, handleRecordChanged);
        const latest = await getDownloadById(db, record.id);
        if (latest) upsertDownload(latest);
        void dialog.alert(
          latest?.state === 'queued' ? '已加入队列' : '已加入下载',
          latest?.state === 'queued'
            ? '当前已有 5 集任务在下载，这一集会按顺序等待，可在下载页查看队列。'
            : record.downloadType === 'hls'
              ? '正在缓存 m3u8 分片，可在下载页查看进度。后台会在系统允许时继续缓存。'
              : '正在下载视频文件，可在下载页查看进度。后台会尝试自动恢复。'
        );
      } catch (error) {
        void dialog.alert('无法下载', String(error));
        scheduleRefresh();
      }
    },
    [db, dialog, handleRecordChanged, scheduleRefresh, space, upsertDownload]
  );

  const startDownloadBatch = useCallback(
    async (
      vodName: string,
      episodes: BatchDownloadEpisode[],
      options?: StartDownloadOptions
    ) => {
      if (!isDownloadSupported()) {
        throw new Error('Web 端暂不支持离线下载，请在 iOS 或 Android 使用。');
      }

      let accepted = 0;
      let skipped = 0;
      const knownUrls = new Set(downloads.map((record) => record.url));
      for (const episode of episodes) {
        if (looksLikePlayerPage(episode.url) && !isHlsUrl(episode.url)) {
          skipped += 1;
          continue;
        }

        const existing = downloads.find((record) => record.url === episode.url);
        if (existing) {
          if (existing.state === 'paused' || existing.state === 'error') {
            await queueDownloadForResume(db, existing.id, undefined, handleRecordChanged);
            accepted += 1;
          } else {
            skipped += 1;
          }
          continue;
        }
        if (knownUrls.has(episode.url)) {
          skipped += 1;
          continue;
        }

        try {
          const record = await startDownloadRecord(
            db,
            vodName,
            episode.episodeName,
            episode.url,
            { ...options, sourceName: episode.sourceName ?? options?.sourceName, space }
          );
          upsertDownload(record);
          knownUrls.add(episode.url);
          accepted += 1;
        } catch (error) {
          console.warn('[Download] Add batch download failed:', episode.url, error);
          skipped += 1;
        }
      }

      await scheduleQueuedDownloads(db, handleRecordChanged);
      void ensureDownloadNotificationPermissionsAsync({ request: true });
      return { accepted, skipped };
    },
    [db, downloads, handleRecordChanged, space, upsertDownload]
  );

  const pauseDownload = useCallback(async (id: string) => {
    try {
      await pauseDownloadRecord(db, id, handleRecordChanged);
    } catch (error: unknown) {
      console.warn('[Download] Pause failed:', id, error);
      scheduleRefresh();
    }
  }, [db, handleRecordChanged, scheduleRefresh]);

  const resumeDownload = useCallback(async (id: string) => {
    try {
      await resumeDownloadRecord(db, id, handleRecordChanged);
    } catch (error: unknown) {
      console.warn('[Download] Resume failed:', id, error);
      scheduleRefresh();
    }
  }, [db, handleRecordChanged, scheduleRefresh]);

  const pauseAllDownloads = useCallback(async () => {
    const pending = downloads.filter((record) => (
      record.state === 'queued' || record.state === 'active' || record.state === 'recovering' || record.state === 'idle'
    ));
    for (const record of pending) {
      try {
        await pauseDownloadRecord(db, record.id, handleRecordChanged);
      } catch (error) {
        console.warn('[Download] Batch pause failed:', record.id, error);
      }
    }
    await refreshDownloads();
  }, [db, downloads, handleRecordChanged, refreshDownloads]);

  const resumeAllDownloads = useCallback(async () => {
    const pending = downloads.filter((record) => record.state === 'paused' || record.state === 'error');
    for (const record of pending) {
      try {
        await queueDownloadForResume(db, record.id, undefined, handleRecordChanged);
      } catch (error) {
        console.warn('[Download] Batch resume failed:', record.id, error);
      }
    }
    await scheduleQueuedDownloads(db, handleRecordChanged);
    await refreshDownloads();
  }, [db, downloads, handleRecordChanged, refreshDownloads]);

  const clearCompletedDownloads = useCallback(async () => {
    const completed = downloads.filter((record) => record.state === 'completed');
    for (const record of completed) {
      try {
        await cancelDownloadRecord(db, record, handleRecordChanged);
      } catch (error) {
        console.warn('[Download] Clear completed download failed:', record.id, error);
      }
    }
    setDownloads((prev) => prev.filter((record) => record.state !== 'completed'));
    await refreshDownloads();
  }, [db, downloads, handleRecordChanged, refreshDownloads]);

  const cancelDownload = useCallback(
    async (id: string) => {
      const record = await getDownloadById(db, id);
      if (!record) {
        setDownloads((prev) => prev.filter((item) => item.id !== id));
        return;
      }
      await cancelDownloadRecord(db, record, handleRecordChanged);
      setDownloads((prev) => prev.filter((item) => item.id !== id));
    },
    [db, handleRecordChanged]
  );

  return (
    <DownloadContext.Provider value={{
      isHydrating,
      downloads,
      startDownload,
      startDownloadBatch,
      pauseDownload,
      resumeDownload,
      pauseAllDownloads,
      resumeAllDownloads,
      clearCompletedDownloads,
      cancelDownload,
    }}>
      {children}
    </DownloadContext.Provider>
  );
}

export function useDownloads() {
  return useContext(DownloadContext);
}
