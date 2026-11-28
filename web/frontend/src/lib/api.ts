import type { AdminRelease, CacheState, Session } from "@/types"

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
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
  if (!response.ok) {
    let message = `请求失败：HTTP ${response.status}`
    try {
      const body = (await response.json()) as { error?: string }
      if (body.error) message = body.error
    } catch {
      // Keep the HTTP fallback.
    }
    throw new ApiError(response.status, message)
  }
  return (await response.json()) as T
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
  retryCache: () =>
    request<CacheState>("/api/admin/cache/retry", { method: "POST" }),
  setForceUpdate: (enabled: boolean) =>
    request<{ forceUpdate: boolean }>("/api/admin/force-update", {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    }),
}
