const { app, BrowserWindow, Menu, screen, ipcMain, protocol, net, powerMonitor, session, shell: electronShell } = require('electron')
const path = require('path')
const fs = require('fs')
const { pathToFileURL } = require('url')
const installer = require('./modules/installer')
const stagedUpdate = require('./modules/stagedUpdate')
const explorerShell = require('./modules/explorerShell')
const bootRecovery = require('./bootRecovery')
const { createCrashLog, createRepeatFilter, describeError, truncateText } = require('./crashLog')
const { planRendererReload } = require('./rendererRecovery')
const { PRIVILEGED_SCHEMES } = require('./privilegedSchemes')

const crashLog = createCrashLog()
const BOOT_ATTEMPTS_PATH = bootRecovery.bootAttemptsPath(app.getPath('userData'))
const HAND_BACK_CONFIRM_DELAY_MS = 1200
const EXPLORER_GUARD_INTERVAL_MS = 5000
const SWAP_SINGLE_INSTANCE_RETRIES = 20
const SWAP_SINGLE_INSTANCE_RETRY_MS = 25

function acquireSingleInstanceLock() {
  const waitPid = stagedUpdate.parseWaitPidArg(process.argv)
  if (waitPid !== null) stagedUpdate.waitForProcessExitSync(waitPid)
  if (app.requestSingleInstanceLock()) return true
  if (!stagedUpdate.isUpdateSwapLaunch(process.argv)) return false
  for (let attempt = 0; attempt < SWAP_SINGLE_INSTANCE_RETRIES; attempt++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SWAP_SINGLE_INSTANCE_RETRY_MS)
    if (app.requestSingleInstanceLock()) return true
  }
  return false
}

const bypassSingleInstance =
  process.argv.includes('--uninstall') ||
  process.argv.includes('--uninstall-cleanup') ||
  installer.isPortableRun()
const gotSingleInstanceLock = bypassSingleInstance ? true : acquireSingleInstanceLock()
if (!gotSingleInstanceLock) app.quit()

let bootCountedBeforeThisLaunch = null

function guardsThisLaunch() {
  return bootRecovery.guardsLaunch({ packaged: app.isPackaged, portable: installer.isPortableRun(), argv: process.argv })
}

function tryRollbackStagedSwap() {
  if (!app.isPackaged) return false
  const rolledBack = stagedUpdate.rollbackPendingSwap({
    userDataDir: app.getPath('userData'),
    currentExePath: process.execPath,
  })
  if (rolledBack) forgetBootAttempts()
  return rolledBack
}

function guardShellBoot() {
  if (!guardsThisLaunch()) return
  const unfinishedBoots = bootRecovery.readUnfinishedBoots(BOOT_ATTEMPTS_PATH)
  const plan = bootRecovery.decideShellBoot({
    unfinishedBoots,
    argv: process.argv,
    shellHostedByExplorer: () => explorerShell.shellHostedByExplorer(),
  })
  if (plan.action === bootRecovery.FALL_BACK_TO_EXPLORER) {
    if (tryRollbackStagedSwap()) {
      console.error('[main] Rolled back failed update swap to the previous Alpine Shell version')
      process.exit(1)
    }
    console.error(`[main] Alpine Shell did not finish starting ${plan.unfinishedBoots} times in a row, so Explorer takes the shell`)
    crashLog.record('fell-back-to-explorer', { unfinishedBoots: plan.unfinishedBoots, startedExplorer: plan.startExplorer })
    bootRecovery.fallBackToExplorer(plan)
    process.exit(1)
  }
  bootRecovery.recordUnfinishedBoots(BOOT_ATTEMPTS_PATH, plan.unfinishedBoots)
  bootCountedBeforeThisLaunch = unfinishedBoots
}

function forgetBootAttempts() {
  bootRecovery.forgetUnfinishedBoots(BOOT_ATTEMPTS_PATH)
}

function uncountThisLaunch() {
  if (bootCountedBeforeThisLaunch === null) return
  bootRecovery.restoreUnfinishedBoots(BOOT_ATTEMPTS_PATH, bootCountedBeforeThisLaunch)
  bootCountedBeforeThisLaunch = null
}

if (gotSingleInstanceLock) guardShellBoot()

try { require('node:module').enableCompileCache(path.join(app.getPath('userData'), 'v8-cache', app.getVersion())) } catch {}

protocol.registerSchemesAsPrivileged(PRIVILEGED_SCHEMES)
const ipc = require('./ipc')
ipc.setFailureRecorder((kind, { label, error }) => crashLog.record(kind, { label, error: describeError(error) }))
const wallpaper = require('./modules/wallpaper')
const desktopWallpaper = require('./modules/desktopWallpaper')
const { startWallpaperScaling } = require('./modules/wallpaperScaling')
const network = require('./modules/network')
const bluetooth = require('./modules/bluetooth')
const openApps = require('./modules/openApps')
const topbarColor = require('./modules/topbarColor')
const foregroundColor = require('./modules/foregroundColor')
const volume = require('./modules/volume')
const brightness = require('./modules/brightness')
const power = require('./modules/power')
const setup = require('./modules/setup')
const shellExclusivity = require('./modules/shellExclusivity')
const mediaSession = require('./modules/mediaSession')
const microphone = require('./modules/microphone')
const battery = require('./modules/battery')
const batterySaver = require('./modules/batterySaver')
const systemInfo = require('./modules/systemInfo')
const launcher = require('./modules/launcher')
const winFocus = require('./modules/winFocus')
const appCatalog = require('./modules/appCatalog')
const appIcons = require('./modules/appIcons')
const appLaunch = require('./modules/appLaunch')
const packagedAppLaunch = require('./modules/packagedAppLaunch')
const frecency = require('./modules/frecency')
const runCommand = require('./modules/runCommand')
const launcherHotkey = require('./modules/launcherHotkey')
const launcherPrefs = require('./modules/launcherPrefs')
const trayLayout = require('./modules/trayLayout')
const appManager = require('./modules/appManager')
const tiling = require('./modules/tiling')
const minimizeToTopbar = require('./modules/minimizeToTopbar')
const windowCorners = require('./modules/windowCorners')
const openWithPlacement = require('./modules/openWithPlacement')
const windowCoverage = require('./modules/windowCoverage')
const windowSystemMenu = require('./modules/windowSystemMenu')
const winEvents = require('./modules/winEvents')
const { EVENT_OBJECT_SHOW } = require('./modules/winEventDispatch')
const plugins = require('./modules/plugins')
const pluginSettings = require('./modules/pluginSettings')
const pluginLogs = require('./modules/pluginLogs')
const pluginBackendHost = require('./pluginBackendHost')
const pluginWindows = require('./pluginWindows')
const { launchCommand } = require('./shellLaunch')
const { isPointInMenuHotZone, shouldClickCloseMenu } = require('./menuHotZone')
const { planMenuBlur, planMenuFocusChange, shouldAutoCloseMenu } = require('./menuFocusPolicy')
const { sanitizeInteractiveZones, isCursorInInteractiveZone } = require('./topbarInteractiveZones')
const shellNotice = require('./modules/shellNotice')

const OPEN_APP_TIMEOUT_MS = 300000
const fileHandlers = require('./modules/fileHandlers')
const displayConfig = require('./modules/displayConfig')
const displayModePicker = require('./modules/displayModePicker')
const displayIdentify = require('./modules/displayIdentify')
const smartScreenPrompt = require('./modules/smartScreenPrompt')
const smartScreenHost = require('./modules/smartScreenHost')
const clockPrefs = require('./modules/clockPrefs')
const topbarLayout = require('./modules/topbarLayout')
const theme = require('./modules/theme')
const keyboardLayout = require('./modules/keyboardLayout')
const bookmarks = require('./modules/bookmarks')
const browserTabs = require('./modules/browserTabs')
const sqliteWorker = require('./modules/sqliteWorker')
let googleCalendar = null
try { googleCalendar = require('./modules/googleCalendar') } catch (e) { console.error('[main] googleCalendar load error:', e.message) }
const appActivator = require('./appActivator')
let trayHost = null
try { trayHost = require('./modules/trayHost') } catch (e) { console.error('[main] trayHost load error:', e.message) }
const keyboardHook = require('./modules/keyboardHook')
const shellHotkeys = require('./modules/shellHotkeys')
const shellShortcuts = require('./modules/shellShortcuts')
const emojiKeyCapture = require('./modules/emojiKeyCapture')
const clipboardHistory = require('./modules/clipboardHistory')
const imageTextPaste = require('./modules/imageTextPaste')
const displayModeKeyCapture = require('./modules/displayModeKeyCapture')
const windowSwitcher = require('./modules/windowSwitcher')
const fixedSurfaceKeys = require('./modules/fixedSurfaceKeys')
const touchpadGestures = require('./modules/touchpadGestures')
const switcherWindows = require('./modules/switcherWindows')
const shellSurfaces = require('./modules/shellSurfaces')
const { sinkPassiveTopBar, raiseTopBar, isTopBarCoveredByFullscreenApp, createDeferredPassiveRestore } = require('./modules/topBarZOrder')
const activeDisplay = require('./modules/activeDisplay')
const minimizeAll = require('./modules/minimizeAll')
const virtualDesktops = require('./modules/virtualDesktops')
let screenshot = null
try { screenshot = require('./modules/screenshot') } catch (e) { console.error('[main] screenshot load error:', e.message) }
let powerThrottling = null
try { powerThrottling = require('./modules/powerThrottling') } catch (e) { console.error('[main] powerThrottling load error:', e.message) }
let shellWindow = null
try { shellWindow = require('./modules/shellWindow') } catch (e) { console.error('[main] shellWindow load error:', e.message) }
const { displayCenter } = require('./modules/desktopHostGeometry')
const { planDisplayShells, planChangesShells, misplacedShells, planSnapBack } = require('./modules/displayShellPlan')
const gpuPreference = require('./modules/gpuPreference')
const colorMode = require('./modules/colorMode')
const dateTime = require('./modules/dateTime')
const { processAutostart } = require('./modules/autostart')
const updater = require('./modules/updater')
const windowsUpdate = require('./modules/windowsUpdate')
const licence = require('./modules/licence')
const { planStartupForLicence } = require('./licenceStartup')
const trustedSenders = require('./trustedSenders')
const pageUrls = require('./pageUrls')
const { keepToShellPages } = require('./shellPageGuard')
const { isPreviewSession } = require('./modules/linkPreviewSession')
const {
  registerAppBar,
  unregisterAppBar,
  unregisterAll,
  reassertAll,
  scheduleReassert,
  refitWindowsToWorkAreas,
  setExposedOwnWindows: setAppBarExposedOwnWindows,
  isSettingWorkArea,
} = require('./modules/appbar')

