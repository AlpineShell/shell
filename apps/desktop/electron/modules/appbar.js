const koffi = require('koffi')
const windowEnum = require('./windowEnum')
const { isExposedOwnWindow } = require('./exposedOwnWindows')
const {
  reservedWorkArea,
  barHeightForDpi,
  needsWorkAreaUpdate,
  planWindowWorkAreaFit,
} = require('./appbarGeometry')

const user32 = koffi.load('user32.dll')

const MonitorFromWindow = user32.func('__stdcall', 'MonitorFromWindow', 'uintptr_t', ['uintptr_t', 'uint32'])
const MonitorFromRect = user32.func('__stdcall', 'MonitorFromRect', 'uintptr_t', ['void *', 'uint32'])
const GetMonitorInfoW = user32.func('__stdcall', 'GetMonitorInfoW', 'int', ['uintptr_t', 'void *'])
const SystemParametersInfoW = user32.func('__stdcall', 'SystemParametersInfoW', 'int', ['uint32', 'uint32', 'void *', 'uint32'])
const GetDpiForWindow = user32.func('__stdcall', 'GetDpiForWindow', 'uint32', ['uintptr_t'])
const GetWindowRect = user32.func('__stdcall', 'GetWindowRect', 'int', ['uintptr_t', 'void *'])
const GetWindowLongW = user32.func('__stdcall', 'GetWindowLongW', 'int32', ['uintptr_t', 'int'])
const IsZoomed = user32.func('__stdcall', 'IsZoomed', 'int', ['uintptr_t'])
const IsHungAppWindow = user32.func('__stdcall', 'IsHungAppWindow', 'int', ['uintptr_t'])
const SetWindowPos = user32.func('__stdcall', 'SetWindowPos', 'int', ['uintptr_t', 'uintptr_t', 'int', 'int', 'int', 'int', 'uint32'])

let GetDpiForMonitor = null
try {
  const shcore = koffi.load('shcore.dll')
  GetDpiForMonitor = shcore.func('__stdcall', 'GetDpiForMonitor', 'long', ['uintptr_t', 'int', 'void *', 'void *'])
} catch (_) {}

const SPI_SETWORKAREA = 0x002F
const SPIF_SENDCHANGE = 0x02
const MONITOR_DEFAULTTONEAREST = 0x02
const MONITOR_DEFAULTTONULL = 0x00
const MONITOR_INFO_SIZE = 40
const MONITOR_BOUNDS_OFFSET = 4
const MONITOR_WORK_AREA_OFFSET = 20
const MDT_EFFECTIVE_DPI = 0
const GWL_STYLE = -16
const WS_CHILD = 0x40000000
const WS_CAPTION = 0x00C00000
const WS_THICKFRAME = 0x00040000
const SWP_NOSIZE = 0x0001
const SWP_NOZORDER = 0x0004
const SWP_NOACTIVATE = 0x0010
const SWP_FRAMECHANGED = 0x0020
const SWP_ASYNCWINDOWPOS = 0x4000
const REASSERT_DEBOUNCE_MS = 250

const registeredBars = new Map()
const monitorBoundsByDisplay = new Map()
let exposedOwnWindowsProvider = null
let settingWorkArea = false
let reassertTimer = null

function setExposedOwnWindows(provider) {
  exposedOwnWindowsProvider = typeof provider === 'function' ? provider : null
}

function isSettingWorkArea() {
  return settingWorkArea
}

function getHwndNumber(hwndBuf) {
  return hwndBuf.byteLength === 8
    ? Number(hwndBuf.readBigUInt64LE())
    : hwndBuf.readUInt32LE()
}

function toMonitorHandle(hMon) {
  return typeof hMon === 'bigint' ? Number(hMon) : hMon
}

function readRect(buf, offset) {
  return {
    left: buf.readInt32LE(offset),
    top: buf.readInt32LE(offset + 4),
    right: buf.readInt32LE(offset + 8),
    bottom: buf.readInt32LE(offset + 12),
  }
}

