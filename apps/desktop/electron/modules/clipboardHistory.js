const crypto = require('crypto')
const path = require('path')
const koffi = require('koffi')
const {
  addEntry,
  removeEntry,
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
  historySnapshot,
  referencedApps,
  blobIdsOf,
} = require('./clipboardHistoryList')
const { canFetchPreview } = require('./linkPreviewPolicy')
const { fetchWebsitePreview } = require('./linkPreviewFetch')
const { readTextInImage } = require('./imageText')
const { detectTextKind } = require('./clipboardKinds')
const { isExcludedApp, looksSecret } = require('./clipboardCapturePolicy')
const { DEFAULT_CLIPBOARD_PREFS, mergeClipboardPrefs, retentionMs, readClipboardPrefs, writeClipboardPrefs } = require('./clipboardPrefs')
const { createSealedHistoryStore, createMemoryHistoryStore, canSeal } = require('./clipboardHistoryStore')
const clipboardFiles = require('./clipboardFiles')
const { readClipboardSource, withoutGenericIcons } = require('./clipboardSource')

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')

const GetClipboardSequenceNumber = user32.func('__stdcall', 'GetClipboardSequenceNumber', 'uint32', [])
const RegisterClipboardFormatW = user32.func('__stdcall', 'RegisterClipboardFormatW', 'uint32', ['str16'])
const IsClipboardFormatAvailable = user32.func('__stdcall', 'IsClipboardFormatAvailable', 'int', ['uint32'])
const OpenClipboard = user32.func('__stdcall', 'OpenClipboard', 'int', ['uintptr_t'])
const CloseClipboard = user32.func('__stdcall', 'CloseClipboard', 'int', [])
const GetClipboardData = user32.func('__stdcall', 'GetClipboardData', 'uintptr_t', ['uint32'])
const GlobalLock = kernel32.func('__stdcall', 'GlobalLock', 'void *', ['uintptr_t'])
const GlobalUnlock = kernel32.func('__stdcall', 'GlobalUnlock', 'int', ['uintptr_t'])
const GlobalSize = kernel32.func('__stdcall', 'GlobalSize', 'size_t', ['uintptr_t'])

const POLL_INTERVAL_MS = 500
const SAVE_DELAY_MS = 1000
const PRUNE_INTERVAL_MS = 60 * 60 * 1000
const UNDO_REMOVE_MS = 10_000
const THUMBNAIL_MAX_WIDTH = 368
const THUMBNAIL_MAX_HEIGHT = 248
const MAX_IMAGE_PNG_BYTES = 8 * 1024 * 1024
const DWORD_BYTES = 4
const PRIVATE_FORMAT_NAMES = ['ExcludeClipboardContentFromMonitorProcessing', 'Clipboard Viewer Ignore']
const HISTORY_PERMISSION_FORMAT_NAME = 'CanIncludeInClipboardHistory'
const HISTORY_DIRECTORY_NAME = 'clipboard-history'
const PREFS_FILE_NAME = 'clipboard-prefs.json'
const TEXT_TYPE = 'text/plain'
const HTML_TYPE = 'text/html'
const PNG_TYPE = 'image/png'
const CHANGED_CHANNEL = 'clipboard/history-changed'
const PREFS_CHANGED_CHANNEL = 'clipboard/prefs-changed'

let entries = []
let apps = {}
let prefs = { ...DEFAULT_CLIPBOARD_PREFS }
let store = createMemoryHistoryStore()
let lastSequence = 0
let clipboardShows = { sequence: 0, id: null }
let reading = false
let firstRead = true
let saveTimer = null
let privateFormatIds = []
const previewsLoading = new Set()
const imageTextsLoading = new Map()
let historyPermissionFormatId = 0
let broadcast = null
let lastRemoved = null

function electron() {
  return require('electron')
}

function userDataPath(name) {
  return path.join(electron().app.getPath('userData'), name)
}

function newEntryId() {
  return crypto.randomBytes(8).toString('hex')
}

function hashOf(data) {
  return crypto.createHash('sha1').update(data).digest('hex')
}

