import { describe, it, expect } from 'vitest'
import { copiedAgo, fileNameOf, filesTitle } from './clipboardCardText'

const NOW = new Date(2026, 11, 1, 15, 30).getTime()
const MINUTE_MS = 60_000

describe('copiedAgo', () => {
  it('counts minutes and hours on the same day', () => {
    expect(copiedAgo(NOW - 20_000, NOW)).toBe('Just now')
    expect(copiedAgo(NOW - 23 * MINUTE_MS, NOW)).toBe('23 min ago')
    expect(copiedAgo(NOW - 3 * 60 * MINUTE_MS, NOW)).toBe('3 h ago')
  })

  it('says Yesterday for the day before, even when it was less than a day ago', () => {
    expect(copiedAgo(new Date(2026, 10, 30, 23, 0).getTime(), NOW)).toBe('Yesterday')
    expect(copiedAgo(new Date(2026, 10, 30, 8, 0).getTime(), NOW)).toBe('Yesterday')
  })

  it('counts days for the last week and shows a date after that', () => {
    expect(copiedAgo(new Date(2026, 10, 27, 12, 0).getTime(), NOW)).toBe('4 days ago')
    expect(copiedAgo(new Date(2026, 10, 2, 12, 0).getTime(), NOW)).toBe(new Date(2026, 10, 2).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))
  })

  it('treats a copy from the future as just now', () => {
    expect(copiedAgo(NOW + MINUTE_MS, NOW)).toBe('Just now')
  })
})

describe('file names', () => {
  it('takes the last part of a Windows path', () => {
    expect(fileNameOf('C:\\Users\\sam\\Documents\\Q4-report.pdf')).toBe('Q4-report.pdf')
    expect(fileNameOf('C:\\Users\\sam\\Pictures\\')).toBe('Pictures')
  })

  it('titles a file list by its first file and how many more there are', () => {
    expect(filesTitle(['C:\\a.pdf', 'C:\\b.xlsx'], 5)).toEqual({ name: 'a.pdf', more: 4 })
    expect(filesTitle(['C:\\a.pdf'], 1)).toEqual({ name: 'a.pdf', more: 0 })
  })
})