function toRectBuffer(rect) {
  const buf = Buffer.alloc(16)
  buf.writeInt32LE(rect.left, 0)
  buf.writeInt32LE(rect.top, 4)
  buf.writeInt32LE(rect.right, 8)
  buf.writeInt32LE(rect.bottom, 12)
  return buf
}

function readMonitor(hMon) {
  if (!hMon) return null

  const buf = Buffer.alloc(MONITOR_INFO_SIZE)
  buf.writeUInt32LE(MONITOR_INFO_SIZE, 0)

  if (!GetMonitorInfoW(toMonitorHandle(hMon), buf)) return null

  return {
    bounds: readRect(buf, MONITOR_BOUNDS_OFFSET),
    workArea: readRect(buf, MONITOR_WORK_AREA_OFFSET),
  }
}

function getMonitorForWindow(hWnd) {
  return readMonitor(MonitorFromWindow(hWnd, MONITOR_DEFAULTTONEAREST))
}

function getMonitorForRect(rect) {
  return readMonitor(MonitorFromRect(toRectBuffer(rect), MONITOR_DEFAULTTONULL))
}

function applyWorkArea(rect) {
  settingWorkArea = true
  const result = SystemParametersInfoW(SPI_SETWORKAREA, 0, toRectBuffer(rect), SPIF_SENDCHANGE)
  settingWorkArea = false
  return !!result
}

function readMonitorDpi(hMon) {
  if (!GetDpiForMonitor || !hMon) return 0
  try {
    const dpiX = Buffer.alloc(4)
    const dpiY = Buffer.alloc(4)
    if (GetDpiForMonitor(toMonitorHandle(hMon), MDT_EFFECTIVE_DPI, dpiX, dpiY) !== 0) return 0
    return dpiY.readUInt32LE(0) || dpiX.readUInt32LE(0)
  } catch (_) {
    return 0
  }
}

function getBarHeightPx(hWnd, hMon, barHeightDIP) {
  let dpi = readMonitorDpi(hMon)
  if (!dpi) {
    try { dpi = GetDpiForWindow(hWnd) || 96 } catch (_) { dpi = 96 }
  }
  return barHeightForDpi(barHeightDIP, dpi)
}

function setWorkArea(hWnd, barHeightDIP, displayId) {
  const hMon = toMonitorHandle(MonitorFromWindow(hWnd, MONITOR_DEFAULTTONEAREST))
  const monitor = readMonitor(hMon)
  if (!monitor) return { ok: false, updated: false, barPx: 0 }

  const barPx = getBarHeightPx(hWnd, hMon, barHeightDIP)
  monitorBoundsByDisplay.set(displayId, monitor.bounds)

  const reserved = reservedWorkArea(monitor.bounds, barPx)
  if (!needsWorkAreaUpdate(monitor.workArea, reserved)) return { ok: true, updated: false, barPx }

  const result = applyWorkArea(reserved)
  console.log(`[appbar] SetWorkArea display=${displayId} mon=${monitor.bounds.left},${monitor.bounds.top}-${monitor.bounds.right},${monitor.bounds.bottom} workTop=${reserved.top} result=${result}`)
  return { ok: result, updated: result, barPx }
}

function registerAppBar(win, display, barHeightDIP) {
  const hWnd = getHwndNumber(win.getNativeWindowHandle())
  const outcome = setWorkArea(hWnd, barHeightDIP, display.id)
  registeredBars.set(win.id, { win, hWnd, displayId: display.id, barHeightDIP, barPx: outcome.barPx })

  if (!outcome.ok) {
    console.error(`[appbar] Failed to set work area for display ${display.id}`)
  }
}

function isShellInternalWindow(hwnd) {
  return windowEnum.windowProcessId(hwnd) === process.pid
    && !isExposedOwnWindow(hwnd, exposedOwnWindowsProvider)
}

