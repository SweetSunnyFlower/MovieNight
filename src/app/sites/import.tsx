import { ScreenHeader } from '@/components/screen-header';
import { useAppDialog } from '@/context/app-dialog-context';
import { useSite } from '@/context/site-context';
import { useSpace } from '@/context/space-context';
import { useThemeName } from '@/hooks/use-theme';
import type { OnlineSiteSource, SiteSourceCategory } from '@/models/site-source';
import { addSite } from '@/services/database';
import { fetchOnlineSiteSources } from '@/services/site-sources';
import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Check, Circle, Globe2, Loader2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function availabilityOf(item: OnlineSiteSource) {
  if (item.availability) return item.availability;
  return item.valid ? 'available' : 'unknown';
}

function isImportable(item: OnlineSiteSource) {
  return availabilityOf(item) !== 'unavailable';
}

export default function ImportSitesScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string | string[] }>();
  const db = useSQLiteContext();
  const dialog = useAppDialog();
  const { sites, refreshSites } = useSite();
  const { space } = useSpace();
  const category: SiteSourceCategory = firstParam(params.category) === 'x' ? 'x' : 'video';
  const categoryLabel = category === 'x' ? 'X 站资源' : '影视资源';
  const categoryBlocked = category === 'x' && space !== 'hidden';
  const isDark = useThemeName() === 'dark';
  const palette = isDark ? darkPalette : lightPalette;
  const [items, setItems] = useState<OnlineSiteSource[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const existingUrls = useMemo(() => new Set(sites.map((site) => site.url)), [sites]);
  const existingUrlsRef = useRef(existingUrls);

  useEffect(() => {
    existingUrlsRef.current = existingUrls;
  }, [existingUrls]);

  const load = useCallback(async () => {
    if (categoryBlocked) {
      setItems([]);
      setSelected(new Set());
      setLoading(false);
      setError('X 站资源只能在隐藏空间内导入');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await fetchOnlineSiteSources(category);
      setItems(result.items);
      setSelected(new Set(
        result.items
          .filter((item) => isImportable(item) && !existingUrlsRef.current.has(item.apiBase))
          .map((item) => item.id)
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : '联网抓取失败');
    } finally {
      setLoading(false);
    }
  }, [category, categoryBlocked]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- entering this screen should immediately load the server-side SQLite snapshot
    void load();
  }, [load]);

  const selectableItems = useMemo(
    () => items.filter((item) => isImportable(item) && !existingUrls.has(item.apiBase)),
    [existingUrls, items]
  );

  const toggleItem = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected((current) => (
      current.size === selectableItems.length
        ? new Set()
        : new Set(selectableItems.map((item) => item.id))
    ));
  }, [selectableItems]);

  const importSelected = useCallback(async () => {
    const chosen = items.filter((item) => selected.has(item.id) && isImportable(item));
    if (chosen.length === 0) {
      void dialog.alert('提示', '请先选择至少一个可导入站点');
      return;
    }
    setImporting(true);
    try {
      for (const item of chosen) {
        if (existingUrls.has(item.apiBase)) continue;
        // 第三方描述不是站点详情 URL，不能写入 detail；播放器会把它当 Referer。
        await addSite(db, item.apiBase, item.name, '');
      }
      await refreshSites();
      await dialog.alert('导入完成', `已导入 ${chosen.length} 个资源站`);
      router.back();
    } catch (err) {
      void dialog.alert('导入失败', err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  }, [db, dialog, existingUrls, items, refreshSites, router, selected]);

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      <ScreenHeader
        title="联网抓取站点"
        subtitle={`${categoryLabel} · ${items.filter(isImportable).length} 个可导入站点`}
      />
      <View style={[styles.toolbar, { borderBottomColor: palette.border }]}>
        <Pressable onPress={toggleAll} disabled={selectableItems.length === 0}>
          <Text style={[styles.toolbarAction, { color: palette.text }]}>
            {selected.size === selectableItems.length && selectableItems.length > 0 ? '取消全选' : '全选可用'}
          </Text>
        </Pressable>
        <Text style={[styles.toolbarMeta, { color: palette.secondaryText }]}>
          已选 {selected.size}
        </Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={palette.text} />
          <Text style={[styles.centerText, { color: palette.secondaryText }]}>正在加载资源站…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.error, { color: palette.danger }]}>{error}</Text>
          <Pressable
            style={[styles.retryButton, { backgroundColor: palette.text }]}
            onPress={() => void load()}>
            <Text style={[styles.retryText, { color: palette.inverseText }]}>重试</Text>
          </Pressable>
        </View>
      ) : (
        <FlashList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const alreadyExists = existingUrls.has(item.apiBase);
            const checked = selected.has(item.id);
            const availability = availabilityOf(item);
            return (
              <Pressable
                style={[styles.row, { borderBottomColor: palette.border }]}
                onPress={() => {
                  if (availability !== 'unavailable' && !alreadyExists) toggleItem(item.id);
                }}
                disabled={availability === 'unavailable' || alreadyExists}>
                <View style={styles.checkSlot}>
                  {alreadyExists ? (
                    <Text style={[styles.existsText, { color: palette.accent }]}>已添加</Text>
                  ) : availability !== 'unavailable' ? (
                    checked
                      ? <Check size={20} color={palette.text} strokeWidth={2.2} />
                      : <Circle size={18} color={palette.secondaryText} strokeWidth={1.5} />
                  ) : (
                    <Text style={[styles.invalidText, { color: palette.secondaryText }]}>—</Text>
                  )}
                </View>
                <View style={styles.rowText}>
                  <View style={styles.nameRow}>
                    <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                      {item.name || `站点 ${item.id}`}
                    </Text>
                    <Text style={[
                      styles.status,
                      {
                        color: availability === 'available'
                          ? palette.success
                          : availability === 'unavailable'
                            ? palette.danger
                            : palette.secondaryText,
                      },
                    ]}>
                      {availability === 'available'
                        ? '可用'
                        : availability === 'unavailable'
                          ? '不可用'
                          : '未知'}
                    </Text>
                  </View>
                  <Text style={[styles.url, { color: palette.secondaryText }]} numberOfLines={1}>
                    {item.apiBase || item.error || '没有找到接口'}
                  </Text>
                  {item.description ? (
                    <Text style={[styles.description, { color: palette.secondaryText }]} numberOfLines={2}>
                      {item.description}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          }}
        />
      )}

      <View style={[styles.footer, { borderTopColor: palette.border, backgroundColor: palette.background }]}>
        <Pressable
          style={[styles.importButton, { backgroundColor: palette.text, opacity: importing ? 0.6 : 1 }]}
          onPress={() => void importSelected()}
          disabled={importing || selected.size === 0}>
          {importing ? <Loader2 size={17} color={palette.inverseText} /> : <Globe2 size={17} color={palette.inverseText} />}
          <Text style={[styles.importText, { color: palette.inverseText }]}>
            {importing ? '正在导入…' : `导入选中 ${selected.size} 个站点`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const lightPalette = {
  background: '#F2F2F0',
  text: '#111111',
  secondaryText: '#8A8A8A',
  border: '#E8E8E6',
  danger: '#D64545',
  success: '#3E7B4B',
  accent: '#6B5B45',
  inverseText: '#FAFAFA',
};

const darkPalette = {
  background: '#0F0F0F',
  text: '#FAFAFA',
  secondaryText: '#8E8E8E',
  border: '#2A2A2A',
  danger: '#E57373',
  success: '#81C784',
  accent: '#C8B38E',
  inverseText: '#111111',
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toolbarAction: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  toolbarMeta: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  listContent: { paddingBottom: 100 },
  row: {
    minHeight: 82,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  checkSlot: { width: 32, paddingTop: 2 },
  existsText: { fontSize: 10, lineHeight: 14, fontWeight: '800' },
  invalidText: { fontSize: 16, lineHeight: 20, fontWeight: '700' },
  rowText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '800' },
  status: { fontSize: 11, lineHeight: 15, fontWeight: '800' },
  url: { marginTop: 3, fontSize: 11, lineHeight: 15, fontWeight: '500' },
  description: { marginTop: 4, fontSize: 11, lineHeight: 16, fontWeight: '500' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  centerText: { fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  retryButton: { minHeight: 36, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 13, lineHeight: 18, fontWeight: '800' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  importButton: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  importText: { fontSize: 14, lineHeight: 19, fontWeight: '800' },
});
