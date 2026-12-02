import { describe, it, expect } from 'vitest'
import clipboardKinds from './clipboardKinds.js'

const { detectTextKind } = clipboardKinds

describe('detectTextKind colours', () => {
  it('reads hex colours in every length CSS allows', () => {
    for (const text of ['#0080FF', '#08f', '#08fa', '#0080ffcc', '  #0080FF\n']) {
      expect(detectTextKind(text).kind).toBe('color')
    }
  })

  it('reads rgb and hsl colours with commas, spaces and alpha', () => {
    for (const text of ['rgb(0, 128, 255)', 'rgba(0,128,255,0.5)', 'rgb(0 128 255 / 50%)', 'hsl(210, 100%, 50%)', 'hsla(210deg 100% 50% / .4)']) {
      expect(detectTextKind(text).kind).toBe('color')
    }
  })

  it('refuses values out of range and hex of the wrong length', () => {
    for (const text of ['rgb(300, 0, 0)', 'hsl(10, 120%, 50%)', '#12345', '#ggg', 'a #0080FF b']) {
      expect(detectTextKind(text).kind).not.toBe('color')
    }
  })

  it('picks dark text on light colours and light text on dark ones', () => {
    expect(detectTextKind('#FFFF00').darkText).toBe(true)
    expect(detectTextKind('#FFFFFF').darkText).toBe(true)
    expect(detectTextKind('#0080FF').darkText).toBe(false)
    expect(detectTextKind('hsl(0, 0%, 10%)').darkText).toBe(false)
  })
})

describe('detectTextKind links', () => {
  it('splits a web address into the host without www and the rest', () => {
    expect(detectTextKind('https://www.alpineshell.com/docs/plugins?tab=api#start')).toEqual({ kind: 'link', host: 'alpineshell.com', path: '/docs/plugins?tab=api#start' })
  })

  it('leaves the path empty for the front page', () => {
    expect(detectTextKind('https://alpineshell.com/')).toEqual({ kind: 'link', host: 'alpineshell.com', path: '' })
  })

  it('treats text around an address, and other schemes, as text', () => {
    expect(detectTextKind('see https://alpineshell.com').kind).toBe('text')
    expect(detectTextKind('ftp://example.com/file').kind).toBe('text')
  })
})

describe('detectTextKind code', () => {
  it('recognises a few lines of source code', () => {
    const javascript = 'const entry = await readClipboardEntry()\nif (!entry) return\npublish(entry);'
    const python = 'def area(r):\n    return 3.14 * r * r\n'
    const json = '{\n  "name": "alpine",\n  "private": true\n}'
    expect(detectTextKind(javascript).kind).toBe('code')
    expect(detectTextKind(python).kind).toBe('code')
    expect(detectTextKind(json).kind).toBe('code')
  })

  it('keeps prose, a letter and a single line of code as text', () => {
    expect(detectTextKind('Hi Sam,\nThanks for the update.\nSee you Thursday.').kind).toBe('text')
    expect(detectTextKind('Return the book by Friday\nand bring the charger').kind).toBe('text')
    expect(detectTextKind('const x = 1;').kind).toBe('text')
  })
})
