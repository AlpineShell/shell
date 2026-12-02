import { describe, it, expect } from 'vitest'
import path from 'path'
import clipboardPrefs from './clipboardPrefs.js'

const { DEFAULT_CLIPBOARD_PREFS, mergeClipboardPrefs, toClipboardPrefs, retentionMs, readClipboardPrefs } = clipboardPrefs

const PREFS_FILE = path.resolve(path.join(path.sep, 'alpine-test', 'userData', 'clipboard-prefs.json'))
const DAY_MS = 24 * 60 * 60 * 1000

describe('clipboard prefs', () => {
  it('keeps a month, loads website previews and shows the preview panel by default', () => {
    expect(toClipboardPrefs(null)).toEqual({ retention: 'month', websitePreviews: true, showPreview: true })
    expect(DEFAULT_CLIPBOARD_PREFS).toEqual({ retention: 'month', websitePreviews: true, showPreview: true })
  })

  it('takes the valid fields of a partial change and ignores the rest', () => {
    const current = toClipboardPrefs(null)
    expect(mergeClipboardPrefs(current, { retention: 'week' })).toEqual({ retention: 'week', websitePreviews: true, showPreview: true })
    expect(mergeClipboardPrefs(current, { showPreview: false }).showPreview).toBe(false)
    expect(mergeClipboardPrefs(current, { websitePreviews: false }).websitePreviews).toBe(false)
    expect(mergeClipboardPrefs(current, { retention: 'year', websitePreviews: 'no', showPreview: 1 })).toEqual(current)
    expect(mergeClipboardPrefs(current, null)).toBe(current)
  })

  it('turns each retention into an age limit, with no limit for forever', () => {
    expect(retentionMs('day')).toBe(DAY_MS)
    expect(retentionMs('week')).toBe(7 * DAY_MS)
    expect(retentionMs('month')).toBe(30 * DAY_MS)
    expect(retentionMs('forever')).toBe(Infinity)
  })

  it('falls back to the defaults when the file is missing or broken', () => {
    const missing = { readFileSync: () => { throw new Error('ENOENT') } }
    const broken = { readFileSync: () => '{not json' }
    const saved = { readFileSync: (file) => (file === PREFS_FILE ? JSON.stringify({ retention: 'forever', websitePreviews: false }) : '') }
    expect(readClipboardPrefs(PREFS_FILE, missing)).toEqual(DEFAULT_CLIPBOARD_PREFS)
    expect(readClipboardPrefs(PREFS_FILE, broken)).toEqual(DEFAULT_CLIPBOARD_PREFS)
    expect(readClipboardPrefs(PREFS_FILE, saved)).toEqual({ retention: 'forever', websitePreviews: false, showPreview: true })
  })
})
