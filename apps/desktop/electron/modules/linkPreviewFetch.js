const { isPublicWebAddress, knownPreviewImageAddress, previewImageAddress, pageIconAddress, pageTitle, pageDescription } = require('./linkPreviewPolicy')
const { previewSession } = require('./linkPreviewSession')
const { snapshotPage } = require('./linkPageSnapshot')

const TIMEOUT_MS = 8000
const MAX_PAGE_BYTES = 512 * 1024
const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const MAX_UNDECODED_IMAGE_BYTES = 2 * 1024 * 1024
const COVER_MAX_WIDTH = 480
const ICON_MAX_WIDTH = 128
const COVER_JPEG_QUALITY = 80
const IMAGE_ACCEPT = 'image/avif,image/webp,image/png,image/jpeg,image/*'

function electron() {
  return require('electron')
}

async function readBody(response, maxBytes, { allowTruncated }) {
  const reader = response.body?.getReader()
  if (!reader) return null
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return allowTruncated ? Buffer.concat(chunks).subarray(0, maxBytes) : null
    }
  }
  return Buffer.concat(chunks)
}

function contentTypeOf(response) {
  return (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
}

async function fetchFromSession(url, accept, signal) {
  const response = await previewSession().fetch(url, { signal, redirect: 'follow', headers: { accept } })
  return response.ok && isPublicWebAddress(response.url || url) ? response : null
}

async function readPageHead(url, signal) {
  const response = await fetchFromSession(url, 'text/html,application/xhtml+xml', signal)
  if (!response || !contentTypeOf(response).includes('html')) return null
  const body = await readBody(response, MAX_PAGE_BYTES, { allowTruncated: true })
  return body ? { html: body.toString('utf8'), pageUrl: response.url || url } : null
}

function fitted(image, maxWidth) {
  const { width } = image.getSize()
  return width > maxWidth ? image.resize({ width: maxWidth, quality: 'good' }) : image
}

function shrunkImage(data, type, fit) {
  const image = electron().nativeImage.createFromBuffer(data)
  if (image.isEmpty()) return data.length <= MAX_UNDECODED_IMAGE_BYTES ? { data, type, fit } : null
  if (fit === 'icon') return { data: fitted(image, ICON_MAX_WIDTH).toPNG(), type: 'image/png', fit }
  return { data: fitted(image, COVER_MAX_WIDTH).toJPEG(COVER_JPEG_QUALITY), type: 'image/jpeg', fit }
}

async function readImage(url, fit, signal) {
  if (!url) return null
  try {
    const response = await fetchFromSession(url, IMAGE_ACCEPT, signal)
    const type = response ? contentTypeOf(response) : ''
    if (!type.startsWith('image/') || type.includes('svg')) return null
    const data = await readBody(response, MAX_IMAGE_BYTES, { allowTruncated: false })
    return data && data.length > 0 ? shrunkImage(data, type, fit) : null
  } catch {
    return null
  }
}

const NO_PAGE_DETAILS = Object.freeze({ title: null, description: null, imageAddress: null, iconAddress: null })

async function pageDetails(url, signal) {
  const page = await readPageHead(url, signal)
  if (!page) return NO_PAGE_DETAILS
  return {
    title: pageTitle(page.html),
    description: pageDescription(page.html),
    imageAddress: previewImageAddress(page.html, page.pageUrl),
    iconAddress: pageIconAddress(page.html, page.pageUrl),
  }
}

async function withTimeout(load) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await load(controller.signal)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function previewPicture(url, details) {
  const cover = await withTimeout(async (signal) => (await readImage(knownPreviewImageAddress(url), 'cover', signal)) ?? (await readImage(details.imageAddress, 'cover', signal)))
  if (cover) return cover
  const snapshot = await snapshotPage(url)
  if (snapshot) return snapshot
  return details.iconAddress ? withTimeout((signal) => readImage(details.iconAddress, 'icon', signal)) : null
}

async function fetchWebsitePreview(url) {
  const details = (await withTimeout((signal) => pageDetails(url, signal))) ?? NO_PAGE_DETAILS
  const picture = await previewPicture(url, details)
  return { picture, page: { title: details.title, description: details.description } }
}

module.exports = { fetchWebsitePreview }
