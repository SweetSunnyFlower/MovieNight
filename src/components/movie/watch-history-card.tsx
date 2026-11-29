import { useScreenPalette } from '@/hooks/use-theme';
import { Image } from 'expo-image';
import { Play, Radio, Trash2 } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

interface WatchHistoryCardProps {
  imageUrl?: string;
  title: string;
  subtitle: string;
  progress?: number;
  variant?: 'vod' | 'live';
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
  onDelete?: () => void;
}

export function WatchHistoryCard({
  imageUrl,
  title,
  subtitle,
  progress,
  variant = 'vod',
  style,
  onPress,
  onDelete,
}: WatchHistoryCardProps) {
  const palette = useScreenPalette();
  const normalizedProgress = Math.min(100, Math.max(0, progress ?? 0));

  return (
    <View style={style}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}，${subtitle}`}
        style={({ pressed }) => [styles.card, pressed && styles.pressed]}
        onPress={onPress}>
        <View style={[styles.poster, { backgroundColor: palette.segmentBackground }]}>
          {imageUrl ? (
            <Image source={{ uri: imageUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : null}
          {variant === 'live' ? (
            <View style={[styles.liveBadge, { backgroundColor: palette.accent }]}>
              <Text style={[styles.liveBadgeText, { color: palette.inverseText }]}>直播</Text>
            </View>
          ) : null}
          <View style={[styles.playButton, { backgroundColor: palette.text }]}>
            {variant === 'live' ? (
              <Radio size={13} color={palette.inverseText} strokeWidth={2} />
            ) : (
              <Play size={13} color={palette.inverseText} fill={palette.inverseText} strokeWidth={1.8} />
            )}
          </View>
          {variant === 'vod' ? (
            <View style={[styles.progressTrack, { backgroundColor: palette.track }]}>
              <View style={[styles.progressFill, { backgroundColor: palette.text, width: `${normalizedProgress}%` }]} />
            </View>
          ) : null}
        </View>
        <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>{title}</Text>
        <Text style={[styles.subtitle, { color: palette.secondaryText }]} numberOfLines={1}>{subtitle}</Text>
      </Pressable>
      {onDelete ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`删除${title}的观看记录`}
          style={({ pressed }) => [
            styles.deleteButton,
            { backgroundColor: palette.background },
            pressed && styles.pressed,
          ]}
          onPress={onDelete}
          hitSlop={8}>
          <Trash2 size={14} color={palette.secondaryText} strokeWidth={1.8} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
  },
  pressed: {
    opacity: 0.68,
  },
  poster: {
    width: '100%',
    aspectRatio: 146 / 178,
    overflow: 'hidden',
    position: 'relative',
  },
  liveBadge: {
    position: 'absolute',
    top: 9,
    left: 9,
    minHeight: 22,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveBadgeText: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '800',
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
  subtitle: {
    marginTop: 3,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
  },
  deleteButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
