import type { SQLiteDatabase } from 'expo-sqlite';
import { PREDEFINED_IPTV_SOURCES } from '@/constants/iptv';
import type { DownloadRecord, DownloadRequestedState, DownloadState, DownloadType } from '@/models/download';
import type { AppSpace } from '@/models/space';
import type { FavoriteInput, FavoriteWatchStatus, LiveFavoriteInput, LiveWatchHistoryInput, WatchHistoryInput } from '@/models/user-data';
import { getCurrentSpace } from '@/services/space-state';
import { liveFavoriteChannelKey } from '@/utils/live-favorite';
import { scopedSpaceId } from '@/utils/space';
import { MAX_CONCURRENT_DOWNLOADS } from '@/utils/download-queue';
import { stableWatchHistoryId } from '@/utils/watch-history';

const VOD_ID_DB_PREFIX = 'vod:';

function encodeVodId(vodId: string) {
  return `${VOD_ID_DB_PREFIX}${vodId}`;
}

function decodeVodId(value: string | number | null) {
  if (value === null) return null;
  const text = String(value);
  return text.startsWith(VOD_ID_DB_PREFIX) ? text.slice(VOD_ID_DB_PREFIX.length) : text;
}

function favoriteId(siteUrl: string, vodId: string, space: AppSpace) {
  return scopedSpaceId(space, `${siteUrl}::${vodId}`);
}

export function liveFavoriteId(input: LiveFavoriteInput, space: AppSpace = getCurrentSpace()) {
  return scopedSpaceId(space, `live-fav::${input.kind}::${liveFavoriteChannelKey(input.kind, input.channelId, input.channelUrl)}`);
}

function liveHistoryId(input: LiveWatchHistoryInput, space: AppSpace) {
  return scopedSpaceId(space, `live-hist::${input.kind}::${liveFavoriteChannelKey(input.kind, input.channelId, input.channelUrl)}`);
}

function normalizeKeyword(keyword: string) {
  return keyword.trim().toLowerCase();
}

function searchHistoryId(siteUrl: string, keyword: string, space: AppSpace) {
  return scopedSpaceId(space, `${siteUrl}::${normalizeKeyword(keyword)}`);
}

type DownloadRow = Omit<DownloadRecord, 'state' | 'downloadType' | 'requestedState'> & {
  state: string;
  downloadType: string;
  requestedState: string;
};

type InsertDownloadInput = {
  id: string;
  space?: AppSpace;
  vodName: string;
  episodeName: string;
  url: string;
  destPath: string;
  downloadType: DownloadType;
  siteUrl?: string;
  detailUrl?: string;
  sourceName?: string;
  headersJson?: string;
  hlsDirPath?: string;
  hlsManifestJson?: string;
  state?: DownloadState;
  requestedState?: DownloadRequestedState;
  queueOrder?: number;
};

type DownloadProgressInput = {
  state?: DownloadState;
  bytesWritten?: number;
  totalBytes?: number;
  destPath?: string;
  hlsManifestJson?: string;
  lastError?: string;
  retryCount?: number;
  queueOrder?: number;
};

function normalizeDownloadType(value?: string | null): DownloadType {
  return value === 'hls' ? 'hls' : 'file';
}

function normalizeRequestedState(value?: string | null): DownloadRequestedState {
  if (value === 'paused' || value === 'cancelled') return value;
  return 'running';
}

function normalizeDownloadState(value?: string | null): DownloadState {
  if (value === 'queued' || value === 'active' || value === 'recovering' || value === 'paused' || value === 'completed' || value === 'error') {
    return value;
  }
  return 'idle';
}

function normalizeDownloadRow(row: DownloadRow): DownloadRecord {
  return {
    ...row,
    space: row.space === 'hidden' ? 'hidden' : 'normal',
    state: normalizeDownloadState(row.state),
    downloadType: normalizeDownloadType(row.downloadType),
    requestedState: normalizeRequestedState(row.requestedState),
    siteUrl: row.siteUrl ?? '',
    detailUrl: row.detailUrl ?? '',
    sourceName: row.sourceName ?? '',
    headersJson: row.headersJson ?? '',
    hlsDirPath: row.hlsDirPath ?? '',
    hlsManifestJson: row.hlsManifestJson ?? '',
    leaseOwner: row.leaseOwner ?? '',
    leaseUntil: row.leaseUntil ?? 0,
    lastError: row.lastError ?? '',
    retryCount: row.retryCount ?? 0,
    queueOrder: row.queueOrder ?? 0,
  };
}

async function ensureColumn(db: SQLiteDatabase, table: string, column: string, definition: string, existingColumns: Set<string>) {
  if (existingColumns.has(column)) return;
  await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  existingColumns.add(column);
}

