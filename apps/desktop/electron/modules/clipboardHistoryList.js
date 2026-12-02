const MAX_ENTRIES = 300
const MAX_IMAGE_ENTRIES = 40
const PREVIEW_TEXT_LENGTH = 2000
const PREVIEW_FILE_COUNT = 20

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

function removeEntry(entries, id) {
  return entries.filter((entry) => entry.id !== id)
}

function clearUnpinned(entries) {
  return entries.filter((entry) => entry.pinned)
}

function findEntry(entries, id) {
  return entries.find((entry) => entry.id === id) ?? null
}

function setPinned(entries, id, pinned) {
  return entries.map((entry) => (entry.id === id ? { ...entry, pinned: pinned === true } : entry))
}

function setVisual(entries, id, visual) {
  return entries.map((entry) => (entry.id === id ? { ...entry, visual } : entry))
}

function pruneExpired(entries, now, maxAgeMs) {
  return entries.filter((entry) => entry.pinned || now - entry.copiedAt <= maxAgeMs)
}

function isWorthKeeping(text) {
  return typeof text === 'string' && text.trim().length > 0
}

function kindDetails(entry) {
  if (entry.kind === 'image') return { width: entry.width, height: entry.height }
  if (entry.kind === 'files') return { files: entry.files.slice(0, PREVIEW_FILE_COUNT), fileCount: entry.files.length }
  if (entry.kind === 'link') return { text: entry.text.trim(), host: entry.host, path: entry.path, previewFit: entry.visual?.fit === 'icon' ? 'icon' : 'cover' }
  if (entry.kind === 'color') return { text: entry.text.trim(), darkText: entry.darkText === true }
  return { text: entry.text.slice(0, PREVIEW_TEXT_LENGTH) }
}

function summarizeEntry(entry) {
  return {
    id: entry.id,
    kind: entry.kind,
    copiedAt: entry.copiedAt,
    pinned: entry.pinned === true,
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
  clearUnpinned,
  findEntry,
  findSameContent,
  setPinned,
  setVisual,
  pruneExpired,
  isWorthKeeping,
  summarizeEntries,
  referencedApps,
  historySnapshot,
  blobIdsOf,
}