const isDev = !app.isPackaged
const BASE_URL = isDev ? 'http://127.0.0.1:5173' : null
const APP_INDEX_PATH = path.join(__dirname, '..', 'dist', 'index.html')
const APP_LOCATION = { indexPath: isDev ? null : APP_INDEX_PATH, devServerUrl: BASE_URL }
const GRANTED_PERMISSIONS = new Set(['clipboard-sanitized-write'])

trustedSenders.setAppLocation(APP_LOCATION)

const UPDATE_READY_TIMEOUT_MS = 10000
const SCREENSHOT_AFTER_LAUNCHER_MS = 200
const LEGACY_CURSOR_RELOCATION_DELAY_MS = 20000
const settledTopBars = new Set()
let topBarSettleListener = null
let updateReadySignalled = false

// ── Single instance + alpine-shell:// deep links ─────────────────────────────
// A normal packaged run holds a single-instance lock, so the website "Install in
// Alpine Shell" link (or any second launch) is forwarded to the already-running
// shell instead of spawning a second one. Portable bootstrap runs, uninstall /
// cleanup launches and dev bypass the lock — they legitimately hand off to, or
// coexist with, another process and must never be blocked by it.
function shellLaunchCommand() {
  return launchCommand({
    execPath: process.execPath,
    argv: process.argv,
    runsFromSource: Boolean(process.defaultApp),
  })
}

if (!bypassSingleInstance) {
  const launch = shellLaunchCommand()
  if (launch.args.length) {
    app.setAsDefaultProtocolClient('alpine-shell', launch.target, launch.args)
  } else {
    app.setAsDefaultProtocolClient('alpine-shell')
  }
  console.log('[deeplink] single-instance lock held; alpine-shell:// registered')
}

app.on('second-instance', (_event, argv) => {
  const link = argv.find((a) => typeof a === 'string' && a.startsWith('alpine-shell://'))
  if (link) {
    handleDeepLink(link)
    return
  }
  const file = fileHandlers.findHandledFile(argv)
  if (file) {
    fileHandlers.openFile(file).catch((e) => console.error('[main] file open failed:', e && e.message))
    return
  }
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore()
    settingsWin.focus()
  }
})

// macOS delivers deep links via open-url rather than argv; harmless on Windows.
app.on('open-url', (event, url) => {
  event.preventDefault()
  handleDeepLink(url)
})

app.commandLine.appendSwitch('disable-features', 'NetworkServiceSandbox,CalculateNativeWinOcclusion,IntensiveWakeUpThrottling')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
if (gpuPreference.prefersHighPerformanceGpu()) app.commandLine.appendSwitch('force_high_performance_gpu')

function getURL(mode, displayId) {
  const params = displayId != null ? `mode=${mode}&displayId=${displayId}` : `mode=${mode}`
  if (isDev) return `${BASE_URL}?${params}`
  return `${pathToFileURL(APP_INDEX_PATH).href}?${params}`
}

function openInBrowser(url) {
  if (!pageUrls.isBrowserLink(url)) return
  electronShell.openExternal(url).catch((e) => console.error('[main] could not open link:', e && e.message))
}

app.on('web-contents-created', (_event, contents) => {
  if (isPreviewSession(contents.session)) return
  keepToShellPages(contents, APP_LOCATION, openInBrowser)
})

function grantOnlyShellPermissions() {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(GRANTED_PERMISSIONS.has(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => GRANTED_PERMISSIONS.has(permission))
}

function loadAppURL(win, url) {
  win.loadURL(url)
  let attempts = 0
  win.webContents.on('did-finish-load', () => {
    attempts = 0
    if (powerThrottling) powerThrottling.applyEcoQosToAllProcesses()
  })
  win.webContents.on('did-fail-load', (_event, errorCode, _desc, _validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || attempts >= 30) return
    attempts++
    setTimeout(() => { if (!win.isDestroyed()) win.loadURL(url) }, Math.min(2000, 400 + attempts * 200))
  })
  let recentCrashes = []
  win.webContents.on('render-process-gone', (_event, details) => {
    if (win.isDestroyed()) return
    const plan = planRendererReload({ recentCrashes, now: Date.now() })
    recentCrashes = plan.crashes
    crashLog.record('render-process-gone', { view: viewOfURL(url), reason: details?.reason ?? null, exitCode: details?.exitCode ?? null, reloading: plan.reload })
    if (!plan.reload) {
      letClicksThroughDeadTopBar(win)
      return
    }
    setTimeout(() => { if (!win.isDestroyed()) win.loadURL(url) }, plan.delayMs)
  })
}

function viewOfURL(url) {
  try {
    return new URL(url).searchParams.get('mode')
  } catch {
    return null
  }
}

function letClicksThroughDeadTopBar(win) {
  if (win.isDestroyed() || !win.topBarState) return
  win.topBarState.interactiveZones = []
  if (win.restorePassiveTopBar) win.restorePassiveTopBar()
}

const TOP_BAR_HEIGHT = 24
const TOP_BAR_PASSIVE_HEIGHT = 28
const RAISED_REGION_PAD = 60

const CURSOR_POLL_FAST_MS = 50
const CURSOR_POLL_SLOW_MS = 150
const NEAR_BAR_MARGIN = 200

const MENU_CLOSE_GRACE_MS = 300

const DISPLAY_SETTLE_PASSES_MS = [300, 1500, 4000]

const shells = new Map()
let desktopWallpaperController = null

let cursorTracker = null

function clearCloseGrace(state) {
  if (state.closeGraceTimer) {
    clearTimeout(state.closeGraceTimer)
    state.closeGraceTimer = null
  }
}

function closeActiveMenu(win, state) {
  clearCloseGrace(state)
  if (win.isDestroyed() || !state.activeRegion) return
  win.webContents.send('topbar/close-menus')
}

function scheduleMenuClose(win, state) {
  if (!shouldAutoCloseMenu(state) || state.closeGraceTimer) return
  state.closeGraceTimer = setTimeout(() => {
    state.closeGraceTimer = null
    closeActiveMenu(win, state)
  }, MENU_CLOSE_GRACE_MS)
}

function hookSurfaceOwnsTopBar(win) {
  return windowSwitcher.ownsTopBar(win) || displayModePicker.isActive(win) || smartScreenPrompt.isActive(win)
}

function isCursorInBarRow(cursor, bounds) {
  return cursor.y >= bounds.y && cursor.y < bounds.y + TOP_BAR_HEIGHT &&
         cursor.x >= bounds.x && cursor.x < bounds.x + bounds.width
}

function evaluateTopBarInteraction(win, state, knownCursor = null) {
  if (win.isDestroyed()) return
  if (launcher.isLauncherActive(win)) return
  if (hookSurfaceOwnsTopBar(win)) return
  const bounds = state.bounds
  const cursor = knownCursor || screen.getCursorScreenPoint()

  const inBarRow = isCursorInBarRow(cursor, bounds)

  let inInteractive
  if (state.activeRegion) {
    inInteractive = inBarRow || isPointInMenuHotZone(cursor, bounds, state.activeRegion)
  } else {
    inInteractive = inBarRow
      && isCursorInInteractiveZone(cursor.x - bounds.x, state.interactiveZones, bounds.width)
      && !isTopBarCoveredByFullscreenApp(win, shellSurfaces.isShellSurface)
  }

  if (inInteractive) {
    clearCloseGrace(state)
    if (state.ignoring) {
      state.ignoring = false
      win.setIgnoreMouseEvents(false)
    }
  } else {
    if (!state.ignoring) {
      state.ignoring = true
      win.setIgnoreMouseEvents(true)
    }
    scheduleMenuClose(win, state)
  }
}

