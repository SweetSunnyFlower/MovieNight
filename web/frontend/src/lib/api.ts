import type {
  AdminRelease,
  CacheState,
  Session,
  SiteSourceCategory,
  SiteSourceItem,
  SiteSourceResult,
} from "@/types"

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseResponse<T>(response: Response, failurePrefix: string): Promise<T> {
  if (!response.ok) {
    let message = `${failurePrefix}：HTTP ${response.status}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // Keep the HTTP fallback.
    }
    throw new ApiError(response.status, message)
  }
  if (response.status === 204) return undefined as T
  const text = await response.text()
  if (!text) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(response.status, "服务器返回了无效的响应")
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  })
  return parseResponse<T>(response, "请求失败")
}

export const adminApi = {
  session: () => request<Session>("/api/admin/session"),
  login: (username: string, password: string) =>
    request<Session>("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  logout: () =>
    request<{ ok: boolean }>("/api/admin/logout", { method: "POST" }),
  release: () => request<AdminRelease>("/api/admin/release"),
  clearReleaseCache: () =>
    request<{ ok: boolean }>("/api/admin/release/cache/clear", {
      method: "POST",
    }),
  siteSources: (category: SiteSourceCategory) =>
    request<SiteSourceResult>(`/api/site-sources?category=${encodeURIComponent(category)}`),
  siteSourceSyncUrl: (category: SiteSourceCategory) =>
    `/api/admin/site-sources/sync-stream?category=${encodeURIComponent(category)}`,
  createSiteSource: (item: Omit<SiteSourceItem, "id" | "error" | "availability" | "checkedAt" | "sortOrder" | "valid"> & { category: SiteSourceCategory }) =>
    request<SiteSourceItem>("/api/admin/site-sources", {
      method: "POST",
      body: JSON.stringify(item),
    }),
  updateSiteSource: (id: string, item: Omit<SiteSourceItem, "id" | "error" | "availability" | "checkedAt" | "sortOrder" | "valid"> & { category: SiteSourceCategory }) =>
    request<{ ok: boolean }>(`/api/admin/site-sources/${id}`, {
      method: "PUT",
      body: JSON.stringify(item),
    }),
  deleteSiteSource: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/site-sources/${id}`, { method: "DELETE" }),
  probeSiteSource: (id: string) =>
    request<SiteSourceItem>(`/api/admin/site-sources/${id}/probe`, { method: "POST" }),
  topSiteSource: (id: string) =>
    request<SiteSourceResult>(`/api/admin/site-sources/${id}/top`, { method: "POST" }),
  retryCache: () =>
    request<CacheState>("/api/admin/cache/retry", { method: "POST" }),
  uploadCache: async (file: File) => {
    const form = new FormData()
    form.append("file", file)
    const response = await fetch("/api/admin/cache/upload", {
      method: "POST",
      credentials: "include",
      body: form,
    })
    return parseResponse<CacheState>(response, "上传失败")
  },
  setForceUpdate: (enabled: boolean) =>
    request<{ forceUpdate: boolean }>("/api/admin/force-update", {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
}