async function migrateFavoriteVodsSpace(db: SQLiteDatabase) {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(favorite_vods)');
  if (columns.some((column) => column.name === 'space')) return;

  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      ALTER TABLE favorite_vods RENAME TO favorite_vods_legacy;
      CREATE TABLE favorite_vods (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL DEFAULT 'normal',
        siteUrl TEXT NOT NULL,
        detailUrl TEXT NOT NULL DEFAULT '',
        vodId INTEGER NOT NULL,
        vodName TEXT NOT NULL,
        vodPic TEXT NOT NULL DEFAULT '',
        vodYear TEXT NOT NULL DEFAULT '',
        vodArea TEXT NOT NULL DEFAULT '',
        vodRemarks TEXT NOT NULL DEFAULT '',
        typeName TEXT NOT NULL DEFAULT '',
        watchStatus TEXT NOT NULL DEFAULT 'watching',
        createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        UNIQUE(space, siteUrl, vodId)
      );
      INSERT INTO favorite_vods (
        id, space, siteUrl, detailUrl, vodId, vodName, vodPic, vodYear, vodArea, vodRemarks, typeName, createdAt, updatedAt
      )
      SELECT
        id, 'normal', siteUrl, detailUrl, vodId, vodName, vodPic, vodYear, vodArea, vodRemarks, typeName, createdAt, updatedAt
      FROM favorite_vods_legacy;
      DROP TABLE favorite_vods_legacy;
    `);
  });
}

async function migrateSearchHistorySpace(db: SQLiteDatabase) {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(search_history)');
  if (columns.some((column) => column.name === 'space')) return;

  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      ALTER TABLE search_history RENAME TO search_history_legacy;
      CREATE TABLE search_history (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL DEFAULT 'normal',
        keyword TEXT NOT NULL,
        normalizedKeyword TEXT NOT NULL,
        siteUrl TEXT NOT NULL,
        siteName TEXT NOT NULL DEFAULT '',
        resultCount INTEGER NOT NULL DEFAULT 0,
        createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
        UNIQUE(space, siteUrl, normalizedKeyword)
      );
      INSERT INTO search_history (
        id, space, keyword, normalizedKeyword, siteUrl, siteName, resultCount, createdAt, updatedAt
      )
      SELECT
        id, 'normal', keyword, normalizedKeyword, siteUrl, siteName, resultCount, createdAt, updatedAt
      FROM search_history_legacy;
      DROP TABLE search_history_legacy;
    `);
  });
}