function readClipboardDword(formatId) {
  if (!formatId || !IsClipboardFormatAvailable(formatId) || !OpenClipboard(0)) return null
  try {
    const handle = GetClipboardData(formatId)
    if (!handle || Number(GlobalSize(handle)) < DWORD_BYTES) return null
    const pointer = GlobalLock(handle)
    if (!pointer) return null
    try {
      return koffi.decode(pointer, 'uint32')
    } finally {
      GlobalUnlock(handle)
    }
  } finally {
    CloseClipboard()
  }
}

function isMarkedPrivate() {
  if (privateFormatIds.some((formatId) => IsClipboardFormatAvailable(formatId))) return true
  return readClipboardDword(historyPermissionFormatId) === 0
}

async function readTypeAsText(item, type) {
  return item.types.includes(type) ? (await item.getType(type)).text() : ''
}

function readFilesContent() {
  const files = clipboardFiles.readFileList()
  return files ? { kind: 'files', contentKey: files.join('\n'), files } : null
}

async function readTextContent(item) {
  const text = await readTypeAsText(item, TEXT_TYPE)
  if (!isWorthKeeping(text)) return null
  return { ...detectTextKind(text), contentKey: text, text, html: await readTypeAsText(item, HTML_TYPE) }
}

async function readImageContent(item) {
  if (!item.types.includes(PNG_TYPE)) return null
  const png = Buffer.from(await (await item.getType(PNG_TYPE)).arrayBuffer())
  if (png.length === 0 || png.length > MAX_IMAGE_PNG_BYTES) return null
  const image = electron().nativeImage.createFromBuffer(png)
  if (image.isEmpty()) return null
  const { width, height } = image.getSize()
  return { kind: 'image', contentKey: hashOf(image.toBitmap()), width, height, image, png }
}

async function readClipboardContent() {
  const files = readFilesContent()
  if (files) return files
  const [item] = await electron().clipboard.read()
  if (!item) return null
  return (await readTextContent(item)) ?? (await readImageContent(item))
}

function thumbnailOf(image) {
  const { width, height } = image.getSize()
  const scale = Math.min(1, THUMBNAIL_MAX_WIDTH / width, THUMBNAIL_MAX_HEIGHT / height)
  return image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'good' }).toPNG()
}

function storedVisual(data, type, origin = 'clipboard', fit = 'cover') {
  const blob = data ? store.putBlob(data) : null
  return blob ? { blob, type, origin, fit } : null
}

function imageBlobs(content) {
  const { image, png, ...rest } = content
  if (findSameContent(entries, content)) return rest
  const payloadBlob = store.putBlob(png)
  if (!payloadBlob) return null
  return { ...rest, payload: { blob: payloadBlob }, visual: storedVisual(thumbnailOf(image), PNG_TYPE) }
}

async function fileIconVisual(files) {
  try {
    const icon = await electron().app.getFileIcon(files[0], { size: 'large' })
    return icon.isEmpty() ? null : storedVisual(icon.toPNG(), PNG_TYPE)
  } catch {
    return null
  }
}

async function withVisual(content) {
  if (content.kind === 'image') return imageBlobs(content)
  if (content.kind === 'files' && !findSameContent(entries, content)) return { ...content, visual: await fileIconVisual(content.files) }
  return content
}

async function readSourceSafely() {
  try {
    return await readClipboardSource()
  } catch (e) {
    console.error('[clipboardHistory] source error:', e.message)
    return null
  }
}

function isPrivateContent(content, source) {
  if (source && isExcludedApp(source.exeName)) return true
  return typeof content.text === 'string' && looksSecret(content.text)
}

function rememberSource(source) {
  if (source) apps = { ...apps, [source.appKey]: { name: source.name, icon: source.icon } }
}

function remember(content, source) {
  rememberSource(source)
  entries = addEntry(entries, { ...content, id: newEntryId(), copiedAt: Date.now(), pinned: false, inHistory: true, appKey: source?.appKey ?? null })
  changed()
  return entries[0]
}

