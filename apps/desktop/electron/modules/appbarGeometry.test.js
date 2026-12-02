import { describe, it, expect } from 'vitest'
import appbarGeometry from './appbarGeometry.js'

const {
  rectsMatch,
  reservedWorkArea,
  barHeightForDpi,
  needsWorkAreaUpdate,
  canRestoreWorkArea,
  planWindowWorkAreaFit,
} = appbarGeometry

const LAPTOP = { left: 0, top: 0, right: 1920, bottom: 1080 }
const EXTERNAL = { left: 1920, top: 0, right: 4480, bottom: 1440 }

describe('rectsMatch', () => {
  it('compares every edge', () => {
    expect(rectsMatch(LAPTOP, { ...LAPTOP })).toBe(true)
    expect(rectsMatch(LAPTOP, { ...LAPTOP, top: 40 })).toBe(false)
  })

  it('treats a missing rect as no match', () => {
    expect(rectsMatch(LAPTOP, null)).toBe(false)
    expect(rectsMatch(null, LAPTOP)).toBe(false)
  })
})

describe('reservedWorkArea', () => {
  it('moves only the top edge down by the bar height', () => {
    expect(reservedWorkArea(LAPTOP, 40)).toEqual({ left: 0, top: 40, right: 1920, bottom: 1080 })
  })

  it('keeps the reservation on a monitor with a negative origin', () => {
    const leftOfPrimary = { left: -2560, top: -200, right: 0, bottom: 1240 }
    expect(reservedWorkArea(leftOfPrimary, 50)).toEqual({ left: -2560, top: -150, right: 0, bottom: 1240 })
  })
})

describe('barHeightForDpi', () => {
  it('scales the bar height to the monitor dpi', () => {
    expect(barHeightForDpi(40, 96)).toBe(40)
    expect(barHeightForDpi(40, 144)).toBe(60)
    expect(barHeightForDpi(40, 192)).toBe(80)
  })

  it('falls back to 96 dpi when the dpi is unavailable', () => {
    expect(barHeightForDpi(40, 0)).toBe(40)
    expect(barHeightForDpi(40, undefined)).toBe(40)
  })
})

describe('needsWorkAreaUpdate', () => {
  it('is false once the work area already matches the reservation', () => {
    const reserved = reservedWorkArea(LAPTOP, 40)
    expect(needsWorkAreaUpdate(reserved, reserved)).toBe(false)
  })

  it('is true after Windows resets the work area to the full monitor', () => {
    expect(needsWorkAreaUpdate(LAPTOP, reservedWorkArea(LAPTOP, 40))).toBe(true)
  })

  it('is true when the dpi changed the bar height', () => {
    expect(needsWorkAreaUpdate(reservedWorkArea(LAPTOP, 40), reservedWorkArea(LAPTOP, 60))).toBe(true)
  })
})

describe('canRestoreWorkArea', () => {
  it('refuses to restore when the monitor no longer exists', () => {
    expect(canRestoreWorkArea(null, [])).toBe(false)
  })

  it('refuses to restore onto a monitor another bar still reserves', () => {
    expect(canRestoreWorkArea(LAPTOP, [LAPTOP])).toBe(false)
  })

  it('restores a monitor that no other bar reserves', () => {
    expect(canRestoreWorkArea(EXTERNAL, [LAPTOP])).toBe(true)
  })

  it('restores when no bars remain', () => {
    expect(canRestoreWorkArea(LAPTOP, [])).toBe(true)
    expect(canRestoreWorkArea(LAPTOP, undefined)).toBe(true)
  })
})

