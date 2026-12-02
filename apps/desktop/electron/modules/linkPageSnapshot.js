const { isPublicWebAddress } = require('./linkPreviewPolicy')
const { previewSession } = require('./linkPreviewSession')

const PAGE_WIDTH = 1280
const PAGE_HEIGHT = 800
const LOAD_TIMEOUT_MS = 10000
const SETTLE_MS = 1200
const FRAME_RATE = 4
const SNAPSHOT_MAX_WIDTH = 480
const SNAPSHOT_JPEG_QUALITY = 80
const FIRST_ERROR_STATUS = 400

let queueTail = Promise.resolve()

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function keepToThePage(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-redirect', (event) => {
    if (event.isMainFrame && !isPublicWebAddress(event.url)) event.preventDefault()
  })
  contents.setAudioMuted(true)
}

function hiddenPageWindow() {
  const { BrowserWindow } = require('electron')
  const window = new BrowserWindow({
    show: false,
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      session: previewSession(),
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      disableDialogs: true,
      autoplayPolicy: 'document-user-activation-required',
    },
  })
  window.webContents.setFrameRate(FRAME_RATE)
  keepToThePage(window.webContents)
  return window
}

function loadOutcome(contents, url) {
  return new Promise((resolve) => {
    let status = 0
    const timer = setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)
    const finish = (loaded) => {
      clearTimeout(timer)
      resolve(loaded)
    }
    contents.on('did-navigate', (_event, _url, httpResponseCode) => {
      status = httpResponseCode
    })
    contents.once('did-finish-load', () => finish(status < FIRST_ERROR_STATUS))
    contents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
      if (isMainFrame) finish(false)
    })
    contents.loadURL(url).catch(() => finish(false))
  })
}

async function capture(url) {
  const window = hiddenPageWindow()
  try {
    if (!(await loadOutcome(window.webContents, url))) return null
    await delay(SETTLE_MS)
    if (window.isDestroyed()) return null
    const image = await window.webContents.capturePage()
    if (image.isEmpty()) return null
    const { width } = image.getSize()
    const fitted = width > SNAPSHOT_MAX_WIDTH ? image.resize({ width: SNAPSHOT_MAX_WIDTH, quality: 'good' }) : image
    return { data: fitted.toJPEG(SNAPSHOT_JPEG_QUALITY), type: 'image/jpeg', fit: 'cover' }
  } catch {
    return null
  } finally {
    if (!window.isDestroyed()) window.destroy()
  }
}

function snapshotPage(url) {
  if (!isPublicWebAddress(url)) return Promise.resolve(null)
  const outcome = queueTail.then(() => capture(url))
  queueTail = outcome.catch(() => null)
  return outcome
}

module.exports = { snapshotPage }
