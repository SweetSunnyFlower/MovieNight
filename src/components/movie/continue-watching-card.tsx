import { useScreenPalette } from '@/hooks/use-theme';
import type { WatchHistoryRecord } from '@/models/user-data';
import { normalizeImageUrl } from '@/utils/image-url';
import { Image } from 'expo-image';
import { Play } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

interface ContinueWatchingCardProps {
  record: WatchHistoryRecord;
  onPress: (record: WatchHistoryRecord) => void;
}

function progressPercent(record: WatchHistoryRecord) {
  if (record.durationMillis <= 0) return 0;
  return Math.min(100, Math.max(0, (record.positionMillis / record.durationMillis) * 100));
}

export function ContinueWatchingCard({ record, onPress }: ContinueWatchingCardProps) {
  const palette = useScreenPalette();
  const percent = progressPercent(record);

  return (
    <Pressable
      style={({ pressed }) => [styles.container, pressed && styles.pressed]}
      onPress={() => onPress(record)}>
      <View style={[styles.poster, { backgroundColor: palette.segmentBackground }]}>
        {record.vodPic ? (
          <Image
            source={{ uri: normalizeImageUrl(record.vodPic, record.siteUrl) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
        ) : null}
        <View style={[styles.playButton, { backgroundColor: palette.text }]}>
          <Play size={13} color={palette.inverseText} fill={palette.inverseText} strokeWidth={1.8} />
        </View>
        <View style={[styles.progressTrack, { backgroundColor: palette.track }]}>
          <View style={[styles.progressFill, { backgroundColor: palette.text, width: `${percent}%` }]} />
        </View>
      </View>
      <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>{record.vodName}</Text>
      <Text style={[styles.episode, { color: palette.secondaryText }]} numberOfLines={1}>
        {record.episodeName || '继续观看'} · {Math.round(percent)}%
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 146,
    marginRight: 12,
  },
  pressed: {
    opacity: 0.68,
  },
  poster: {
    height: 178,
    overflow: 'hidden',
    position: 'relative',
  },
  playButton: {
    position: 'absolute',
    left: 10,
    bottom: 12,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 4,
  },
  progressFill: {
    height: '100%',
  },
  title: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  episode: {
    marginTop: 3,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
});