async function migrateIptvLibraryFts(db: SQLiteDatabase) {
  const existing = await db.getFirstAsync<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'iptv_library_channels_fts' LIMIT 1"
  );
  if (existing?.sql && /trigram/i.test(existing.sql)) return;

  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS iptv_library_channels_fts;
      CREATE VIRTUAL TABLE iptv_library_channels_fts USING fts5(
        id UNINDEXED,
        name,
        altNames,
        tokenize = 'trigram'
      );
    `);
    const rows = await db.getAllAsync<{ id: string; name: string; altNames: string }>(
      'SELECT id, name, altNames FROM iptv_library_channels'
    );
    if (rows.length === 0) return;
    const insertFts = await db.prepareAsync(
      'INSERT INTO iptv_library_channels_fts (id, name, altNames) VALUES (?, ?, ?)'
    );
    try {
      for (const row of rows) {
        let altNames: string[] = [];
        try {
          const parsed = JSON.parse(row.altNames);
          if (Array.isArray(parsed)) altNames = parsed.map(String);
        } catch {}
        await insertFts.executeAsync(row.id, row.name, altNames.join(' '));
      }
    } finally {
      await insertFts.finalizeAsync();
    }
  });
}

export async function migrateDb(db: SQLiteDatabase): Promise<void> {
  // busy_timeout：IPTV/EPG 同步在独立连接上用独占事务写库，期间其他写入等待而不是立即报 database is locked。
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      name TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      isDefault INTEGER NOT NULL DEFAULT 0,
      isActive INTEGER NOT NULL DEFAULT 0,
      space TEXT NOT NULL DEFAULT 'normal',
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS iptv_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      name TEXT NOT NULL,
      isActive INTEGER NOT NULL DEFAULT 0,
      space TEXT NOT NULL DEFAULT 'normal',
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS iptv_library_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      syncedAt INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS iptv_library_channels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT '',
      languages TEXT NOT NULL DEFAULT '[]',
      categories TEXT NOT NULL DEFAULT '[]',
      isNsfw INTEGER NOT NULL DEFAULT 0,
      altNames TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS iptv_library_streams (
      channel TEXT NOT NULL,
      feed TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL,
      referrer TEXT NOT NULL DEFAULT '',
      userAgent TEXT NOT NULL DEFAULT '',
      quality TEXT NOT NULL DEFAULT '',
      labels TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (channel, feed, url)
    );
    CREATE TABLE IF NOT EXISTS iptv_library_filters (
      kind TEXT PRIMARY KEY,
      itemsJson TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS iptv_source_channel_cache (
      sourceId INTEGER NOT NULL,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      logo TEXT NOT NULL DEFAULT '',
      groupTitle TEXT NOT NULL DEFAULT '',
      tvgId TEXT NOT NULL DEFAULT '',
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (sourceId, url)
    );
    CREATE TABLE IF NOT EXISTS iptv_epg_programmes (
      channel TEXT NOT NULL,
      start INTEGER NOT NULL,
      stop INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (channel, start)
    );
    CREATE TABLE IF NOT EXISTS downloads (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      vodName TEXT NOT NULL,
      episodeName TEXT NOT NULL,
      url TEXT NOT NULL,
      destPath TEXT NOT NULL,
      bytesWritten INTEGER NOT NULL DEFAULT 0,
      totalBytes INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL DEFAULT 'idle',
      queueOrder INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS favorite_vods (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      siteUrl TEXT NOT NULL,
      detailUrl TEXT NOT NULL DEFAULT '',
      vodId INTEGER NOT NULL,
      vodName TEXT NOT NULL,
      vodPic TEXT NOT NULL DEFAULT '',
      vodYear TEXT NOT NULL DEFAULT '',
      vodArea TEXT NOT NULL DEFAULT '',
      vodRemarks TEXT NOT NULL DEFAULT '',
      typeName TEXT NOT NULL DEFAULT '',
      watchStatus TEXT NOT NULL DEFAULT 'watching',
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(space, siteUrl, vodId)
    );
    CREATE TABLE IF NOT EXISTS search_history (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      keyword TEXT NOT NULL,
      normalizedKeyword TEXT NOT NULL,
      siteUrl TEXT NOT NULL,
      siteName TEXT NOT NULL DEFAULT '',
      resultCount INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      UNIQUE(space, siteUrl, normalizedKeyword)
    );
    CREATE TABLE IF NOT EXISTS watch_history (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      siteUrl TEXT NOT NULL DEFAULT '',
      detailUrl TEXT NOT NULL DEFAULT '',
      vodId INTEGER,
      vodName TEXT NOT NULL,
      vodPic TEXT NOT NULL DEFAULT '',
      episodeName TEXT NOT NULL DEFAULT '',
      sourceName TEXT NOT NULL DEFAULT '',
      sourceIndex INTEGER,
      episodeUrl TEXT NOT NULL,
      playableUrl TEXT NOT NULL DEFAULT '',
      positionMillis INTEGER NOT NULL DEFAULT 0,
      durationMillis INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS live_favorite_channels (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      channelName TEXT NOT NULL,
      channelUrl TEXT NOT NULL,
      sourceId INTEGER,
      sourceName TEXT NOT NULL DEFAULT '',
      logo TEXT NOT NULL DEFAULT '',
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS live_watch_history (
      id TEXT PRIMARY KEY,
      space TEXT NOT NULL DEFAULT 'normal',
      channelName TEXT NOT NULL,
      channelUrl TEXT NOT NULL,
      tvgId TEXT,
      sourceId INTEGER,
      sourceName TEXT NOT NULL DEFAULT '',
      logo TEXT NOT NULL DEFAULT '',
      createdAt INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updatedAt INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    );
    CREATE INDEX IF NOT EXISTS idx_favorite_vods_updated ON favorite_vods(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_search_history_updated ON search_history(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_watch_history_updated ON watch_history(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_favorite_channels_updated ON live_favorite_channels(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_watch_history_updated ON live_watch_history(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_iptv_library_channels_country ON iptv_library_channels(country);
    CREATE INDEX IF NOT EXISTS idx_iptv_library_streams_channel ON iptv_library_streams(channel);
    CREATE INDEX IF NOT EXISTS idx_iptv_source_channel_cache_source ON iptv_source_channel_cache(sourceId);
    CREATE INDEX IF NOT EXISTS idx_iptv_epg_programmes_channel ON iptv_epg_programmes(channel);
    CREATE INDEX IF NOT EXISTS idx_iptv_epg_programmes_time ON iptv_epg_programmes(start, stop);
  `);

  await migrateFavoriteVodsSpace(db);
  const favoriteColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(favorite_vods)');
  const existingFavoriteColumns = new Set(favoriteColumns.map((column) => column.name));
  await ensureColumn(db, 'favorite_vods', 'watchStatus', `TEXT NOT NULL DEFAULT 'watching'`, existingFavoriteColumns);
  await migrateSearchHistorySpace(db);
  await db.execAsync(`
    UPDATE favorite_vods
    SET vodId = 'vod:' || CAST(vodId AS TEXT)
    WHERE CAST(vodId AS TEXT) NOT LIKE 'vod:%';
    UPDATE watch_history
    SET vodId = 'vod:' || CAST(vodId AS TEXT)
    WHERE vodId IS NOT NULL
      AND CAST(vodId AS TEXT) NOT LIKE 'vod:%';
  `);

  const siteColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(sites)');
  const existingSiteColumns = new Set(siteColumns.map((column) => column.name));
  await ensureColumn(db, 'sites', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingSiteColumns);
  await db.runAsync(`
    UPDATE sites
    SET detail = ''
    WHERE trim(detail) <> ''
      AND lower(trim(detail)) NOT LIKE 'http://%'
      AND lower(trim(detail)) NOT LIKE 'https://%'
  `);

  const iptvSourceColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(iptv_sources)');
  const existingIptvSourceColumns = new Set(iptvSourceColumns.map((column) => column.name));
  await ensureColumn(db, 'iptv_sources', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingIptvSourceColumns);

  const downloadColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(downloads)');
  const existingDownloadColumns = new Set(downloadColumns.map((column) => column.name));
  await ensureColumn(db, 'downloads', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'downloadType', `TEXT NOT NULL DEFAULT 'file'`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'siteUrl', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'detailUrl', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'sourceName', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'headersJson', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'hlsDirPath', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'hlsManifestJson', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'requestedState', `TEXT NOT NULL DEFAULT 'running'`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'leaseOwner', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'leaseUntil', `INTEGER NOT NULL DEFAULT 0`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'lastError', `TEXT NOT NULL DEFAULT ''`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'retryCount', `INTEGER NOT NULL DEFAULT 0`, existingDownloadColumns);
  await ensureColumn(db, 'downloads', 'queueOrder', `INTEGER NOT NULL DEFAULT 0`, existingDownloadColumns);
  await db.runAsync(`
    UPDATE downloads
    SET queueOrder = createdAt * 1000 + rowid
    WHERE queueOrder = 0
  `);

  const watchHistoryColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(watch_history)');
  const existingWatchHistoryColumns = new Set(watchHistoryColumns.map((column) => column.name));
  await ensureColumn(db, 'watch_history', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingWatchHistoryColumns);
  await ensureColumn(db, 'watch_history', 'sourceIndex', 'INTEGER', existingWatchHistoryColumns);

  const liveFavoriteColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(live_favorite_channels)');
  const existingLiveFavoriteColumns = new Set(liveFavoriteColumns.map((column) => column.name));
  await ensureColumn(db, 'live_favorite_channels', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingLiveFavoriteColumns);
  await ensureColumn(db, 'live_favorite_channels', 'kind', `TEXT NOT NULL DEFAULT 'm3u'`, existingLiveFavoriteColumns);
  await ensureColumn(db, 'live_favorite_channels', 'channelId', 'TEXT', existingLiveFavoriteColumns);

  const liveHistoryColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(live_watch_history)');
  const existingLiveHistoryColumns = new Set(liveHistoryColumns.map((column) => column.name));
  await ensureColumn(db, 'live_watch_history', 'space', `TEXT NOT NULL DEFAULT 'normal'`, existingLiveHistoryColumns);
  await ensureColumn(db, 'live_watch_history', 'kind', `TEXT NOT NULL DEFAULT 'm3u'`, existingLiveHistoryColumns);
  await ensureColumn(db, 'live_watch_history', 'channelId', 'TEXT', existingLiveHistoryColumns);
  await ensureColumn(db, 'live_watch_history', 'tvgId', 'TEXT', existingLiveHistoryColumns);

  const sourceCacheColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(iptv_source_channel_cache)');
  const existingSourceCacheColumns = new Set(sourceCacheColumns.map((column) => column.name));
  await ensureColumn(db, 'iptv_source_channel_cache', 'tvgId', `TEXT NOT NULL DEFAULT ''`, existingSourceCacheColumns);

  await migrateIptvLibraryFts(db);

  await db.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_sites_space_active ON sites(space, isActive);
    CREATE INDEX IF NOT EXISTS idx_iptv_sources_space_active ON iptv_sources(space, isActive);
    CREATE INDEX IF NOT EXISTS idx_downloads_space_created ON downloads(space, createdAt DESC);
    CREATE INDEX IF NOT EXISTS idx_favorite_vods_updated ON favorite_vods(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_favorite_vods_space_updated ON favorite_vods(space, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_search_history_updated ON search_history(updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_search_history_space_updated ON search_history(space, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_watch_history_space_updated ON watch_history(space, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_favorite_space_updated ON live_favorite_channels(space, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_live_watch_space_updated ON live_watch_history(space, updatedAt DESC);
    CREATE INDEX IF NOT EXISTS idx_downloads_runnable_v2 ON downloads(requestedState, state, leaseUntil, queueOrder);
    CREATE INDEX IF NOT EXISTS idx_downloads_queue_order ON downloads(queueOrder);
  `);

  // Default sites are no longer shipped. Keep user-added/imported sites and
  // reactivate one existing site in each space if its active row was deleted.
  await db.execAsync(`
    DELETE FROM sites WHERE isDefault = 1;
    UPDATE sites
    SET isActive = 1
    WHERE id IN (
      SELECT MIN(candidate.id)
      FROM sites candidate
      WHERE NOT EXISTS (
        SELECT 1
        FROM sites active
        WHERE active.space = candidate.space AND active.isActive = 1
      )
      GROUP BY candidate.space
    );
  `);

  // Seed predefined IPTV sources if table is empty
  const iptvCount = await db.getFirstAsync<{ cnt: number }>("SELECT COUNT(*) as cnt FROM iptv_sources WHERE space = 'normal'");
  if (iptvCount?.cnt === 0) {
    for (const source of PREDEFINED_IPTV_SOURCES) {
      await db.runAsync(
        "INSERT INTO iptv_sources (url, name, isActive, space) VALUES (?, ?, 0, 'normal')",
        [source.url, source.name]
      );
    }
  }
}

// ===== App Settings CRUD =====

export async function getAppSetting(db: SQLiteDatabase, key: string) {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ? LIMIT 1', [key]);
  return row?.value ?? null;
}

export async function setAppSetting(db: SQLiteDatabase, key: string, value: string) {
  await db.runAsync(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updatedAt = strftime('%s','now')`,
    [key, value]
  );
}

export async function deleteAppSetting(db: SQLiteDatabase, key: string) {
  await db.runAsync('DELETE FROM app_settings WHERE key = ?', [key]);
}

/** Keep only the `keep` most recently updated settings whose key starts with `prefix`. */
export async function pruneAppSettingsByPrefix(db: SQLiteDatabase, prefix: string, keep: number) {
  const pattern = `${prefix.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  await db.runAsync(
    `DELETE FROM app_settings
     WHERE key LIKE ? ESCAPE '\\'
       AND key NOT IN (
         SELECT key FROM app_settings
         WHERE key LIKE ? ESCAPE '\\'
         ORDER BY updatedAt DESC, rowid DESC
         LIMIT ?
       )`,
    [pattern, pattern, Math.max(0, Math.floor(keep))]
  );
}

// ===== Site CRUD =====

export async function getAllSites(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getAllAsync<{
    id: number;
    url: string;
    name: string;
    detail: string;
    isDefault: number;
    isActive: number;
    space: AppSpace;
    createdAt: number;
  }>('SELECT * FROM sites WHERE space = ? ORDER BY isDefault DESC, createdAt ASC', [space]);
}

export async function getActiveSite(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getFirstAsync<{
    id: number;
    url: string;
    name: string;
    detail: string;
    isDefault: number;
    isActive: number;
    space: AppSpace;
    createdAt: number;
  }>('SELECT * FROM sites WHERE space = ? AND isActive = 1 LIMIT 1', [space]);
}

export async function setActiveSite(db: SQLiteDatabase, id: number, space: AppSpace = getCurrentSpace()) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE sites SET isActive = 0 WHERE space = ? AND isActive = 1', [space]);
    await db.runAsync('UPDATE sites SET isActive = 1 WHERE id = ? AND space = ?', [id, space]);
  });
}

export async function addSite(
  db: SQLiteDatabase,
  url: string,
  name: string,
  detail: string,
  space: AppSpace = getCurrentSpace()
) {
  const active = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM sites WHERE space = ? AND isActive = 1 LIMIT 1',
    [space]
  );
  const result = await db.runAsync(
    'INSERT INTO sites (url, name, detail, isDefault, isActive, space) VALUES (?, ?, ?, 0, ?, ?)',
    [url, name, detail, active ? 0 : 1, space]
  );
  return result.lastInsertRowId;
}

export async function updateSite(
  db: SQLiteDatabase,
  id: number,
  url: string,
  name: string,
  detail: string
) {
  await db.runAsync(
    'UPDATE sites SET url = ?, name = ?, detail = ? WHERE id = ?',
    [url, name, detail, id]
  );
}

export async function deleteSite(db: SQLiteDatabase, id: number, space: AppSpace = getCurrentSpace()) {
  await db.withTransactionAsync(async () => {
    const deleting = await db.getFirstAsync<{ isActive: number }>(
      'SELECT isActive FROM sites WHERE id = ? AND space = ? LIMIT 1',
      [id, space]
    );
    await db.runAsync('DELETE FROM sites WHERE id = ? AND space = ?', [id, space]);
    if (deleting?.isActive) {
      const next = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM sites WHERE space = ? ORDER BY isDefault DESC, createdAt ASC LIMIT 1',
        [space]
      );
      if (next) {
        await db.runAsync('UPDATE sites SET isActive = 1 WHERE id = ?', [next.id]);
      }
    }
  });
}

// ===== IPTV Source CRUD =====

export async function getAllIptvSources(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getAllAsync<{
    id: number;
    url: string;
    name: string;
    isActive: number;
    space: AppSpace;
    createdAt: number;
  }>('SELECT * FROM iptv_sources WHERE space = ? ORDER BY createdAt ASC, id ASC', [space]);
}

export async function getIptvSourceStats(db: SQLiteDatabase) {
  return db.getAllAsync<{
    sourceId: number;
    channelCount: number;
    updatedAt: number;
  }>(`
    SELECT sourceId, COUNT(*) as channelCount, MAX(updatedAt) as updatedAt
    FROM iptv_source_channel_cache
    GROUP BY sourceId
  `);
}

export async function setActiveIptvSource(db: SQLiteDatabase, id: number, space: AppSpace = getCurrentSpace()) {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE iptv_sources SET isActive = 0 WHERE space = ? AND isActive = 1', [space]);
    await db.runAsync('UPDATE iptv_sources SET isActive = 1 WHERE id = ? AND space = ?', [id, space]);
  });
}

export async function addIptvSource(
  db: SQLiteDatabase,
  url: string,
  name: string,
  space: AppSpace = getCurrentSpace()
) {
  const active = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM iptv_sources WHERE space = ? AND isActive = 1 LIMIT 1',
    [space]
  );
  const result = await db.runAsync(
    'INSERT INTO iptv_sources (url, name, isActive, space) VALUES (?, ?, ?, ?)',
    [url, name, active ? 0 : 1, space]
  );
  return result.lastInsertRowId;
}

export async function updateIptvSource(
  db: SQLiteDatabase,
  id: number,
  url: string,
  name: string
) {
  await db.runAsync(
    'UPDATE iptv_sources SET url = ?, name = ? WHERE id = ?',
    [url, name, id]
  );
}

export async function deleteIptvSource(db: SQLiteDatabase, id: number, space: AppSpace = getCurrentSpace()) {
  await db.withTransactionAsync(async () => {
    const deleting = await db.getFirstAsync<{ isActive: number }>(
      'SELECT isActive FROM iptv_sources WHERE id = ? AND space = ? LIMIT 1',
      [id, space]
    );
    await db.runAsync('DELETE FROM iptv_sources WHERE id = ? AND space = ?', [id, space]);
    if (deleting?.isActive) {
      const next = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM iptv_sources WHERE space = ? ORDER BY createdAt ASC, id ASC LIMIT 1',
        [space]
      );
      if (next) {
        await db.runAsync('UPDATE iptv_sources SET isActive = 1 WHERE id = ?', [next.id]);
      }
    }
  });
}

// ===== Download CRUD =====

// 列表查询不带 hlsManifestJson（可能很大）：UI 不读它，启动/恢复下载时会按 id 重新读取完整记录。
const DOWNLOAD_LIST_COLUMNS = `id, space, vodName, episodeName, url, destPath, bytesWritten, totalBytes, state,
  downloadType, siteUrl, detailUrl, sourceName, headersJson, hlsDirPath, '' AS hlsManifestJson, requestedState,
  leaseOwner, leaseUntil, lastError, retryCount, queueOrder, createdAt, updatedAt`;

export async function getAllDownloads(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  const rows = await db.getAllAsync<DownloadRow>(`SELECT ${DOWNLOAD_LIST_COLUMNS} FROM downloads WHERE space = ? ORDER BY createdAt DESC`, [space]);
  return rows.map(normalizeDownloadRow);
}

export async function getAllDownloadsAcrossSpaces(db: SQLiteDatabase) {
  const rows = await db.getAllAsync<DownloadRow>(`SELECT ${DOWNLOAD_LIST_COLUMNS} FROM downloads ORDER BY createdAt DESC`);
  return rows.map(normalizeDownloadRow);
}

export async function getDownloadRequestedState(db: SQLiteDatabase, id: string): Promise<DownloadRequestedState | null> {
  const row = await db.getFirstAsync<{ requestedState: string }>('SELECT requestedState FROM downloads WHERE id = ? LIMIT 1', [id]);
  return row ? normalizeRequestedState(row.requestedState) : null;
}

export async function getDownloadById(db: SQLiteDatabase, id: string) {
  const row = await db.getFirstAsync<DownloadRow>('SELECT * FROM downloads WHERE id = ? LIMIT 1', [id]);
  return row ? normalizeDownloadRow(row) : null;
}

export async function insertDownload(db: SQLiteDatabase, input: InsertDownloadInput) {
  await db.runAsync(
    `INSERT INTO downloads (
      id, space, vodName, episodeName, url, destPath, state, downloadType, siteUrl, detailUrl, sourceName,
      headersJson, hlsDirPath, hlsManifestJson, requestedState, leaseOwner, leaseUntil, lastError, retryCount, queueOrder
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, '', 0, ?)`,
    [
      input.id,
      input.space ?? getCurrentSpace(),
      input.vodName,
      input.episodeName,
      input.url,
      input.destPath,
      input.state ?? 'active',
      input.downloadType,
      input.siteUrl ?? '',
      input.detailUrl ?? '',
      input.sourceName ?? '',
      input.headersJson ?? '',
      input.hlsDirPath ?? '',
      input.hlsManifestJson ?? '',
      input.requestedState ?? 'running',
      input.queueOrder ?? Date.now(),
    ]
  );
}

export async function updateDownloadState(
  db: SQLiteDatabase,
  id: string,
  state: string,
  bytesWritten: number,
  totalBytes: number
) {
  await updateDownloadProgress(db, id, { state: normalizeDownloadState(state), bytesWritten, totalBytes });
}

export async function updateDownloadProgress(db: SQLiteDatabase, id: string, input: DownloadProgressInput) {
  const assignments: string[] = ['updatedAt = strftime("%s","now")'];
  const values: Array<string | number> = [];

  if (input.state !== undefined) {
    assignments.push('state = ?');
    values.push(input.state);
  }
  if (input.bytesWritten !== undefined) {
    assignments.push('bytesWritten = ?');
    values.push(input.bytesWritten);
  }
  if (input.totalBytes !== undefined) {
    assignments.push('totalBytes = ?');
    values.push(input.totalBytes);
  }
  if (input.destPath !== undefined) {
    assignments.push('destPath = ?');
    values.push(input.destPath);
  }
  if (input.hlsManifestJson !== undefined) {
    assignments.push('hlsManifestJson = ?');
    values.push(input.hlsManifestJson);
  }
  if (input.lastError !== undefined) {
    assignments.push('lastError = ?');
    values.push(input.lastError);
  }
  if (input.retryCount !== undefined) {
    assignments.push('retryCount = ?');
    values.push(input.retryCount);
  }
  if (input.queueOrder !== undefined) {
    assignments.push('queueOrder = ?');
    values.push(input.queueOrder);
  }

  values.push(id);
  await db.runAsync(`UPDATE downloads SET ${assignments.join(', ')} WHERE id = ?`, values);
}

export async function updateDownloadRequestedState(db: SQLiteDatabase, id: string, requestedState: DownloadRequestedState, state?: DownloadState) {
  if (state) {
    await db.runAsync(
      'UPDATE downloads SET requestedState = ?, state = ?, updatedAt = strftime("%s","now") WHERE id = ?',
      [requestedState, state, id]
    );
    return;
  }
  await db.runAsync(
    'UPDATE downloads SET requestedState = ?, updatedAt = strftime("%s","now") WHERE id = ?',
    [requestedState, id]
  );
}

export async function getRunnableDownloads(db: SQLiteDatabase, limit = 1) {
  const now = Math.floor(Date.now() / 1000);
  const rows = await db.getAllAsync<DownloadRow>(
    `SELECT candidate.* FROM downloads candidate
     WHERE candidate.requestedState = 'running'
       AND candidate.state NOT IN ('paused', 'completed', 'error')
       AND (candidate.leaseOwner = '' OR candidate.leaseUntil <= ?)
       AND (
         candidate.state <> 'queued'
         OR (
           SELECT COUNT(*)
           FROM downloads leased
           WHERE leased.leaseOwner <> ''
             AND leased.leaseUntil > ?
         ) < ${MAX_CONCURRENT_DOWNLOADS}
       )
     ORDER BY
       CASE WHEN candidate.state = 'queued' THEN 1 ELSE 0 END,
       candidate.queueOrder ASC,
       candidate.updatedAt ASC
     LIMIT ?`,
    [now, now, limit]
  );
  return rows.map(normalizeDownloadRow);
}

export async function acquireDownloadLease(db: SQLiteDatabase, id: string, owner: string, leaseUntil: number) {
  const now = Math.floor(Date.now() / 1000);
  const result = await db.runAsync(
    `UPDATE downloads SET leaseOwner = ?, leaseUntil = ?, updatedAt = strftime("%s","now")
     WHERE id = ?
       AND requestedState = 'running'
       AND state NOT IN ('paused', 'completed', 'error')
       AND (leaseOwner = '' OR leaseUntil <= ?)
       AND (
         SELECT COUNT(*)
         FROM downloads leased
         WHERE leased.id <> ?
           AND leased.leaseOwner <> ''
           AND leased.leaseUntil > ?
       ) < ${MAX_CONCURRENT_DOWNLOADS}`,
    [owner, leaseUntil, id, now, id, now]
  );
  return result.changes > 0;
}

export async function renewDownloadLease(db: SQLiteDatabase, id: string, owner: string, leaseUntil: number) {
  const result = await db.runAsync(
    'UPDATE downloads SET leaseUntil = ? WHERE id = ? AND leaseOwner = ?',
    [leaseUntil, id, owner]
  );
  return result.changes > 0;
}

export async function releaseDownloadLease(db: SQLiteDatabase, id: string, owner: string) {
  await db.runAsync(
    `UPDATE downloads SET leaseOwner = '', leaseUntil = 0, updatedAt = strftime("%s","now")
     WHERE id = ? AND leaseOwner = ?`,
    [id, owner]
  );
}

export async function saveHlsManifest(db: SQLiteDatabase, id: string, manifestJson: string) {
  await updateDownloadProgress(db, id, { hlsManifestJson: manifestJson });
}

export async function deleteDownload(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM downloads WHERE id = ?', [id]);
}

// ===== User Data CRUD =====

export async function getFavorites(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  const rows = await db.getAllAsync<{
    id: string;
    space: AppSpace;
    siteUrl: string;
    detailUrl: string;
    vodId: string | number;
    vodName: string;
    vodPic: string;
    vodYear: string;
    vodArea: string;
    vodRemarks: string;
    typeName: string;
    watchStatus: string;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM favorite_vods WHERE space = ? ORDER BY updatedAt DESC', [space]);
  return rows.map((row) => ({
    ...row,
    vodId: decodeVodId(row.vodId) ?? '',
    watchStatus: (row.watchStatus === 'completed' || row.watchStatus === 'paused' ? row.watchStatus : 'watching') as FavoriteWatchStatus,
  }));
}

export async function upsertFavorite(db: SQLiteDatabase, input: FavoriteInput, space: AppSpace = getCurrentSpace()) {
  await db.runAsync(
    `INSERT INTO favorite_vods (id, space, siteUrl, detailUrl, vodId, vodName, vodPic, vodYear, vodArea, vodRemarks, typeName, watchStatus)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(space, siteUrl, vodId) DO UPDATE SET
       detailUrl = excluded.detailUrl,
       vodName = excluded.vodName,
       vodPic = excluded.vodPic,
       vodYear = excluded.vodYear,
       vodArea = excluded.vodArea,
       vodRemarks = excluded.vodRemarks,
       typeName = excluded.typeName,
       updatedAt = strftime('%s','now')`,
    [
      favoriteId(input.siteUrl, input.vodId, space),
      space,
      input.siteUrl,
      input.detailUrl,
      encodeVodId(input.vodId),
      input.vodName,
      input.vodPic,
      input.vodYear,
      input.vodArea,
      input.vodRemarks,
      input.typeName,
      input.watchStatus ?? 'watching',
    ]
  );
}

export async function updateFavoriteWatchStatus(
  db: SQLiteDatabase,
  siteUrl: string,
  vodId: string,
  watchStatus: FavoriteWatchStatus,
  space: AppSpace = getCurrentSpace()
) {
  await db.runAsync(
    `UPDATE favorite_vods
     SET watchStatus = ?, updatedAt = strftime('%s','now')
     WHERE siteUrl = ? AND vodId = ? AND space = ?`,
    [watchStatus, siteUrl, encodeVodId(vodId), space]
  );
}

export async function deleteFavorite(db: SQLiteDatabase, siteUrl: string, vodId: string, space: AppSpace = getCurrentSpace()) {
  await db.runAsync('DELETE FROM favorite_vods WHERE siteUrl = ? AND vodId = ? AND space = ?', [siteUrl, encodeVodId(vodId), space]);
}

export async function isFavoriteVod(db: SQLiteDatabase, siteUrl: string, vodId: string, space: AppSpace = getCurrentSpace()) {
  const row = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM favorite_vods WHERE siteUrl = ? AND vodId = ? AND space = ? LIMIT 1',
    [siteUrl, encodeVodId(vodId), space]
  );
  return !!row;
}

export async function getSearchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getAllAsync<{
    id: string;
    space: AppSpace;
    keyword: string;
    normalizedKeyword: string;
    siteUrl: string;
    siteName: string;
    resultCount: number;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM search_history WHERE space = ? ORDER BY updatedAt DESC LIMIT 100', [space]);
}

export async function upsertSearchHistory(
  db: SQLiteDatabase,
  keyword: string,
  siteUrl: string,
  siteName: string,
  resultCount: number,
  space: AppSpace = getCurrentSpace()
) {
  const normalized = normalizeKeyword(keyword);
  if (!normalized) return;
  await db.runAsync(
    `INSERT INTO search_history (id, space, keyword, normalizedKeyword, siteUrl, siteName, resultCount)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(space, siteUrl, normalizedKeyword) DO UPDATE SET
       keyword = excluded.keyword,
       siteName = excluded.siteName,
       resultCount = excluded.resultCount,
       updatedAt = strftime('%s','now')`,
    [searchHistoryId(siteUrl, keyword, space), space, keyword.trim(), normalized, siteUrl, siteName, resultCount]
  );
}

export async function deleteSearchHistory(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM search_history WHERE id = ?', [id]);
}

export async function clearSearchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  await db.runAsync('DELETE FROM search_history WHERE space = ?', [space]);
}

export async function getWatchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  const rows = await db.getAllAsync<{
    id: string;
    space: AppSpace;
    siteUrl: string;
    detailUrl: string;
    vodId: string | number | null;
    vodName: string;
    vodPic: string;
    episodeName: string;
    sourceName: string;
    sourceIndex: number | null;
    episodeUrl: string;
    playableUrl: string;
    positionMillis: number;
    durationMillis: number;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM watch_history WHERE space = ? ORDER BY updatedAt DESC LIMIT 100', [space]);
  return rows.map((row) => ({
    ...row,
    vodId: decodeVodId(row.vodId),
  }));
}

export async function upsertWatchHistory(db: SQLiteDatabase, input: WatchHistoryInput, space: AppSpace = getCurrentSpace()) {
  const id = stableWatchHistoryId({ ...input, space });
  await db.runAsync(
    `INSERT INTO watch_history (id, space, siteUrl, detailUrl, vodId, vodName, vodPic, episodeName, sourceName, sourceIndex, episodeUrl, playableUrl, positionMillis, durationMillis)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       siteUrl = excluded.siteUrl,
       detailUrl = excluded.detailUrl,
       vodId = excluded.vodId,
       vodName = excluded.vodName,
       vodPic = excluded.vodPic,
       episodeName = excluded.episodeName,
       sourceName = excluded.sourceName,
       sourceIndex = excluded.sourceIndex,
       episodeUrl = excluded.episodeUrl,
       playableUrl = excluded.playableUrl,
       positionMillis = excluded.positionMillis,
       durationMillis = excluded.durationMillis,
       updatedAt = strftime('%s','now')`,
    [
      id,
      space,
      input.siteUrl,
      input.detailUrl,
      input.vodId ? encodeVodId(input.vodId) : null,
      input.vodName,
      input.vodPic,
      input.episodeName,
      input.sourceName,
      input.sourceIndex ?? null,
      input.episodeUrl,
      input.playableUrl,
      input.positionMillis ?? 0,
      input.durationMillis ?? 0,
    ]
  );
  return id;
}

export async function updateWatchHistoryProgress(
  db: SQLiteDatabase,
  id: string,
  positionMillis: number,
  durationMillis: number
) {
  await db.runAsync(
    `UPDATE watch_history
     SET positionMillis = ?, durationMillis = ?, updatedAt = strftime('%s','now')
     WHERE id = ?`,
    [
      Math.max(0, Math.floor(positionMillis)),
      Math.max(0, Math.floor(durationMillis)),
      id,
    ]
  );
}

export async function deleteWatchHistory(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM watch_history WHERE id = ?', [id]);
}

export async function clearWatchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  await db.runAsync('DELETE FROM watch_history WHERE space = ?', [space]);
}

// ===== Live Favorites / History CRUD =====

export async function getLiveFavorites(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getAllAsync<{
    id: string;
    space: AppSpace;
    kind: 'm3u' | 'library';
    channelId: string | null;
    channelName: string;
    channelUrl: string;
    sourceId: number | null;
    sourceName: string;
    logo: string;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM live_favorite_channels WHERE space = ? ORDER BY updatedAt DESC', [space]);
}

export async function upsertLiveFavorite(db: SQLiteDatabase, input: LiveFavoriteInput, space: AppSpace = getCurrentSpace()) {
  const id = liveFavoriteId(input, space);
  await db.runAsync(
    `INSERT INTO live_favorite_channels (id, space, kind, channelId, channelName, channelUrl, sourceId, sourceName, logo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       kind = excluded.kind,
       channelId = excluded.channelId,
       channelName = excluded.channelName,
       channelUrl = excluded.channelUrl,
       sourceId = excluded.sourceId,
       sourceName = excluded.sourceName,
       logo = excluded.logo,
       updatedAt = strftime('%s','now')`,
    [id, space, input.kind, input.channelId ?? null, input.channelName, input.channelUrl, input.sourceId ?? null, input.sourceName, input.logo]
  );
}

export async function deleteLiveFavorite(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM live_favorite_channels WHERE id = ?', [id]);
}

export async function getLiveWatchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  return db.getAllAsync<{
    id: string;
    space: AppSpace;
    kind: 'm3u' | 'library';
    channelId: string | null;
    channelName: string;
    channelUrl: string;
    tvgId: string | null;
    sourceId: number | null;
    sourceName: string;
    logo: string;
    createdAt: number;
    updatedAt: number;
  }>('SELECT * FROM live_watch_history WHERE space = ? ORDER BY updatedAt DESC LIMIT 100', [space]);
}

export async function upsertLiveWatchHistory(db: SQLiteDatabase, input: LiveWatchHistoryInput, space: AppSpace = getCurrentSpace()) {
  const id = liveHistoryId(input, space);
  await db.runAsync(
    `INSERT INTO live_watch_history (id, space, kind, channelId, channelName, channelUrl, tvgId, sourceId, sourceName, logo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       kind = excluded.kind,
       channelId = excluded.channelId,
       channelName = excluded.channelName,
       channelUrl = excluded.channelUrl,
       tvgId = excluded.tvgId,
       sourceId = excluded.sourceId,
       sourceName = excluded.sourceName,
       logo = excluded.logo,
       updatedAt = strftime('%s','now')`,
    [id, space, input.kind, input.channelId ?? null, input.channelName, input.channelUrl, input.tvgId ?? null, input.sourceId ?? null, input.sourceName, input.logo]
  );
  return id;
}

export async function deleteLiveWatchHistory(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM live_watch_history WHERE id = ?', [id]);
}

export async function clearLiveWatchHistory(db: SQLiteDatabase, space: AppSpace = getCurrentSpace()) {
  await db.runAsync('DELETE FROM live_watch_history WHERE space = ?', [space]);
}
