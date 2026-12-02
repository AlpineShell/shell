import { describe, it, expect } from 'vitest'
import linkPreviewPolicy from './linkPreviewPolicy.js'

const { isPublicWebAddress, canFetchPreview, knownPreviewImageAddress, previewImageAddress, pageIconAddress, pageTitle, pageDescription } = linkPreviewPolicy

describe('page title and description', () => {
  it('prefers the Open Graph title and falls back to the title tag', () => {
    expect(pageTitle('<title>Fallback</title><meta property="og:title" content="Cooldock &amp; widgets">')).toBe('Cooldock & widgets')
    expect(pageTitle('<title>\n  GitHub  ·  Build software\n</title>')).toBe('GitHub · Build software')
    expect(pageTitle('<p>no title</p>')).toBeNull()
  })

  it('takes the Open Graph description, then the plain one, and shortens a long one', () => {
    expect(pageDescription('<meta name="description" content="Plain"><meta property="og:description" content="Social">')).toBe('Social')
    expect(pageDescription('<meta name="description" content="Plain">')).toBe('Plain')
    const long = pageDescription(`<meta name="description" content="${'word '.repeat(200)}">`)
    expect(long).toHaveLength(400)
    expect(long.endsWith('…')).toBe(true)
    expect(pageDescription('<meta name="description" content="   ">')).toBeNull()
  })
})

describe('pageIconAddress', () => {
  const PAGE = 'https://www.figma.com/'

  it('prefers the app icon, then the largest icon, and skips SVG icons', () => {
    const html = [
      '<link rel="icon" href="/favicon-16.png" sizes="16x16">',
      '<link rel="icon" href="/favicon-96.png" sizes="96x96">',
      '<link rel="icon" type="image/svg+xml" href="/icon.svg">',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    ]
    expect(pageIconAddress(html.join(''), PAGE)).toBe('https://www.figma.com/apple-touch-icon.png')
    expect(pageIconAddress(html.slice(0, 3).join(''), PAGE)).toBe('https://www.figma.com/favicon-96.png')
  })

  it('falls back to favicon.ico when the page names no icon', () => {
    expect(pageIconAddress('<title>Figma</title>', PAGE)).toBe('https://www.figma.com/favicon.ico')
  })
})

describe('knownPreviewImageAddress', () => {
  it('takes YouTube thumbnails straight from the video id, without loading the page', () => {
    const thumbnail = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    expect(knownPreviewImageAddress('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42')).toBe(thumbnail)
    expect(knownPreviewImageAddress('https://youtu.be/dQw4w9WgXcQ')).toBe(thumbnail)
    expect(knownPreviewImageAddress('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toBe(thumbnail)
  })

  it('leaves every other page to its own preview image', () => {
    expect(knownPreviewImageAddress('https://www.youtube.com/@alpine')).toBeNull()
    expect(knownPreviewImageAddress('https://www.youtube.com/watch?v=<script>')).toBeNull()
    expect(knownPreviewImageAddress('https://alpineshell.com/')).toBeNull()
  })
})

describe('isPublicWebAddress', () => {
  it('accepts web addresses on the public internet', () => {
    expect(isPublicWebAddress('https://alpineshell.com/docs')).toBe(true)
    expect(isPublicWebAddress('http://8.8.8.8/')).toBe(true)
  })

  it('refuses local, intranet and private network addresses', () => {
    for (const address of [
      'http://localhost:5173/',
      'http://router/',
      'http://printer.local/',
      'https://wiki.corp/',
      'http://192.168.1.1/admin',
      'http://10.0.0.5/',
      'http://172.20.1.1/',
      'http://127.0.0.1:8080/',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/',
    ]) {
      expect(isPublicWebAddress(address)).toBe(false)
    }
  })

  it('refuses other schemes and addresses with credentials', () => {
    expect(isPublicWebAddress('file:///C:/secret.txt')).toBe(false)
    expect(isPublicWebAddress('ftp://example.com/')).toBe(false)
    expect(isPublicWebAddress('https://user:pass@example.com/')).toBe(false)
    expect(isPublicWebAddress('not a link')).toBe(false)
  })
})

describe('canFetchPreview', () => {
  it('fetches ordinary pages', () => {
    expect(canFetchPreview('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true)
    expect(canFetchPreview('https://github.com/AlpineShell/alpine-shell/pull/305')).toBe(true)
  })

  it('leaves links that opening could use up alone', () => {
    expect(canFetchPreview('https://example.com/reset-password?token=abc')).toBe(false)
    expect(canFetchPreview('https://example.com/auth/magic?code=123')).toBe(false)
    expect(canFetchPreview('https://example.com/account/verify/9f8e7d')).toBe(false)
    expect(canFetchPreview('https://example.com/invite/abc')).toBe(false)
    expect(canFetchPreview('https://example.com/page?session_id=1')).toBe(false)
  })
})

describe('previewImageAddress', () => {
  const PAGE = 'https://alpineshell.com/docs/plugins'

  it('finds the Open Graph image whatever the attribute order and quotes', () => {
    expect(previewImageAddress('<meta property="og:image" content="https://cdn.alpineshell.com/og.png">', PAGE)).toBe('https://cdn.alpineshell.com/og.png')
    expect(previewImageAddress("<meta content='https://cdn.alpineshell.com/og.png' property='og:image' />", PAGE)).toBe('https://cdn.alpineshell.com/og.png')
  })

  it('resolves a relative image against the page and decodes entities', () => {
    expect(previewImageAddress('<meta property="og:image" content="/img/card.png?a=1&amp;b=2">', PAGE)).toBe('https://alpineshell.com/img/card.png?a=1&b=2')
  })

  it('prefers the secure Open Graph image, then og:image, then the Twitter card, then image_src', () => {
    const html = [
      '<link rel="image_src" href="https://a.example.com/link.png">',
      '<meta name="twitter:image" content="https://a.example.com/twitter.png">',
      '<meta property="og:image" content="https://a.example.com/og.png">',
      '<meta property="og:image:secure_url" content="https://a.example.com/secure.png">',
    ]
    expect(previewImageAddress(html.join(''), PAGE)).toBe('https://a.example.com/secure.png')
    expect(previewImageAddress(html.slice(0, 3).join(''), PAGE)).toBe('https://a.example.com/og.png')
    expect(previewImageAddress(html.slice(0, 2).join(''), PAGE)).toBe('https://a.example.com/twitter.png')
    expect(previewImageAddress(html[0], PAGE)).toBe('https://a.example.com/link.png')
  })

  it('skips an image on the local network and finds none on a page without one', () => {
    expect(previewImageAddress('<meta property="og:image" content="http://192.168.1.1/x.png">', PAGE)).toBeNull()
    expect(previewImageAddress('<title>Nothing</title>', PAGE)).toBeNull()
  })
})
