import {
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  Loader2Icon,
  PackageIcon,
  Trash2Icon,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { formatBytes, formatDate } from "@/lib/format"
import type { AdminRelease } from "@/types"

async function copyValue(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success("链接已复制")
  } catch {
    toast.error("复制失败，请手动选择链接")
  }
}

type ReleaseCardProps = {
  release: AdminRelease
  clearing: boolean
  onClearCache: () => void
}

export function ReleaseCard({
  release,
  clearing,
  onClearCache,
}: ReleaseCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <PackageIcon />
          最新发布
        </CardTitle>
        <CardDescription>
          来自 GitHub Release 的最新正式版本。
        </CardDescription>
        <CardAction>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{release.tag}</Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={clearing}
              onClick={onClearCache}>
              {clearing ? (
                <Loader2Icon data-icon="inline-start" className="animate-spin" />
              ) : (
                <Trash2Icon data-icon="inline-start" />
              )}
              {clearing ? "清空中" : "清空缓存"}
            </Button>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-3xl font-semibold tracking-tight">
              v{release.version}
            </div>
            <div className="mt-1 text-sm text-muted-foreground">
              {release.name || "Movie Night"} · {formatDate(release.publishedAt)}
            </div>
          </div>
          <Badge variant="secondary">{release.asset.name}</Badge>
        </div>

        <Separator />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              APK 大小
            </span>
            <span className="font-medium">{formatBytes(release.asset.size)}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              更新时间
            </span>
            <span className="font-medium">{formatDate(release.publishedAt)}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">GitHub 下载地址</span>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            <GitBranchIcon className="shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {release.asset.url}
            </span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="复制 GitHub 下载地址"
              onClick={() => copyValue(release.asset.url)}>
              <CopyIcon data-icon="inline-start" />
            </Button>
            <a
              href={release.asset.url}
              target="_blank"
              rel="noreferrer"
              aria-label="打开 GitHub 下载地址"
              className={buttonVariants({ size: "icon-sm", variant: "ghost" })}>
              <ExternalLinkIcon data-icon="inline-start" />
            </a>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">发布说明</span>
          <div className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/20 p-4 text-sm leading-6 text-muted-foreground">
            {release.notes || "本次发布没有填写说明。"}
          </div>
        </div>
      </CardContent>
      <CardFooter className="text-xs text-muted-foreground">
        版本号来自 GitHub Release tag，服务已去掉前缀 v。
      </CardFooter>
    </Card>
  )
}
