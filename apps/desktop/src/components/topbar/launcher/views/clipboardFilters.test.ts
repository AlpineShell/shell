import { describe, it, expect } from 'vitest'
import { availableFilter, clipboardFilterChips, entriesForFilter, matchesClipboardQuery, steppedFilter } from './clipboardFilters'

const BASE = { copiedAt: 1, pinned: false, appKey: null, visual: null }

function text(id: string, value: string, extra: Partial<ClipboardHistoryEntryBase> = {}): ClipboardHistoryEntry {
  return { ...BASE, id, kind: 'text', text: value, counts: { characters: value.length, words: 1, lines: 1 }, ...extra }
}

function color(id: string, value: string): ClipboardHistoryEntry {
  return { ...BASE, id, kind: 'color', text: value, darkText: false, channels: null }
}

function files(id: string, paths: string[]): ClipboardHistoryEntry {
  return { ...BASE, id, kind: 'files', files: paths, fileCount: paths.length }
}

const APPS: Record<string, ClipboardSourceApp> = { figma: { name: 'Figma', icon: null } }

describe('clipboardFilterChips', () => {
  it('shows History and only the kinds that are in the history, in a fixed order, with counts', () => {
    const chips = clipboardFilterChips([text('1', 'a'), color('2', '#fff'), color('3', '#000'), files('4', ['C:\\a.pdf'])])
    expect(chips).toEqual([
      { id: 'history', label: 'History', count: 4 },
      { id: 'colors', label: 'Colors', count: 2 },
      { id: 'files', label: 'Files', count: 1 },
      { id: 'texts', label: 'Texts', count: 1 },
    ])
  })

  it('puts Pinned first while anything is pinned', () => {
    const chips = clipboardFilterChips([text('1', 'a', { pinned: true }), text('2', 'b')])
    expect(chips.map((chip) => chip.id)).toEqual(['pinned', 'history', 'texts'])
    expect(chips[0].count).toBe(1)
  })

  it('keeps cleared favorites in Pinned without counting them in History or type chips', () => {
    const clearedFavorite = text('1', 'a', { pinned: true, inHistory: false })
    const chips = clipboardFilterChips([clearedFavorite])
    expect(chips).toEqual([
      { id: 'pinned', label: 'Pinned', count: 1 },
      { id: 'history', label: 'History', count: 0 },
    ])
    expect(entriesForFilter([clearedFavorite], 'history')).toEqual([])
    expect(entriesForFilter([clearedFavorite], 'texts')).toEqual([])
    expect(entriesForFilter([clearedFavorite], 'pinned').map((entry) => entry.id)).toEqual(['1'])
    expect(availableFilter('history', chips, false)).toBe('history')
    expect(availableFilter('history', chips, true)).toBe('pinned')
  })
})

describe('filters', () => {
  const entries = [text('1', 'a', { pinned: true }), color('2', '#fff'), files('3', ['C:\\a.pdf'])]

  it('shows the entries of the chosen chip', () => {
    expect(entriesForFilter(entries, 'history')).toHaveLength(3)
    expect(entriesForFilter(entries, 'pinned').map((entry) => entry.id)).toEqual(['1'])
    expect(entriesForFilter(entries, 'colors').map((entry) => entry.id)).toEqual(['2'])
    expect(entriesForFilter(entries, 'code')).toEqual([])
  })

  it('goes back to History when the chosen chip is gone', () => {
    const chips = clipboardFilterChips(entries)
    expect(availableFilter('colors', chips)).toBe('colors')
    expect(availableFilter('images', chips)).toBe('history')
  })

  it('steps through the chips and wraps around both ends', () => {
    const chips = clipboardFilterChips(entries)
    expect(chips.map((chip) => chip.id)).toEqual(['pinned', 'history', 'colors', 'files', 'texts'])
    expect(steppedFilter(chips, 'history', 1)).toBe('colors')
    expect(steppedFilter(chips, 'texts', 1)).toBe('pinned')
    expect(steppedFilter(chips, 'pinned', -1)).toBe('texts')
  })
})

describe('matchesClipboardQuery', () => {
  it('finds copies by their text, file names and the app they came from', () => {
    expect(matchesClipboardQuery(text('1', 'Quarterly Report'), APPS, 'report')).toBe(true)
    expect(matchesClipboardQuery(files('2', ['C:\\Docs\\Invoice.pdf']), APPS, 'invoice')).toBe(true)
    expect(matchesClipboardQuery(color('3', '#0080FF'), APPS, '0080')).toBe(true)
    expect(matchesClipboardQuery({ ...color('4', '#fff'), appKey: 'figma' }, APPS, 'figma')).toBe(true)
    expect(matchesClipboardQuery(text('5', 'hello'), APPS, 'figma')).toBe(false)
    expect(matchesClipboardQuery(text('6', 'hello'), APPS, '   ')).toBe(true)
  })

  it('finds an image by the text read from it', () => {
    const image = (imageText: string | null): ClipboardHistoryEntry => ({ ...BASE, id: '7', kind: 'image', width: 10, height: 10, imageText })
    expect(matchesClipboardQuery(image('Invoice 2026-114'), APPS, 'invoice')).toBe(true)
    expect(matchesClipboardQuery(image(null), APPS, 'invoice')).toBe(false)
  })
})
