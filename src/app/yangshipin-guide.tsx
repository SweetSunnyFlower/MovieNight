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

const ROW_HEIGHT = 76;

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
  const nextProgramme = useMemo(
    () => (selectedDay.isToday ? programmes.find((programme) => programme.start > nowMs) ?? null : null),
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
          const color = selected ? palette.accent : day.isToday ? palette.text : palette.secondaryText;
          return (
            <Pressable key={day.dateKey} onPress={() => setSelectedDate(day.dateKey)} style={styles.dayTab}>
              <Text style={[styles.dayLabel, { color }]}>{day.label}</Text>
              <Text style={[styles.dayDate, { color }]}>{day.dateKey.slice(4, 6)}/{day.dateKey.slice(6, 8)}</Text>
              <View style={[styles.dayIndicator, { backgroundColor: selected ? palette.accent : 'transparent' }]} />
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
          <Pressable onPress={retry} style={styles.retryButton}>
            <RefreshCw size={15} color={palette.accent} strokeWidth={2} />
            <Text style={[styles.retryText, { color: palette.accent }]}>重试</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryText, { color: palette.secondaryText }]}>
              {selectedDay.dateKey.slice(4, 6)}/{selectedDay.dateKey.slice(6, 8)} {selectedDay.weekday} · {programmes.length} 档
            </Text>
          </View>
          <FlatList
            key={selectedDate}
            data={programmes}
            keyExtractor={(item, index) => `${item.start}-${index}`}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            initialScrollIndex={selectedDay.isToday && currentIndex >= 0 ? Math.max(0, currentIndex - 4) : undefined}
            getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
            ListEmptyComponent={(
              <View style={styles.centerState}>
                <Text style={[styles.stateText, { color: palette.secondaryText }]}>当天暂无节目单</Text>
              </View>
            )}
            ListFooterComponent={programmes.length > 0 ? <View style={styles.listFooter} /> : undefined}
            renderItem={({ item }) => {
              const current = selectedDay.isToday && nowMs >= item.start && nowMs < item.stop;
              const finished = nowMs >= item.stop;
              const isNext = selectedDay.isToday && nextProgramme?.start === item.start;
              const progress = current
                ? Math.max(0, Math.min(1, (nowMs - item.start) / (item.stop - item.start)))
                : 0;
              const primaryColor = current ? palette.accent : finished ? palette.secondaryText : palette.text;
              const secondaryColor = current ? palette.accent : palette.secondaryText;
              return (
                <View style={styles.row}>
                  <View style={styles.timeColumn}>
                    <Text style={[styles.startTime, { color: primaryColor }]}>{formatShanghaiTime(item.start)}</Text>
                    <Text style={[styles.endTime, { color: secondaryColor }]}>{formatShanghaiTime(item.stop)} 结束</Text>
                  </View>
                  <View style={styles.axisColumn}>
                    <View style={[styles.axisLine, { backgroundColor: palette.border }]} />
                    {current ? (
                      <View style={[styles.currentDot, { borderColor: palette.accent, backgroundColor: palette.background }]}>
                        <View style={[styles.currentDotCore, { backgroundColor: palette.accent }]} />
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor: isNext ? palette.background : finished ? palette.border : palette.text,
                            borderColor: isNext ? palette.accent : palette.border,
                          },
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.programmeText}>
                    <Text numberOfLines={2} style={[styles.programmeTitle, { color: primaryColor }]}>{item.title}</Text>
                    {current ? (
                      <View style={styles.liveMeta}>
                        <Text style={[styles.liveLabel, { color: palette.accent }]}>正在播出</Text>
                        <View style={[styles.progressTrack, { backgroundColor: palette.border }]}>
                          <View style={[styles.progressValue, { backgroundColor: palette.accent, width: `${progress * 100}%` }]} />
                        </View>
                      </View>
                    ) : isNext ? (
                      <Text style={[styles.nextLabel, { color: palette.accent }]}>下一档</Text>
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
  dayStrip: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, gap: 22 },
  dayTab: { width: 46, height: 58, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 4 },
  dayLabel: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  dayDate: { marginTop: 1, fontSize: 10, lineHeight: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dayIndicator: { width: 14, height: 3, marginTop: 7, borderRadius: 2 },
  summaryRow: { height: 32, paddingHorizontal: 16, justifyContent: 'center' },
  summaryText: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
  listContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 2 },
  listFooter: { height: 100 },
  row: { height: ROW_HEIGHT, flexDirection: 'row' },
  timeColumn: { width: 54, paddingTop: 2 },
  startTime: { fontSize: 16, lineHeight: 21, fontWeight: '900', fontVariant: ['tabular-nums'] },
  endTime: { marginTop: 2, fontSize: 9, lineHeight: 13, fontWeight: '500', fontVariant: ['tabular-nums'] },
  axisColumn: { width: 28, alignItems: 'center' },
  axisLine: { position: 'absolute', top: 0, bottom: 0, left: 13.5, width: StyleSheet.hairlineWidth },
  dot: { width: 7, height: 7, marginTop: 7, borderRadius: 3.5, borderWidth: 1 },
  currentDot: { width: 15, height: 15, marginTop: 3, borderRadius: 7.5, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  currentDotCore: { width: 5, height: 5, borderRadius: 2.5 },
  programmeText: { flex: 1, minWidth: 0, paddingTop: 1 },
  programmeTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  liveMeta: { marginTop: 5, flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveLabel: { fontSize: 9, lineHeight: 12, fontWeight: '800' },
  progressTrack: { width: 58, height: 2, borderRadius: 1, overflow: 'hidden' },
  progressValue: { height: 2 },
  nextLabel: { marginTop: 3, fontSize: 9, lineHeight: 12, fontWeight: '800' },
  centerState: { flex: 1, minHeight: 220, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', gap: 10 },
  stateText: { textAlign: 'center', fontSize: 13, lineHeight: 19, fontWeight: '600' },
  retryButton: { flexDirection: 'row', alignItems: 'center', gap: 5, padding: 8 },
  retryText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
});
