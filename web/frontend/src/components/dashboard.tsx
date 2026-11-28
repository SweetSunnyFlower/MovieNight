import { useCallback, useEffect, useState } from "react"
import {
  ActivityIcon,
  LogOutIcon,
  RefreshCwIcon,
  ServerIcon,
  ShieldCheckIcon,
} from "lucide-react"
import { toast } from "sonner"

import { CacheCard } from "@/components/cache-card"
import { CachedVersionsTable } from "@/components/cached-versions-table"
import { ForceUpdateCard } from "@/components/force-update-card"
import { ReleaseCard } from "@/components/release-card"
import { SiteSourcesPanel } from "@/components/site-sources-panel"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ApiError, adminApi } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { AdminRelease } from "@/types"

type DashboardProps = {
  username: string
  onSessionExpired: () => void
}

export function Dashboard({ username, onSessionExpired }: DashboardProps) {
  const [release, setRelease] = useState<AdminRelease | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [clearingReleaseCache, setClearingReleaseCache] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [forcePending, setForcePending] = useState(false)
  const [error, setError] = useState("")
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null)

  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired()
        return
      }
      setError(err instanceof Error ? err.message : "加载版本信息失败")
    },
    [onSessionExpired],
  )

  const loadRelease = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true)
      try {
        const data = await adminApi.release()
        setRelease(data)
        setError("")
        setLastLoadedAt(new Date())
      } catch (err) {
        handleError(err)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [handleError],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- fetch server state after mount
    void loadRelease(true)
    const timer = window.setInterval(() => {
      void loadRelease(true)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [loadRelease])

  async function retryCache() {
    setRetrying(true)
    try {
      await adminApi.retryCache()
      toast.success("已开始重新缓存")
      await loadRelease(true)
    } catch (err) {
      handleError(err)
    } finally {
      setRetrying(false)
    }
  }

  async function clearReleaseCache() {
    setClearingReleaseCache(true)
    try {
      await adminApi.clearReleaseCache()
      await loadRelease(true)
      toast.success("最新发布缓存已清空")
    } catch (err) {
      handleError(err)
    } finally {
      setClearingReleaseCache(false)
    }
  }

  async function uploadCache(file: File) {
    setUploading(true)
    try {
      await adminApi.uploadCache(file)
      toast.success("APK 已上传并切换为本地缓存")
      await loadRelease(true)
    } catch (err) {
      handleError(err)
    } finally {
      setUploading(false)
    }
  }

  async function toggleForce(enabled: boolean) {
    setForcePending(true)
    try {
      await adminApi.setForceUpdate(enabled)
      setRelease((current) =>
        current ? { ...current, forceUpdate: enabled } : current,
      )
      toast.success(enabled ? "已开启强制更新" : "已关闭强制更新")
    } catch (err) {
      handleError(err)
    } finally {
      setForcePending(false)
    }
  }

  async function logout() {
    try {
      await adminApi.logout()
    } finally {
      onSessionExpired()
    }
  }

  return (
    <div className="min-h-svh bg-muted/20">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <ServerIcon />
            </div>
            <div className="min-w-0">
              <div className="truncate font-semibold">Movie Night</div>
              <div className="truncate text-xs text-muted-foreground">
                版本管理后台
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="hidden sm:inline-flex">
              <ShieldCheckIcon data-icon="inline-start" />
              {username}
            </Badge>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadRelease()}
              disabled={refreshing}>
              <RefreshCwIcon
                data-icon="inline-start"
                className={refreshing ? "animate-spin" : undefined}
              />
              刷新
            </Button>
            <Button variant="outline" size="sm" onClick={() => void logout()}>
              <LogOutIcon data-icon="inline-start" />
              退出
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 lg:px-8">
        <Tabs defaultValue="release" className="gap-6">
          <TabsList variant="line" className="w-full justify-start border-b">
            <TabsTrigger value="release">版本发布</TabsTrigger>
            <TabsTrigger value="sites">站点数据</TabsTrigger>
          </TabsList>
          <TabsContent value="release" className="flex flex-col gap-6">
            <section className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div className="flex flex-col gap-2">
                <h1 className="text-3xl font-semibold tracking-tight">
                  版本发布与 APK 缓存
                </h1>
                <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                  管理 App 当前可见的 GitHub Release、服务器 APK 缓存和强制更新状态。
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <ActivityIcon />
                {lastLoadedAt ? `最近刷新 ${formatDate(lastLoadedAt.toISOString())}` : "正在连接服务"}
              </div>
            </section>

            {error ? (
              <Alert variant="destructive">
                <AlertTitle>加载失败</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            {loading && !release ? (
              <DashboardSkeleton />
            ) : release ? (
              <>
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,0.75fr)]">
                  <ReleaseCard
                    release={release}
                    clearing={clearingReleaseCache}
                    onClearCache={() => void clearReleaseCache()}
                  />
                  <div className="flex flex-col gap-6">
                    <CacheCard
                      release={release}
                      retrying={retrying}
                      uploading={uploading}
                      onRetry={retryCache}
                      onUpload={(file) => void uploadCache(file)}
                    />
                    <ForceUpdateCard
                      version={release.version}
                      enabled={release.forceUpdate}
                      pending={forcePending}
                      onChange={(enabled) => void toggleForce(enabled)}
                    />
                  </div>
                </div>
                <CachedVersionsTable items={release.recent} />
              </>
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>暂无版本数据</CardTitle>
                  <CardDescription>请确认 GitHub 配置和服务网络状态。</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button onClick={() => void loadRelease()}>重新加载</Button>
                </CardContent>
              </Card>
            )}
          </TabsContent>
          <TabsContent value="sites">
            <SiteSourcesPanel />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,0.75fr)]">
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-36" />
          <Skeleton className="h-4 w-64" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-4 w-72" />
          <Skeleton className="h-32 w-full" />
        </CardContent>
      </Card>
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-56" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-56" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-16 w-full" />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
