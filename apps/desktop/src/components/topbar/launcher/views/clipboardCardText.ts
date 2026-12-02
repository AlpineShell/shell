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

export interface ColorFormat {
  label: string
  value: string
}

function hslOf(red: number, green: number, blue: number): [number, number, number] {
  const [r, g, b] = [red, green, blue].map((channel) => channel / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  const chroma = max - min
  if (chroma === 0) return [0, 0, Math.round(lightness * 100)]
  const saturation = chroma / (1 - Math.abs(2 * lightness - 1))
  const sector = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  const hue = (sector * 60 + 360) % 360
  return [Math.round(hue), Math.round(saturation * 100), Math.round(lightness * 100)]
}

export function colorFormats([red, green, blue]: [number, number, number]): ColorFormat[] {
  const hex = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
  const [hue, saturation, lightness] = hslOf(red, green, blue)
  return [
    { label: 'HEX', value: hex },
    { label: 'RGB', value: `rgb(${red}, ${green}, ${blue})` },
    { label: 'HSL', value: `hsl(${hue}, ${saturation}%, ${lightness}%)` },
  ]
}

function counted(count: number, singular: string): string {
  return `${count.toLocaleString('en-US')} ${singular}${count === 1 ? '' : 's'}`
}

export function textStats({ characters, words, lines }: ClipboardTextCounts): string {
  const parts = [counted(characters, 'character'), counted(words, 'word')]
  return (lines > 1 ? [...parts, counted(lines, 'line')] : parts).join(' · ')
}