describe('planWindowWorkAreaFit', () => {
  const LAPTOP_WORK = reservedWorkArea(LAPTOP, 48)

  it('refits a maximized window stretched over the Ridge while preserving its DWM frame insets', () => {
    const window = {
      windowRect: { left: -8, top: -8, right: 1928, bottom: 1088 },
      frameBounds: { left: 0, top: 0, right: 1920, bottom: 1080 },
      maximized: true,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(window, LAPTOP, LAPTOP_WORK)).toEqual({
      x: -8,
      y: 40,
      width: 1936,
      height: 1048,
      resize: true,
    })
  })

  it('refits a maximized window with zero frame insets to the exact work area', () => {
    const window = {
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      frameBounds: { left: 0, top: 0, right: 1920, bottom: 1080 },
      maximized: true,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(window, LAPTOP, LAPTOP_WORK)).toEqual({
      x: 0,
      y: 48,
      width: 1920,
      height: 1032,
      resize: true,
    })
  })

  it('refits a frameless resizable maximized window stretched over the Ridge', () => {
    const window = {
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      frameBounds: { left: 0, top: 0, right: 1920, bottom: 1080 },
      maximized: true,
      hasCaption: false,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(window, LAPTOP, LAPTOP_WORK)).toEqual({
      x: 0,
      y: 48,
      width: 1920,
      height: 1032,
      resize: true,
    })
  })

  it('leaves a window already below the Ridge untouched', () => {
    const maximizedInPlace = {
      windowRect: { left: -8, top: 40, right: 1928, bottom: 1088 },
      frameBounds: { left: 0, top: 48, right: 1920, bottom: 1080 },
      maximized: true,
      hasCaption: true,
      resizable: true,
    }
    const floatingInPlace = {
      windowRect: { left: 100, top: 80, right: 900, bottom: 680 },
      frameBounds: { left: 107, top: 80, right: 893, bottom: 673 },
      maximized: false,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(maximizedInPlace, LAPTOP, LAPTOP_WORK)).toBeNull()
    expect(planWindowWorkAreaFit(floatingInPlace, LAPTOP, LAPTOP_WORK)).toBeNull()
  })

  it('moves a restored window that Windows placed over the Ridge down without resizing it', () => {
    const window = {
      windowRect: { left: 193, top: 0, right: 1207, bottom: 707 },
      frameBounds: { left: 200, top: 0, right: 1200, bottom: 700 },
      maximized: false,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(window, LAPTOP, LAPTOP_WORK)).toEqual({
      x: 193,
      y: 48,
      width: 1014,
      height: 707,
      resize: false,
    })
  })

  it('shifts and clamps a tiled window moved from a lower-DPI monitor onto a higher-DPI Ridge', () => {
    const window = {
      windowRect: { left: -7, top: 24, right: 967, bottom: 1087 },
      frameBounds: { left: 0, top: 24, right: 960, bottom: 1080 },
      maximized: false,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(window, LAPTOP, LAPTOP_WORK)).toEqual({
      x: -7,
      y: 48,
      width: 974,
      height: 1039,
      resize: true,
    })
  })

  it('moves a non-resizable dialog below the Ridge without shrinking it', () => {
    const dialog = {
      windowRect: { left: 400, top: 0, right: 900, bottom: 1060 },
      frameBounds: { left: 407, top: 0, right: 893, bottom: 1053 },
      maximized: false,
      hasCaption: true,
      resizable: false,
    }
    expect(planWindowWorkAreaFit(dialog, LAPTOP, LAPTOP_WORK)).toEqual({
      x: 400,
      y: 48,
      width: 500,
      height: 1060,
      resize: false,
    })
  })

  it('refits an oversized windowed app moved from a larger disconnected monitor onto a smaller screen', () => {
    const oversized = {
      windowRect: { left: -7, top: 0, right: 2007, bottom: 1207 },
      frameBounds: { left: 0, top: 0, right: 2000, bottom: 1200 },
      maximized: false,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(oversized, LAPTOP, LAPTOP_WORK)).toEqual({
      x: -7,
      y: 48,
      width: 2014,
      height: 1039,
      resize: true,
    })
  })

  it('leaves borderless and F11 fullscreen windows untouched', () => {
    const borderlessGame = {
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      frameBounds: { left: 0, top: 0, right: 1920, bottom: 1080 },
      maximized: false,
      hasCaption: false,
      resizable: false,
    }
    const borderlessThickFrame = {
      ...borderlessGame,
      resizable: true,
    }
    const maximizedBorderlessFullscreen = {
      ...borderlessGame,
      maximized: true,
    }
    expect(planWindowWorkAreaFit(borderlessGame, LAPTOP, LAPTOP_WORK)).toBeNull()
    expect(planWindowWorkAreaFit(borderlessThickFrame, LAPTOP, LAPTOP_WORK)).toBeNull()
    expect(planWindowWorkAreaFit(maximizedBorderlessFullscreen, LAPTOP, LAPTOP_WORK)).toBeNull()
  })

  it('ignores windows parked offscreen and monitors without a top reservation', () => {
    const parkedOffscreen = {
      windowRect: { left: -32000, top: -32000, right: -31000, bottom: -31200 },
      frameBounds: { left: -32000, top: -32000, right: -31000, bottom: -31200 },
      maximized: false,
      hasCaption: true,
      resizable: true,
    }
    const unreserved = {
      windowRect: { left: 0, top: 0, right: 1920, bottom: 1080 },
      frameBounds: { left: 0, top: 0, right: 1920, bottom: 1080 },
      maximized: true,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(parkedOffscreen, LAPTOP, LAPTOP_WORK)).toBeNull()
    expect(planWindowWorkAreaFit(unreserved, LAPTOP, LAPTOP)).toBeNull()
  })

  it('handles monitors with negative coordinates', () => {
    const monitor = { left: -2560, top: -200, right: 0, bottom: 1240 }
    const workArea = reservedWorkArea(monitor, 24)
    const maximized = {
      windowRect: { left: -2568, top: -208, right: 8, bottom: 1248 },
      frameBounds: { left: -2560, top: -200, right: 0, bottom: 1240 },
      maximized: true,
      hasCaption: true,
      resizable: true,
    }
    expect(planWindowWorkAreaFit(maximized, monitor, workArea)).toEqual({
      x: -2568,
      y: -184,
      width: 2576,
      height: 1432,
      resize: true,
    })
  })
})