function isCursorNearBarBand(cursor, state) {
  if (state.activeRegion) return true
  const bounds = state.bounds
  if (cursor.x < bounds.x || cursor.x >= bounds.x + bounds.width) return false
  return cursor.y >= bounds.y - NEAR_BAR_MARGIN && cursor.y < bounds.y + TOP_BAR_HEIGHT + NEAR_BAR_MARGIN
}

function evaluationCanChangeTopBar(cursor, state) {
  return !state.ignoring || Boolean(state.activeRegion) || isCursorInBarRow(cursor, state.bounds)
}

function trackCursorInteraction() {
  if (shells.size === 0) return CURSOR_POLL_SLOW_MS
  const cursor = screen.getCursorScreenPoint()
  const nearest = screen.getDisplayNearestPoint(cursor)
  let needsFastPoll = false
  for (const shell of shells.values()) {
    const state = shell.topBarState
    if (shell.display.id === nearest.id || !state.ignoring || state.activeRegion) {
      if (evaluationCanChangeTopBar(cursor, state)) evaluateTopBarInteraction(shell.topBar, state, cursor)
    }
    if (!needsFastPoll && isCursorNearBarBand(cursor, state)) needsFastPoll = true
  }
  return needsFastPoll ? CURSOR_POLL_FAST_MS : CURSOR_POLL_SLOW_MS
}

function scheduleCursorTracking(interval) {
  cursorTracker = setTimeout(() => {
    const nextInterval = trackCursorInteraction()
    scheduleCursorTracking(nextInterval)
  }, interval)
}

function startCursorTracking() {
  if (cursorTracker) return
  scheduleCursorTracking(CURSOR_POLL_FAST_MS)
}

function desktopWindowHandle(win) {
  return win.getNativeWindowHandle().readUInt32LE(0)
}

function desktopScreenCenter(display) {
  return screen.dipToScreenPoint(displayCenter(display.bounds))
}

function hostDesktopInShellWindow(shell) {
  if (!shellWindow || shell.desktop.isDestroyed()) return
  shell.desktopHosted = shellWindow.hostDesktopWindow(desktopWindowHandle(shell.desktop), desktopScreenCenter(shell.display))
}

function sameBounds(a, b) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function placeWindow(win, bounds) {
  win.setBounds(bounds)
  if (!sameBounds(win.getBounds(), bounds)) win.setBounds(bounds)
}

function liveDisplayBounds(displayId) {
  const display = screen.getAllDisplays().find((candidate) => candidate.id === displayId)
  return display ? display.bounds : null
}

function placeDesktopWindow(shell) {
  if (shell.desktop.isDestroyed()) return
  if (shell.desktopHosted) {
    shellWindow.placeHostedDesktopWindow(desktopWindowHandle(shell.desktop), desktopScreenCenter(shell.display))
    if (shell.desktop.isNativeWallpaper) {
      shell.desktop.syncPhysicalSize(shell.display)
      desktopWallpaperController?.repaint()
    }
    return
  }
  const { x, y, width, height } = shell.display.bounds
  placeWindow(shell.desktop, { x, y, width, height })
  if (shell.desktop.isNativeWallpaper) desktopWallpaperController?.repaint()
}

function keepLiveWallpapersAboveDesktopWindows() {
  winEvents.subscribe('liveWallpaper', [EVENT_OBJECT_SHOW], (hwnd) => {
    if (shellWindow.isLiveWallpaperWindow(hwnd)) shellWindow.sendHostedDesktopWindowsToBottom()
  })
}

function resyncHostedDesktopSizes() {
  if (!shellWindow) return
  for (const shell of shells.values()) {
    if (!shell.desktopHosted || shell.desktop.isDestroyed()) continue
    shellWindow.resyncHostedDesktopWindowSize(desktopWindowHandle(shell.desktop), desktopScreenCenter(shell.display))
  }
}

function fitShellWindowToScreens() {
  if (!shellWindow) return
  shellWindow.fitToVirtualScreen()
  for (const shell of shells.values()) {
    if (shell.desktopHosted) placeDesktopWindow(shell)
  }
}

function createDesktopWindow(display) {
  const nativeDesktop = desktopWallpaper.createNativeDesktopWindow(display)
  if (nativeDesktop) return nativeDesktop

  const { x, y, width, height } = display.bounds

  const win = new BrowserWindow({
    x, y, width, height,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    transparent: false,
    backgroundColor: '#1a1a2e',
    roundedCorners: false,
    thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  })

  win.setAlwaysOnTop(false)
  loadAppURL(win, getURL('desktop'))

  return win
}

function reloadDesktopWallpapers() {
  let repaintedNative = false
  for (const shell of shells.values()) {
    if (shell.desktop.isDestroyed()) continue
    if (shell.desktop.isNativeWallpaper) {
      repaintedNative = true
    } else {
      shell.desktop.webContents.reload()
    }
  }
  if (repaintedNative) desktopWallpaperController?.repaint()
}

function shellForTopBar(win) {
  for (const shell of shells.values()) {
    if (shell.topBar === win) return shell
  }
  return null
}

function sinkTopBar(shell) {
  sinkPassiveTopBar(shell, shellWindow ? shellWindow.windowHandle() : 0)
}

function forceShellBounds(shell) {
  if (!shell) return
  placeDesktopWindow(shell)
  if (shell.topBar.isDestroyed()) return
  if (isTopBarRaised(shell)) {
    shell.topBar.keepRaisedOnOwnDisplay()
  } else {
    shell.topBar.restorePassiveBounds()
    sinkTopBar(shell)
  }
  shell.topBar.refreshBarBounds()
}

function isTopBarRaised(shell) {
  if (shell.topBar.isDestroyed()) return false
  return Boolean(shell.topBarState.activeRegion)
    || Boolean(shell.topBarState.passiveRestore && shell.topBarState.passiveRestore.isPending())
    || launcher.isLauncherActive(shell.topBar)
    || hookSurfaceOwnsTopBar(shell.topBar)
}

