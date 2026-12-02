const crypto = require('crypto')
const path = require('path')
const koffi = require('koffi')
const {
  addEntry,
  removeEntry,
  clearUnpinned,
  findEntry,
  findSameContent,
  setPinned,
  setVisual,
  pruneExpired,
  isWorthKeeping,
  historySnapshot,
  referencedApps,
  blobIdsOf,
} = require('./clipboardHistoryList')
const { canFetchPreview } = require('./linkPreviewPolicy')
const { fetchWebsitePreview } = require('./linkPreviewFetch')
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
let reading = false
let firstRead = true
let saveTimer = null
let privateFormatIds = []
const previewsLoading = new Set()
let historyPermissionFormatId = 0
let broadcast = null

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
  entries = addEntry(entries, { ...content, id: newEntryId(), copiedAt: Date.now(), pinned: false, appKey: source?.appKey ?? null })
  changed()
  return entries[0]
}

function wantsWebsitePreview(entry) {
  if (entry.kind !== 'link' || !prefs.websitePreviews || entry.visual?.origin === 'website') return false
  return !previewsLoading.has(entry.id) && canFetchPreview(entry.text.trim())
}

async function loadWebsitePreview({ id, text }) {
  previewsLoading.add(id)
  try {
    const image = await fetchWebsitePreview(text.trim())
    const entry = findEntry(entries, id)
    if (!image || !entry || (image.fit === 'icon' && entry.visual)) return
    const visual = storedVisual(image.data, image.type, 'website', image.fit)
    if (!visual) return
    entries = setVisual(entries, id, visual)
    changed()
  } catch (e) {
    console.error('[clipboardHistory] website preview failed:', e.message)
  } finally {
    previewsLoading.delete(id)
  }
}

async function recordClipboardChange() {
  const sequence = GetClipboardSequenceNumber()
  if (reading || sequence === lastSequence) return
  lastSequence = sequence
  reading = true
  const isFirstRead = firstRead
  firstRead = false
  try {
    if (isMarkedPrivate()) return
    const source = await readSourceSafely()
    const content = await readClipboardContent()
    if (!content || isPrivateContent(content, source)) return
    if (isFirstRead && findSameContent(entries, content)) return
    const stored = await withVisual(content)
    if (!stored) return
    const entry = remember(stored, source)
    if (wantsWebsitePreview(entry)) loadWebsitePreview(entry)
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

function saveNow() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  apps = referencedApps(entries, apps)
  store.save({ entries, apps })
  store.retainBlobs(blobIdsOf(entries))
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

function remove(id) {
  entries = removeEntry(entries, id)
  changed()
  return snapshot()
}

function pin(id, pinned) {
  entries = setPinned(entries, id, pinned)
  changed()
  return snapshot()
}

function clear() {
  entries = clearUnpinned(entries)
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
  if (saveTimer) saveNow()
}

module.exports = {
  handlers: {
    'clipboard/history-get': () => snapshot(),
    'clipboard/history-visual': (_event, id) => visualOf(id),
    'clipboard/history-restore': (event, id) => restore(event.sender, id),
    'clipboard/history-remove': (_event, id) => remove(id),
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
