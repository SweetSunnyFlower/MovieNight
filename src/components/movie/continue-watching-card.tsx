import { WatchHistoryCard } from '@/components/movie/watch-history-card';
import type { WatchHistoryRecord } from '@/models/user-data';
import { normalizeImageUrl } from '@/utils/image-url';
import { StyleSheet } from 'react-native';

interface ContinueWatchingCardProps {
  record: WatchHistoryRecord;
  onPress: (record: WatchHistoryRecord) => void;
}

function progressPercent(record: WatchHistoryRecord) {
  if (record.durationMillis <= 0) return 0;
  return Math.min(100, Math.max(0, (record.positionMillis / record.durationMillis) * 100));
}

export function ContinueWatchingCard({ record, onPress }: ContinueWatchingCardProps) {
  const percent = progressPercent(record);

  return (
    <WatchHistoryCard
      imageUrl={record.vodPic ? normalizeImageUrl(record.vodPic, record.siteUrl) : undefined}
      title={record.vodName}
      subtitle={`${record.episodeName || '继续观看'} · ${Math.round(percent)}%`}
      progress={percent}
      style={styles.container}
      onPress={() => onPress(record)}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    width: 146,
    marginRight: 12,
  },
});
