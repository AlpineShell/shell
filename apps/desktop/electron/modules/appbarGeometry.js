const { coversMonitor } = require('./windowCornerPolicy')

function rectsMatch(a, b) {
  if (!a || !b) return false
  return a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom
}

function reservedWorkArea(monitorBounds, barPx) {
  return {
    left: monitorBounds.left,
    top: monitorBounds.top + barPx,
    right: monitorBounds.right,
    bottom: monitorBounds.bottom,
  }
}

function barHeightForDpi(barHeightDIP, dpi) {
  return Math.round(barHeightDIP * (dpi || 96) / 96)
}

function needsWorkAreaUpdate(currentWorkArea, reserved) {
  return !rectsMatch(currentWorkArea, reserved)
}

function canRestoreWorkArea(targetMonitorBounds, monitorsOwnedByOtherBars) {
  if (!targetMonitorBounds) return false
  return !(monitorsOwnedByOtherBars || []).some((bounds) => rectsMatch(bounds, targetMonitorBounds))
}

function hasPositiveArea(rect) {
  return Boolean(rect) && rect.right > rect.left && rect.bottom > rect.top
}

function overlapsReservedTopStrip(frameBounds, monitorBounds, workArea) {
  if (workArea.top <= monitorBounds.top) return false
  if (frameBounds.right <= monitorBounds.left || frameBounds.left >= monitorBounds.right) return false
  return frameBounds.top < workArea.top && frameBounds.bottom > monitorBounds.top
}

function isFullscreenOnMonitor(window, monitorBounds) {
  const fullFrame = coversMonitor(window.frameBounds, monitorBounds) || coversMonitor(window.windowRect, monitorBounds)
  if (!fullFrame) return false
  if (window.hasCaption) return false
  if (window.maximized && window.resizable) return false
  return true
}

function frameInsets(windowRect, frameBounds) {
  return {
    left: Math.max(0, frameBounds.left - windowRect.left),
    top: Math.max(0, frameBounds.top - windowRect.top),
    right: Math.max(0, windowRect.right - frameBounds.right),
    bottom: Math.max(0, windowRect.bottom - frameBounds.bottom),
  }
}

function fitMaximizedToWorkArea(windowRect, frameBounds, workArea) {
  const insets = frameInsets(windowRect, frameBounds)
  return {
    x: workArea.left - insets.left,
    y: workArea.top - insets.top,
    width: (workArea.right - workArea.left) + insets.left + insets.right,
    height: (workArea.bottom - workArea.top) + insets.top + insets.bottom,
    resize: true,
  }
}

function fitRestoredToWorkArea(windowRect, frameBounds, workArea, resizable) {
  const insets = frameInsets(windowRect, frameBounds)
  const deltaY = workArea.top - frameBounds.top
  const shiftedBottom = frameBounds.bottom + deltaY
  const targetBottom = resizable ? Math.min(shiftedBottom, workArea.bottom) : shiftedBottom
  const targetFrameHeight = targetBottom - workArea.top
  const currentFrameHeight = frameBounds.bottom - frameBounds.top
  const resize = resizable && targetFrameHeight !== currentFrameHeight
  return {
    x: windowRect.left,
    y: workArea.top - insets.top,
    width: windowRect.right - windowRect.left,
    height: resize ? targetFrameHeight + insets.top + insets.bottom : windowRect.bottom - windowRect.top,
    resize,
  }
}

function planWindowWorkAreaFit(window, monitorBounds, workArea) {
  if (!window || !hasPositiveArea(window.windowRect) || !hasPositiveArea(window.frameBounds)) return null
  if (!hasPositiveArea(monitorBounds) || !hasPositiveArea(workArea)) return null
  if (!overlapsReservedTopStrip(window.frameBounds, monitorBounds, workArea)) return null
  if (isFullscreenOnMonitor(window, monitorBounds)) return null
  if (window.maximized) return fitMaximizedToWorkArea(window.windowRect, window.frameBounds, workArea)
  return fitRestoredToWorkArea(window.windowRect, window.frameBounds, workArea, Boolean(window.resizable))
}

module.exports = {
  rectsMatch,
  reservedWorkArea,
  barHeightForDpi,
  needsWorkAreaUpdate,
  canRestoreWorkArea,
  planWindowWorkAreaFit,
}
