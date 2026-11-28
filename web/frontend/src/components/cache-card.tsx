import {
  CheckCircle2Icon,
  CloudDownloadIcon,
  CopyIcon,
  Loader2Icon,
  RefreshCwIcon,
  TriangleAlertIcon,
  UploadIcon,
} from "lucide-react"
import { useRef } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { formatBytes, formatDate, progressPercent } from "@/lib/format"
import type { AdminRelease, CacheStatus } from "@/types"

const statusMeta: Record<
  CacheStatus,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: typeof CheckCircle2Icon }
> = {
  cached: { label: "本地已缓存", variant: "default", icon: CheckCircle2Icon },
  downloading: { label: "正在缓存", variant: "secondary", icon: Loader2Icon },
  missing: { label: "未缓存", variant: "outline", icon: CloudDownloadIcon },
  failed: { label: "缓存失败", variant: "destructive", icon: TriangleAlertIcon },
}

type CacheCardProps = {
  release: AdminRelease
  retrying: boolean
  uploading: boolean
  onRetry: () => void
  onUpload: (file: File) => void
}

const MAX_APK_UPLOAD_BYTES = 200 * 1024 * 1024

export function CacheCard({
  release,
  retrying,
  uploading,
  onRetry,
  onUpload,
}: CacheCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cache = release.cache
  const meta = statusMeta[cache.status]
  const StatusIcon = meta.icon
  const percent = progressPercent(cache)

  async function copyLocalUrl() {
    if (!cache.localUrl) return
    try {
      await navigator.clipboard.writeText(cache.localUrl)
      toast.success("本地下载链接已复制")
    } catch {
      toast.error("复制失败，请手动选择链接")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudDownloadIcon />
          APK 缓存
        </CardTitle>
        <CardDescription>
          首次对外返回 GitHub 地址，缓存完成后自动切换为本地地址。
        </CardDescription>
        <CardAction>
          <Badge variant={meta.variant} className="gap-1">
            <StatusIcon className={cache.status === "downloading" ? "animate-spin" : undefined} />
            {meta.label}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {cache.status === "downloading" ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">下载进度</span>
              <span className="tabular-nums">{percent}%</span>
            </div>
            <Progress value={percent} />
            <div className="text-xs text-muted-foreground">
              {formatBytes(cache.bytes)} / {formatBytes(cache.totalBytes)}
            </div>
          </div>
        ) : null}

        {cache.status === "failed" ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {cache.error || "缓存任务失败"}
          </div>
        ) : null}

        {cache.localUrl ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">本地下载地址</span>
            <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {cache.localUrl}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="复制本地下载地址"
                onClick={copyLocalUrl}>
                <CopyIcon data-icon="inline-start" />
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            App 当前会收到 GitHub 地址，缓存任务在后台执行。
          </p>
        )}

        {cache.cachedAt ? (
          <div className="text-xs text-muted-foreground">
            缓存完成：{formatDate(cache.cachedAt)}
          </div>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={retrying || uploading || cache.status === "downloading"}
          onClick={onRetry}>
          {retrying ? (
            <Loader2Icon data-icon="inline-start" className="animate-spin" />
          ) : (
            <RefreshCwIcon data-icon="inline-start" />
          )}
          {retrying ? "正在重试" : "重新缓存"}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".apk,application/vnd.android.package-archive"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ""
            if (!file) return
            if (file.size > MAX_APK_UPLOAD_BYTES) {
              toast.error("APK 不能超过 200 MB")
              return
            }
            onUpload(file)
          }}
        />
        <Button
          variant="outline"
          disabled={retrying || uploading || cache.status === "downloading"}
          onClick={() => fileInputRef.current?.click()}>
          {uploading ? (
            <Loader2Icon data-icon="inline-start" className="animate-spin" />
          ) : (
            <UploadIcon data-icon="inline-start" />
          )}
          {uploading ? "正在上传" : "上传 APK"}
        </Button>
      </CardFooter>
    </Card>
  )
}
