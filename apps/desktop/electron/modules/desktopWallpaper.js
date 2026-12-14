const fs = require('fs')
const { NATIVE_ADDON_PATH } = require('../nativeAddonPath')

let cachedAddon = undefined

function loadNativeAddon() {
  if (cachedAddon !== undefined) return cachedAddon
  try {
    const addon = require(NATIVE_ADDON_PATH)
    if (
      addon
      && typeof addon.wallpaperWindowCreate === 'function'
      && typeof addon.wallpaperWindowSetBounds === 'function'
      && typeof addon.wallpaperWindowSetBitmap === 'function'
      && typeof addon.wallpaperWindowClearBitmap === 'function'
      && typeof addon.wallpaperWindowDestroy === 'function'
    ) {
      cachedAddon = addon
      return cachedAddon
    }
  } catch {}
  cachedAddon = null
  return null
}

function isAvailable() {
  return Boolean(loadNativeAddon())
}

function coverCropRect(srcWidth, srcHeight, dstWidth, dstHeight) {
  if (srcWidth <= 0 || srcHeight <= 0 || dstWidth <= 0 || dstHeight <= 0) {
    return { x: 0, y: 0, width: Math.max(1, srcWidth), height: Math.max(1, srcHeight) }
  }
  const srcAspect = srcWidth / srcHeight
  const dstAspect = dstWidth / dstHeight
  if (srcAspect > dstAspect) {
    const cropWidth = Math.max(1, Math.min(srcWidth, Math.round(srcHeight * dstAspect)))
    return { x: Math.floor((srcWidth - cropWidth) / 2), y: 0, width: cropWidth, height: srcHeight }
  }
  const cropHeight = Math.max(1, Math.min(srcHeight, Math.round(srcWidth / dstAspect)))
  return { x: 0, y: Math.floor((srcHeight - cropHeight) / 2), width: srcWidth, height: cropHeight }
}

function physicalBoundsFor(bounds) {
  const { screen } = require('electron')
  const rect = screen.dipToScreenRect(null, bounds)
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  }
}

function encodeHwndBuffer(hwnd) {
  const buffer = Buffer.alloc(8)
  buffer.writeBigUInt64LE(BigInt(hwnd))
  return buffer
}

function createNativeDesktopWindow(display) {
  const addon = loadNativeAddon()
  if (!addon) return null

  let logicalBounds = { ...display.bounds }
  let phys = physicalBoundsFor(logicalBounds)
  const hwnd = addon.wallpaperWindowCreate(phys.x, phys.y, phys.width, phys.height)
  if (!hwnd) return null

  let destroyed = false
  let paintedKey = null
  const handleBuffer = encodeHwndBuffer(hwnd)

  return {
    isNativeWallpaper: true,
    isDestroyed() {
      return destroyed
    },
    getNativeWindowHandle() {
      return handleBuffer
    },
    getBounds() {
      return { ...logicalBounds }
    },
    setBounds(nextBounds) {
      if (destroyed) return
      logicalBounds = { ...nextBounds }
      const nextPhys = physicalBoundsFor(logicalBounds)
      const sizeChanged = nextPhys.width !== phys.width || nextPhys.height !== phys.height
      phys = nextPhys
      addon.wallpaperWindowSetBounds(hwnd, phys.x, phys.y, phys.width, phys.height)
      if (sizeChanged) paintedKey = null
    },
    physicalSize() {
      return { width: phys.width, height: phys.height }
    },
    syncPhysicalSize(nextDisplay) {
      logicalBounds = { ...nextDisplay.bounds }
      const nextPhys = physicalBoundsFor(logicalBounds)
      if (nextPhys.width !== phys.width || nextPhys.height !== phys.height) {
        phys = nextPhys
        paintedKey = null
      }
    },
    hasPaintedKey(key) {
      return paintedKey === key
    },
    applyBitmap(width, height, bgra, key) {
      if (destroyed) return
      addon.wallpaperWindowSetBitmap(hwnd, width, height, bgra)
      paintedKey = key
    },
    clearBitmap() {
      if (destroyed) return
      addon.wallpaperWindowClearBitmap(hwnd)
      paintedKey = null
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      paintedKey = null
      try {
        addon.wallpaperWindowDestroy(hwnd)
      } catch {}
    },
  }
}

function yieldTick() {
  return new Promise((resolve) => setImmediate(resolve))
}

function createDesktopWallpaperController({ getShells, resolveSourcePath }) {
  let renderGeneration = 0
  let currentSourcePath = null

  async function paintWindows(sourcePath, generation) {
    const shells = [...getShells().values()].filter((shell) => shell.desktop && shell.desktop.isNativeWallpaper && !shell.desktop.isDestroyed())
    if (shells.length === 0) return

    if (!sourcePath) {
      for (const shell of shells) shell.desktop.clearBitmap()
      return
    }

    const servedPath = resolveSourcePath ? await resolveSourcePath(sourcePath) : sourcePath
    if (generation !== renderGeneration) return

    let stat
    try {
      stat = await fs.promises.stat(servedPath)
    } catch {
      for (const shell of shells) shell.desktop.clearBitmap()
      return
    }
    if (generation !== renderGeneration) return

    const targets = shells.filter((shell) => {
      shell.desktop.syncPhysicalSize(shell.display)
      const size = shell.desktop.physicalSize()
      const key = `${servedPath}:${stat.mtimeMs}:${size.width}x${size.height}`
      return !shell.desktop.hasPaintedKey(key)
    })
    if (targets.length === 0) return

    let bytes
    try {
      bytes = await fs.promises.readFile(servedPath)
    } catch {
      return
    }
    if (generation !== renderGeneration) return

    await yieldTick()
    const { nativeImage } = require('electron')
    const decoded = nativeImage.createFromBuffer(bytes)
    bytes = null
    if (decoded.isEmpty()) return

    const srcSize = decoded.getSize()
    if (srcSize.width <= 0 || srcSize.height <= 0) return

    for (const shell of targets) {
      if (generation !== renderGeneration || shell.desktop.isDestroyed()) continue
      const size = shell.desktop.physicalSize()
      const key = `${servedPath}:${stat.mtimeMs}:${size.width}x${size.height}`
      const crop = coverCropRect(srcSize.width, srcSize.height, size.width, size.height)
      const cropped = decoded.crop(crop)
      const resized = cropped.resize({ width: size.width, height: size.height, quality: 'good' })
      const finalSize = resized.getSize()
      const bitmap = resized.toBitmap()
      if (generation !== renderGeneration || shell.desktop.isDestroyed()) continue
      shell.desktop.applyBitmap(finalSize.width, finalSize.height, bitmap, key)
      await yieldTick()
    }
  }

  function update(sourcePath) {
    currentSourcePath = sourcePath || null
    const generation = ++renderGeneration
    paintWindows(currentSourcePath, generation).catch((e) => {
      console.error('[desktopWallpaper] paint failed:', e?.message ?? e)
    })
  }

  function repaint() {
    update(currentSourcePath)
  }

  return { update, repaint }
}

module.exports = {
  isAvailable,
  coverCropRect,
  createNativeDesktopWindow,
  createDesktopWallpaperController,
}
