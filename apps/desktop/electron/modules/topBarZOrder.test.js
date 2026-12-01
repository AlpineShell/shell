import { describe, it, expect, vi } from 'vitest'
import topBarZOrder from './topBarZOrder.js'

const {
  HWND_BOTTOM,
  PASSIVE_RESTORE_DELAY_MS,
  planPassiveTopBarOrder,
  isFullscreenForegroundForDisplay,
  createDeferredPassiveRestore,
  raiseTopBar,
} = topBarZOrder

function topBarThatGoesTopmostOn(attempt) {
  let calls = 0
  return {
    setAlwaysOnTop: vi.fn(() => { calls++ }),
    isAlwaysOnTop: () => calls >= attempt,
  }
}

describe('raiseTopBar', () => {
  it('raises the bar above apps without touching the input method when it goes topmost', () => {
    const win = topBarThatGoesTopmostOn(1)
    const releaseImeOwnership = vi.fn()

    raiseTopBar(win, releaseImeOwnership)

    expect(win.setAlwaysOnTop).toHaveBeenCalledTimes(1)
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
    expect(releaseImeOwnership).not.toHaveBeenCalled()
  })

  it('frees the input method window and raises again when Windows refused to make the bar topmost', () => {
    const win = topBarThatGoesTopmostOn(2)
    const releaseImeOwnership = vi.fn()

    raiseTopBar(win, releaseImeOwnership)

    expect(releaseImeOwnership).toHaveBeenCalledWith(win)
    expect(win.setAlwaysOnTop).toHaveBeenCalledTimes(2)
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true, 'screen-saver')
    expect(win.isAlwaysOnTop()).toBe(true)
  })

  it('cancels a pending passive restore before raising the bar again', () => {
    const cancelPendingPassiveRestore = vi.fn()
    const win = { ...topBarThatGoesTopmostOn(1), cancelPendingPassiveRestore }

    raiseTopBar(win, vi.fn())

    expect(cancelPendingPassiveRestore).toHaveBeenCalledTimes(1)
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver')
  })
})

describe('createDeferredPassiveRestore', () => {
  it('keeps the topbar raised until the close animation finishes before sinking', () => {
    vi.useFakeTimers()
    const restore = vi.fn()
    const deferred = createDeferredPassiveRestore(restore)

    deferred.schedule()
    expect(deferred.isPending()).toBe(true)

    vi.advanceTimersByTime(PASSIVE_RESTORE_DELAY_MS - 1)
    expect(restore).not.toHaveBeenCalled()
    expect(deferred.isPending()).toBe(true)

    vi.advanceTimersByTime(1)
    expect(restore).toHaveBeenCalledTimes(1)
    expect(deferred.isPending()).toBe(false)
    vi.useRealTimers()
  })

  it('cancels a pending sink when another menu or surface takes the bar back', () => {
    vi.useFakeTimers()
    const restore = vi.fn()
    const deferred = createDeferredPassiveRestore(restore)

    deferred.schedule()
    vi.advanceTimersByTime(100)
    deferred.cancel()
    expect(deferred.isPending()).toBe(false)

    vi.advanceTimersByTime(PASSIVE_RESTORE_DELAY_MS)
    expect(restore).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('restarts the close delay when scheduled again before firing', () => {
    vi.useFakeTimers()
    const restore = vi.fn()
    const deferred = createDeferredPassiveRestore(restore)

    deferred.schedule()
    vi.advanceTimersByTime(200)
    deferred.schedule()

    vi.advanceTimersByTime(200)
    expect(restore).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(restore).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

const PRIMARY = { left: 0, top: 0, right: 1920, bottom: 1080 }
const SECONDARY = { left: 1920, top: 0, right: 3840, bottom: 1080 }

function foreground(overrides) {
  return {
    exists: true,
    visible: true,
    minimized: false,
    shellSurface: false,
    className: 'UnrealWindow',
    bounds: PRIMARY,
    monitorBounds: PRIMARY,
    ...overrides,
  }
}

describe('planPassiveTopBarOrder', () => {
  it('sinks only the topbar when the desktop is hosted inside the shell window', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 101, desktopHandle: 202, desktopHosted: true })).toEqual([
      { hwnd: 101, insertAfter: HWND_BOTTOM },
    ])
  })

  it('sinks the unhosted desktop after the topbar so the desktop stays behind the ridge', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 101, desktopHandle: 202, desktopHosted: false })).toEqual([
      { hwnd: 101, insertAfter: HWND_BOTTOM },
      { hwnd: 202, insertAfter: HWND_BOTTOM },
    ])
  })

  it('sinks only the topbar when there is no desktop handle', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 101, desktopHandle: 0, desktopHosted: false })).toEqual([
      { hwnd: 101, insertAfter: HWND_BOTTOM },
    ])
  })

  it('sinks the shell window last so it never covers the ridge', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 101, desktopHandle: 202, desktopHosted: true, shellWindowHandle: 303 })).toEqual([
      { hwnd: 101, insertAfter: HWND_BOTTOM },
      { hwnd: 303, insertAfter: HWND_BOTTOM },
    ])
  })

  it('keeps an unhosted desktop between the ridge and the shell window', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 101, desktopHandle: 202, desktopHosted: false, shellWindowHandle: 303 })).toEqual([
      { hwnd: 101, insertAfter: HWND_BOTTOM },
      { hwnd: 202, insertAfter: HWND_BOTTOM },
      { hwnd: 303, insertAfter: HWND_BOTTOM },
    ])
  })

  it('does nothing when the topbar handle is missing', () => {
    expect(planPassiveTopBarOrder({ topBarHandle: 0, desktopHandle: 202, desktopHosted: false })).toEqual([])
  })
})

