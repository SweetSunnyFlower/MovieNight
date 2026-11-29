import { TagSelector } from '@/components/movie/tag-selector';
import { useAppDialog } from '@/context/app-dialog-context';
import { useDownloads } from '@/context/download-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { Episode } from '@/models/vod';
import type { StartDownloadOptions } from '@/services/download-service';
import { getEpisodeDownloadStatus, isEpisodeDownloadSelectable } from '@/utils/download-selection';
import { Check, Download, Play, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface EpisodeListProps {
  episodes: Episode[];
  vodName: string;
  activeEpisode?: Episode | null;
  onPlay: (episode: Episode) => void;
  onDownload: (vodName: string, episode: Episode) => void;
  downloadOptions?: StartDownloadOptions;
}

export const EPISODE_LIST_LAYOUT = {
  marginTop: 18,
  sectionGap: 12,
  horizontalPadding: 16,
  columns: 3,
  gap: 1,
  itemWidth: '33.02%',
  buttonHeight: 38,
} as const;

function isSameEpisode(episode: Episode, activeEpisode?: Episode | null) {
  if (!activeEpisode) return false;
  return episode.url === activeEpisode.url || (
    episode.name === activeEpisode.name &&
    (episode.sourceIndex ?? 0) === (activeEpisode.sourceIndex ?? 0)
  );
}

function episodeKey(episode: Episode, index: number) {
  return `${episode.sourceIndex ?? 0}\u0000${episode.name}\u0000${episode.url}\u0000${index}`;
}

export function EpisodeList({
  episodes,
  vodName,
  activeEpisode,
  onPlay,
  onDownload,
  downloadOptions,
}: EpisodeListProps) {
  const palette = useScreenPalette();
  const dialog = useAppDialog();
  const { downloads, startDownloadBatch } = useDownloads();
  const [batchMode, setBatchMode] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const sources = useMemo(() => {
    const seen = new Map<number, string>();
    episodes.forEach((episode) => {
      const index = episode.sourceIndex ?? 0;
      if (!seen.has(index)) seen.set(index, episode.source || `线路 ${index + 1}`);
    });
    return Array.from(seen.entries()).map(([index, name]) => ({ index, name }));
  }, [episodes]);
  const [activeSource, setActiveSource] = useState(sources[0]?.index ?? 0);
  const activeEpisodeSource = activeEpisode?.sourceIndex ?? 0;

  const [prevActiveEpisode, setPrevActiveEpisode] = useState(activeEpisode);
  const [prevActiveEpisodeSource, setPrevActiveEpisodeSource] = useState(activeEpisodeSource);
  const [syncedInitial, setSyncedInitial] = useState(false);
  if (!syncedInitial || prevActiveEpisode !== activeEpisode || prevActiveEpisodeSource !== activeEpisodeSource) {
    setSyncedInitial(true);
    setPrevActiveEpisode(activeEpisode);
    setPrevActiveEpisodeSource(activeEpisodeSource);
    if (activeEpisode) setActiveSource(activeEpisodeSource);
  }

  const visibleEpisodes = sources.length > 1
    ? episodes.filter((episode) => (episode.sourceIndex ?? 0) === activeSource)
    : episodes;
  const sourceNames = sources.map((source) => source.name);
  const selectedSourceName = sources.find((source) => source.index === activeSource)?.name ?? sourceNames[0] ?? '';
  const episodeRows = useMemo(
    () => visibleEpisodes.map((episode, index) => {
      const key = episodeKey(episode, index);
      const downloadStatus = getEpisodeDownloadStatus(downloads, episode.url);
      return {
        episode,
        key,
        downloadStatus,
        selectable: isEpisodeDownloadSelectable(downloadStatus),
      };
    }),
    [downloads, visibleEpisodes]
  );
  const selectableKeys = episodeRows.filter((row) => row.selectable).map((row) => row.key);
  const selectedRows = episodeRows.filter((row) => row.selectable && selectedKeys.has(row.key));
  const allSelectableSelected = selectableKeys.length > 0 && selectableKeys.every((key) => selectedKeys.has(key));

  const exitBatchMode = () => {
    setBatchMode(false);
    setSelectedKeys(new Set());
  };

  const toggleSelected = (key: string) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedKeys(allSelectableSelected ? new Set() : new Set(selectableKeys));
  };

  const handleBatchDownload = async () => {
    if (batchBusy || selectedRows.length === 0) return;
    const resumableCount = selectedRows.filter((row) => row.downloadStatus.disposition === 'resumable').length;
    const confirmed = await dialog.confirm({
      title: `下载 ${selectedRows.length} 集`,
      message: [
        resumableCount > 0 ? `其中 ${resumableCount} 集将继续或重试已有任务。` : '',
        '最多同时下载 5 集，其余任务会按选集顺序排队，App 重启后仍会保留。',
      ].filter(Boolean).join('\n\n'),
      confirmText: '开始下载',
      cancelText: '取消',
    });
    if (!confirmed) return;

    setBatchBusy(true);
    try {
      const result = await startDownloadBatch(
        vodName,
        selectedRows.map((row) => ({
          episodeName: row.episode.name,
          url: row.episode.url,
          sourceName: row.episode.source,
        })),
        downloadOptions
      );
      if (result.accepted === 0) {
        await dialog.alert('没有可下载的选集', '选中的任务已完成或当前无法加入下载。');
        return;
      }
      exitBatchMode();
    } catch (error) {
      await dialog.alert('批量下载失败', error instanceof Error ? error.message : String(error));
    } finally {
      setBatchBusy(false);
    }
  };

  if (episodes.length === 0) {
    return (
      <View style={styles.container}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>播放列表</Text>
        <Text style={[styles.emptyText, { color: palette.secondaryText }]}>暂无播放资源</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: palette.text }]}>选集播放</Text>
        <View style={styles.headerActions}>
          <Text style={[styles.headerMeta, { color: palette.secondaryText }]}>共 {visibleEpisodes.length} 集 · 长按下载</Text>
          {batchMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="取消批量下载"
              style={({ pressed }) => [styles.batchModeButton, { borderColor: palette.border }, pressed && styles.pressed]}
              onPress={exitBatchMode}>
              <X size={13} color={palette.secondaryText} strokeWidth={2} />
              <Text style={[styles.batchModeText, { color: palette.secondaryText }]}>取消</Text>
            </Pressable>
          ) : episodes.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="批量下载"
              style={({ pressed }) => [styles.batchModeButton, { borderColor: palette.text }, pressed && styles.pressed]}
              onPress={() => setBatchMode(true)}>
              <Download size={13} color={palette.text} strokeWidth={2} />
              <Text style={[styles.batchModeText, { color: palette.text }]}>批量下载</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {sources.length > 1 ? (
        <TagSelector
          tags={sourceNames}
          selectedTag={selectedSourceName}
          onSelectTag={(name) => {
            const source = sources.find((item) => item.name === name);
            if (source) {
              setActiveSource(source.index);
              setSelectedKeys(new Set());
            }
          }}
        />
      ) : null}

      {batchMode ? (
        <View style={styles.batchToolbar}>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [styles.selectAllButton, { borderColor: palette.border }, pressed && styles.pressed]}
            onPress={toggleSelectAll}>
            <Text style={[styles.selectAllText, { color: palette.text }]}>
              {allSelectableSelected ? '取消全选' : '全选'}
            </Text>
          </Pressable>
          <Text style={[styles.batchHint, { color: palette.secondaryText }]}>
            已完成、下载中和排队中的选集会自动跳过
          </Text>
        </View>
      ) : null}

      <View style={styles.grid}>
        {episodeRows.map(({ episode, key, downloadStatus, selectable }) => {
          const active = isSameEpisode(episode, activeEpisode);
          const selected = selectedKeys.has(key);
          return (
            <View key={key} style={styles.episodeCell}>
              <Pressable
                accessibilityRole={batchMode ? 'checkbox' : 'button'}
                accessibilityState={batchMode ? { checked: selected, disabled: !selectable } : { disabled: active }}
                accessibilityLabel={`第 ${episode.name} 集${downloadStatus.label ? `，${downloadStatus.label}` : ''}`}
                style={({ pressed }) => [
                  styles.episodeButton,
                  batchMode && styles.batchEpisodeButton,
                  {
                    borderColor: selected ? palette.text : active && !batchMode ? palette.text : palette.border,
                    opacity: batchMode && !selectable ? 0.42 : 1,
                  },
                  !batchMode && active && { backgroundColor: palette.text },
                  selected && { backgroundColor: palette.card },
                  pressed && (batchMode ? selectable : !active) && { opacity: 0.65 },
                ]}
                disabled={batchMode ? !selectable || batchBusy : active}
                onPress={() => {
                  if (batchMode) {
                    if (selectable) toggleSelected(key);
                  } else if (!active) {
                    onPlay(episode);
                  }
                }}
                onLongPress={batchMode ? undefined : () => onDownload(vodName, episode)}>
                {batchMode ? (
                  <View style={[styles.checkbox, { borderColor: selected ? palette.text : palette.border }]}>
                    {selected ? <Check size={10} color={palette.text} strokeWidth={2.6} /> : null}
                  </View>
                ) : active ? (
                  <Play size={12} color={palette.inverseText} fill={palette.inverseText} />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[styles.episodeText, { color: active && !batchMode ? palette.inverseText : palette.text }]}>
                  {episode.name}
                </Text>
                {batchMode && downloadStatus.label ? (
                  <Text style={[styles.downloadStatus, { color: palette.secondaryText }]}>{downloadStatus.label}</Text>
                ) : null}
              </Pressable>
            </View>
          );
        })}
      </View>

      {batchMode ? (
        <View style={styles.batchFooter}>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.downloadSelectedButton,
              { backgroundColor: palette.text },
              (batchBusy || selectedRows.length === 0) && styles.disabled,
              pressed && selectedRows.length > 0 && styles.pressed,
            ]}
            disabled={batchBusy || selectedRows.length === 0}
            onPress={() => void handleBatchDownload()}>
            <Download size={15} color={palette.inverseText} strokeWidth={2} />
            <Text style={[styles.downloadSelectedText, { color: palette.inverseText }]}>
              {batchBusy ? '正在加入…' : `下载选中 (${selectedRows.length})`}
            </Text>
          </Pressable>
          <Text style={[styles.queueHint, { color: palette.secondaryText }]}>最多同时下载 5 集，其余自动排队</Text>
        </View>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    marginTop: EPISODE_LIST_LAYOUT.marginTop,
    gap: EPISODE_LIST_LAYOUT.sectionGap,
  },
  headerRow: {
    paddingHorizontal: EPISODE_LIST_LAYOUT.horizontalPadding,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
  },
  headerMeta: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  batchModeButton: {
    minHeight: 28,
    paddingHorizontal: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  batchModeText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
  },
  batchToolbar: {
    paddingHorizontal: EPISODE_LIST_LAYOUT.horizontalPadding,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectAllButton: {
    minHeight: 30,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
  selectAllText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
  },
  batchHint: {
    flex: 1,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
  },
  grid: {
    paddingHorizontal: EPISODE_LIST_LAYOUT.horizontalPadding,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: EPISODE_LIST_LAYOUT.gap,
    columnGap: EPISODE_LIST_LAYOUT.gap,
  },
  episodeCell: {
    width: EPISODE_LIST_LAYOUT.itemWidth,
  },
  episodeButton: {
    minHeight: EPISODE_LIST_LAYOUT.buttonHeight,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
  },
  batchEpisodeButton: {
    minHeight: 54,
    flexWrap: 'wrap',
    alignContent: 'center',
  },
  checkbox: {
    width: 14,
    height: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  episodeText: {
    minWidth: 0,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
  },
  downloadStatus: {
    width: '100%',
    textAlign: 'center',
    fontSize: 9,
    lineHeight: 12,
    fontWeight: '700',
  },
  batchFooter: {
    paddingHorizontal: EPISODE_LIST_LAYOUT.horizontalPadding,
    gap: 7,
  },
  downloadSelectedButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  downloadSelectedText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
  },
  queueHint: {
    textAlign: 'center',
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.65,
  },
  emptyText: {
    paddingHorizontal: 16,
    paddingVertical: 18,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
});
