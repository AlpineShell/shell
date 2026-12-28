import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'module'

const nodeRequire = createRequire(import.meta.url)

const DISPLAY_ID = 101
const LAUNCHER_CLOSE_MS = 300

const appCatalogMock = { findItem: vi.fn() }
const appLaunchMock = { launchItem: vi.fn(), launchAdminItem: vi.fn(), uninstallItem: vi.fn(), openItemLocation: vi.fn() }
const appActivatorMock = { warm: vi.fn() }
const winFocusMock = {
  activateWindow: vi.fn(),
  forceForeground: vi.fn(),
  getForegroundWindow: vi.fn(() => 0),
  minimizeWindow: vi.fn(),
  maximizeWindow: vi.fn(),
  closeWindow: vi.fn(),
  insertText: vi.fn(),
  pasteInto: vi.fn(),
}
const shellNoticeMock = { ownsTopBar: vi.fn(() => false) }
const shellSurfacesMock = { topBarForDisplay: vi.fn(), isShellSurface: vi.fn(() => false) }
const topBarZOrderMock = { raiseTopBar: vi.fn() }

function inject(moduleName, exports) {
  const id = nodeRequire.resolve(moduleName)
  nodeRequire.cache[id] = { id, filename: id, loaded: true, exports }
}

inject('electron', {
  BrowserWindow: { fromWebContents: () => null },
  screen: {
    getPrimaryDisplay: () => ({ id: DISPLAY_ID }),
    getDisplayNearestPoint: () => ({ id: DISPLAY_ID }),
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
  },
})
inject('./winFocus.js', winFocusMock)
inject('../appActivator.js', appActivatorMock)
inject('./appCatalog.js', appCatalogMock)
inject('./appLaunch.js', appLaunchMock)
inject('./shellNotice.js', shellNoticeMock)
inject('./shellSurfaces.js', shellSurfacesMock)
inject('./topBarZOrder.js', topBarZOrderMock)

const { default: launcher } = await import('./launcher.js')

function fakeTopBar(overrides = {}) {
  const sent = []
  return {
    sent,
    isDestroyed: () => false,
    isFocusable: () => true,
    setFocusable: vi.fn(),
    setIgnoreMouseEvents: vi.fn(),
    setAlwaysOnTop: vi.fn(),
    setRaisedBounds: vi.fn(),
    focus: vi.fn(),
    getNativeWindowHandle: () => Buffer.alloc(4),
    restorePassiveTopBar: vi.fn(),
    reconcileTopBarInteraction: vi.fn(),
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) },
    topBarState: {
      displayId: DISPLAY_ID,
      ignoring: true,
      activeRegion: null,
      menuFocusable: false,
      passiveRestore: { isPending: () => false },
    },
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  appCatalogMock.findItem.mockReset()
  appLaunchMock.launchItem.mockReset()
  shellNoticeMock.ownsTopBar.mockReset().mockImplementation(() => false)
  shellSurfacesMock.topBarForDisplay.mockReset()
  topBarZOrderMock.raiseTopBar.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('launcher finishHide hand-over to another surface', () => {
  it('keeps the topbar raised when launching an app opens a shell notice', () => {
    const topBar = fakeTopBar()
    shellSurfacesMock.topBarForDisplay.mockReturnValue(topBar)
    appCatalogMock.findItem.mockReturnValue({ id: 7, name: 'Calculator', appId: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' })
    appLaunchMock.launchItem.mockImplementation(() => {
      shellNoticeMock.ownsTopBar.mockReturnValue(true)
      return { success: true }
    })

    launcher.handlers['launcher/show']({ sender: null })
    expect(topBar.topBarState.ignoring).toBe(false)

    launcher.handlers['launcher/launch'](null, 7)
    vi.advanceTimersByTime(LAUNCHER_CLOSE_MS)

    expect(topBar.sent.some((event) => event.channel === 'launcher/hide')).toBe(true)
    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()
    expect(topBar.reconcileTopBarInteraction).toHaveBeenCalledTimes(1)
  })

  it('keeps the topbar raised when an active region is already claimed before finishHide fires', () => {
    const topBar = fakeTopBar()
    shellSurfacesMock.topBarForDisplay.mockReturnValue(topBar)
    appCatalogMock.findItem.mockReturnValue({ id: 8, name: 'Camera', appId: 'Microsoft.WindowsCamera_8wekyb3d8bbwe!App' })
    appLaunchMock.launchItem.mockImplementation(() => {
      topBar.topBarState.activeRegion = { top: 24, bottom: 120, left: 400, right: 800 }
      return { success: true }
    })

    launcher.handlers['launcher/show']({ sender: null })
    launcher.handlers['launcher/launch'](null, 8)
    vi.advanceTimersByTime(LAUNCHER_CLOSE_MS)

    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()
    expect(topBar.reconcileTopBarInteraction).toHaveBeenCalledTimes(1)
  })

  it('restores the passive topbar once the close animation finishes with no other surface active', () => {
    const topBar = fakeTopBar()
    shellSurfacesMock.topBarForDisplay.mockReturnValue(topBar)
    appCatalogMock.findItem.mockReturnValue({ id: 9, name: 'Notepad', appId: 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App' })
    appLaunchMock.launchItem.mockReturnValue({ success: true })

    launcher.handlers['launcher/show']({ sender: null })
    launcher.handlers['launcher/launch'](null, 9)
    vi.advanceTimersByTime(LAUNCHER_CLOSE_MS)

    expect(topBar.restorePassiveTopBar).toHaveBeenCalledTimes(1)
    expect(topBar.reconcileTopBarInteraction).not.toHaveBeenCalled()
  })
})
