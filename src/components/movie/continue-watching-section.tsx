import { ContinueWatchingCard } from '@/components/movie/continue-watching-card';
import type { ScreenPalette } from '@/hooks/use-theme';
import type { WatchHistoryRecord } from '@/models/user-data';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

type ContinueWatchingSectionProps = {
  records: WatchHistoryRecord[];
  palette: ScreenPalette;
  onPress: (record: WatchHistoryRecord) => void;
};

export function ContinueWatchingSection({ records, palette, onPress }: ContinueWatchingSectionProps) {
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
        {records.map((record) => (
          <ContinueWatchingCard key={record.id} record={record} onPress={onPress} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingTop: 12,
    paddingBottom: 16,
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
    paddingRight: 4,
  },
});