function hasWebsitePreview(entry) {
  return entry.visual?.origin === 'website' && Boolean(entry.page)
}

function wantsWebsitePreview(entry) {
  if (entry.kind !== 'link' || !prefs.websitePreviews || hasWebsitePreview(entry)) return false
  return !previewsLoading.has(entry.id) && canFetchPreview(entry.text.trim())
}

async function loadWebsitePreview({ id, text }) {
  previewsLoading.add(id)
  try {
    const { picture, page } = await fetchWebsitePreview(text.trim())
    const entry = findEntry(entries, id)
    if (!entry) return
    entries = setPage(entries, id, page)
    const visual = picture && !(picture.fit === 'icon' && entry.visual) ? storedVisual(picture.data, picture.type, 'website', picture.fit) : null
    if (visual) entries = setVisual(entries, id, visual)
    changed()
  } catch (e) {
    console.error('[clipboardHistory] website preview failed:', e.message)
  } finally {
    previewsLoading.delete(id)
  }
}

function wantsImageText(entry) {
  return entry?.kind === 'image' && typeof entry.imageText !== 'string' && !imageTextsLoading.has(entry.id)
}

async function readAndKeepImageText(id, png) {
  try {
    const text = await readTextInImage(png)
    if (!findEntry(entries, id)) return
    entries = setImageText(entries, id, text ?? '')
    changed()
  } catch (e) {
    console.error('[clipboardHistory] image text failed:', e.message)
  } finally {
    imageTextsLoading.delete(id)
  }
}

function loadImageText(id) {
  const pending = imageTextsLoading.get(id)
  if (pending) return pending
  const entry = findEntry(entries, id)
  const png = wantsImageText(entry) ? store.readBlob(entry.payload?.blob) : null
  if (!png) return Promise.resolve()
  const loading = readAndKeepImageText(id, png)
  imageTextsLoading.set(id, loading)
  return loading
}

async function imageTextFor(id) {
  await loadImageText(id)
  const entry = findEntry(entries, id)
  return entry?.kind === 'image' ? entry.imageText ?? '' : ''
}

function currentClipboardImageId() {
  if (GetClipboardSequenceNumber() !== clipboardShows.sequence) return null
  const entry = findEntry(entries, clipboardShows.id)
  return entry?.kind === 'image' ? entry.id : null
}

function noteClipboardWrittenByAlpine(id) {
  lastSequence = GetClipboardSequenceNumber()
  clipboardShows = { sequence: lastSequence, id }
  return lastSequence
}

function writeTextOutsideHistory(text) {
  electron().clipboard.writeText(text)
  return noteClipboardWrittenByAlpine(null)
}

async function putImageBackUnlessReplaced(id, expectedSequence) {
  if (GetClipboardSequenceNumber() !== expectedSequence) return
  const entry = findEntry(entries, id)
  const item = entry?.kind === 'image' ? clipboardItemFor(entry) : null
  if (!item) return
  await electron().clipboard.write([item])
  noteClipboardWrittenByAlpine(id)
}

async function recordClipboardChange() {
  const sequence = GetClipboardSequenceNumber()
  if (reading || sequence === lastSequence) return
  lastSequence = sequence
  reading = true
  const isFirstRead = firstRead
  firstRead = false
  clipboardShows = { sequence, id: null }
  try {
    if (isMarkedPrivate()) return
    const source = await readSourceSafely()
    const content = await readClipboardContent()
    if (!content || isPrivateContent(content, source)) return
    const known = findSameContent(entries, content)
    if (isFirstRead && known) {
      clipboardShows = { sequence, id: known.id }
      return
    }
    const stored = await withVisual(content)
    if (!stored) return
    const entry = remember(stored, source)
    clipboardShows = { sequence, id: entry.id }
    if (wantsWebsitePreview(entry)) loadWebsitePreview(entry)
    if (wantsImageText(entry)) loadImageText(entry.id)
  } catch (e) {
    console.error('[clipboardHistory] read error:', e.message)
  } finally {
    reading = false
  }
}

function snapshot() {
  return historySnapshot(entries, apps)
}

