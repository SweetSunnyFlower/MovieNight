import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { isYangshipinChannelUrl } from '@/constants/yangshipin';
import { useSpace } from '@/context/space-context';
import {
  clearSearchHistory as dbClearSearchHistory,
  clearWatchHistory as dbClearWatchHistory,
  clearLiveWatchHistory as dbClearLiveWatchHistory,
  deleteFavorite as dbDeleteFavorite,
  deleteLiveFavorite as dbDeleteLiveFavorite,
  deleteLiveWatchHistory as dbDeleteLiveWatchHistory,
  deleteSearchHistory as dbDeleteSearchHistory,
  deleteWatchHistory as dbDeleteWatchHistory,
  getFavorites,
  getLiveFavorites,
  getLiveWatchHistory,
  getSearchHistory,
  getWatchHistory,
  liveFavoriteId,
  upsertLiveFavorite,
  upsertLiveWatchHistory,
  upsertFavorite,
  upsertSearchHistory,
  upsertWatchHistory,
  updateFavoriteWatchStatus as dbUpdateFavoriteWatchStatus,
  updateWatchHistoryProgress as dbUpdateWatchHistoryProgress,
} from '@/services/database';
import type {
  FavoriteInput,
  FavoriteRecord,
  LiveFavoriteInput,
  LiveFavoriteRecord,
  LiveWatchHistoryInput,
  LiveWatchHistoryRecord,
  SearchHistoryRecord,
  WatchHistoryInput,
  WatchHistoryRecord,
} from '@/models/user-data';
import { liveFavoriteChannelKey } from '@/utils/live-favorite';

interface UserDataContextValue {
  isHydrating: boolean;
  favorites: FavoriteRecord[];
  liveFavorites: LiveFavoriteRecord[];
  searchHistory: SearchHistoryRecord[];
  watchHistory: WatchHistoryRecord[];
  liveWatchHistory: LiveWatchHistoryRecord[];
  refreshUserData: () => Promise<void>;
  isFavorite: (siteUrl: string, vodId: string) => boolean;
  isLiveFavorite: (kind: 'm3u' | 'library', key: string) => boolean;
  toggleFavorite: (input: FavoriteInput) => Promise<void>;
  updateFavoriteStatus: (siteUrl: string, vodId: string, status: FavoriteRecord['watchStatus']) => Promise<void>;
  toggleLiveFavorite: (input: LiveFavoriteInput) => Promise<void>;
  addSearchHistory: (keyword: string, siteUrl: string, siteName: string, resultCount: number) => Promise<void>;
  addWatchHistory: (input: WatchHistoryInput) => Promise<string>;
  addLiveWatchHistory: (input: LiveWatchHistoryInput) => Promise<void>;
  updateWatchHistoryProgress: (id: string, positionMillis: number, durationMillis: number) => Promise<void>;
  deleteSearchHistory: (id: string) => Promise<void>;
  deleteWatchHistory: (id: string) => Promise<void>;
  deleteLiveWatchHistory: (id: string) => Promise<void>;
  clearSearchHistory: () => Promise<void>;
  clearWatchHistory: () => Promise<void>;
  clearLiveWatchHistory: () => Promise<void>;
}

const UserDataContext = createContext<UserDataContextValue>({
  isHydrating: true,
  favorites: [],
  liveFavorites: [],
  searchHistory: [],
  watchHistory: [],
  liveWatchHistory: [],
  refreshUserData: async () => {},
  isFavorite: () => false,
  isLiveFavorite: () => false,
  toggleFavorite: async () => {},
  updateFavoriteStatus: async () => {},
  toggleLiveFavorite: async () => {},
  addSearchHistory: async () => {},
  addWatchHistory: async () => '',
  addLiveWatchHistory: async () => {},
  updateWatchHistoryProgress: async () => {},
  deleteSearchHistory: async () => {},
  deleteWatchHistory: async () => {},
  deleteLiveWatchHistory: async () => {},
  clearSearchHistory: async () => {},
  clearWatchHistory: async () => {},
  clearLiveWatchHistory: async () => {},
});

