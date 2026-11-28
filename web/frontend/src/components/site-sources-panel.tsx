import { useCallback, useEffect, useRef, useState } from "react"
import {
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
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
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
  valid: boolean
}

type SyncProgress = {
  stage: "start" | "progress" | "saving" | "done"
  total: number
  completed: number
  valid: number
  invalid: number
  current?: string
}

const emptyEditor: EditorState = {
  name: "",
  rootUrl: "",
  apiBase: "",
  description: "",
  valid: true,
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

  const validCount = data?.items.filter((item) => item.valid).length ?? 0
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
      valid: 0,
      invalid: 0,
    })

    const source = new EventSource(adminApi.siteSourceSyncUrl(syncCategory), {
      withCredentials: true,
    })
    streamRef.current = source

    source.addEventListener("start", (event) => {
      const payload = parseStreamMessage<{ total: number }>(event)
      if (!payload) return
      setSyncProgress({
        stage: "start",
        total: payload.total,
        completed: 0,
        valid: 0,
        invalid: 0,
      })
    })

    source.addEventListener("progress", (event) => {
      const payload = parseStreamMessage<Omit<SyncProgress, "stage">>(event)
      if (!payload) return
      setSyncProgress({ ...payload, stage: "progress" })
    })

    source.addEventListener("saving", () => {
      setSyncProgress((current) =>
        current ? { ...current, stage: "saving" } : current,
      )
    })

    source.addEventListener("done", (event) => {
      const payload = parseStreamMessage<{
        total: number
        valid: number
        invalid: number
        items: number
      }>(event)
      closeStream()
      setSyncProgress((current) => ({
        stage: "done",
        total: payload?.total ?? current?.total ?? 0,
        completed: payload?.total ?? current?.total ?? 0,
        valid: payload?.valid ?? current?.valid ?? 0,
        invalid: payload?.invalid ?? current?.invalid ?? 0,
      }))
      void (async () => {
        try {
          const result = await adminApi.siteSources(syncCategory)
          if (categoryRef.current !== syncCategory) return
          setData(result)
          toast.success(`同步完成，已更新 ${result.items.length} 个站点`)
        } catch (err) {
          if (categoryRef.current !== syncCategory) return
          setError(err instanceof Error ? err.message : "同步完成，但刷新列表失败")
        } finally {
          if (categoryRef.current === syncCategory) {
            setRefreshing(false)
            setSyncProgress(null)
          }
        }
      })()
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
      valid: item.valid,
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
        valid: editor.valid,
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
                <TabsTrigger value="video">影视资源</TabsTrigger>
                <TabsTrigger value="x">X 站资源</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{validCount} 个可用</Badge>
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
                disabled={refreshing || loading}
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
                  {syncProgress.stage === "saving"
                    ? "正在更新站点数据"
                    : `正在同步 ${syncProgress.completed} / ${syncProgress.total}`}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {syncProgress.stage === "saving" ? "100%" : `${progressPercent}%`}
                </span>
              </div>
              <Progress value={syncProgress.stage === "saving" ? 100 : progressPercent} />
              <p className="text-xs text-muted-foreground">
                {syncProgress.current
                  ? `当前：${syncProgress.current} · 可用 ${syncProgress.valid} · 不可用 ${syncProgress.invalid}`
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
                  <TableHead className="w-20 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      {item.name || `站点 ${item.id}`}
                    </TableCell>
                    <TableCell>
                      <Badge variant={item.valid ? "default" : "destructive"}>
                        {item.valid ? "可用" : "不可用"}
                      </Badge>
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
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>接口可用</FieldTitle>
                  <FieldDescription>关闭后会标记为不可用。</FieldDescription>
                </FieldContent>
                <Switch
                  checked={editor.valid}
                  onCheckedChange={(value) => setEditor((current) => ({ ...current, valid: value }))}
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
