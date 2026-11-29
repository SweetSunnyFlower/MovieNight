import { ContinueWatchingCard } from '@/components/movie/continue-watching-card';
import type { ScreenPalette } from '@/hooks/use-theme';
import type { WatchHistoryRecord } from '@/models/user-data';
import { getContinueWatchingPreview } from '@/utils/watch-history';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

type ContinueWatchingSectionProps = {
  records: WatchHistoryRecord[];
  palette: ScreenPalette;
  onPress: (record: WatchHistoryRecord) => void;
  onMore: () => void;
};

export function ContinueWatchingSection({ records, palette, onPress, onMore }: ContinueWatchingSectionProps) {
  const preview = getContinueWatchingPreview(records);

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.text }]}>继续观看</Text>
        <Text style={[styles.meta, { color: palette.secondaryText }]}>{records.length} 部影片</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.content}>
        {preview.records.map((record) => (
          <ContinueWatchingCard key={record.id} record={record} onPress={onPress} />
        ))}
        {preview.overflowCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看更多观看记录"
            style={({ pressed }) => [
              styles.moreTile,
              { backgroundColor: palette.card, borderColor: palette.border },
              pressed && styles.pressed,
            ]}
            onPress={onMore}>
            <ChevronRight size={18} color={palette.text} strokeWidth={2} />
            <Text style={[styles.moreTitle, { color: palette.text }]}>更多</Text>
            <Text style={[styles.moreCount, { color: palette.secondaryText }]}>+{preview.overflowCount}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: 12,
    paddingBottom: 8,
  },
  header: {
    paddingHorizontal: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  content: {
    paddingLeft: 16,
    paddingRight: 16,
  },
  moreTile: {
    width: 48,
    height: 178,
    marginRight: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  pressed: {
    opacity: 0.65,
  },
  moreTitle: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
  },
  moreCount: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700',
  },
});