export function UserDataProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { space } = useSpace();
  const spaceRef = useRef(space);
  const favoriteTogglesRef = useRef<Set<string>>(new Set());
  const [favorites, setFavorites] = useState<FavoriteRecord[]>([]);
  const [liveFavorites, setLiveFavorites] = useState<LiveFavoriteRecord[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryRecord[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryRecord[]>([]);
  const [liveWatchHistory, setLiveWatchHistory] = useState<LiveWatchHistoryRecord[]>([]);
  const [isHydrating, setIsHydrating] = useState(true);

  const refreshUserData = useCallback(async () => {
    const requestSpace = space;
    const [fav, liveFav, searches, watches, liveWatches] = await Promise.all([
      getFavorites(db, requestSpace),
      getLiveFavorites(db, requestSpace),
      getSearchHistory(db, requestSpace),
      getWatchHistory(db, requestSpace),
      getLiveWatchHistory(db, requestSpace),
    ]);
    if (spaceRef.current !== requestSpace) return;
    setFavorites(fav);
    // 旧 M3U / iptv-org 直播来源已移除，保留数据库行但不再向新版界面暴露。
    setLiveFavorites(liveFav.filter((item) => isYangshipinChannelUrl(item.channelUrl)));
    setSearchHistory(searches);
    setWatchHistory(watches);
    setLiveWatchHistory(liveWatches.filter((item) => isYangshipinChannelUrl(item.channelUrl)));
  }, [db, space]);

  useEffect(() => {
    let mounted = true;
    spaceRef.current = space;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset loading state immediately when switching space
    setIsHydrating(true);
    refreshUserData()
      .catch((error) => {
        console.warn('[UserData] Initial load failed:', error);
      })
      .finally(() => {
        if (mounted) setIsHydrating(false);
      });
    return () => {
      mounted = false;
    };
  }, [refreshUserData, space]);

  const isFavorite = useCallback(
    (siteUrl: string, vodId: string) => favorites.some((item) => item.siteUrl === siteUrl && item.vodId === vodId),
    [favorites]
  );

  const toggleFavorite = useCallback(async (input: FavoriteInput) => {
    const key = `vod:${space}:${input.siteUrl}:${input.vodId}`;
    const pending = favoriteTogglesRef.current;
    if (pending.has(key)) return;
    pending.add(key);
    try {
      if (isFavorite(input.siteUrl, input.vodId)) {
        await dbDeleteFavorite(db, input.siteUrl, input.vodId, space);
      } else {
        await upsertFavorite(db, input, space);
      }
      await refreshUserData();
    } finally {
      pending.delete(key);
    }
  }, [db, isFavorite, refreshUserData, space]);

  const updateFavoriteStatus = useCallback(async (
    siteUrl: string,
    vodId: string,
    status: FavoriteRecord['watchStatus']
  ) => {
    await dbUpdateFavoriteWatchStatus(db, siteUrl, vodId, status, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  const isLiveFavorite = useCallback(
    (kind: 'm3u' | 'library', key: string) => liveFavorites.some((item) => (
      item.kind === kind
        && liveFavoriteChannelKey(kind, item.channelId, item.channelUrl) === key
    )),
    [liveFavorites]
  );

  const toggleLiveFavorite = useCallback(async (input: LiveFavoriteInput) => {
    const channelKey = liveFavoriteChannelKey(input.kind, input.channelId, input.channelUrl);
    const key = `live:${space}:${input.kind}:${channelKey}`;
    const pending = favoriteTogglesRef.current;
    if (pending.has(key)) return;
    pending.add(key);
    try {
      if (isLiveFavorite(input.kind, channelKey)) {
        await dbDeleteLiveFavorite(db, liveFavoriteId(input, space));
      } else {
        await upsertLiveFavorite(db, input, space);
      }
      await refreshUserData();
    } finally {
      pending.delete(key);
    }
  }, [db, isLiveFavorite, refreshUserData, space]);

  const addSearchHistory = useCallback(async (keyword: string, siteUrl: string, siteName: string, resultCount: number) => {
    await upsertSearchHistory(db, keyword, siteUrl, siteName, resultCount, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  const addWatchHistory = useCallback(async (input: WatchHistoryInput) => {
    const id = await upsertWatchHistory(db, input, space);
    await refreshUserData();
    return id;
  }, [db, refreshUserData, space]);

  const addLiveWatchHistory = useCallback(async (input: LiveWatchHistoryInput) => {
    await upsertLiveWatchHistory(db, input, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  const updateWatchHistoryProgress = useCallback(async (
    id: string,
    positionMillis: number,
    durationMillis: number
  ) => {
    await dbUpdateWatchHistoryProgress(db, id, positionMillis, durationMillis);
    setWatchHistory((current) => current.map((item) => (
      item.id === id
        ? {
            ...item,
            positionMillis: Math.max(0, Math.floor(positionMillis)),
            durationMillis: Math.max(0, Math.floor(durationMillis)),
          }
        : item
    )));
  }, [db]);

  const deleteSearchHistory = useCallback(async (id: string) => {
    await dbDeleteSearchHistory(db, id);
    await refreshUserData();
  }, [db, refreshUserData]);

  const deleteWatchHistory = useCallback(async (id: string) => {
    await dbDeleteWatchHistory(db, id);
    await refreshUserData();
  }, [db, refreshUserData]);

  const deleteLiveWatchHistory = useCallback(async (id: string) => {
    await dbDeleteLiveWatchHistory(db, id);
    await refreshUserData();
  }, [db, refreshUserData]);

  const clearSearchHistory = useCallback(async () => {
    await dbClearSearchHistory(db, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  const clearWatchHistory = useCallback(async () => {
    await dbClearWatchHistory(db, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  const clearLiveWatchHistory = useCallback(async () => {
    await dbClearLiveWatchHistory(db, space);
    await refreshUserData();
  }, [db, refreshUserData, space]);

  return (
    <UserDataContext.Provider
      value={{
        isHydrating,
        favorites,
        liveFavorites,
        searchHistory,
        watchHistory,
        liveWatchHistory,
        refreshUserData,
        isFavorite,
        isLiveFavorite,
        toggleFavorite,
        updateFavoriteStatus,
        toggleLiveFavorite,
        addSearchHistory,
        addWatchHistory,
        addLiveWatchHistory,
        updateWatchHistoryProgress,
        deleteSearchHistory,
        deleteWatchHistory,
        deleteLiveWatchHistory,
        clearSearchHistory,
        clearWatchHistory,
        clearLiveWatchHistory,
      }}>
      {children}
    </UserDataContext.Provider>
  );
}

export function useUserData() {
  return useContext(UserDataContext);
}
