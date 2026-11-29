import { ChevronRight, DownloadCloud, Folder } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useScreenPalette } from '@/hooks/use-theme';
import type { DownloadFolderGroup } from '@/utils/media-groups';

interface DownloadFolderItemProps {
  group: DownloadFolderGroup;
  onPress: (group: DownloadFolderGroup) => void;
}

export function DownloadFolderItem({ group, onPress }: DownloadFolderItemProps) {
  const palette = useScreenPalette();
  const statusText = [
    group.activeCount ? `下载中 ${group.activeCount}` : '',
    group.queuedCount ? `排队中 ${group.queuedCount}` : '',
    group.completedCount ? `已完成 ${group.completedCount}` : '',
    group.pausedCount ? `已暂停 ${group.pausedCount}` : '',
    group.errorCount ? `失败 ${group.errorCount}` : '',
  ].filter(Boolean).join(' · ') || '暂无任务状态';

  return (
    <Pressable
      style={({ pressed }) => [styles.container, { borderBottomColor: palette.border }, pressed && { opacity: 0.65 }]}
      onPress={() => onPress(group)}>
      <Folder size={19} color={palette.secondaryText} strokeWidth={1.75} />
      <View style={styles.textGroup}>
        <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>{group.vodName}</Text>
        <Text style={[styles.subtitle, { color: palette.secondaryText }]} numberOfLines={1}>
          共 {group.count} 集 · {statusText}
        </Text>
      </View>
      <DownloadCloud size={16} color={palette.secondaryText} strokeWidth={1.75} />
      <ChevronRight size={17} color={palette.secondaryText} strokeWidth={1.8} />
    </Pressable>
  );
}


const styles = StyleSheet.create({
  container: {
    minHeight: 70,
    marginHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textGroup: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
});