function publish() {
  if (broadcast) broadcast(CHANGED_CHANNEL, snapshot())
}

function keptEntries() {
  return lastRemoved ? [...entries, ...lastRemoved.items.map(({ entry }) => entry)] : entries
}

function saveNow() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  const kept = keptEntries()
  apps = referencedApps(kept, apps)
  store.save({ entries, apps })
  store.retainBlobs(blobIdsOf(kept))
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
}

function changed() {
  publish()
  scheduleSave()
}

function pruneOldEntries() {
  const kept = pruneExpired(entries, Date.now(), retentionMs(prefs.retention))
  if (kept.length === entries.length) return
  entries = kept
  changed()
}

function visualOf(id) {
  const visual = findEntry(entries, id)?.visual
  const data = visual ? store.readBlob(visual.blob) : null
  return data ? `data:${visual.type};base64,${data.toString('base64')}` : null
}

function pictureOf(id) {
  const entry = findEntry(entries, id)
  if (entry?.kind !== 'image') return visualOf(id)
  const png = store.readBlob(entry.payload?.blob)
  return png ? `data:${PNG_TYPE};base64,${png.toString('base64')}` : visualOf(id)
}

function ownerWindowOf(sender) {
  const window = electron().BrowserWindow.fromWebContents(sender)
  return window ? window.getNativeWindowHandle().readUInt32LE(0) : 0
}

function clipboardItemFor(entry) {
  const { ClipboardItem } = electron()
  if (entry.kind === 'image') {
    const png = store.readBlob(entry.payload?.blob)
    return png ? new ClipboardItem({ [PNG_TYPE]: new Blob([png], { type: PNG_TYPE }) }) : null
  }
  return new ClipboardItem(entry.html ? { [TEXT_TYPE]: entry.text, [HTML_TYPE]: entry.html } : { [TEXT_TYPE]: entry.text })
}

function restoreImageText(id) {
  const entry = findEntry(entries, id)
  if (entry?.kind !== 'image' || !entry.imageText) return { ok: false }
  electron().clipboard.writeText(entry.imageText)
  return { ok: true }
}

async function restore(sender, id) {
  const entry = findEntry(entries, id)
  if (!entry) return { ok: false }
  try {
    if (entry.kind === 'files') return { ok: clipboardFiles.writeFileList(entry.files, ownerWindowOf(sender)) }
    const item = clipboardItemFor(entry)
    if (!item) return { ok: false }
    await electron().clipboard.write([item])
    return { ok: true }
  } catch (e) {
    console.error('[clipboardHistory] restore error:', e.message)
    return { ok: false }
  }
}

function clearSystemClipboard() {
  try {
    electron().clipboard.clear()
    noteClipboardWrittenByAlpine(null)
  } catch (e) {
    console.error('[clipboardHistory] clear error:', e.message)
  }
}

function forgetLastRemoved() {
  if (lastRemoved) clearTimeout(lastRemoved.timer)
  lastRemoved = null
}

function rememberRemoved(items, hiddenIds = []) {
  forgetLastRemoved()
  const timer = setTimeout(() => {
    lastRemoved = null
    scheduleSave()
  }, UNDO_REMOVE_MS)
  lastRemoved = { items, hiddenIds, timer }
}

function remove(id, options) {
  const includePinned = options?.includePinned === true
  const index = entries.findIndex((entry) => entry.id === id)
  if (index >= 0) {
    const target = entries[index]
    if (target.pinned && !includePinned) {
      if (target.inHistory !== false) rememberRemoved([], [id])
    } else {
      rememberRemoved([{ entry: target, index }])
    }
  }
  entries = removeEntry(entries, id, { includePinned })
  changed()
  return snapshot()
}

function undoRemove() {
  const removed = lastRemoved
  forgetLastRemoved()
  if (!removed) return { id: null }
  const restored = restoreEntries(entries, removed.items, removed.hiddenIds)
  if (restored === entries) return { id: null }
  entries = restored
  changed()
  const restoredIds = [...removed.items.map(({ entry }) => entry.id), ...removed.hiddenIds]
  const firstId = restoredIds.find((id) => findEntry(restored, id)) ?? null
  return { id: firstId }
}

