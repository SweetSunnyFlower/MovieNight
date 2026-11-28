export function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "—"
  const units = ["B", "KB", "MB", "GB"]
  let size = value
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

export function formatDate(value?: string) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

export function progressPercent(cache: { bytes: number; totalBytes: number }) {
  if (cache.totalBytes <= 0) return 0
  return Math.min(100, Math.round((cache.bytes / cache.totalBytes) * 100))
}