describe('isFullscreenForegroundForDisplay', () => {
  it('detects a borderless fullscreen game on the same display', () => {
    expect(isFullscreenForegroundForDisplay(foreground(), PRIMARY)).toBe(true)
  })

  it('detects an overhanging borderless fullscreen game on the same display', () => {
    expect(
      isFullscreenForegroundForDisplay(
        foreground({ bounds: { left: -8, top: -8, right: 1928, bottom: 1088 } }),
        PRIMARY
      )
    ).toBe(true)
  })

  it('does not block the ridge on a different display', () => {
    expect(isFullscreenForegroundForDisplay(foreground(), SECONDARY)).toBe(false)
  })

  it('detects a multi-monitor fullscreen game on both displays', () => {
    const spanning = foreground({ bounds: { left: 0, top: 0, right: 3840, bottom: 1080 } })
    expect(isFullscreenForegroundForDisplay(spanning, PRIMARY)).toBe(true)
    expect(isFullscreenForegroundForDisplay(spanning, SECONDARY)).toBe(true)
  })

  it('ignores a normal window filling only the work area', () => {
    expect(
      isFullscreenForegroundForDisplay(
        foreground({ bounds: { left: 0, top: 24, right: 1920, bottom: 1080 } }),
        PRIMARY
      )
    ).toBe(false)
  })

  it('ignores desktop host windows so clicking the wallpaper never blocks the ridge', () => {
    expect(isFullscreenForegroundForDisplay(foreground({ className: 'Progman' }), PRIMARY)).toBe(false)
    expect(isFullscreenForegroundForDisplay(foreground({ className: 'WorkerW' }), PRIMARY)).toBe(false)
  })

  it('ignores Alpine shell surfaces', () => {
    expect(isFullscreenForegroundForDisplay(foreground({ shellSurface: true }), PRIMARY)).toBe(false)
  })

  it('ignores hidden, minimized or missing foreground windows', () => {
    expect(isFullscreenForegroundForDisplay(foreground({ visible: false }), PRIMARY)).toBe(false)
    expect(isFullscreenForegroundForDisplay(foreground({ minimized: true }), PRIMARY)).toBe(false)
    expect(isFullscreenForegroundForDisplay(foreground({ exists: false }), PRIMARY)).toBe(false)
    expect(isFullscreenForegroundForDisplay(null, PRIMARY)).toBe(false)
  })
})
