import { describe, it, expect } from 'vitest'
import clipboardHistoryList from './clipboardHistoryList.js'

const {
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
  pruneExpired,
  isWorthKeeping,
  summarizeEntries,
  historySnapshot,
  blobIdsOf,
} = clipboardHistoryList

function textEntry(id, text, extra = {}) {
  return { id, kind: 'text', contentKey: text, text, copiedAt: 1, pinned: false, appKey: null, visual: null, ...extra }
}

function imageEntry(id, key, extra = {}) {
  return { id, kind: 'image', contentKey: key, width: 10, height: 20, copiedAt: 1, pinned: false, appKey: null, visual: { blob: `thumb-${id}`, type: 'image/png' }, payload: { blob: `png-${id}` }, ...extra }
}

describe('addEntry', () => {
  it('puts the newest copy first', () => {
    const entries = addEntry([textEntry('1', 'first')], textEntry('2', 'second'))
    expect(entries.map((entry) => entry.id)).toEqual(['2', '1'])
  })

  it('moves a repeated copy to the top and keeps its id, pin and picture', () => {
    const earlier = textEntry('1', 'same', { pinned: true, inHistory: false, appKey: 'chrome', visual: { blob: 'shot', type: 'image/jpeg' } })
    const entries = addEntry([textEntry('2', 'other'), earlier], textEntry('3', 'same', { copiedAt: 9 }))
    expect(entries.map((entry) => entry.id)).toEqual(['1', '2'])
    expect(entries[0]).toMatchObject({ copiedAt: 9, pinned: true, inHistory: true, appKey: 'chrome', visual: { blob: 'shot' } })
  })

  it('takes the source and picture of the repeated copy when it has them', () => {
    const earlier = textEntry('1', 'same', { appKey: 'chrome', visual: { blob: 'old', type: 'image/jpeg' } })
    const [entry] = addEntry([earlier], textEntry('2', 'same', { appKey: 'edge', visual: { blob: 'new', type: 'image/jpeg' } }))
    expect(entry).toMatchObject({ id: '1', appKey: 'edge', visual: { blob: 'new' } })
  })

  it('keeps a text, an image and a file list with the same key apart', () => {
    const files = { id: '3', kind: 'files', contentKey: 'same', files: ['C:\\a.txt'], copiedAt: 1 }
    expect(addEntry(addEntry([textEntry('1', 'same')], imageEntry('2', 'same')), files)).toHaveLength(3)
  })

  it('drops the oldest copy once the history is full, but never a pinned one', () => {
    let entries = [textEntry('pinned', 'keep me', { pinned: true })]
    for (let index = 0; index <= MAX_ENTRIES; index++) entries = addEntry(entries, textEntry(String(index), `text ${index}`))
    expect(entries.filter((entry) => !entry.pinned)).toHaveLength(MAX_ENTRIES)
    expect(findEntry(entries, '0')).toBeNull()
    expect(findEntry(entries, 'pinned')).not.toBeNull()
    expect(entries[0].id).toBe(String(MAX_ENTRIES))
  })

  it('keeps fewer images than other copies', () => {
    let entries = []
    for (let index = 0; index <= MAX_IMAGE_ENTRIES; index++) entries = addEntry(entries, imageEntry(String(index), `image ${index}`))
    entries = addEntry(entries, textEntry('text', 'a text'))
    expect(entries.filter((entry) => entry.kind === 'image')).toHaveLength(MAX_IMAGE_ENTRIES)
    expect(findEntry(entries, '0')).toBeNull()
    expect(findEntry(entries, 'text')).not.toBeNull()
  })
})

describe('findSameContent', () => {
  it('finds an earlier copy of the same content', () => {
    const entries = [textEntry('1', 'a'), imageEntry('2', 'k')]
    expect(findSameContent(entries, { kind: 'link', contentKey: 'a' })?.id).toBe('1')
    expect(findSameContent(entries, { kind: 'image', contentKey: 'a' })).toBeNull()
  })
})

