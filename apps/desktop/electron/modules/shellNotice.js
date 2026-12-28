// A single shell-owned surface for "this happened", "this could not happen" and "may I?".
// Anything in the main process can raise one: a file the shell could not hand to a plugin,
// a shortcut that no longer starts anything, a plugin that is off, a plugin asking before it
// changes something. It renders inside the topbar window that already spans the display, so
// there is no second always-on-top window and the reserved work area never moves.

const { raiseTopBar, createDeferredPassiveRestore } = require('./topBarZOrder')

const DEFAULT_TIMEOUT_MS = 7000

let toTopbars = null
let topbarProvider = null
let current = null
let pendingAction = null
let pendingConfirm = null
let pendingCancel = null
let dismissTimer = null
let escapeHeld = false
let topbarsRaised = false

function start(_broadcast, broadcastToTopbars) {
  toTopbars = typeof broadcastToTopbars === 'function' ? broadcastToTopbars : null
}

function setTopbarProvider(fn) {
  topbarProvider = typeof fn === 'function' ? fn : null
}

function send(channel, payload) {
  if (toTopbars) toTopbars(channel, payload)
}

function cursorDisplayId() {
  try {
    const { screen } = require('electron')
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).id
  } catch {
    return null
  }
}

function topBarDisplayId(win) {
  if (win && win.topBarState && win.topBarState.displayId != null) return win.topBarState.displayId
  try {
    const raw = new URL(win.webContents.getURL()).searchParams.get('displayId')
    if (raw === null || raw === '') return null
    const id = Number(raw)
    return Number.isFinite(id) ? id : null
  } catch {
    return null
  }
}

function ownsTopBar(win) {
  if (!current) return false
  if (current.displayId == null) return true
  const displayId = topBarDisplayId(win)
  return displayId == null || displayId === current.displayId
}

function listTopbars() {
  if (topbarProvider) return topbarProvider()
  try {
    const { BrowserWindow } = require('electron')
    const windows = []
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue
      let mode = null
      try {
        mode = new URL(win.webContents.getURL()).searchParams.get('mode')
      } catch {
        continue
      }
      if (mode === 'topbar') windows.push(win)
    }
    return windows
  } catch {
    return []
  }
}

function isTopbarHeldByRegion(win) {
  const state = win.topBarState
  if (!state) return false
  return Boolean(state.activeRegion) || Boolean(state.passiveRestore && state.passiveRestore.isPending())
}

function lowerTopbars() {
  if (!topbarsRaised) return
  topbarsRaised = false
  for (const win of listTopbars()) {
    if (win.isDestroyed()) continue
    if (isTopbarHeldByRegion(win)) continue
    if (typeof win.restorePassiveTopBar === 'function') win.restorePassiveTopBar()
    else win.setAlwaysOnTop(false)
  }
}

const deferredLower = createDeferredPassiveRestore(lowerTopbars)

function raiseTopbars(raised) {
  if (raised) {
    deferredLower.cancel()
    for (const win of listTopbars()) {
      if (win.isDestroyed()) continue
      raiseTopBar(win)
    }
    topbarsRaised = true
    return
  }
  if (!topbarsRaised) return
  deferredLower.schedule()
}

// The topbar window is focusable: false, so a question on it can never receive a key press.
// Escape is claimed only while one is waiting for an answer, and released the moment it is not.
function holdEscape(wanted) {
  if (wanted === escapeHeld) return
  try {
    const { globalShortcut } = require('electron')
    if (wanted) escapeHeld = globalShortcut.register('Escape', () => hide())
    else {
      globalShortcut.unregister('Escape')
      escapeHeld = false
    }
  } catch {
    escapeHeld = false
  }
}

function clearDismissTimer() {
  if (!dismissTimer) return
  clearTimeout(dismissTimer)
  dismissTimer = null
}

function scheduleDismiss(id, timeoutMs) {
  clearDismissTimer()
  if (timeoutMs === 0) return
  const delay = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS
  dismissTimer = setTimeout(() => {
    dismissTimer = null
    if (current && current.id === id) hide()
  }, delay)
}

function runCallback(label, fn) {
  if (typeof fn !== 'function') return { ok: false }
  try {
    fn()
  } catch (e) {
    console.error(`[notice] ${label} failed:`, e && e.message)
    return { ok: false }
  }
  return { ok: true }
}

function hide() {
  clearDismissTimer()
  holdEscape(false)
  const abandoned = pendingConfirm ? pendingCancel : null
  current = null
  pendingAction = null
  pendingConfirm = null
  pendingCancel = null
  send('notice/hide')
  raiseTopbars(false)
  if (abandoned) runCallback('cancel', abandoned)
}

function show(request) {
  if (!request || typeof request.message !== 'string') return null
  const id = typeof request.id === 'string' && request.id ? request.id : `notice-${Date.now()}`
  const action = request.action && typeof request.action.run === 'function' ? request.action : null
  const confirm = request.confirm && typeof request.confirm.run === 'function' ? request.confirm : null
  const displayId = current && current.id === id ? current.displayId : cursorDisplayId()
  clearDismissTimer()
  pendingAction = action
  pendingConfirm = confirm
  pendingCancel = confirm && typeof confirm.onCancel === 'function' ? confirm.onCancel : null
  current = {
    id,
    displayId,
    title: typeof request.title === 'string' ? request.title : null,
    message: request.message,
    tone: request.tone === 'error' || request.tone === 'success' ? request.tone : 'info',
    busy: !!request.busy,
    pill: !!request.pill && !confirm,
    action: action ? { label: action.label } : null,
    confirm: confirm
      ? {
          label: typeof confirm.label === 'string' && confirm.label ? confirm.label : 'Continue',
          cancelLabel:
            typeof confirm.cancelLabel === 'string' && confirm.cancelLabel ? confirm.cancelLabel : 'Cancel',
        }
      : null,
  }
  send('notice/show', current)
  raiseTopbars(true)
  holdEscape(Boolean(confirm))
  scheduleDismiss(id, confirm ? 0 : request.timeoutMs)
  return id
}

function dismiss(id) {
  if (id && (!current || current.id !== id)) return
  hide()
}

function runCurrentAction() {
  const action = pendingAction
  hide()
  if (!action) return { ok: false }
  return runCallback('action', action.run)
}

function runCurrentConfirm() {
  const confirm = pendingConfirm
  pendingConfirm = null
  pendingCancel = null
  hide()
  if (!confirm) return { ok: false }
  return runCallback('confirm', confirm.run)
}

module.exports = {
  handlers: {
    'notice/current': () => current,
    'notice/action': () => runCurrentAction(),
    'notice/confirm': () => runCurrentConfirm(),
    'notice/dismiss': () => {
      hide()
      return { ok: true }
    },
  },
  start,
  setTopbarProvider,
  ownsTopBar,
  show,
  dismiss,
}