function createTopBarWindow(display) {
  const { x, y, width } = display.bounds

  const win = new BrowserWindow({
    x, y, width,
    height: TOP_BAR_PASSIVE_HEIGHT,
    minHeight: 1,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    transparent: true,
    thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
      backgroundThrottling: false,
    },
  })

  win.setAlwaysOnTop(false)
  win.setIgnoreMouseEvents(true)
  loadAppURL(win, getURL('topbar', display.id))

  const state = {
    displayId: display.id,
    ignoring: true,
    activeRegion: null,
    interactiveZones: null,
    bounds: win.getBounds(),
    closeGraceTimer: null,
    menuFocusable: false,
    menuFocusReturnTarget: 0,
    passiveRestore: null,
    raisedBoundsSet: false,
  }
  win.topBarState = state

  const applyMenuFocus = (requested, { restorePrevious = true } = {}) => {
    let foreground = 0
    if (requested) {
      try { foreground = winFocus.getForegroundWindow() } catch {}
    }
    const plan = planMenuFocusChange({
      currentFocusable: state.menuFocusable,
      currentReturnTarget: state.menuFocusReturnTarget,
      requested: Boolean(requested),
      hasActiveRegion: Boolean(state.activeRegion),
      foreground,
      isShellSurface: shellSurfaces.isShellSurface,
    })
    state.menuFocusable = plan.focusable
    state.menuFocusReturnTarget = plan.returnTarget
    if (plan.takeFocus) {
      clearCloseGrace(state)
      win.setFocusable(true)
      try {
        const hwnd = win.getNativeWindowHandle().readUInt32LE(0)
        winFocus.forceForeground(hwnd)
      } catch (e) {
        console.error('[main] topbar menu forceForeground error:', e.message)
      }
      win.focus()
    } else if (plan.releaseFocus) {
      win.setFocusable(false)
      if (restorePrevious && plan.restoreTarget) winFocus.activateWindow(plan.restoreTarget)
    }
  }

  win.refreshBarBounds = () => {
    if (win.isDestroyed()) return
    state.bounds = win.getBounds()
  }

  const ownDisplayBounds = () => liveDisplayBounds(display.id) ?? screen.getDisplayMatching(win.getBounds()).bounds

  win.setRaisedBounds = (bottom) => {
    if (win.isDestroyed()) return
    const db = ownDisplayBounds()
    const height = Math.min(db.height, Math.max(TOP_BAR_PASSIVE_HEIGHT, Math.ceil(bottom) + RAISED_REGION_PAD))
    state.raisedBoundsSet = true
    placeWindow(win, { x: db.x, y: db.y, width: db.width, height })
  }

  win.restoreFullBounds = () => {
    if (win.isDestroyed()) return
    const db = ownDisplayBounds()
    placeWindow(win, { x: db.x, y: db.y, width: db.width, height: db.height })
  }

  win.restorePassiveBounds = () => {
    if (win.isDestroyed()) return
    const db = ownDisplayBounds()
    state.raisedBoundsSet = false
    placeWindow(win, { x: db.x, y: db.y, width: db.width, height: Math.min(db.height, TOP_BAR_PASSIVE_HEIGHT) })
  }

  win.ensureRaisedBounds = () => {
    if (win.isDestroyed() || state.raisedBoundsSet) return
    state.raisedBoundsSet = true
    win.restoreFullBounds()
  }

  win.keepRaisedOnOwnDisplay = () => {
    if (win.isDestroyed()) return
    const db = ownDisplayBounds()
    const height = Math.min(db.height, Math.max(TOP_BAR_PASSIVE_HEIGHT, win.getBounds().height))
    placeWindow(win, { x: db.x, y: db.y, width: db.width, height })
  }

  const sinkToPassiveState = () => {
    win.setAlwaysOnTop(false)
    win.restorePassiveBounds()
    sinkTopBar(shellForTopBar(win))
  }

  const passiveRestore = createDeferredPassiveRestore(() => {
    if (win.isDestroyed()) return
    if (state.activeRegion || launcher.isLauncherActive(win) || hookSurfaceOwnsTopBar(win)) return
    sinkToPassiveState()
    evaluateTopBarInteraction(win, state)
  })
  state.passiveRestore = passiveRestore
  win.cancelPendingPassiveRestore = () => passiveRestore.cancel()

  win.reconcileTopBarInteraction = () => {
    if (win.isDestroyed()) return
    if (launcher.isLauncherActive(win)) return
    if (hookSurfaceOwnsTopBar(win)) return
    if (!state.menuFocusable && win.isFocusable()) win.setFocusable(false)
    state.ignoring = true
    win.setIgnoreMouseEvents(true)
    evaluateTopBarInteraction(win, state)
  }

  win.restorePassiveTopBar = () => {
    if (win.isDestroyed()) return
    if (launcher.isLauncherActive(win)) return
    if (hookSurfaceOwnsTopBar(win)) return
    passiveRestore.cancel()
    clearCloseGrace(state)
    state.activeRegion = null
    state.menuFocusable = false
    state.menuFocusReturnTarget = 0
    win.watchInputWhileRegionArmed(false)
    win.setAlwaysOnTop(false)
    if (win.isFocusable()) win.setFocusable(false)
    win.restorePassiveBounds()
    sinkTopBar(shellForTopBar(win))
    state.ignoring = true
    win.setIgnoreMouseEvents(true)
    evaluateTopBarInteraction(win, state)
  }

  let snapBackQueued = false
  let recentSnapBacks = []

  const snapBackIfPushedAway = () => {
    snapBackQueued = false
    const shell = shells.get(display.id)
    if (!shell || shell.topBar !== win || win.isDestroyed()) return
    if (!liveDisplayBounds(display.id)) return
    if (misplacedShells([{ ...shellPlacement(shell), display: liveDisplayBounds(display.id), desktop: null }]).length === 0) return
    const plan = planSnapBack(recentSnapBacks, Date.now())
    recentSnapBacks = plan.recent
    if (!plan.allowed) return
    console.log(`[main] Ridge of display ${display.id} was moved off its place, putting it back`)
    forceShellBounds(shell)
  }

  const queueSnapBack = () => {
    if (snapBackQueued) return
    snapBackQueued = true
    setImmediate(snapBackIfPushedAway)
  }

  win.on('move', () => {
    win.refreshBarBounds()
    queueSnapBack()
  })
  win.on('resize', () => {
    win.refreshBarBounds()
    queueSnapBack()
  })

  const onTopBarInput = (_event, input) => {
    if (input.type !== 'mouseDown') return
    if (!state.activeRegion) return
    if (launcher.isLauncherActive(win)) return
    if (hookSurfaceOwnsTopBar(win)) return
    const click = { x: state.bounds.x + input.x, y: state.bounds.y + input.y }
    if (!shouldClickCloseMenu(click, state.bounds, state.activeRegion)) return
    closeActiveMenu(win, state)
  }

  win.watchInputWhileRegionArmed = (armed) => {
    if (win.isDestroyed()) return
    win.webContents.removeListener('input-event', onTopBarInput)
    if (armed) win.webContents.on('input-event', onTopBarInput)
  }

  const onSetActiveRegion = (event, region) => {
    if (win.isDestroyed()) return
    if (launcher.isLauncherActive(win)) return
    if (hookSurfaceOwnsTopBar(win)) return
    if (event.sender !== win.webContents) return
    if (region) {
      passiveRestore.cancel()
      state.activeRegion = region
      win.setRaisedBounds(region.bottom)
      raiseTopBar(win)
    } else {
      clearCloseGrace(state)
      const hadActiveRegion = Boolean(state.activeRegion)
      state.activeRegion = null
      applyMenuFocus(false)
      if (hadActiveRegion) {
        passiveRestore.schedule()
      } else if (!passiveRestore.isPending()) {
        sinkToPassiveState()
      }
    }
    win.watchInputWhileRegionArmed(Boolean(region))
    evaluateTopBarInteraction(win, state)
  }
  ipcMain.on('topbar/set-active-region', onSetActiveRegion)

  const onSetMenuFocus = (event, focused) => {
    if (win.isDestroyed()) return
    if (launcher.isLauncherActive(win)) return
    if (hookSurfaceOwnsTopBar(win)) return
    if (event.sender !== win.webContents) return
    applyMenuFocus(Boolean(focused))
    evaluateTopBarInteraction(win, state)
  }
  ipcMain.on('topbar/set-menu-focus', onSetMenuFocus)

  const onSetInteractiveZones = (event, zones) => {
    if (win.isDestroyed()) return
    if (event.sender !== win.webContents) return
    state.interactiveZones = sanitizeInteractiveZones(zones, state.bounds.width)
    evaluateTopBarInteraction(win, state)
  }
  ipcMain.on('topbar/set-interactive-zones', onSetInteractiveZones)

  win.on('blur', () => {
    if (launcher.isLauncherActive(win)) {
      launcher.handleBlur(win)
      return
    }
    const blurPlan = planMenuBlur(state)
    if (blurPlan.releaseFocus) applyMenuFocus(false, { restorePrevious: false })
    if (blurPlan.closeMenu) closeActiveMenu(win, state)
  })
  win.on('closed', () => {
    passiveRestore.cancel()
    clearCloseGrace(state)
    ipcMain.removeListener('topbar/set-active-region', onSetActiveRegion)
    ipcMain.removeListener('topbar/set-menu-focus', onSetMenuFocus)
    ipcMain.removeListener('topbar/set-interactive-zones', onSetInteractiveZones)
    settledTopBars.delete(win)
  })

  win.webContents.once('did-finish-load', () => {
    try {
      registerAppBar(win, display, TOP_BAR_HEIGHT)
    } catch (err) {
      console.error(`[main] Failed to register appbar on display ${display.id}:`, err)
    }

    setTimeout(() => {
      const shell = [...shells.values()].find(s => s.topBar === win)
      if (shell) forceShellBounds(shell)
      markTopBarSettled(win)
    }, 300)
  })

  return win
}

function createShellForDisplay(display) {
  console.log(`[main] Creating shell for display ${display.id}: ${display.bounds.width}x${display.bounds.height} @ ${display.scaleFactor}x DPI`)

  const desktop = createDesktopWindow(display)
  const topBar = createTopBarWindow(display)

  const shell = { desktop, topBar, display, topBarState: topBar.topBarState, desktopHosted: false }
  shells.set(display.id, shell)
  try {
    registerAppBar(topBar, display, TOP_BAR_HEIGHT)
  } catch (err) {
    console.error(`[main] Failed to register appbar on display ${display.id}:`, err)
  }
  hostDesktopInShellWindow(shell)
  sinkTopBar(shell)
  if (desktop.isNativeWallpaper) desktopWallpaperController?.repaint()
  return { desktop, topBar }
}

function destroyShellForDisplay(displayId) {
  const shell = shells.get(displayId)
  if (!shell) return

  console.log(`[main] Destroying shell for display ${displayId}`)

  try { unregisterAppBar(shell.topBar) } catch (e) { /* ignore */ }
  if (!shell.topBar.isDestroyed()) shell.topBar.destroy()
  if (!shell.desktop.isDestroyed()) {
    if (shell.desktopHosted) shellWindow.forgetHostedDesktopWindow(desktopWindowHandle(shell.desktop))
    shell.desktop.destroy()
  }

  shells.delete(displayId)
  reviewTopBarsSettled()
}

function repositionShell(display) {
  const shell = shells.get(display.id)
  if (!shell) return

  console.log(`[main] Repositioning shell for display ${display.id}: ${display.bounds.width}x${display.bounds.height} @ ${display.scaleFactor}x DPI`)

  shell.display = display
  forceShellBounds(shell)

  try {
    registerAppBar(shell.topBar, display, TOP_BAR_HEIGHT)
  } catch (err) {
    console.error(`[main] Failed to re-register appbar on display ${display.id}:`, err)
  }

  setTimeout(() => forceShellBounds(shell), 300)
}


