const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const DAYS_SHOWN_AS_COUNT = 7

function startOfDay(epochMs: number): number {
  const day = new Date(epochMs)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

export function copiedAgo(copiedAt: number, now: number): string {
  const elapsed = Math.max(0, now - copiedAt)
  if (elapsed < MINUTE_MS) return 'Just now'
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`
  const daysBack = Math.round((startOfDay(now) - startOfDay(copiedAt)) / DAY_MS)
  if (daysBack <= 0) return `${Math.floor(elapsed / HOUR_MS)} h ago`
  if (daysBack === 1) return 'Yesterday'
  if (daysBack < DAYS_SHOWN_AS_COUNT) return `${daysBack} days ago`
  return new Date(copiedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function fileNameOf(filePath: string): string {
  const name = filePath.split(/[\\/]/).filter(Boolean).pop()
  return name ?? filePath
}

export function filesTitle(files: string[], fileCount: number): { name: string; more: number } {
  return { name: files.length > 0 ? fileNameOf(files[0]) : '', more: Math.max(0, fileCount - 1) }
}
