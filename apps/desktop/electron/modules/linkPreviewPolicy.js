const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.lan', '.internal', '.intranet', '.home', '.corp', '.test', '.invalid']
const SINGLE_USE_QUERY_KEYS = /^(?:token|access_token|id_token|refresh_token|code|key|api_?key|sig|signature|auth|session|session_?id|password|pwd|otp|magic|reset|invite|ticket|state|nonce)$/i
const SINGLE_USE_PATH_SEGMENTS = /^(?:reset|reset-password|verify|verification|confirm|confirmation|magic|magic-link|unsubscribe|login|signin|sign-in|logout|signout|sign-out|activate|invite|invitation|oauth|authorize|callback)$/i
const IMAGE_META_KEYS = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
const TITLE_META_KEYS = ['og:title', 'twitter:title']
const DESCRIPTION_META_KEYS = ['og:description', 'description', 'twitter:description']
const TITLE_TAG = /<title\b[^>]*>([\s\S]*?)<\/title>/i
const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 400
const META_TAG = /<meta\b[^>]*>/gi
const LINK_TAG = /<link\b[^>]*>/gi
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g
const HTML_ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }

function parseWebAddress(text) {
  try {
    const url = new URL(text)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
  } catch {
    return null
  }
}

function isPrivateIPv4(hostname) {
  const parts = hostname.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [first, second] = parts
  return first === 0 || first === 10 || first === 127 || (first === 169 && second === 254) || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168) || (first === 100 && second >= 64 && second <= 127)
}

function isPublicHost(hostname) {
  const host = hostname.toLowerCase()
  if (!host.includes('.') || host.startsWith('[') || host === 'localhost') return false
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return false
  if (/^\d+(?:\.\d+){3}$/.test(host)) return !isPrivateIPv4(host)
  return true
}

function isPublicWebAddress(text) {
  const url = parseWebAddress(text)
  return url !== null && !url.username && !url.password && isPublicHost(url.hostname)
}

function looksSingleUse(url) {
  if ([...url.searchParams.keys()].some((key) => SINGLE_USE_QUERY_KEYS.test(key))) return true
  return url.pathname.split('/').some((segment) => SINGLE_USE_PATH_SEGMENTS.test(segment))
}

function canFetchPreview(text) {
  if (!isPublicWebAddress(text)) return false
  return !looksSingleUse(new URL(text))
}

function decodeEntities(value) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
    .replace(/&([a-z]+);/gi, (entity, name) => HTML_ENTITIES[name.toLowerCase()] ?? entity)
}

function attributesOf(tag) {
  const attributes = {}
  for (const match of tag.matchAll(ATTRIBUTE)) {
    attributes[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
  }
  return attributes
}

function metaValues(html, keys) {
  const byKey = new Map()
  for (const tag of html.match(META_TAG) ?? []) {
    const attributes = attributesOf(tag)
    const key = (attributes.property ?? attributes.name ?? '').toLowerCase()
    if (keys.includes(key) && attributes.content && !byKey.has(key)) byKey.set(key, attributes.content)
  }
  return keys.map((key) => byKey.get(key)).filter(Boolean)
}

function metaImageCandidates(html) {
  return metaValues(html, IMAGE_META_KEYS)
}

function tidyText(value, maxLength) {
  const tidy = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!tidy) return null
  return tidy.length > maxLength ? `${tidy.slice(0, maxLength - 1).trimEnd()}…` : tidy
}

function pageTitle(html) {
  const [fromMeta] = metaValues(html, TITLE_META_KEYS)
  const fromTag = TITLE_TAG.exec(html)?.[1]
  return tidyText(fromMeta ?? (fromTag ? decodeEntities(fromTag) : null), MAX_TITLE_LENGTH)
}

function pageDescription(html) {
  const [description] = metaValues(html, DESCRIPTION_META_KEYS)
  return tidyText(description, MAX_DESCRIPTION_LENGTH)
}

function linkImageCandidates(html) {
  return (html.match(LINK_TAG) ?? [])
    .map(attributesOf)
    .filter((attributes) => (attributes.rel ?? '').toLowerCase() === 'image_src' && attributes.href)
    .map((attributes) => attributes.href)
}

function resolvedImageAddress(candidate, pageUrl) {
  try {
    const resolved = new URL(candidate.trim(), pageUrl).href
    return isPublicWebAddress(resolved) ? resolved : null
  } catch {
    return null
  }
}

function youTubeVideoId(url) {
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.|music\.)/, '')
  if (host === 'youtu.be') return url.pathname.split('/')[1] || null
  if (host !== 'youtube.com') return null
  if (url.pathname === '/watch') return url.searchParams.get('v')
  const [, section, id] = url.pathname.split('/')
  return section === 'shorts' || section === 'live' || section === 'embed' ? id || null : null
}

function knownPreviewImageAddress(text) {
  const url = parseWebAddress(text)
  const videoId = url ? youTubeVideoId(url) : null
  return videoId && /^[\w-]{6,20}$/.test(videoId) ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null
}

function largestIconSize(sizes) {
  return Math.max(0, ...(sizes ?? '').split(/\s+/).map((size) => parseInt(size, 10)).filter(Number.isFinite))
}

function iconRank(attributes) {
  const rel = (attributes.rel ?? '').toLowerCase().split(/\s+/)
  if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) return 2
  return rel.includes('icon') ? 1 : 0
}

function pageIconAddress(html, pageUrl) {
  const icons = (html.match(LINK_TAG) ?? [])
    .map(attributesOf)
    .filter((attributes) => iconRank(attributes) > 0 && attributes.href && !/\.svg(?:$|\?)/i.test(attributes.href) && !/svg/i.test(attributes.type ?? ''))
    .sort((a, b) => iconRank(b) - iconRank(a) || largestIconSize(b.sizes) - largestIconSize(a.sizes))
  for (const icon of icons) {
    const resolved = resolvedImageAddress(icon.href, pageUrl)
    if (resolved) return resolved
  }
  return resolvedImageAddress('/favicon.ico', pageUrl)
}

function previewImageAddress(html, pageUrl) {
  for (const candidate of [...metaImageCandidates(html), ...linkImageCandidates(html)]) {
    const resolved = resolvedImageAddress(candidate, pageUrl)
    if (resolved) return resolved
  }
  return null
}

module.exports = { isPublicWebAddress, canFetchPreview, knownPreviewImageAddress, previewImageAddress, pageIconAddress, pageTitle, pageDescription }
