const { colorChannels } = require('./clipboardKinds')

const MAX_ENTRIES = 300
const MAX_IMAGE_ENTRIES = 40
const PREVIEW_TEXT_LENGTH = 2000
const PREVIEW_FILE_COUNT = 20

function isInHistory(entry) {
  return entry.inHistory !== false
}

function hasSameContent(a, b) {
  return a.contentKey === b.contentKey && (a.kind === 'image') === (b.kind === 'image') && (a.kind === 'files') === (b.kind === 'files')
}

function findSameContent(entries, content) {
  return entries.find((existing) => hasSameContent(existing, content)) ?? null
}

function mergeRepeatedCopy(existing, entry) {
  return {
    ...existing,
    copiedAt: entry.copiedAt,
    inHistory: true,
    appKey: entry.appKey ?? existing.appKey,
    visual: entry.visual ?? existing.visual,
    payload: entry.payload ?? existing.payload,
  }
}

function capEntries(entries, limits) {
  let kept = 0
  let images = 0
  return entries.filter((entry) => {
    if (entry.pinned) return true
    if (kept >= limits.entries) return false
    if (entry.kind === 'image') {
      if (images >= limits.images) return false
      images++
    }
    kept++
    return true
  })
}

function addEntry(entries, entry, limits = { entries: MAX_ENTRIES, images: MAX_IMAGE_ENTRIES }) {
  const existing = findSameContent(entries, entry)
  const added = existing ? mergeRepeatedCopy(existing, entry) : entry
  return capEntries([added, ...entries.filter((other) => other !== existing)], limits)
}

function removeEntry(entries, id, { includePinned = false } = {}) {
  if (includePinned) return entries.filter((entry) => entry.id !== id)
  return entries.flatMap((entry) => {
    if (entry.id !== id) return [entry]
    return entry.pinned ? [isInHistory(entry) ? { ...entry, inHistory: false } : entry] : []
  })
}

function restoreEntry(entries, entry, index) {
  if (findSameContent(entries, entry) || entries.some((other) => other.id === entry.id)) return entries
  const at = Math.max(0, Math.min(index, entries.length))
  return [...entries.slice(0, at), entry, ...entries.slice(at)]
}

function restoreEntries(entries, removed, hiddenIds = []) {
  const hiddenSet = new Set(hiddenIds)
  let changed = false
  const shown = hiddenSet.size === 0
    ? entries
    : entries.map((entry) => {
        if (!hiddenSet.has(entry.id) || isInHistory(entry)) return entry
        changed = true
        return { ...entry, inHistory: true }
      })
  const ordered = [...removed].sort((a, b) => a.index - b.index)
  const restored = ordered.reduce((list, { entry, index }) => restoreEntry(list, entry, index), shown)
  return changed || restored !== shown ? restored : entries
}

function clearUnpinned(entries) {
  return entries
    .filter((entry) => entry.pinned)
    .map((entry) => (isInHistory(entry) ? { ...entry, inHistory: false } : entry))
}

function findEntry(entries, id) {
  return entries.find((entry) => entry.id === id) ?? null
}

function setPinned(entries, id, pinned) {
  const nextPinned = pinned === true
  return entries.flatMap((entry) => {
    if (entry.id !== id) return [entry]
    if (!nextPinned && !isInHistory(entry)) return []
    return [{ ...entry, pinned: nextPinned }]
  })
}

function setVisual(entries, id, visual) {
  return entries.map((entry) => (entry.id === id ? { ...entry, visual } : entry))
}

function setPage(entries, id, page) {
  return entries.map((entry) => (entry.id === id ? { ...entry, page } : entry))
}

function setImageText(entries, id, imageText) {
  return entries.map((entry) => (entry.id === id ? { ...entry, imageText } : entry))
}

function pruneExpired(entries, now, maxAgeMs) {
  return entries.filter((entry) => entry.pinned || now - entry.copiedAt <= maxAgeMs)
}

function isWorthKeeping(text) {
  return typeof text === 'string' && text.trim().length > 0
}

function textCounts(text) {
  const trimmed = text.trim()
  return {
    characters: text.length,
    words: trimmed ? trimmed.split(/\s+/).length : 0,
    lines: text.replace(/\s+$/, '').split(/\r?\n/).length,
  }
}

function linkDetails(entry) {
  return { text: entry.text.trim(), host: entry.host, path: entry.path, previewFit: entry.visual?.fit === 'icon' ? 'icon' : 'cover' }
}

function kindDetails(entry) {
  if (entry.kind === 'image') return { width: entry.width, height: entry.height, imageText: typeof entry.imageText === 'string' ? entry.imageText : null }
  if (entry.kind === 'files') return { files: entry.files.slice(0, PREVIEW_FILE_COUNT), fileCount: entry.files.length }
  if (entry.kind === 'link') return { ...linkDetails(entry), title: entry.page?.title ?? null, description: entry.page?.description ?? null }
  if (entry.kind === 'color') return { text: entry.text.trim(), darkText: entry.darkText === true, channels: colorChannels(entry.text.trim()) }
  return { text: entry.text.slice(0, PREVIEW_TEXT_LENGTH), counts: textCounts(entry.text) }
}

function summarizeEntry(entry) {
  return {
    id: entry.id,
    kind: entry.kind,
    copiedAt: entry.copiedAt,
    pinned: entry.pinned === true,
    inHistory: isInHistory(entry),
    appKey: entry.appKey ?? null,
    visual: entry.visual?.blob ?? null,
    ...kindDetails(entry),
  }
}

function summarizeEntries(entries) {
  return entries.map(summarizeEntry)
}

function referencedApps(entries, apps) {
  const referenced = {}
  for (const entry of entries) {
    if (entry.appKey && apps[entry.appKey]) referenced[entry.appKey] = apps[entry.appKey]
  }
  return referenced
}

function historySnapshot(entries, apps) {
  return { entries: summarizeEntries(entries), apps: referencedApps(entries, apps) }
}

function blobIdsOf(entries) {
  const ids = new Set()
  for (const entry of entries) {
    if (entry.visual?.blob) ids.add(entry.visual.blob)
    if (entry.payload?.blob) ids.add(entry.payload.blob)
  }
  return ids
}

module.exports = {
  MAX_ENTRIES,
  MAX_IMAGE_ENTRIES,
  addEntry,
  removeEntry,
  restoreEntry,
  restoreEntries,
  clearUnpinned,
  findEntry,
  findSameContent,
  setPinned,
  setVisual,
  setPage,
  setImageText,
  pruneExpired,
  isWorthKeeping,
  summarizeEntries,
  referencedApps,
  historySnapshot,
  blobIdsOf,
}