describe('removing, clearing and pinning', () => {
  it('removes only the entry with that id', () => {
    const entries = removeEntry([textEntry('1', 'a'), textEntry('2', 'b')], '1')
    expect(entries.map((entry) => entry.id)).toEqual(['2'])
    expect(findEntry(entries, '2')?.text).toBe('b')
  })

  it('keeps a pinned copy in favorites when deleted from history, and removes it when includePinned is set', () => {
    const pinned = textEntry('1', 'a', { pinned: true })
    const afterHistoryDelete = removeEntry([pinned, textEntry('2', 'b')], '1')
    expect(afterHistoryDelete.map((entry) => entry.id)).toEqual(['1', '2'])
    expect(afterHistoryDelete[0]).toMatchObject({ pinned: true, inHistory: false })
    expect(removeEntry(afterHistoryDelete, '1', { includePinned: true }).map((entry) => entry.id)).toEqual(['2'])
  })

  it('clears everything except the pinned copies and hides them from history', () => {
    const entries = clearUnpinned([textEntry('1', 'a', { pinned: true }), textEntry('2', 'b')])
    expect(entries.map((entry) => entry.id)).toEqual(['1'])
    expect(entries[0]).toMatchObject({ pinned: true, inHistory: false })
  })

  it('pins and unpins one entry, dropping an unpinned favorite-only entry', () => {
    const pinned = setPinned([textEntry('1', 'a'), textEntry('2', 'b')], '2', true)
    expect(pinned.map((entry) => entry.pinned)).toEqual([false, true])
    expect(setPinned(pinned, '2', false)[1].pinned).toBe(false)
    expect(setPinned([textEntry('1', 'a', { pinned: true, inHistory: false })], '1', false)).toEqual([])
  })
})

describe('setVisual', () => {
  it('gives one entry a new picture and leaves the others alone', () => {
    const entries = setVisual([textEntry('1', 'a'), textEntry('2', 'b')], '2', { blob: 'og', type: 'image/jpeg', origin: 'website' })
    expect(entries.map((entry) => entry.visual?.blob ?? null)).toEqual([null, 'og'])
  })
})

describe('pruneExpired', () => {
  it('drops copies older than the limit and keeps pinned ones however old', () => {
    const entries = [
      textEntry('new', 'a', { copiedAt: 900 }),
      textEntry('old', 'b', { copiedAt: 100 }),
      textEntry('old-pinned', 'c', { copiedAt: 100, pinned: true }),
    ]
    expect(pruneExpired(entries, 1000, 500).map((entry) => entry.id)).toEqual(['new', 'old-pinned'])
    expect(pruneExpired(entries, 1000, Infinity)).toHaveLength(3)
  })
})

describe('isWorthKeeping', () => {
  it('skips empty and whitespace-only text', () => {
    expect(isWorthKeeping('')).toBe(false)
    expect(isWorthKeeping('  \r\n\t')).toBe(false)
    expect(isWorthKeeping(' hello ')).toBe(true)
  })
})

describe('restoreEntry', () => {
  it('puts a deleted entry back where it was', () => {
    const entries = [textEntry('1', 'a'), textEntry('3', 'c')]
    expect(restoreEntry(entries, textEntry('2', 'b'), 1).map((entry) => entry.id)).toEqual(['1', '2', '3'])
    expect(restoreEntry(entries, textEntry('2', 'b'), 9).map((entry) => entry.id)).toEqual(['1', '3', '2'])
  })

  it('leaves the list alone when the same content was copied again meanwhile', () => {
    const entries = [textEntry('4', 'b')]
    expect(restoreEntry(entries, textEntry('2', 'b'), 0)).toBe(entries)
  })
})

describe('restoreEntries', () => {
  it('puts cleared entries back in their original places and restores hidden pinned ones to history', () => {
    const pinned = textEntry('2', 'keep', { pinned: true, inHistory: false })
    const olderFavorite = textEntry('5', 'stay-favorite-only', { pinned: true, inHistory: false })
    const removed = [
      { entry: textEntry('1', 'first'), index: 0 },
      { entry: textEntry('3', 'third'), index: 2 },
      { entry: textEntry('4', 'fourth'), index: 3 },
    ]
    const restored = restoreEntries([pinned, olderFavorite], removed, ['2'])
    expect(restored.map((entry) => entry.id)).toEqual(['1', '2', '3', '4', '5'])
    expect(restored[1].inHistory).toBe(true)
    expect(restored[4].inHistory).toBe(false)
  })

  it('skips entries copied again meanwhile and keeps restoring the rest', () => {
    const entries = [textEntry('9', 'first')]
    const removed = [
      { entry: textEntry('1', 'first'), index: 0 },
      { entry: textEntry('2', 'second'), index: 1 },
    ]
    expect(restoreEntries(entries, removed).map((entry) => entry.id)).toEqual(['9', '2'])
  })

  it('returns the same list when nothing can be restored', () => {
    const entries = [textEntry('9', 'first')]
    expect(restoreEntries(entries, [{ entry: textEntry('1', 'first'), index: 0 }])).toBe(entries)
  })
})

