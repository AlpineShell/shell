const { app, screen } = require('electron')
const windowEnum = require('./windowEnum')
const winEvents = require('./winEvents')
const { EVENT_OBJECT_SHOW } = require('./winEventDispatch')
const batterySaver = require('./batterySaver')
const { isExposedOwnWindow } = require('./exposedOwnWindows')
const { displayCoverage, sameCoverage } = require('./windowCoverageGeometry')
const { createSweepMemo } = require('./windowSweepMemo')

const POLL_INTERVAL_MS = 2500
const BATTERY_SAVER_POLL_INTERVAL_MS = 5000
const EVENT_DEBOUNCE_MS = 80
const DISPLAY_CHANGE_EVENTS = ['display-added', 'display-removed', 'display-metrics-changed']

const coverageByDisplay = new Map()
const classNames = createSweepMemo((hwnd) => windowEnum.windowProbe.className(hwnd))
const processIds = createSweepMemo((hwnd) => windowEnum.windowProcessId(hwnd))
const coveringWindowProbe = { ...windowEnum.windowProbe, className: classNames.valueFor }
let exposedOwnWindowsProvider = null
let broadcastToTopbarsRef = null
let stopPolling = null
let unsubscribeWinEvents = null
let debounceTimer = null
let cachedDisplayAreas = null
let watchingDisplays = false

function isShellInternalWindow(hwnd) {
  return processIds.valueFor(hwnd) === process.pid && !isExposedOwnWindow(hwnd, exposedOwnWindowsProvider)
}

function coveringWindowPredicate(hwnd) {
  return windowEnum.onScreenWindowPredicate(hwnd, coveringWindowProbe) && !isShellInternalWindow(hwnd)
}

function coveringWindowHandles() {
  try {
    return windowEnum.enumerateWindows(coveringWindowPredicate)
  } finally {
    classNames.finishSweep()
    processIds.finishSweep()
  }
}

function coveringWindowFrames() {
  return coveringWindowHandles()
    .map((hwnd) => windowEnum.windowFrameBounds(hwnd))
    .filter(Boolean)
}

function forgetDisplayAreas() {
  cachedDisplayAreas = null
}

function watchDisplayChanges() {
  if (watchingDisplays) return
  watchingDisplays = true
  for (const eventName of DISPLAY_CHANGE_EVENTS) screen.on(eventName, forgetDisplayAreas)
}

function displayAreas() {
  watchDisplayChanges()
  if (cachedDisplayAreas) return cachedDisplayAreas
  cachedDisplayAreas = screen.getAllDisplays().map((display) => ({
    displayId: display.id,
    screenBounds: screen.dipToScreenRect(null, display.bounds),
    scaleFactor: display.scaleFactor,
  }))
  return cachedDisplayAreas
}

function measureCoverage() {
  const frames = coveringWindowFrames()
  return displayAreas().map(({ displayId, screenBounds, scaleFactor }) => ({
    displayId,
    rects: displayCoverage(frames, screenBounds, scaleFactor),
  }))
}

function coverageChanged(measured) {
  if (measured.length !== coverageByDisplay.size) return true
  return measured.some(({ displayId, rects }) => !sameCoverage(coverageByDisplay.get(displayId), rects))
}

function currentCoverage() {
  return [...coverageByDisplay].map(([displayId, rects]) => ({ displayId, rects }))
}

function publishCoverage() {
  const measured = measureCoverage()
  if (!coverageChanged(measured)) return
  coverageByDisplay.clear()
  for (const { displayId, rects } of measured) coverageByDisplay.set(displayId, rects)
  if (broadcastToTopbarsRef) broadcastToTopbarsRef('topbar/window-coverage-changed', currentCoverage())
}

function stopWatchingDisplays() {
  if (!watchingDisplays) return
  for (const eventName of DISPLAY_CHANGE_EVENTS) screen.removeListener(eventName, forgetDisplayAreas)
  watchingDisplays = false
  forgetDisplayAreas()
}

function scheduleCoverageCheck() {
  if (debounceTimer) return
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    publishCoverage()
  }, EVENT_DEBOUNCE_MS)
  debounceTimer.unref?.()
}

function stop() {
  stopWatchingDisplays()
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (unsubscribeWinEvents) {
    unsubscribeWinEvents()
    unsubscribeWinEvents = null
  }
  if (!stopPolling) return
  stopPolling()
  stopPolling = null
}

module.exports = {
  setExposedOwnWindows(provider) {
    exposedOwnWindowsProvider = typeof provider === 'function' ? provider : null
  },
  handlers: {
    'topbar/window-coverage': () => {
      publishCoverage()
      return currentCoverage()
    },
  },
  start(_broadcast, broadcastToTopbars) {
    broadcastToTopbarsRef = broadcastToTopbars
    unsubscribeWinEvents = winEvents.subscribe(
      'windowCoverage',
      [...winEvents.SYSTEM_WINDOW_EVENTS, EVENT_OBJECT_SHOW],
      scheduleCoverageCheck,
    )
    stopPolling = batterySaver.startAdaptivePolling(publishCoverage, POLL_INTERVAL_MS, BATTERY_SAVER_POLL_INTERVAL_MS)
    app.on('will-quit', stop)
  },
}