function syncShellsToDisplays() {
  const shellDisplays = [...shells.values()].map((shell) => shell.display)
  const plan = planDisplayShells(shellDisplays, screen.getAllDisplays())
  if (!planChangesShells(plan)) return
  for (const displayId of plan.stale) destroyShellForDisplay(displayId)
  for (const display of plan.missing) createShellForDisplay(display)
  for (const display of plan.moved) repositionShell(display)
  fitShellWindowToScreens()
}

function shellPlacement(shell) {
  return {
    displayId: shell.display.id,
    display: shell.display.bounds,
    topBar: shell.topBar.isDestroyed() ? null : shell.topBar.getBounds(),
    raised: isTopBarRaised(shell),
    passiveHeight: Math.min(shell.display.bounds.height, TOP_BAR_PASSIVE_HEIGHT),
    desktop: shell.desktopHosted || shell.desktop.isDestroyed() ? null : shell.desktop.getBounds(),
  }
}

function putMisplacedShellsBack() {
  const misplaced = misplacedShells([...shells.values()].map(shellPlacement))
  for (const displayId of misplaced) {
    console.log(`[main] Putting the shell of display ${displayId} back on its display`)
    forceShellBounds(shells.get(displayId))
  }
  if (misplaced.length > 0) fitShellWindowToScreens()
}

function reconcileShellsWithDisplays() {
  syncShellsToDisplays()
  reassertAll()
  putMisplacedShellsBack()
  refitWindowsToWorkAreas()
}

let displaySettleTimers = []

function reconcileShellsOnceDisplaysSettle() {
  for (const timer of displaySettleTimers) clearTimeout(timer)
  const lastPass = DISPLAY_SETTLE_PASSES_MS.length - 1
  displaySettleTimers = DISPLAY_SETTLE_PASSES_MS.map((delay, pass) => setTimeout(() => {
    reconcileShellsWithDisplays()
    if (pass === lastPass) resyncHostedDesktopSizes()
  }, delay))
}

function createScreenshotWindow() {
  const win = new BrowserWindow({
    width: 1,
    height: 1,
    x: -10000,
    y: -10000,
    frame: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: true,
    transparent: true,
    thickFrame: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  loadAppURL(win, getURL('screenshot'))

  return win
}

function createDisplayIdentifyWindow({ number, bounds }) {
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    transparent: true,
    thickFrame: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    win.setBounds(bounds)
    win.showInactive()
  })
  win.loadURL(`${getURL('identify')}&number=${number}`)
  return win
}


const SETUP_WINDOW_WIDTH = 480
const SETUP_WINDOW_INITIAL_HEIGHT = 208
const SETUP_WINDOW_BACKGROUND = '#f9fafb'
const STARTUP_SIGN_IN_DELAY_MS = 2500

let shellModeRunning = false
let setupWin = null

function setupWindowUrl(page) {
  const base = getURL('setup')
  return page ? `${base}&page=${encodeURIComponent(page)}` : base
}

function createSetupWindow(page) {
  if (setupWin && !setupWin.isDestroyed()) {
    if (setupWin.isMinimized()) setupWin.restore()
    setupWin.focus()
    return setupWin
  }
  setupWin = new BrowserWindow({
    width: SETUP_WINDOW_WIDTH,
    height: SETUP_WINDOW_INITIAL_HEIGHT,
    frame: false,
    resizable: false,
    center: true,
    transparent: false,
    backgroundColor: SETUP_WINDOW_BACKGROUND,
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  })

  loadAppURL(setupWin, setupWindowUrl(page))

  setupWin.on('closed', () => {
    setupWin = null
    if (!shellModeRunning) app.quit()
  })

  return setupWin
}

function closeSetupWindow() {
  if (!setupWin || setupWin.isDestroyed()) return
  setupWin.removeAllListeners('closed')
  setupWin.close()
  setupWin = null
}

let settingsWin = null
let currentSettingsPage = null
let pendingSettingsPage = null

function exposedOwnWindowHandles() {
  const handles = pluginWindows.nativeHandles()
  if (settingsWin && !settingsWin.isDestroyed()) {
    try { handles.push(settingsWin.getNativeWindowHandle().readUInt32LE(0)) } catch {}
  }
  return handles
}

function arrangeableOwnWindowHandles() {
  const handles = exposedOwnWindowHandles()
  if (setupWin && !setupWin.isDestroyed()) {
    try { handles.push(setupWin.getNativeWindowHandle().readUInt32LE(0)) } catch {}
  }
  return handles
}

function settingsWindowHandles() {
  if (!settingsWin || settingsWin.isDestroyed()) return []
  try { return [settingsWin.getNativeWindowHandle().readUInt32LE(0)] } catch { return [] }
}

const SETTINGS_TITLE_BAR_HEIGHT = 40
const SETTINGS_WIDTH = 1200
const SETTINGS_MIN_WIDTH = 940

function settingsTitleBarOverlay() {
  return { ...theme.getTitleBarOverlayColors(), height: SETTINGS_TITLE_BAR_HEIGHT }
}

function repaintSettingsChrome() {
  if (!settingsWin || settingsWin.isDestroyed()) return
  settingsWin.setBackgroundColor(theme.getWindowBackground())
  settingsWin.setTitleBarOverlay(settingsTitleBarOverlay())
}

function bringSettingsForward() {
  const [hwnd] = settingsWindowHandles()
  if (hwnd) winFocus.activateWindow(hwnd)
  settingsWin.focus()
}

function createSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    bringSettingsForward()
    return settingsWin
  }
  settingsWin = new BrowserWindow({
    title: 'Settings',
    width: SETTINGS_WIDTH,
    height: 800,
    minWidth: SETTINGS_MIN_WIDTH,
    maxWidth: SETTINGS_WIDTH,
    minHeight: 560,
    maximizable: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: settingsTitleBarOverlay(),
    resizable: true,
    center: true,
    transparent: false,
    skipTaskbar: false,
    show: false,
    backgroundColor: theme.getWindowBackground(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  })
  settingsWin.on('page-title-updated', (e) => e.preventDefault())
  windowSystemMenu.enableSystemMenu(settingsWin)
  windowCorners.roundOwnWindow(settingsWin)
  loadAppURL(settingsWin, getURL('settings'))
  settingsWin.once('ready-to-show', () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.show()
  })
  settingsWin.on('closed', () => {
    settingsWin = null
    currentSettingsPage = null
    pendingSettingsPage = null
    openApps.refresh()
    for (const shell of shells.values()) {
      const tb = shell.topBar
      if (tb && !tb.isDestroyed()) {
        if (!isTopBarRaised(shell)) sinkTopBar(shell)
        try { tb.webContents.invalidate() } catch {}
      }
    }
  })
  return settingsWin
}

function openSettingsToPage(page, afterNavigate) {
  pendingSettingsPage = page
  const win = createSettingsWindow()
  if (!win) return
  const send = () => {
    if (!win || win.isDestroyed()) return
    win.webContents.send('windows/settings-navigate', page)
    afterNavigate?.(win)
    if (win.isMinimized()) win.restore()
    win.focus()
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()
}

function openSettingsToPlugins(deepInstall) {
  openSettingsToPage('plugins', deepInstall ? (win) => win.webContents.send('plugins/deep-install', deepInstall) : undefined)
}

function openSettingsFromHotkey() {
  if (!settingsWin || settingsWin.isDestroyed()) pendingSettingsPage = null
  const win = createSettingsWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
}

function handleDeepLink(rawUrl) {
  console.log('[deeplink] received:', rawUrl)
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    return
  }
  if (parsed.protocol !== 'alpine-shell:') return
  const action = (parsed.hostname || parsed.pathname.replace(/^\/+/, '')).toLowerCase()
  if (action === 'install-plugin') {
    const id = parsed.searchParams.get('id')
    if (!id) return
    openSettingsToPlugins({ id, version: parsed.searchParams.get('version') || '' })
    return
  }
  if (action === 'enable-preview') {
    updater.setPreferences({ channel: 'nightly' })
    openSettingsToPage('updates')
    return
  }
  if (action === 'open-app') {
    openPluginApp(parsed.searchParams.get('plugin'), parsed.searchParams.get('app'))
  }
}

