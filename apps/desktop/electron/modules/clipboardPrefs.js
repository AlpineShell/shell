const fs = require('fs')
const path = require('path')

const DAY_MS = 24 * 60 * 60 * 1000
const RETENTION_DAYS = { day: 1, week: 7, month: 30, forever: null }
const DEFAULT_CLIPBOARD_PREFS = Object.freeze({ retention: 'month', websitePreviews: true, showPreview: true })

function isRetention(value) {
  return typeof value === 'string' && Object.hasOwn(RETENTION_DAYS, value)
}

function mergeClipboardPrefs(current, partial) {
  if (!partial || typeof partial !== 'object') return current
  return {
    retention: isRetention(partial.retention) ? partial.retention : current.retention,
    websitePreviews: typeof partial.websitePreviews === 'boolean' ? partial.websitePreviews : current.websitePreviews,
    showPreview: typeof partial.showPreview === 'boolean' ? partial.showPreview : current.showPreview,
  }
}

function toClipboardPrefs(raw) {
  return mergeClipboardPrefs(DEFAULT_CLIPBOARD_PREFS, raw)
}

function retentionMs(retention) {
  const days = RETENTION_DAYS[retention]
  return typeof days === 'number' ? days * DAY_MS : Infinity
}

function readClipboardPrefs(filePath, fileSystem = fs) {
  try {
    return toClipboardPrefs(JSON.parse(fileSystem.readFileSync(filePath, 'utf8')))
  } catch {
    return toClipboardPrefs(null)
  }
}

function writeClipboardPrefs(filePath, prefs, fileSystem = fs) {
  try {
    fileSystem.mkdirSync(path.dirname(filePath), { recursive: true })
    fileSystem.writeFileSync(filePath, JSON.stringify(prefs, null, 2))
  } catch (e) {
    console.error('[clipboardPrefs] save error:', e.message)
  }
}

module.exports = { DEFAULT_CLIPBOARD_PREFS, mergeClipboardPrefs, toClipboardPrefs, retentionMs, readClipboardPrefs, writeClipboardPrefs }
