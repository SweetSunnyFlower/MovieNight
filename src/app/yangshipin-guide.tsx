import { ScreenHeader } from '@/components/screen-header';
import { getYangshipinChannel } from '@/constants/yangshipin';
import { useScreenPalette } from '@/hooks/use-theme';
import {
  fetchYangshipinProgrammes,
  getCurrentProgramme,
  getYangshipinGuideDays,
  type YangshipinProgramme,
} from '@/services/yangshipin-epg';
import { useLocalSearchParams } from 'expo-router';
import { RefreshCw } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const PROGRAMME_CARD_HEIGHT = 74;
const PROGRAMME_CARD_GAP = 8;

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function formatShanghaiTime(timestampMs: number) {
  const shanghai = new Date(timestampMs + 8 * 60 * 60 * 1000);
  return `${String(shanghai.getUTCHours()).padStart(2, '0')}:${String(shanghai.getUTCMinutes()).padStart(2, '0')}`;
}

export default function YangshipinGuideScreen() {
  const params = useLocalSearchParams<{ channelUrl?: string; name?: string }>();
  const palette = useScreenPalette();
  const channelUrl = firstParam(params.channelUrl) ?? '';
  const channel = getYangshipinChannel(channelUrl);
  const channelName = firstParam(params.name) || channel?.name || '直播频道';
  const [days] = useState(() => getYangshipinGuideDays());
  const todayKey = days.find((day) => day.isToday)?.dateKey ?? days[0].dateKey;
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [programmesByDate, setProgrammesByDate] = useState<Record<string, YangshipinProgramme[]>>({});
  const hasValidChannel = Boolean(channelUrl && channel);
  const [loading, setLoading] = useState(hasValidChannel);
  const [error, setError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const requestIdRef = useRef(0);
  const selectedDay = days.find((day) => day.dateKey === selectedDate) ?? days[0];
  const programmes = useMemo(() => programmesByDate[selectedDate] ?? [], [programmesByDate, selectedDate]);
  const currentProgramme = useMemo(
    () => (selectedDay.isToday ? getCurrentProgramme(programmes, nowMs) : null),
    [nowMs, programmes, selectedDay.isToday]
  );
  const currentIndex = currentProgramme
    ? programmes.findIndex((programme) => programme.start === currentProgramme.start)
    : -1;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!channelUrl || !channel) return;
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换日期后立即进入加载态，旧请求由 AbortController 取消
    setLoading(true);
    setError('');
    void fetchYangshipinProgrammes(channelUrl, selectedDate, { signal: controller.signal })
      .then((list) => {
        if (requestId !== requestIdRef.current) return;
        setProgrammesByDate((previous) => ({ ...previous, [selectedDate]: list }));
      })
      .catch((reason) => {
        if (requestId !== requestIdRef.current) return;
        if (reason instanceof Error && reason.name === 'AbortError') return;
        setError(reason instanceof Error ? reason.message : '节目单加载失败');
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false);
      });
    return () => controller.abort();
  }, [channel, channelUrl, retryNonce, selectedDate]);

  const retry = useCallback(() => {
    setProgrammesByDate((previous) => {
      const next = { ...previous };
      delete next[selectedDate];
      return next;
    });
    setRetryNonce((value) => value + 1);
  }, [selectedDate]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader title="节目单" subtitle={`${channelName} · 北京时间`} />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dayStrip}>
        {days.map((day) => {
          const selected = day.dateKey === selectedDate;
          return (
            <Pressable
              key={day.dateKey}
              onPress={() => setSelectedDate(day.dateKey)}
              style={[
                styles.dayTab,
                {
                  backgroundColor: selected ? palette.text : palette.segmentBackground,
                  borderColor: day.isToday && !selected ? palette.accent : 'transparent',
                },
              ]}>
              <Text style={[
                styles.dayLabel,
                { color: selected ? palette.inverseText : day.isToday ? palette.accent : palette.text },
              ]}>
                {day.label}
              </Text>
              <Text style={[styles.dayDate, { color: selected ? palette.inverseText : palette.secondaryText }]}>
                {day.dateKey.slice(4, 6)}/{day.dateKey.slice(6, 8)} {day.weekday}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {!hasValidChannel ? (
        <View style={styles.centerState}>
          <Text style={[styles.stateText, { color: palette.secondaryText }]}>未知的央视频频道</Text>
        </View>
      ) : loading && programmes.length === 0 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="small" color={palette.secondaryText} />
          <Text style={[styles.stateText, { color: palette.secondaryText }]}>正在加载节目单…</Text>
        </View>
      ) : error ? (
        <View style={styles.centerState}>
          <Text style={[styles.stateText, { color: palette.secondaryText }]}>{error}</Text>
          <Pressable style={[styles.retryButton, { backgroundColor: palette.text }]} onPress={retry}>
            <View style={styles.retryContent}>
              <RefreshCw size={14} color={palette.inverseText} strokeWidth={2} />
              <Text style={[styles.retryText, { color: palette.inverseText }]}>重试</Text>
            </View>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.scheduleHeader}>
            <View>
              <Text style={[styles.sectionEyebrow, { color: palette.accent }]}>PROGRAMME GUIDE</Text>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>节目时间表</Text>
            </View>
            <View style={[styles.countBadge, { backgroundColor: palette.segmentBackground }]}>
              <Text style={[styles.countText, { color: palette.secondaryText }]}>
                {selectedDay.label} · {programmes.length} 档
              </Text>
            </View>
          </View>
          <FlatList
            key={selectedDate}
            data={programmes}
            keyExtractor={(item, index) => `${item.start}-${index}`}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            initialScrollIndex={selectedDay.isToday && currentIndex >= 0 ? Math.max(0, currentIndex - 4) : undefined}
            getItemLayout={(_, index) => ({
              length: PROGRAMME_CARD_HEIGHT + PROGRAMME_CARD_GAP,
              offset: (PROGRAMME_CARD_HEIGHT + PROGRAMME_CARD_GAP) * index,
              index,
            })}
            ListEmptyComponent={(
              <View style={styles.centerState}>
                <Text style={[styles.stateText, { color: palette.secondaryText }]}>当天暂无节目单</Text>
              </View>
            )}
            ListFooterComponent={programmes.length > 0 ? <View style={styles.listFooter} /> : undefined}
            renderItem={({ item }) => {
              const current = selectedDay.isToday && nowMs >= item.start && nowMs < item.stop;
              const finished = nowMs >= item.stop;
              const primaryText = current ? '#FFFFFF' : finished ? palette.secondaryText : palette.text;
              return (
                <View
                  style={[
                    styles.programmeCard,
                    { backgroundColor: current ? palette.accent : palette.segmentBackground },
                  ]}>
                  <View style={styles.timeColumn}>
                    <Text style={[styles.startTime, { color: primaryText }]}>
                      {formatShanghaiTime(item.start)}
                    </Text>
                    <Text style={[styles.endTime, { color: current ? 'rgba(255,255,255,0.72)' : palette.secondaryText }]}>
                      {formatShanghaiTime(item.stop)} 结束
                    </Text>
                  </View>
                  <View style={[styles.cardDivider, { backgroundColor: current ? 'rgba(255,255,255,0.3)' : palette.border }]} />
                  <View style={styles.programmeText}>
                    <Text numberOfLines={2} style={[styles.programmeTitle, { color: primaryText }]}>
                      {item.title}
                    </Text>
                    {current ? (
                      <View style={styles.liveRow}>
                        <View style={styles.liveDot} />
                        <Text style={styles.liveText}>正在播出</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  dayStrip: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 8 },
  dayTab: {
    width: 82,
    height: 64,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  dayLabel: { fontSize: 14, lineHeight: 20, fontWeight: '900' },
  dayDate: { fontSize: 10, lineHeight: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  scheduleHeader: {
    marginBottom: 8,
    paddingHorizontal: 16,
    paddingTop: 6,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  sectionEyebrow: { fontSize: 9, lineHeight: 13, fontWeight: '900', letterSpacing: 1.6 },
  sectionTitle: { marginTop: 1, fontSize: 20, lineHeight: 26, fontWeight: '900', letterSpacing: -0.3 },
  countBadge: { marginBottom: 2, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  countText: { fontSize: 10, lineHeight: 14, fontWeight: '700' },
  listContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40 },
  listFooter: { height: 120 },
  programmeCard: {
    height: PROGRAMME_CARD_HEIGHT,
    marginBottom: PROGRAMME_CARD_GAP,
    paddingHorizontal: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeColumn: { width: 54 },
  startTime: { fontSize: 16, lineHeight: 21, fontWeight: '900', fontVariant: ['tabular-nums'] },
  endTime: { marginTop: 3, fontSize: 9, lineHeight: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  cardDivider: { width: StyleSheet.hairlineWidth, height: 36, marginHorizontal: 13 },
  programmeText: { flex: 1, minWidth: 0 },
  programmeTitle: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  liveRow: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 5 },
  liveDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#FFFFFF' },
  liveText: { color: '#FFFFFF', fontSize: 9, lineHeight: 13, fontWeight: '800', letterSpacing: 0.3 },
  centerState: {
    flex: 1,
    minHeight: 220,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  stateText: { textAlign: 'center', fontSize: 13, lineHeight: 19, fontWeight: '600' },
  retryButton: { minHeight: 38, paddingHorizontal: 18, justifyContent: 'center' },
  retryContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  retryText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
});
