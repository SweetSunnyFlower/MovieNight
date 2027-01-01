import { SearchBar } from '@/components/movie/search-bar';
import { ListSkeleton } from '@/components/skeletons/page-skeletons';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeletons/skeleton';
import { useSite } from '@/context/site-context';
import { useUserData } from '@/context/user-data-context';
import { useScreenPalette } from '@/hooks/use-theme';
import type { SearchHistoryRecord } from '@/models/user-data';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ArrowUpRight, History, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

function darkenHex(color: string, factor: number) {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const value = Number.parseInt(match[1], 16);
  const channels = [
    Math.round(((value >> 16) & 0xff) * factor),
    Math.round(((value >> 8) & 0xff) * factor),
    Math.round((value & 0xff) * factor),
  ];
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

export default function SearchEntryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const palette = useScreenPalette();
  const { site, isHydrating: siteHydrating } = useSite();
  const {
    searchHistory,
    deleteSearchHistory,
    clearSearchHistory,
    isHydrating: userDataHydrating,
  } = useUserData();
  const [keyword, setKeyword] = useState('');
  const featured = searchHistory[0] ?? null;
  const tiles = searchHistory.slice(1, 3);
  const olderSearches = searchHistory.slice(3);
  const tileWidth = Math.max(140, (windowWidth - 32 - 12) / 2);

  const openSearch = useCallback((nextKeyword: string) => {
    const text = nextKeyword.trim();
    if (!text) return;
    router.push({ pathname: '/search', params: { keyword: text } });
  }, [router]);

  const handleSubmit = useCallback(() => {
    openSearch(keyword);
  }, [keyword, openSearch]);

  const handleHistoryPress = useCallback((item: SearchHistoryRecord) => {
    setKeyword(item.keyword);
  }, []);

  const handleAggregateSearchPress = useCallback(() => {
    const text = keyword.trim();
    if (!text) return;
    router.push({ pathname: '/aggregate-search', params: { keyword: text } });
  }, [keyword, router]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}>
        <SearchBar
          value={keyword}
          onChangeText={setKeyword}
          onSubmit={handleSubmit}
          placeholder="搜索电影、剧集、演员"
          autoFocus={false}
          secondaryActionLabel="全站点搜索"
          onSecondaryAction={handleAggregateSearchPress}
          rounded
        />

        {siteHydrating ? (
          <SkeletonGroup>
            <SkeletonBlock style={styles.siteTextSkeleton} />
          </SkeletonGroup>
        ) : (
          <Text style={[styles.siteText, { color: palette.secondaryText }]} numberOfLines={1}>
            {site ? `当前站点 · ${site.name}` : '请选择站点'}
          </Text>
        )}

        <View style={styles.historyHeader}>
          <View style={styles.historyTitleGroup}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>近期搜索</Text>
            {!userDataHydrating && searchHistory.length > 0 ? (
              <Text style={[styles.historyCount, { color: palette.secondaryText }]}>{searchHistory.length} 条足迹</Text>
            ) : null}
          </View>
          {!userDataHydrating && searchHistory.length > 0 ? (
            <Pressable onPress={clearSearchHistory} hitSlop={10}>
              <Text style={[styles.clearText, { color: palette.secondaryText }]}>清空</Text>
            </Pressable>
          ) : null}
        </View>

        {userDataHydrating ? (
          <ListSkeleton rows={2} variant="history" inset={0} />
        ) : !featured ? (
          <View style={[styles.emptyState, { backgroundColor: palette.segmentBackground }]}>
            <View style={[styles.emptyIcon, { backgroundColor: palette.background }]}>
              <History size={22} color={palette.accent} strokeWidth={1.8} />
            </View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>还没有搜索足迹</Text>
            <Text style={[styles.emptyHint, { color: palette.secondaryText }]}>搜过的片名、演员和关键词会留在里</Text>
          </View>
        ) : (
          <View style={styles.historyBody}>
            <Pressable
              onPress={() => handleHistoryPress(featured)}
              style={({ pressed }) => [styles.featuredWrap, pressed && { opacity: 0.9, transform: [{ scale: 0.992 }] }]}>
              <LinearGradient
                colors={[palette.accent, darkenHex(palette.accent, 0.64)]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.featuredCard}>
                <View style={styles.featuredRing} />
                <Text style={styles.featuredWatermark} numberOfLines={1}>{featured.keyword.trim().slice(0, 1)}</Text>
                <View style={styles.featuredTopRow}>
                  <View style={styles.featuredLabelWrap}>
                    <History size={13} color="rgba(255,255,255,0.86)" strokeWidth={2} />
                    <Text style={styles.featuredLabel}>最近一次</Text>
                  </View>
                  <Pressable
                    onPress={() => void deleteSearchHistory(featured.id)}
                    hitSlop={8}
                    accessibilityLabel={`删除搜索记录 ${featured.keyword}`}>
                    <X size={17} color="rgba(255,255,255,0.78)" strokeWidth={2} />
                  </Pressable>
                </View>
                <Text style={styles.featuredKeyword} numberOfLines={2}>{featured.keyword}</Text>
                <View style={styles.featuredBottomRow}>
                  <Text style={styles.featuredMeta} numberOfLines={1}>
                    {featured.siteName || '历史搜索'} · {featured.resultCount ?? 0} 个结果
                  </Text>
                  <View style={styles.featuredAction}>
                    <ArrowUpRight size={19} color="#FFFFFF" strokeWidth={2.1} />
                  </View>
                </View>
              </LinearGradient>
            </Pressable>

            {tiles.length > 0 ? (
              <View style={styles.tileRow}>
                {tiles.map((item) => (
                  <Pressable
                    key={item.id}
                    onPress={() => handleHistoryPress(item)}
                    style={({ pressed }) => [
                      styles.tile,
                      { width: tileWidth, backgroundColor: palette.segmentBackground },
                      pressed && { opacity: 0.72 },
                    ]}>
                    <Text style={[styles.tileWatermark, { color: palette.text }]}>{item.keyword.trim().slice(0, 1)}</Text>
                    <View style={styles.tileTopRow}>
                      <Text style={[styles.tileMeta, { color: palette.secondaryText }]} numberOfLines={1}>
                        {item.siteName || '历史搜索'}
                      </Text>
                      <Pressable
                        onPress={() => void deleteSearchHistory(item.id)}
                        hitSlop={8}
                        accessibilityLabel={`删除搜索记录 ${item.keyword}`}>
                        <X size={15} color={palette.secondaryText} strokeWidth={1.8} />
                      </Pressable>
                    </View>
                    <Text style={[styles.tileKeyword, { color: palette.text }]} numberOfLines={2}>{item.keyword}</Text>
                    <Text style={[styles.tileResults, { color: palette.accent }]}>{item.resultCount ?? 0} 个结果</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {olderSearches.length > 0 ? (
              <View style={styles.trailSection}>
                <View style={styles.trailHeader}>
                  <Text style={[styles.trailLabel, { color: palette.secondaryText }]}>更早的足迹</Text>
                  <View style={[styles.trailLine, { backgroundColor: palette.border }]} />
                </View>
                <View style={styles.trailCloud}>
                  {olderSearches.map((item, index) => (
                    <Pressable
                      key={item.id}
                      onPress={() => handleHistoryPress(item)}
                      style={({ pressed }) => [
                        styles.trailChip,
                        { backgroundColor: palette.segmentBackground },
                        pressed && { opacity: 0.68 },
                      ]}>
                      <View style={[styles.trailDot, { backgroundColor: palette.accent, opacity: Math.max(0.35, 1 - index * 0.06) }]} />
                      <Text
                        style={[
                          styles.trailKeyword,
                          {
                            color: index < 2 ? palette.text : palette.secondaryText,
                            fontSize: index < 2 ? 13 : 12,
                          },
                        ]}
                        numberOfLines={1}>
                        {item.keyword}
                      </Text>
                      <Pressable
                        onPress={() => void deleteSearchHistory(item.id)}
                        hitSlop={6}
                        accessibilityLabel={`删除搜索记录 ${item.keyword}`}>
                        <X size={13} color={palette.secondaryText} strokeWidth={1.8} />
                      </Pressable>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 136, gap: 12 },
  siteText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  siteTextSkeleton: { width: 190, height: 12 },
  historyHeader: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyTitleGroup: { flexDirection: 'row', alignItems: 'baseline', gap: 9 },
  sectionTitle: { fontSize: 19, lineHeight: 25, fontWeight: '900', letterSpacing: -0.3 },
  historyCount: { fontSize: 10, lineHeight: 14, fontWeight: '600' },
  clearText: { fontSize: 12, lineHeight: 17, fontWeight: '700' },
  emptyState: { minHeight: 190, borderRadius: 26, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  emptyTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800' },
  emptyHint: { marginTop: 5, fontSize: 12, lineHeight: 17, fontWeight: '500', textAlign: 'center' },
  historyBody: { gap: 12 },
  featuredWrap: { borderRadius: 28, overflow: 'hidden' },
  featuredCard: { minHeight: 158, padding: 17, borderRadius: 28, overflow: 'hidden' },
  featuredRing: {
    position: 'absolute',
    right: -44,
    top: -58,
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 24,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  featuredWatermark: {
    position: 'absolute',
    right: 12,
    bottom: -30,
    color: 'rgba(255,255,255,0.08)',
    fontSize: 112,
    lineHeight: 120,
    fontWeight: '900',
  },
  featuredTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featuredLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  featuredLabel: { color: 'rgba(255,255,255,0.86)', fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 0.5 },
  featuredKeyword: { marginTop: 11, maxWidth: '88%', color: '#FFFFFF', fontSize: 27, lineHeight: 34, fontWeight: '900', letterSpacing: -0.6 },
  featuredBottomRow: { marginTop: 'auto', paddingTop: 12, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  featuredMeta: { flex: 1, color: 'rgba(255,255,255,0.72)', fontSize: 11, lineHeight: 15, fontWeight: '600' },
  featuredAction: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  tileRow: { flexDirection: 'row', gap: 12 },
  tile: { height: 112, borderRadius: 24, padding: 14, overflow: 'hidden' },
  tileWatermark: { position: 'absolute', right: 4, bottom: -21, fontSize: 74, lineHeight: 80, fontWeight: '900', opacity: 0.045 },
  tileTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tileMeta: { flex: 1, fontSize: 9, lineHeight: 13, fontWeight: '600' },
  tileKeyword: { marginTop: 9, maxWidth: '88%', fontSize: 16, lineHeight: 21, fontWeight: '900', letterSpacing: -0.2 },
  tileResults: { marginTop: 'auto', fontSize: 9, lineHeight: 13, fontWeight: '800' },
  trailSection: { marginTop: 4 },
  trailHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  trailLabel: { fontSize: 10, lineHeight: 14, fontWeight: '800', letterSpacing: 0.8 },
  trailLine: { flex: 1, height: StyleSheet.hairlineWidth },
  trailCloud: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  trailChip: { height: 36, maxWidth: '100%', paddingLeft: 11, paddingRight: 8, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6 },
  trailDot: { width: 5, height: 5, borderRadius: 2.5 },
  trailKeyword: { flexShrink: 1, lineHeight: 17, fontWeight: '700' },
});