// A shortcut in a plugin's launcher folder points here rather than at anything the plugin
// ships, so launching an app goes through the shell like opening a file does. Any local
// process can invoke a URL scheme, so the command is not taken from the URL: only the
// openCommand the plugin declared for that folder is ever sent, and only while it is on.
function openPluginApp(pluginId, app) {
  if (!pluginId || !app) return
  const record = plugins.listPlugins().find((entry) => entry.id === pluginId)
  if (!record || record.enabled === false || record.loadable !== true) {
    shellNotice.show({
      title: 'Alpine Shell',
      message: `${app} needs the ${pluginId} plugin, which is not enabled.`,
      tone: 'error',
      action: { label: 'Open plugins', run: () => openSettingsToPlugins() },
      timeoutMs: 0,
    })
    return
  }
  const folder = ((record.contributes && record.contributes.launcherFolders) || []).find((entry) => entry.openCommand)
  if (!folder) return
  shellNotice.show({ id: 'open-app', title: record.name || pluginId, message: `Opening ${app}…`, busy: true, pill: true, timeoutMs: 0 })
  pluginBackendHost
    .sendCommand(pluginId, folder.openCommand, { app }, { timeoutMs: OPEN_APP_TIMEOUT_MS })
    .then((reply) => {
      const value = reply.ok && reply.value && typeof reply.value === 'object' ? reply.value : {}
      const failed = !reply.ok || value.ok === false
      shellNotice.show({
        id: 'open-app',
        title: record.name || pluginId,
        message: value.message || (failed ? `${app} could not be opened: ${reply.error || 'the plugin refused'}` : `${app} is open.`),
        tone: failed ? 'error' : 'success',
        pill: !failed,
        timeoutMs: failed ? 0 : 5000,
      })
    })
    .catch((e) => console.error('[deeplink] open-app failed:', e && e.message))
}

ipc.handle('windows/open-settings', (_event, page) => {
  const target = typeof page === 'string' && page ? page : null
  const wasOpen = settingsWin && !settingsWin.isDestroyed()
  pendingSettingsPage = target
  createSettingsWindow()
  if (wasOpen && target && settingsWin && !settingsWin.isDestroyed()) {
    const wc = settingsWin.webContents
    if (wc.isLoading()) {
      wc.once('did-finish-load', () => {
        if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('windows/settings-navigate', target)
      })
    } else {
      wc.send('windows/settings-navigate', target)
    }
  }
})

ipc.handle('windows/open-sign-in', () => {
  if (licence.status().state !== 'unlicensed') return
  createSetupWindow('signIn')
})

ipc.handle('windows/close-settings', () => {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.destroy()
  }
})

ipc.handle('windows/set-settings-page', (_event, name) => {
  currentSettingsPage = typeof name === 'string' && name ? name : null
  openApps.refresh()
})

const { SETTINGS_ICON_DATA_URL } = require('./settingsIcon')
ipc.answerSync('windows/settings-icon', () => SETTINGS_ICON_DATA_URL)
ipc.answerSync('windows/settings-init', () => pendingSettingsPage)
const SETTINGS_APP_PATH = 'alpine:settings'
openApps.setShellAppsProvider(() => {
  if (!settingsWin || settingsWin.isDestroyed()) return []
  let hwnd = 0
  try { hwnd = settingsWin.getNativeWindowHandle().readUInt32LE(0) } catch { return [] }
  return [{ id: -1, hwnd, name: 'Settings', title: currentSettingsPage || 'Settings', path: SETTINGS_APP_PATH, icon: SETTINGS_ICON_DATA_URL }]
})

app.whenReady().then(startApp).catch(recoverFromFailedStart).catch(() => app.exit(1))

function recoverFromFailedStart(error) {
  console.error('[main] Alpine Shell could not start:', error)
  crashLog.record('startup-failed', describeError(error))
  try { if (shellWindow) shellWindow.destroy() } catch {}
  try { unregisterAll() } catch {}
  if (tryRollbackStagedSwap()) {
    console.error('[main] Rolled back failed update swap to the previous Alpine Shell version')
    app.exit(1)
    return
  }
  const plan = bootRecovery.planFailedStart({
    guarded: guardsThisLaunch(),
    updaterAwaitsReady: getUpdateReadyMarkerPath() !== null && !updateReadySignalled,
    get explorerHostsShell() { return explorerShell.shellHostedByExplorer() },
    get optedOut() { return installer.isShellOptedOut() },
  })
  if (plan.action === bootRecovery.HAND_SIGN_IN_TO_EXPLORER) {
    handSignInToExplorer(() => app.exit(1))
    return
  }
  if (plan.action === bootRecovery.FALL_BACK_TO_EXPLORER) bootRecovery.fallBackToExplorer(plan)
  app.exit(1)
}

function handSignInToExplorer(done) {
  const revert = installer.revertShellTemporarily()
  if (!revert.success) {
    console.error('[main] The hand-back helper did not start, so Explorer takes the shell directly:', revert.error)
    bootRecovery.fallBackToExplorer({ startExplorer: true })
    done()
    return
  }
  setTimeout(() => {
    if (!installer.isRevertHelperRunning(revert.handoff)) {
      revert.abandonHandoff()
      bootRecovery.fallBackToExplorer({ startExplorer: true })
    }
    done()
  }, HAND_BACK_CONFIRM_DELAY_MS)
}

