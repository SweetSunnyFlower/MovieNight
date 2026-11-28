export type CacheStatus = "missing" | "downloading" | "cached" | "failed"

export type CacheState = {
  version: string
  assetName: string
  status: CacheStatus
  bytes: number
  totalBytes: number
  error?: string
  localUrl?: string
  cachedAt?: string
}

export type CachedVersion = {
  version: string
  assetName: string
  size: number
  digest?: string
  source?: "download" | "upload"
  cachedAt: string
  localUrl: string
}

export type AdminRelease = {
  version: string
  tag: string
  name: string
  notes: string
  publishedAt: string
  forceUpdate: boolean
  asset: {
    name: string
    url: string
    size: number
  }
  cache: CacheState
  recent: CachedVersion[]
}

export type Session = {
  username: string
}

export type SiteSourceCategory = "video" | "x"
export type SiteSourceAvailability = "unknown" | "available" | "unavailable"

export type SiteSourceItem = {
  id: string
  name: string
  rootUrl: string
  apiBase: string
  description: string
  availability: SiteSourceAvailability
  checkedAt?: number
  sortOrder: number
  valid: boolean
  error?: string
}

export type SiteSourceResult = {
  category: SiteSourceCategory
  source: string
  fetchedAt: string
  items: SiteSourceItem[]
}
