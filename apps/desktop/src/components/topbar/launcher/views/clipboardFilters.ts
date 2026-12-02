const CLIPBOARD_TAGS: { id: ClipboardTagId; label: string; kind: ClipboardEntryKind }[] = [
  { id: 'colors', label: 'Colors', kind: 'color' },
  { id: 'files', label: 'Files', kind: 'files' },
  { id: 'texts', label: 'Texts', kind: 'text' },
  { id: 'code', label: 'Code', kind: 'code' },
  { id: 'links', label: 'Links', kind: 'link' },
  { id: 'images', label: 'Images', kind: 'image' },
]

function searchableText(entry: ClipboardHistoryEntry): string {
  if (entry.kind === 'files') return entry.files.join('\n')
  if (entry.kind === 'image') return entry.imageText ?? ''
  return entry.text
}

export function matchesClipboardQuery(entry: ClipboardHistoryEntry, apps: Record<string, ClipboardSourceApp>, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const appName = entry.appKey ? apps[entry.appKey]?.name ?? '' : ''
  return searchableText(entry).toLowerCase().includes(needle) || appName.toLowerCase().includes(needle)
}

export function clipboardFilterChips(entries: ClipboardHistoryEntry[]): ClipboardFilterChip[] {
  const pinned = entries.filter((entry) => entry.pinned).length
  const tags = CLIPBOARD_TAGS.map((tag) => ({ id: tag.id, label: tag.label, count: entries.filter((entry) => entry.kind === tag.kind).length }))
  return [
    ...(pinned > 0 ? [{ id: 'pinned' as const, label: 'Pinned', count: pinned }] : []),
    { id: 'history', label: 'History', count: entries.length },
    ...tags.filter((tag) => tag.count > 0),
  ]
}

export function entriesForFilter(entries: ClipboardHistoryEntry[], filter: ClipboardFilter): ClipboardHistoryEntry[] {
  if (filter === 'history') return entries
  if (filter === 'pinned') return entries.filter((entry) => entry.pinned)
  const kind = CLIPBOARD_TAGS.find((tag) => tag.id === filter)?.kind
  return entries.filter((entry) => entry.kind === kind)
}

export function availableFilter(filter: ClipboardFilter, chips: ClipboardFilterChip[]): ClipboardFilter {
  return chips.some((chip) => chip.id === filter) ? filter : 'history'
}

export function steppedFilter(chips: ClipboardFilterChip[], current: ClipboardFilter, step: number): ClipboardFilter {
  const index = chips.findIndex((chip) => chip.id === current)
  const next = (Math.max(0, index) + step + chips.length) % chips.length
  return chips[next]?.id ?? 'history'
}