async function startApp() {
  grantOnlyShellPermissions()
  if (!isDev) Menu.setApplicationMenu(null)

  if (process.argv.includes('--uninstall-cleanup')) {
    installer.revertSystemChanges()
    app.exit(0)
    return
  }

  if (process.argv.includes('--uninstall')) {
    installer.uninstall()
    app.quit()
    return
  }

  if (!gotSingleInstanceLock) return

  if (setup.shouldLeaveShellToExplorer(process.argv)) {
    console.log('[main] Explorer holds the shell until the next sign-in, so this autostart launch exits')
    uncountThisLaunch()
    app.exit(0)
    return
  }

  const startupLink = process.argv.find((a) => typeof a === 'string' && a.startsWith('alpine-shell://'))
  const startupFile = fileHandlers.findHandledFile(process.argv)
  if (shellExclusivity.exitsWithoutRunningShell({ packaged: !isDev, launchedForLinkOrFile: Boolean(startupLink || startupFile) })) {
    console.log('[main] Alpine Shell is not running, so this link or file launch exits')
    uncountThisLaunch()
    app.exit(0)
    return
  }

  const wallpaperExts = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.webp'])
  const wallpaperScaler = startWallpaperScaling({ onServedCopyOutgrown: reloadDesktopWallpapers })
  desktopWallpaperController = desktopWallpaper.createDesktopWallpaperController({
    getShells: () => shells,
    resolveSourcePath: (filePath) => wallpaperScaler.servedFileFor(filePath),
  })
  wallpaper.onWallpaperPathChange((filePath) => desktopWallpaperController.update(filePath))
  protocol.handle('alpine-wallpaper', async (request) => {
    const url = new URL(request.url)
    const filePath = url.searchParams.get('p')
    if (!filePath) return new Response(null, { status: 400 })
    const ext = path.extname(filePath).toLowerCase()
    if (!wallpaperExts.has(ext)) return new Response(null, { status: 403 })
    const servedPath = await wallpaperScaler.servedFileFor(filePath)
    const response = await net.fetch(pathToFileURL(servedPath).href)
    return new Response(response.body, {
      status: response.status,
      headers: {
        ...Object.fromEntries(response.headers),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  })

  protocol.handle('alpine-plugin', async (request) => {
    const url = new URL(request.url)
    const relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    const filePath = plugins.resolvePluginFile(url.hostname, relativePath || 'index.js')
    if (!filePath) return new Response(null, { status: 404 })
    const mime = plugins.mimeFor(path.extname(filePath).toLowerCase())
    if (!mime) return new Response(null, { status: 403 })
    try {
      const data = await fs.promises.readFile(filePath)
      return new Response(data, {
        status: 200,
        headers: { 'Content-Type': mime, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  fileHandlers.setPluginsPageOpener(() => openSettingsToPlugins())

  trustedSenders.setTrustedWindowsAccessor(() => ({
    [trustedSenders.SETUP_WINDOW]: setupWin,
    [trustedSenders.SETTINGS_WINDOW]: settingsWin,
  }))

  sqliteWorker.removeLeftoverSnapshots()

  displayIdentify.setBadgeWindowFactory(createDisplayIdentifyWindow)

  ipc.register(wallpaper, network, bluetooth, openApps, topbarColor, foregroundColor, volume, brightness, power, keyboardHook, windowSwitcher, touchpadGestures, displayModePicker, smartScreenPrompt, setup, mediaSession, microphone, battery, batterySaver, systemInfo, screenshot, launcher, appCatalog, appLaunch, minimizeAll, virtualDesktops, frecency, runCommand, launcherHotkey, shellShortcuts, launcherPrefs, trayLayout, trayHost, topbarLayout, appManager, tiling, minimizeToTopbar, windowCorners, openWithPlacement, windowCoverage, displayConfig, displayIdentify, updater, windowsUpdate, clockPrefs, theme, keyboardLayout, googleCalendar, bookmarks, browserTabs, plugins, pluginSettings, pluginLogs, pluginBackendHost, shellNotice, fileHandlers, gpuPreference, colorMode, clipboardHistory, dateTime, licence)

  theme.followColorMode(colorMode)
  theme.onThemeChange(repaintSettingsChrome)

  setup.setShellShutdown(gracefulShutdown)
  packagedAppLaunch.setExplorerAppOpener(setup.openAppInExplorer)
  updater.setSwapHandler(performInstantUpdateSwap)

  launcherHotkey.setTriggerCallback(() => launcher.showFromHotkey())

  windowSwitcher.setLauncherCloser(() => launcher.hideForOverlay())
  if (launcher.setSwitcherCloser) launcher.setSwitcherCloser(() => {
    windowSwitcher.hideForLauncher()
    displayModePicker.hide()
  })
  appLaunch.setShellLinkOpener((link) => handleDeepLink(link))
  activeDisplay.setPreferredDisplayProvider(() => launcher.getActiveDisplayId())

  ipc.handle('setup/test-out', trustedSenders.guardHandler(async () => {
    try {
      licence.requireValid()
    } catch (e) {
      if (e && e.code === 'licence-required') return { error: 'licence-required' }
      throw e
    }
    const testSession = await setup.startTestSession()
    if (testSession.error) return { error: testSession.error }
    if (!setupWin) return { error: null }
    closeSetupWindow()
    startShellMode()
    if (testSession.explorerRetired && trayHost) trayHost.announceTaskbar()
    if (!isDev) guardDesktopAgainstExplorer()
    return { error: null }
  }, [trustedSenders.SETUP_WINDOW]))

  ipcMain.on('setup/fit-window-height', (_event, height) => {
    if (!setupWin || setupWin.isDestroyed() || !Number.isFinite(height)) return
    setupWin.setContentSize(SETUP_WINDOW_WIDTH, Math.ceil(height))
  })

  if (process.argv.includes('--setup')) {
    createSetupWindow()
    return
  }

  if (!isDev && (installer.isPortableRun() || setup.isFirstRun() || !licenceStartupPlan(licence.status()).startShell)) {
    forgetBootAttempts()
    createSetupWindow()
    return
  }

  const launchedByHand = !setup.isAutostartLaunch(process.argv) && !isUpdateRestart() && !startupLink && !startupFile

  if (isUpdateRestart()) installer.clearUpdateHandoff()
  const takeover = await setup.claimDesktop({ launchedByHand })
  const startup = shellExclusivity.planShellStartup({
    packaged: !isDev,
    optedOut: takeover.optedOut,
    launchedByHand,
    explorerHoldsDesktop: takeover.explorerHoldsDesktop,
  })
  if (startup.action === shellExclusivity.SHOW_SETUP) {
    forgetBootAttempts()
    createSetupWindow()
    return
  }
  if (startup.action === shellExclusivity.EXIT_ALPINE) {
    console.error('[main] Windows Explorer holds the desktop and stays there, so Alpine Shell exits instead of running beside it')
    uncountThisLaunch()
    app.exit(0)
    return
  }
  startShellMode(takeover)
  if (takeover.explorerRetired && trayHost) trayHost.announceTaskbar()
  if (!isDev) guardDesktopAgainstExplorer()

  if (startupLink) setTimeout(() => handleDeepLink(startupLink), 500)

  if (startupFile) {
    setTimeout(() => {
      fileHandlers.openFile(startupFile).catch((e) => console.error('[main] file open failed:', e && e.message))
    }, 1500)
  }
}

function getUpdateReadyMarkerPath() {
  const index = process.argv.indexOf('--update-ready-marker')
  if (index === -1 || index + 1 >= process.argv.length) return null
  const value = process.argv[index + 1]
  return value && value.length > 0 ? value : null
}

let stagedUpdateFinalized = false

function isUpdateRestart() {
  return getUpdateReadyMarkerPath() !== null || stagedUpdate.isUpdateSwapLaunch(process.argv)
}

function finalizeStagedUpdateOnce() {
  if (stagedUpdateFinalized || !app.isPackaged || installer.isPortableRun()) return
  stagedUpdateFinalized = true
  try {
    const result = stagedUpdate.finalizeSwap({
      userDataDir: app.getPath('userData'),
      installRoot: installer.getInstallDir(),
      currentVersion: app.getVersion(),
      currentExePath: process.execPath,
    })
    if (result.completedSwap) {
      shellNotice.show({
        id: 'alpine-updated',
        title: 'Alpine Shell',
        message: `Updated to version ${app.getVersion()}`,
        tone: 'success',
        pill: true,
        timeoutMs: 5000,
      })
    }
  } catch (e) {
    console.error('[main] Failed to finalize staged update:', e?.message ?? e)
  }
}

function markTopBarSettled(win) {
  settledTopBars.add(win)
  reviewTopBarsSettled()
}

function reviewTopBarsSettled() {
  if (areAllTopBarsSettled()) {
    forgetBootAttempts()
    finalizeStagedUpdateOnce()
  }
  if (topBarSettleListener) topBarSettleListener()
}

function areAllTopBarsSettled() {
  const topBars = [...shells.values()].map(shell => shell.topBar)
  return topBars.length > 0 && topBars.every(topBar => settledTopBars.has(topBar))
}

function signalShellReadyForUpdate() {
  const markerPath = getUpdateReadyMarkerPath()
  if (!markerPath) return

  const writeMarker = () => {
    if (updateReadySignalled) return
    updateReadySignalled = true
    topBarSettleListener = null
    try {
      fs.writeFileSync(markerPath, String(Date.now()))
    } catch (e) {
      console.error('[main] Failed to write shell-ready marker:', e.message)
    }
  }

  setTimeout(writeMarker, UPDATE_READY_TIMEOUT_MS)

  const primaryShell = shells.get(screen.getPrimaryDisplay().id) || [...shells.values()][0]
  if (!primaryShell || primaryShell.desktop.isDestroyed()) {
    writeMarker()
    return
  }

  let desktopLoaded = primaryShell.desktop.isNativeWallpaper || !primaryShell.desktop.webContents.isLoading()
  const writeMarkerWhenSettled = () => {
    if (desktopLoaded && areAllTopBarsSettled()) writeMarker()
  }

  if (!desktopLoaded) {
    primaryShell.desktop.webContents.once('did-finish-load', () => {
      desktopLoaded = true
      writeMarkerWhenSettled()
    })
  }

  topBarSettleListener = writeMarkerWhenSettled
  writeMarkerWhenSettled()
}

function licenceStartupPlan(status) {
  return planStartupForLicence(status, {
    packaged: !isDev,
    get desktopClaimedByAlpine() { return setup.isDesktopClaimedByAlpine() },
  })
}

function openSignInWhenUnlicensed() {
  const status = licence.status()
  const plan = licenceStartupPlan(status)
  if (!plan.openSignIn) return
  console.error(`[licence] no verifiable licence on this PC (${status.reason}); the shell keeps running and the sign-in window opens`)
  setTimeout(() => createSetupWindow('signIn'), STARTUP_SIGN_IN_DELAY_MS)
}

function wireShellHotkeys() {
  shellHotkeys.on('tile', ({ direction, crossDisplay }) => tiling.handleHotkey(direction, crossDisplay))
  shellHotkeys.on('openFileExplorer', () => appActivator.openFileExplorer())
  shellHotkeys.on('openSettings', () => openSettingsFromHotkey())
  shellHotkeys.on('openEmojiPicker', () => launcher.showEmoji())
  shellHotkeys.on('openClipboardHistory', () => launcher.showClipboardHistory())
  shellHotkeys.on('pasteImageText', () => imageTextPaste.pasteCopiedImageText())
  shellHotkeys.on('openDisplayModePicker', () => displayModePicker.open())
  shellHotkeys.on('minimizeAll', () => minimizeAll.minimizeAll())
  shellHotkeys.on('restoreMinimized', () => minimizeAll.restoreMinimized())
  shellHotkeys.on('switchDesktop', ({ direction }) => virtualDesktops.switchAdjacent(direction))
  shellHotkeys.on('moveWindowToDesktop', ({ direction }) => virtualDesktops.moveForegroundWindow(direction))
  shellHotkeys.on('addDesktop', () => virtualDesktops.addDesktop())
  shellHotkeys.on('closeDesktop', () => virtualDesktops.closeDesktop())
  if (screenshot) {
    shellHotkeys.on('takeScreenshot', () => screenshot.showOverlay())
    shellHotkeys.on('cancelScreenshot', () => screenshot.hideOverlay())
  }
}

function wireKeyCaptures() {
  displayModePicker.setKeyCaptureControl((active) => displayModeKeyCapture.setActive(active))
  displayModeKeyCapture.onKey((action) => displayModePicker.handleKeyAction(action))
  launcher.setEmojiCaptureControl((active, hwnd) => emojiKeyCapture.setActive(active, hwnd))
  emojiKeyCapture.onKey((message) => launcher.forwardEmojiKey(message))
  emojiKeyCapture.onClose(() => launcher.closeEmoji())
}

function routeKeyboardInput(actingAsShell) {
  const handlers = [
    shellShortcuts.handleRecordingKey,
    shellHotkeys.handleWinTap,
    emojiKeyCapture.handleKey,
    displayModeKeyCapture.handleKey,
    shellHotkeys.handleShortcut,
    windowSwitcher.handleKey,
    fixedSurfaceKeys.handleKey,
  ]
  if (actingAsShell) handlers.push(volume.handleKey)
  keyboardHook.setKeyHandlers(handlers)
}

function startShellMode(claimedTakeover = null) {
  if (shellModeRunning) return
  shellModeRunning = true
  openSignInWhenUnlicensed()

  if (isUpdateRestart()) installer.clearUpdateHandoff()

  const takeover = claimedTakeover || setup.takeOverFromExplorer()

  if (shellWindow && takeover.actingAsShell) {
    shellWindow.onAppCommand(volume.applyAppCommand)
    shellWindow.register()
    keepLiveWallpapersAboveDesktopWindows()
    smartScreenHost.start()
  }

  shellSurfaces.setShells(shells)
  switcherWindows.setExposedOwnWindows(exposedOwnWindowHandles)

  tiling.setShells(shells)
  tiling.setExposedOwnWindows(exposedOwnWindowHandles)
  winEvents.setExposedOwnWindows(exposedOwnWindowHandles)
  windowCoverage.setExposedOwnWindows(exposedOwnWindowHandles)
  setAppBarExposedOwnWindows(exposedOwnWindowHandles)
  fixedSurfaceKeys.setArrangeableOwnWindows(arrangeableOwnWindowHandles)
  foregroundColor.setUnsampledWindows(settingsWindowHandles)
  displayModePicker.setShells(shells)
  displayModePicker.setOtherSurfacesCloser(() => {
    launcher.hideForOverlay()
    windowSwitcher.hideForLauncher()
  })
  displayModePicker.setDisplayProvider(() => activeDisplay.currentDisplay())
  smartScreenPrompt.setShells(shells)
  smartScreenPrompt.setOtherSurfacesCloser(() => {
    launcher.hideForOverlay()
    windowSwitcher.hideForLauncher()
    displayModePicker.hide()
  })
  smartScreenPrompt.setDisplayProvider(() => activeDisplay.currentDisplay())
  smartScreenPrompt.setAnswerSink((id, userAction) => smartScreenHost.answer(id, userAction))
  smartScreenHost.onPrompt((prompt) => smartScreenPrompt.show(prompt))

  if (screenshot) {
    screenshot.setOverlayWindowFactory(createScreenshotWindow)
    launcher.setScreenshotStarter(() => setTimeout(() => screenshot.showOverlay(), SCREENSHOT_AFTER_LAUNCHER_MS))
  }

  wireShellHotkeys()
  wireKeyCaptures()
  routeKeyboardInput(takeover.actingAsShell)


  for (const display of screen.getAllDisplays()) {
    createShellForDisplay(display)
  }

  wallpaper.resolveWallpaperPath().then((filePath) => desktopWallpaperController?.update(filePath)).catch(() => {})

  startCursorTracking()

  signalShellReadyForUpdate()

  if (powerThrottling) {
    powerThrottling.applyEcoQosToAllProcesses()
    setTimeout(() => powerThrottling.applyEcoQosToAllProcesses(), 3000)
    const reassertEcoQos = () => powerThrottling.applyEcoQosToAllProcesses()
    powerMonitor.on('on-battery', reassertEcoQos)
    powerMonitor.on('on-ac', reassertEcoQos)
    try { powerMonitor.on('speed-limit-change', reassertEcoQos) } catch {}
    setInterval(reassertEcoQos, 45000)
  }

  if (!isDev) gpuPreference.applyStoredGpuPreference()
  setTimeout(setup.relocateLegacyCursors, LEGACY_CURSOR_RELOCATION_DELAY_MS)

  if (process.env.ALPINE_TRAY_DEBUG) {
    try {
      require('./zorderDebug').start(() => {
        const primaryId = screen.getPrimaryDisplay().id
        return shells.get(primaryId) || [...shells.values()][0]
      })
    } catch (e) {
      console.error('[zorderDebug] start error:', e.message)
    }
  }

  const autostartContext = {
    development: isDev,
    updateRestart: isUpdateRestart(),
    actingAsShell: takeover.actingAsShell,
    launchedByAutostart: setup.isAutostartLaunch(process.argv),
    get ranThisLogon() { return installer.autostartRanThisLogon() },
  }
  setTimeout(() => {
    if (!shellExclusivity.shouldProcessAutostart(autostartContext)) return
    installer.recordAutostartLogon()
    processAutostart().catch((e) => console.error('[autostart] processAutostart error:', e))
  }, 1500)

  screen.on('display-added', (_event, newDisplay) => {
    console.log(`[main] Display added: ${newDisplay.id}`)
    reconcileShellsWithDisplays()
    reconcileShellsOnceDisplaysSettle()
    if (powerThrottling) {
      setTimeout(() => powerThrottling.applyEcoQosToAllProcesses(), 1500)
    }
  })

  screen.on('display-removed', (_event, oldDisplay) => {
    console.log(`[main] Display removed: ${oldDisplay.id}`)
    reconcileShellsWithDisplays()
    reconcileShellsOnceDisplaysSettle()
  })

  screen.on('display-metrics-changed', (_event, display, changedMetrics) => {
    if (isSettingWorkArea()) return

    if (changedMetrics.length === 1 && changedMetrics[0] === 'workArea') {
      const shell = shells.get(display.id)
      if (shell) forceShellBounds(shell)
      scheduleReassert()
      return
    }

    console.log(`[main] Display metrics changed: ${display.id} [${changedMetrics.join(', ')}]`)
    reconcileShellsWithDisplays()
    reconcileShellsOnceDisplaysSettle()
  })

  powerMonitor.on('resume', reconcileShellsOnceDisplaysSettle)
  powerMonitor.on('unlock-screen', reconcileShellsOnceDisplaysSettle)
}

app.on('will-quit', () => {
  unregisterAll()
  smartScreenPrompt.declineAll()
  smartScreenHost.stop()
  revealWindowsOnOtherDesktops()
  undimDisplays()
  if (shellWindow) shellWindow.destroy()
})

function revealWindowsOnOtherDesktops() {
  try { virtualDesktops.revealAll() } catch (e) {
    console.error('[main] desktop windows reveal failed:', e?.message ?? e)
  }
}

function undimDisplays() {
  try { brightness.restoreBatterySaverBrightnessOnShutdown() } catch (e) {
    console.error('[main] battery saver brightness restore failed:', e?.message ?? e)
  }
}

let explorerGuardTimer = null

function guardDesktopAgainstExplorer() {
  if (explorerGuardTimer) return
  explorerGuardTimer = setInterval(async () => {
    const guard = await setup.keepExplorerOffDesktop()
    if (guard.explorerRetired && trayHost) trayHost.announceTaskbar()
    if (!guard.explorerStayed) return
    console.error('[main] Windows Explorer took the desktop and would not leave, so Alpine Shell exits')
    clearInterval(explorerGuardTimer)
    gracefulShutdown()
  }, EXPLORER_GUARD_INTERVAL_MS)
}

function performInstantUpdateSwap({ targetExePath, targetVersion }) {
  const reopenSettingsPage = settingsWin && !settingsWin.isDestroyed() ? (currentSettingsPage || 'updates') : null
  const virtualDesktopsState = virtualDesktops.snapshotState()
  try { frecency.flush() } catch {}
  try { appIcons.flushDiskCache() } catch {}
  const launched = installer.startStagedSwap({
    targetExePath,
    targetVersion,
    virtualDesktopsState,
    reopenSettingsPage,
  })
  if (!launched) return false
  if (explorerGuardTimer) clearInterval(explorerGuardTimer)
  explorerGuardTimer = null
  try { keyboardHook.stop() } catch {}
  try { smartScreenPrompt.declineAll() } catch {}
  try { smartScreenHost.stop() } catch {}
  try { if (trayHost) trayHost.destroy() } catch {}
  try { if (shellWindow) shellWindow.destroy() } catch {}
  app.exit(0)
  return true
}

function gracefulShutdown() {
  try { unregisterAll() } catch {}
  undimDisplays()
  try { if (shellWindow) shellWindow.destroy() } catch {}
  try { frecency.flush() } catch {}
  app.exit(0)
}

process.on('SIGINT', gracefulShutdown)
process.on('SIGTERM', gracefulShutdown)
process.on('SIGBREAK', gracefulShutdown)
process.on('SIGHUP', gracefulShutdown)

const { listenForLauncherQuit } = require('./devLauncherControl')
if (isDev) listenForLauncherQuit({ pipePath: process.env.ALPINE_DEV_CONTROL_PIPE, quit: () => app.quit() })

process.on('uncaughtException', (err) => {
  console.error('[main] Uncaught exception:', err)
  crashLog.record('uncaught-exception', describeError(err))
})

process.on('unhandledRejection', (err) => {
  console.error('[main] Unhandled rejection:', err)
  crashLog.record('unhandled-rejection', describeError(err))
})

app.on('child-process-gone', (_event, details) => {
  if (details.reason === 'clean-exit') return
  crashLog.record('child-process-gone', {
    type: details.type,
    reason: details.reason,
    exitCode: details.exitCode,
    name: details.name ?? details.serviceName ?? null,
  })
})

const isRepeatedRenderError = createRepeatFilter()

ipcMain.on('shell/render-error', (event, detail) => {
  const view = viewOfURL(event.sender.getURL())
  if (isRepeatedRenderError(`render-error:${view}`)) return
  crashLog.record('render-error', {
    view,
    detail: truncateText(typeof detail === 'string' ? detail : String(detail)),
  })
})