function refitCandidatePredicate(hwnd, probe) {
  return windowEnum.onScreenWindowPredicate(hwnd, probe) && !isShellInternalWindow(hwnd)
}

function readWindowRect(hwnd) {
  const buf = Buffer.alloc(16)
  if (!GetWindowRect(hwnd, buf)) return null
  return readRect(buf, 0)
}

function refitWindow(hwnd) {
  if (!hwnd || IsHungAppWindow(hwnd)) return false
  const style = GetWindowLongW(hwnd, GWL_STYLE) >>> 0
  if ((style & WS_CHILD) !== 0) return false
  const monitor = getMonitorForWindow(hwnd)
  if (!monitor) return false
  const windowRect = readWindowRect(hwnd)
  if (!windowRect) return false
  const frameBounds = windowEnum.windowFrameBounds(hwnd) || windowRect
  const fit = planWindowWorkAreaFit(
    {
      windowRect,
      frameBounds,
      maximized: IsZoomed(hwnd) !== 0,
      hasCaption: (style & WS_CAPTION) === WS_CAPTION,
      resizable: (style & WS_THICKFRAME) !== 0,
    },
    monitor.bounds,
    monitor.workArea,
  )
  if (!fit) return false
  const flags = fit.resize
    ? SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_ASYNCWINDOWPOS
    : SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS
  SetWindowPos(hwnd, 0, fit.x, fit.y, fit.width, fit.height, flags)
  return true
}

function refitWindowsToWorkAreas() {
  let handles = []
  try {
    handles = windowEnum.enumerateWindows(refitCandidatePredicate)
  } catch (err) {
    console.error('[appbar] Failed to enumerate windows for work area refit:', err && err.message)
    return 0
  }

  let refitted = 0
  for (const hwnd of handles) {
    try {
      if (refitWindow(hwnd)) refitted++
    } catch (err) {
      console.error(`[appbar] Failed to refit window ${hwnd}:`, err && err.message)
    }
  }
  if (refitted > 0) console.log(`[appbar] Refitted ${refitted} window(s) below the Ridge`)
  return refitted
}

function reassertAll() {
  if (reassertTimer) {
    clearTimeout(reassertTimer)
    reassertTimer = null
  }

  let anyUpdated = false
  for (const [windowId, entry] of registeredBars) {
    if (entry.win.isDestroyed()) {
      registeredBars.delete(windowId)
      continue
    }
    const outcome = setWorkArea(entry.hWnd, entry.barHeightDIP, entry.displayId)
    if (outcome.barPx) entry.barPx = outcome.barPx
    if (outcome.updated) anyUpdated = true
  }
  return anyUpdated
}

function scheduleReassert() {
  if (reassertTimer) clearTimeout(reassertTimer)
  reassertTimer = setTimeout(() => {
    reassertTimer = null
    if (reassertAll()) refitWindowsToWorkAreas()
  }, REASSERT_DEBOUNCE_MS)
}

function unregisterAppBar(win) {
  const entry = registeredBars.get(win.id)
  if (!entry) return

  registeredBars.delete(win.id)
  monitorBoundsByDisplay.delete(entry.displayId)
  console.log(`[appbar] Unregistered window ${win.id}`)
}

function unregisterAll() {
  if (reassertTimer) {
    clearTimeout(reassertTimer)
    reassertTimer = null
  }

  for (const [displayId, bounds] of monitorBoundsByDisplay) {
    const target = getMonitorForRect(bounds)
    if (!target) continue
    applyWorkArea(target.bounds)
    console.log(`[appbar] Restored work area for display ${displayId}`)
  }

  monitorBoundsByDisplay.clear()
  registeredBars.clear()
}

module.exports = {
  registerAppBar,
  unregisterAppBar,
  unregisterAll,
  reassertAll,
  scheduleReassert,
  refitWindowsToWorkAreas,
  setExposedOwnWindows,
  isSettingWorkArea,
}
