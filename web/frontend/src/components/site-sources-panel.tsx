import { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIcon,
  ArrowUpToLineIcon,
  CopyIcon,
  Globe2Icon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { adminApi } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { SiteSourceCategory, SiteSourceItem, SiteSourceResult } from "@/types"

type EditorState = {
  name: string
  rootUrl: string
  apiBase: string
  description: string
}

type SyncProgress = {
  stage: "start" | "progress" | "done"
  total: number
  completed: number
  current?: string
}

type BatchProbeProgress = {
  completed: number
  total: number
}

const BATCH_PROBE_CONCURRENCY = 4

const emptyEditor: EditorState = {
  name: "",
  rootUrl: "",
  apiBase: "",
  description: "",
}

function mergeSiteSource(items: SiteSourceItem[], item: SiteSourceItem) {
  const index = items.findIndex((current) => current.id === item.id)
  if (index < 0) return [...items, item]
  const next = [...items]
  next[index] = item
  return next
}

function parseStreamMessage<T>(event: Event): T | null {
  if (!(event instanceof MessageEvent) || typeof event.data !== "string") {
    return null
  }
  try {
    return JSON.parse(event.data) as T
  } catch {
    return null
  }
}

export function SiteSourcesPanel() {
  const [category, setCategory] = useState<SiteSourceCategory>("video")
  const categoryRef = useRef<SiteSourceCategory>("video")
  const streamRef = useRef<EventSource | null>(null)
  const [data, setData] = useState<SiteSourceResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null)
  const [error, setError] = useState("")
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<SiteSourceItem | null>(null)
  const [editor, setEditor] = useState<EditorState>(emptyEditor)
  const [saving, setSaving] = useState(false)
  const [deleteItem, setDeleteItem] = useState<SiteSourceItem | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [probingIds, setProbingIds] = useState<Set<string>>(new Set())
  const [toppingId, setToppingId] = useState<string | null>(null)
  const [batchProbeProgress, setBatchProbeProgress] =
    useState<BatchProbeProgress | null>(null)

  const load = useCallback(async (nextCategory: SiteSourceCategory) => {
    setLoading(true)
    setError("")
    try {
      const result = await adminApi.siteSources(nextCategory)
      setData(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载站点数据失败")
    } finally {
      setLoading(false)
    }
  }, [])

  const closeStream = useCallback(() => {
    streamRef.current?.close()
    streamRef.current = null
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- fetch database-backed rows after mount/category change
    void load(category)
  }, [category, load])

  useEffect(() => () => closeStream(), [closeStream])

  const availableCount =
    data?.items.filter((item) => item.availability === "available").length ?? 0
  const progressPercent =
    syncProgress && syncProgress.total > 0
      ? Math.min(100, Math.round((syncProgress.completed / syncProgress.total) * 100))
      : 0

  function changeCategory(nextCategory: SiteSourceCategory) {
    if (nextCategory === category) return
    closeStream()
    categoryRef.current = nextCategory
    setRefreshing(false)
    setSyncProgress(null)
    setCategory(nextCategory)
  }

  function startSync() {
    closeStream()
    const syncCategory = category
    setError("")
    setRefreshing(true)
    setSyncProgress({
      stage: "start",
      total: 0,
      completed: 0,
    })

    const source = new EventSource(adminApi.siteSourceSyncUrl(syncCategory), {
      withCredentials: true,
    })
    streamRef.current = source

    source.addEventListener("reset", () => {
      setData((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) => ({
                ...item,
                availability: "unknown",
                checkedAt: undefined,
                valid: false,
                error: undefined,
              })),
            }
          : current,
      )
    })

    source.addEventListener("start", (event) => {
      const payload = parseStreamMessage<{ total: number }>(event)
      if (!payload) return
      setSyncProgress({
        stage: "start",
        total: payload.total,
        completed: 0,
      })
    })

    source.addEventListener("progress", (event) => {
      const payload = parseStreamMessage<
        Omit<SyncProgress, "stage"> & { item?: SiteSourceItem }
      >(event)
      if (!payload) return
      const { item, ...progress } = payload
      setSyncProgress({ ...progress, stage: "progress" })
      if (item) {
        setData((current) => ({
          category: current?.category ?? syncCategory,
          source: current?.source ?? "",
          fetchedAt: new Date().toISOString(),
          items: mergeSiteSource(current?.items ?? [], item),
        }))
      }
    })

    source.addEventListener("done", (event) => {
      const payload = parseStreamMessage<{
        total: number
        items: number
      }>(event)
      closeStream()
      setSyncProgress((current) => ({
        stage: "done",
        total: payload?.total ?? current?.total ?? 0,
        completed: payload?.total ?? current?.total ?? 0,
      }))
      toast.success(`同步完成，已解析 ${payload?.items ?? 0} 个站点`)
      setRefreshing(false)
      setSyncProgress(null)
    })

    source.addEventListener("error", (event) => {
      const payload = parseStreamMessage<{ message?: string }>(event)
      closeStream()
      setRefreshing(false)
      setSyncProgress(null)
      const message = payload?.message ?? "同步连接中断，请检查网络后重试"
      setError(message)
      toast.error(message)
    })
  }

  function openCreate() {
    setEditing(null)
    setEditor(emptyEditor)
    setEditorOpen(true)
  }

  function openEdit(item: SiteSourceItem) {
    setEditing(item)
    setEditor({
      name: item.name,
      rootUrl: item.rootUrl,
      apiBase: item.apiBase,
      description: item.description,
    })
    setEditorOpen(true)
  }

  async function saveEditor(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor.name.trim() || !editor.apiBase.trim()) {
      toast.error("站点名称和 API 地址不能为空")
      return
    }
    setSaving(true)
    try {
      const payload = {
        category,
        name: editor.name.trim(),
        rootUrl: editor.rootUrl.trim(),
        apiBase: editor.apiBase.trim(),
        description: editor.description.trim(),
      }
      if (editing) {
        await adminApi.updateSiteSource(editing.id, payload)
        toast.success("站点已更新")
      } else {
        await adminApi.createSiteSource(payload)
        toast.success("站点已添加")
      }
      setEditorOpen(false)
      await load(category)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete() {
    if (!deleteItem) return
    setDeleting(true)
    try {
      await adminApi.deleteSiteSource(deleteItem.id)
      toast.success("站点已删除")
      setDeleteItem(null)
      await load(category)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败")
    } finally {
      setDeleting(false)
    }
  }

  async function copyValue(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success("接口地址已复制")
    } catch {
      toast.error("复制失败，请手动选择链接")
    }
  }

  async function probeItem(item: SiteSourceItem) {
    if (batchProbeProgress || probingIds.size > 0 || refreshing) return
    setProbingIds(new Set([item.id]))
    try {
      const result = await adminApi.probeSiteSource(item.id)
      setData((current) =>
        current
          ? { ...current, items: mergeSiteSource(current.items, result) }
          : current,
      )
      if (result.availability === "available") {
        toast.success(`「${result.name}」探测可用`)
      } else {
        toast.error(`「${result.name}」探测不可用：${result.error || "未知错误"}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "探测失败")
    } finally {
      setProbingIds(new Set())
    }
  }

  async function topItem(item: SiteSourceItem) {
    if (toppingId || batchProbeProgress || refreshing) return
    setToppingId(item.id)
    try {
      const result = await adminApi.topSiteSource(item.id)
      setData(result)
      toast.success(`「${item.name}」已置顶，App 下次导入时将优先选择`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "置顶失败")
    } finally {
      setToppingId(null)
    }
  }

  async function probeAllItems() {
    if (
      batchProbeProgress
      || probingIds.size > 0
      || refreshing
      || !data?.items.length
    ) {
      return
    }

    const targetCategory = category
    const items = [...data.items]
    setBatchProbeProgress({ completed: 0, total: items.length })
    let nextIndex = 0
    let completed = 0
    let available = 0
    let unavailable = 0
    let failed = 0

    const workers = Array.from(
      { length: Math.min(BATCH_PROBE_CONCURRENCY, items.length) },
      async () => {
        while (nextIndex < items.length) {
          const item = items[nextIndex]
          nextIndex += 1
          setProbingIds((current) => new Set(current).add(item.id))
          try {
            const result = await adminApi.probeSiteSource(item.id)
            if (categoryRef.current === targetCategory) {
              setData((current) =>
                current
                  ? { ...current, items: mergeSiteSource(current.items, result) }
                  : current,
              )
            }
            if (result.availability === "available") available += 1
            else unavailable += 1
          } catch {
            failed += 1
          } finally {
            completed += 1
            setProbingIds((current) => {
              const next = new Set(current)
              next.delete(item.id)
              return next
            })
            setBatchProbeProgress({ completed, total: items.length })
          }
        }
      },
    )

    await Promise.all(workers)
    setBatchProbeProgress(null)
    setProbingIds(new Set())
    if (categoryRef.current === targetCategory) {
      const message = `批量探测完成：可用 ${available}，不可用 ${unavailable}`
      if (failed > 0) toast.warning(`${message}，失败 ${failed}`)
      else toast.success(message)
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe2Icon />
            在线站点数据
          </CardTitle>
          <CardDescription>
            抓取结果保存在 SQLite，管理后台可持续新增、编辑、删除。
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              value={category}
              onValueChange={(value) => changeCategory(value as SiteSourceCategory)}>
              <TabsList variant="line">
                <TabsTrigger
                  value="video"
                  disabled={refreshing || batchProbeProgress !== null}>
                  影视资源
                </TabsTrigger>
                <TabsTrigger
                  value="x"
                  disabled={refreshing || batchProbeProgress !== null}>
                  X 站资源
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{availableCount} 个可用</Badge>
              <span className="text-xs text-muted-foreground">
                {data?.fetchedAt ? `最近更新 ${formatDate(data.fetchedAt)}` : "数据库中暂无记录"}
              </span>
              <Button variant="outline" size="sm" onClick={openCreate}>
                <PlusIcon data-icon="inline-start" />
                新增站点
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={
                  refreshing
                  || loading
                  || probingIds.size > 0
                  || batchProbeProgress !== null
                  || !data?.items.length
                }
                onClick={() => void probeAllItems()}>
                {batchProbeProgress ? (
                  <Loader2Icon data-icon="inline-start" className="animate-spin" />
                ) : (
                  <ActivityIcon data-icon="inline-start" />
                )}
                {batchProbeProgress
                  ? `探测中 ${batchProbeProgress.completed}/${batchProbeProgress.total}`
                  : "批量探测"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={
                  refreshing
                  || loading
                  || probingIds.size > 0
                  || batchProbeProgress !== null
                }
                onClick={startSync}>
                <RefreshCwIcon
                  data-icon="inline-start"
                  className={refreshing ? "animate-spin" : undefined}
                />
                联网同步
              </Button>
            </div>
          </div>

          {syncProgress ? (
            <div className="flex flex-col gap-2 border bg-muted/30 p-4" aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium">
                  正在同步 {syncProgress.completed} / {syncProgress.total}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <Progress value={progressPercent} />
              <p className="text-xs text-muted-foreground">
                {syncProgress.current
                  ? `当前：${syncProgress.current}`
                  : "正在连接资源站，等待站点数据…"}
              </p>
            </div>
          ) : null}

          {category === "x" ? (
            <Alert>
              <AlertTitle>X 站资源</AlertTitle>
              <AlertDescription>
                此类资源只允许导入 App 的隐藏空间，不会出现在普通空间。
              </AlertDescription>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertTitle>加载失败</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {loading ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full" />
              ))}
            </div>
          ) : data && data.items.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>站点</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>API 地址</TableHead>
                  <TableHead className="w-[32%]">说明</TableHead>
                  <TableHead className="w-44 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item, index) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <span>{item.name || `站点 ${item.id}`}</span>
                        {index === 0 ? <Badge variant="outline">首位</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <Badge
                          variant={
                            item.availability === "available"
                              ? "default"
                              : item.availability === "unavailable"
                                ? "destructive"
                                : "secondary"
                          }>
                          {item.availability === "available"
                            ? "可用"
                            : item.availability === "unavailable"
                              ? "不可用"
                              : "未知"}
                        </Badge>
                        {item.error ? (
                          <span className="line-clamp-2 max-w-40 text-xs text-destructive">
                            {item.error}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex max-w-72 items-center gap-1">
                        <span className="truncate font-mono text-xs text-muted-foreground">
                          {item.apiBase || item.error || "—"}
                        </span>
                        {item.apiBase ? (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label="复制接口地址"
                            onClick={() => void copyValue(item.apiBase)}>
                            <CopyIcon data-icon="inline-start" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-md">
                      <p className="line-clamp-2 text-muted-foreground">
                        {item.description || item.error || "—"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            index === 0
                            || toppingId !== null
                            || probingIds.size > 0
                            || refreshing
                            || batchProbeProgress !== null
                          }
                          onClick={() => void topItem(item)}>
                          {toppingId === item.id ? (
                            <Loader2Icon data-icon="inline-start" className="animate-spin" />
                          ) : (
                            <ArrowUpToLineIcon data-icon="inline-start" />
                          )}
                          {toppingId === item.id ? "置顶中" : "置顶"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            probingIds.size > 0
                            || refreshing
                            || batchProbeProgress !== null
                          }
                          onClick={() => void probeItem(item)}>
                          {probingIds.has(item.id) ? (
                            <Loader2Icon data-icon="inline-start" className="animate-spin" />
                          ) : (
                            <ActivityIcon data-icon="inline-start" />
                          )}
                          {probingIds.has(item.id) ? "探测中" : "探测"}
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="编辑站点"
                          onClick={() => openEdit(item)}>
                          <PencilIcon data-icon="inline-start" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="删除站点"
                          onClick={() => setDeleteItem(item)}>
                          <Trash2Icon data-icon="inline-start" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Loader2Icon className="text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                数据库暂无站点，可点击“联网同步”抓取或手动新增。
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent>
          <form onSubmit={saveEditor} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{editing ? "编辑站点" : "新增站点"}</DialogTitle>
              <DialogDescription>
                {category === "x" ? "X 站资源仅用于 App 隐藏空间。" : "影视资源用于普通空间。"}
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="site-name">站点名称</FieldLabel>
                <Input
                  id="site-name"
                  value={editor.name}
                  onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="site-api">API 地址</FieldLabel>
                <Input
                  id="site-api"
                  value={editor.apiBase}
                  onChange={(event) => setEditor((current) => ({ ...current, apiBase: event.target.value }))}
                  placeholder="https://example.com/api.php/provide/vod/"
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="site-root">站点主页</FieldLabel>
                <Input
                  id="site-root"
                  value={editor.rootUrl}
                  onChange={(event) => setEditor((current) => ({ ...current, rootUrl: event.target.value }))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="site-description">说明</FieldLabel>
                <Textarea
                  id="site-description"
                  value={editor.description}
                  onChange={(event) => setEditor((current) => ({ ...current, description: event.target.value }))}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : null}
                {saving ? "保存中" : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteItem)} onOpenChange={(open) => !open && setDeleteItem(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除站点</AlertDialogTitle>
            <AlertDialogDescription>
              确认删除「{deleteItem?.name || deleteItem?.apiBase}」？此操作会同时从 App 的抓取列表中移除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault()
                void confirmDelete()
              }}>
              {deleting ? "删除中" : "删除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