describe('summarizeEntries', () => {
  it('sends a shortened preview of long text and leaves out rich formats', () => {
    const entry = { ...textEntry('1', 'x'.repeat(5000)), html: '<b>x</b>' }
    const [summary] = summarizeEntries([entry])
    expect(summary.text).toHaveLength(2000)
    expect(summary).not.toHaveProperty('html')
  })

  it('counts characters, words and lines of the whole text, not just the preview', () => {
    const [summary] = summarizeEntries([textEntry('1', `${'word '.repeat(1000)}\nlast line\n`)])
    expect(summary.counts).toEqual({ characters: 5011, words: 1002, lines: 2 })
  })

  it('sends the page title and description of a link, and the channels of a colour', () => {
    const link = { ...textEntry('1', 'https://dock.cool', { kind: 'link', host: 'dock.cool', path: '' }), page: { title: 'Cooldock', description: 'A second Dock' } }
    const bare = textEntry('2', 'https://example.com', { kind: 'link', host: 'example.com', path: '' })
    const color = textEntry('3', 'rgb(0, 128, 255)', { kind: 'color', darkText: false })
    const [linkSummary, bareSummary, colorSummary] = summarizeEntries([link, bare, color])
    expect(linkSummary).toMatchObject({ title: 'Cooldock', description: 'A second Dock' })
    expect(bareSummary).toMatchObject({ title: null, description: null })
    expect(colorSummary.channels).toEqual([0, 128, 255])
  })

  it('sends an image as its size and picture key, never the picture or the full image', () => {
    const [summary] = summarizeEntries([imageEntry('2', 'k')])
    expect(summary).toEqual({ id: '2', kind: 'image', copiedAt: 1, pinned: false, inHistory: true, appKey: null, visual: 'thumb-2', width: 10, height: 20, imageText: null })
    expect(summarizeEntries([imageEntry('3', 'k', { imageText: 'Invoice 42' })])[0].imageText).toBe('Invoice 42')
  })

  it('sends links, colours and file lists with what their cards show', () => {
    const link = textEntry('1', 'https://alpineshell.com/docs', { kind: 'link', host: 'alpineshell.com', path: '/docs' })
    const color = textEntry('2', ' #0080FF ', { kind: 'color', darkText: false })
    const files = { id: '3', kind: 'files', contentKey: 'k', files: Array.from({ length: 30 }, (_, index) => `C:\\f${index}.txt`), copiedAt: 1 }
    const [linkSummary, colorSummary, filesSummary] = summarizeEntries([link, color, files])
    expect(linkSummary).toMatchObject({ kind: 'link', text: 'https://alpineshell.com/docs', host: 'alpineshell.com', path: '/docs', previewFit: 'cover' })
    const iconLink = { ...link, visual: { blob: 'icon', type: 'image/png', origin: 'website', fit: 'icon' } }
    expect(summarizeEntries([iconLink])[0].previewFit).toBe('icon')
    expect(colorSummary).toMatchObject({ kind: 'color', text: '#0080FF', darkText: false })
    expect(filesSummary.files).toHaveLength(20)
    expect(filesSummary.fileCount).toBe(30)
  })
})

describe('historySnapshot and blobIdsOf', () => {
  it('sends only the apps the copies came from', () => {
    const apps = { chrome: { name: 'Chrome', icon: null }, code: { name: 'Code', icon: null } }
    const snapshot = historySnapshot([textEntry('1', 'a', { appKey: 'chrome' }), textEntry('2', 'b')], apps)
    expect(snapshot.apps).toEqual({ chrome: apps.chrome })
    expect(snapshot.entries).toHaveLength(2)
  })

  it('lists every picture and image the history still needs', () => {
    expect([...blobIdsOf([imageEntry('1', 'k'), textEntry('2', 'a')])].sort()).toEqual(['png-1', 'thumb-1'])
  })
})