function pin(id, pinned) {
  entries = setPinned(entries, id, pinned)
  changed()
  return snapshot()
}

function clear() {
  const removed = entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => !entry.pinned)
  const hiddenIds = entries.filter((entry) => entry.pinned && entry.inHistory !== false).map((entry) => entry.id)
  if (removed.length > 0 || hiddenIds.length > 0) rememberRemoved(removed, hiddenIds)
  else forgetLastRemoved()
  entries = clearUnpinned(entries)
  clearSystemClipboard()
  changed()
  return snapshot()
}

function setPrefs(partial) {
  const next = mergeClipboardPrefs(prefs, partial)
  if (Object.keys(next).every((key) => next[key] === prefs[key])) return prefs
  prefs = next
  writeClipboardPrefs(userDataPath(PREFS_FILE_NAME), prefs)
  if (broadcast) broadcast(PREFS_CHANGED_CHANNEL, prefs)
  pruneOldEntries()
  return prefs
}

function openStore() {
  if (!canSeal()) return createMemoryHistoryStore()
  return createSealedHistoryStore({
    directory: () => userDataPath(HISTORY_DIRECTORY_NAME),
    log: (message) => console.error(`[clipboardHistory] ${message}`),
  })
}

function loadHistory() {
  const loaded = store.load()
  if (!loaded) return
  entries = pruneExpired(loaded.entries, Date.now(), retentionMs(prefs.retention))
  apps = loaded.apps
  store.retainBlobs(blobIdsOf(entries))
  dropGenericIcons()
}

async function dropGenericIcons() {
  try {
    const loadedApps = apps
    const cleaned = await withoutGenericIcons(loadedApps)
    const untouchedSinceLoad = Object.entries(cleaned).filter(([appKey]) => apps[appKey] === loadedApps[appKey])
    apps = { ...apps, ...Object.fromEntries(untouchedSinceLoad) }
    changed()
  } catch (e) {
    console.error('[clipboardHistory] icon cleanup failed:', e.message)
  }
}

function flushOnQuit() {
  const hadRemoved = Boolean(lastRemoved)
  forgetLastRemoved()
  if (saveTimer || hadRemoved) saveNow()
}

module.exports = {
  currentClipboardImageId,
  imageTextFor,
  writeTextOutsideHistory,
  putImageBackUnlessReplaced,
  handlers: {
    'clipboard/history-get': () => snapshot(),
    'clipboard/history-visual': (_event, id) => visualOf(id),
    'clipboard/history-picture': (_event, id) => pictureOf(id),
    'clipboard/history-restore': (event, id) => restore(event.sender, id),
    'clipboard/history-restore-image-text': (_event, id) => restoreImageText(id),
    'clipboard/history-read-image-text': (_event, id) => {
      loadImageText(id)
    },
    'clipboard/history-remove': (_event, id, options) => remove(id, options),
    'clipboard/history-undo-remove': () => undoRemove(),
    'clipboard/history-pin': (_event, id, pinned) => pin(id, pinned),
    'clipboard/history-clear': () => clear(),
    'clipboard/prefs-get': () => prefs,
    'clipboard/prefs-set': (_event, partial) => setPrefs(partial),
  },
  start(broadcastToWindows) {
    broadcast = broadcastToWindows
    privateFormatIds = PRIVATE_FORMAT_NAMES.map((name) => RegisterClipboardFormatW(name)).filter(Boolean)
    historyPermissionFormatId = RegisterClipboardFormatW(HISTORY_PERMISSION_FORMAT_NAME)
    prefs = readClipboardPrefs(userDataPath(PREFS_FILE_NAME))
    store = openStore()
    loadHistory()
    electron().app.on('will-quit', flushOnQuit)
    recordClipboardChange()
    setInterval(recordClipboardChange, POLL_INTERVAL_MS)
    setInterval(pruneOldEntries, PRUNE_INTERVAL_MS).unref?.()
  },
}
