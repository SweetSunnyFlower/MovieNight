import { CopyIcon, ExternalLinkIcon, HardDriveIcon } from "lucide-react"
import { toast } from "sonner"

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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatBytes, formatDate } from "@/lib/format"
import type { CachedVersion } from "@/types"

export function CachedVersionsTable({ items }: { items: CachedVersion[] }) {
  async function copyURL(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success("下载链接已复制")
    } catch {
      toast.error("复制失败，请手动选择链接")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDriveIcon />
          最近缓存版本
        </CardTitle>
        <CardDescription>服务端保留的最近三个 APK 缓存版本。</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <HardDriveIcon />
              </EmptyMedia>
              <EmptyTitle>还没有本地缓存</EmptyTitle>
              <EmptyDescription>
                首次请求版本接口后，服务会开始异步缓存 APK。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>版本</TableHead>
                <TableHead>文件</TableHead>
                <TableHead>大小</TableHead>
                <TableHead>缓存时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={`${item.version}-${item.assetName}`}>
                  <TableCell>
                    <Badge variant="outline">v{item.version}</Badge>
                  </TableCell>
                  <TableCell className="max-w-64 truncate font-medium">
                    {item.assetName}
                  </TableCell>
                  <TableCell>{formatBytes(item.size)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(item.cachedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="复制下载链接"
                        onClick={() => copyURL(item.localUrl)}>
                        <CopyIcon data-icon="inline-start" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        render={
                          <a
                            href={item.localUrl}
                            aria-label="下载 APK"
                          />
                        }>
                        <ExternalLinkIcon data-icon="inline-start" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
