const { dialog, app, nativeImage } = require('electron')
const fs = require('fs')
const path = require('path')
const koffi = require('koffi')
const { answerSync } = require('../ipc')
const { readCurrentUserStringValue, watchCurrentUserStringValue } = require('../registryWatch')
const { isWallpaperFile, remapMovedPreset, removedPresetReplacement } = require('./wallpaperPresets')

const DESKTOP_REGISTRY_KEY = 'Control Panel\\Desktop'
const WALLPAPER_REGISTRY_VALUE = 'Wallpaper'
const WALLPAPER_CHANGE_CHECK_MS = 1000

const THUMBNAIL_WIDTH = 400
const MAX_THUMBNAIL_CACHE = 48
const thumbnailCache = new Map()

function generateThumbnail(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null
  const mtime = fs.statSync(filePath).mtimeMs
  const cacheKey = `${filePath}:${mtime}`
  const cached = thumbnailCache.get(cacheKey)
  if (cached) return cached
  try {
    const img = nativeImage.createFromPath(filePath)
    if (img.isEmpty()) return null
    const size = img.getSize()
    if (size.width === 0 || size.height === 0) return null
    const targetWidth = Math.min(THUMBNAIL_WIDTH, size.width)
    const resized = img.resize({ width: targetWidth, quality: 'good' })
    const dataUrl = `data:image/jpeg;base64,${resized.toJPEG(75).toString('base64')}`
    if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
      thumbnailCache.delete(thumbnailCache.keys().next().value)
    }
    thumbnailCache.set(cacheKey, dataUrl)
    return dataUrl
  } catch (e) {
    console.error('[wallpaper] thumbnail error:', e.message)
    return null
  }
}

const yieldTick = () => new Promise((resolve) => setImmediate(resolve))

const user32 = koffi.load('user32.dll')
const SystemParametersInfoW = user32.func(
  '__stdcall', 'SystemParametersInfoW', 'int',
  ['uint32', 'uint32', 'str16', 'uint32']
)

const SPI_SETDESKWALLPAPER = 0x0014
const SPIF_UPDATEINIFILE = 0x01
const SPIF_SENDCHANGE = 0x02

let lastPath = null
let broadcastFn = null
const wallpaperPathListeners = new Set()

function onWallpaperPathChange(listener) {
  wallpaperPathListeners.add(listener)
  return () => wallpaperPathListeners.delete(listener)
}

function notifyWallpaperPathChange(filePath) {
  for (const listener of wallpaperPathListeners) {
    try {
      listener(filePath)
    } catch (e) {
      console.error('[wallpaper] path listener error:', e.message)
    }
  }
}

function getMineDir() {
  return path.join(app.getPath('userData'), 'wallpapers')
}

function getPresetsDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'wallpapers')
    : path.join(__dirname, '..', '..', 'wallpapers')
}

let lastPickedFolder = null

function pickerStartFolder() {
  if (lastPickedFolder) return lastPickedFolder
  try {
    return app.getPath('pictures')
  } catch {
    return undefined
  }
}

function getPrefPath() {
  return path.join(app.getPath('userData'), 'wallpaper.json')
}

function savePref(filePath) {
  try {
    fs.writeFileSync(getPrefPath(), JSON.stringify({ path: filePath }))
  } catch (e) {
    console.error('[wallpaper] save pref error:', e.message)
  }
}

function loadPref() {
  try {
    const raw = fs.readFileSync(getPrefPath(), 'utf8')
    const data = JSON.parse(raw)
    return data?.path || null
  } catch {
    return null
  }
}

let persistTimer = null
function persistAsync(filePath) {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, filePath, SPIF_UPDATEINIFILE)
  }, 800)
}

function readDesktopWallpaperPath() {
  return readCurrentUserStringValue(DESKTOP_REGISTRY_KEY, WALLPAPER_REGISTRY_VALUE)
}

function resolveWallpaperPath() {
  return Promise.resolve(lastPath || readDesktopWallpaperPath())
}

function encode(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null
  const mtime = fs.statSync(filePath).mtimeMs
  return `alpine-wallpaper://image?p=${encodeURIComponent(filePath)}&v=${mtime}`
}

function setWallpaper(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false
  const ok = SystemParametersInfoW(
    SPI_SETDESKWALLPAPER,
    0,
    filePath,
    SPIF_SENDCHANGE
  )
  if (ok) {
    lastPath = filePath
    savePref(filePath)
    persistAsync(filePath)
    if (broadcastFn) broadcastFn('windows/wallpaper-changed', encode(filePath))
    notifyWallpaperPathChange(filePath)
  }
  return !!ok
}

function listPresetNames(presetsDir) {
  try {
    return fs.readdirSync(presetsDir)
  } catch {
    return []
  }
}

function replaceRemovedPreset(wallpaperPath) {
  const presetsDir = getPresetsDir()
  const remapped = remapMovedPreset({
    wallpaperPath,
    presetsDir,
    exists: fs.existsSync,
  })
  if (remapped) {
    setWallpaper(remapped)
    return
  }
  const replacement = removedPresetReplacement({
    wallpaperPath,
    presetsDir,
    presetNames: listPresetNames(presetsDir),
    exists: fs.existsSync,
  })
  if (replacement) setWallpaper(replacement)
}

module.exports = {
  resolveWallpaperPath,
  onWallpaperPathChange,
  handlers: {
    'windows/wallpaper': () => encode(lastPath),
    'windows/wallpaper-set': async (_event, filePath) => {
      return setWallpaper(filePath)
    },
    'windows/wallpaper-presets': async () => {
      const presetsDir = getPresetsDir()
      try {
        if (!fs.existsSync(presetsDir)) return []
        const files = fs.readdirSync(presetsDir).filter(isWallpaperFile)
        const out = []
        for (const name of files) {
          const fullPath = path.join(presetsDir, name)
          const thumbnail = generateThumbnail(fullPath)
          if (!thumbnail) continue
          out.push({
            name: path.basename(name, path.extname(name)),
            path: fullPath,
            thumbnail,
            url: encode(fullPath),
          })
          await yieldTick()
        }
        return out
      } catch (e) {
        console.error('[wallpaper] presets error:', e.message)
        return []
      }
    },
    'windows/wallpaper-pick': async () => {
      const result = await dialog.showOpenDialog({
        title: 'Choose wallpaper',
        defaultPath: pickerStartFolder(),
        properties: ['openFile'],
        filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }],
      })
      if (result.canceled || result.filePaths.length === 0) return null
      const sourcePath = result.filePaths[0]
      lastPickedFolder = path.dirname(sourcePath)
      const minePath = getMineDir()
      try {
        if (!fs.existsSync(minePath)) fs.mkdirSync(minePath, { recursive: true })
        const ext = path.extname(sourcePath)
        const base = path.basename(sourcePath, ext)
        let target = path.join(minePath, `${base}${ext}`)
        let n = 1
        while (fs.existsSync(target)) {
          target = path.join(minePath, `${base} (${n})${ext}`)
          n++
        }
        fs.copyFileSync(sourcePath, target)
        setWallpaper(target)
        return target
      } catch (e) {
        console.error('[wallpaper] pick copy error:', e.message)
        return null
      }
    },
    'windows/wallpaper-mine': async () => {
      const minePath = getMineDir()
      try {
        if (!fs.existsSync(minePath)) return []
        const entries = fs.readdirSync(minePath)
        const valid = ['.jpg', '.jpeg', '.png', '.bmp', '.webp']
        const files = entries.filter((name) => valid.includes(path.extname(name).toLowerCase()))
        const out = []
        for (const name of files) {
          const fullPath = path.join(minePath, name)
          const stat = fs.statSync(fullPath)
          const thumbnail = generateThumbnail(fullPath)
          if (!thumbnail) continue
          out.push({
            name: path.basename(name, path.extname(name)),
            path: fullPath,
            thumbnail,
            url: encode(fullPath),
            addedAt: stat.mtimeMs,
          })
          await yieldTick()
        }
        return out.sort((a, b) => b.addedAt - a.addedAt)
      } catch (e) {
        console.error('[wallpaper] mine error:', e.message)
        return []
      }
    },
    'windows/wallpaper-mine-delete': async (_event, filePath) => {
      const minePath = getMineDir()
      const resolved = path.resolve(filePath)
      if (!resolved.startsWith(path.resolve(minePath))) return false
      try {
        if (fs.existsSync(resolved)) fs.unlinkSync(resolved)
        return true
      } catch (e) {
        console.error('[wallpaper] delete error:', e.message)
        return false
      }
    },
  },

  start(broadcast) {
    broadcastFn = broadcast
    answerSync('windows/wallpaper-init', () => encode(lastPath))
    const saved = loadPref()
    if (saved && fs.existsSync(saved)) {
      lastPath = saved
      SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, saved, SPIF_SENDCHANGE)
    }

    const desktopWallpaperWatch = watchCurrentUserStringValue({
      subKey: DESKTOP_REGISTRY_KEY,
      valueName: WALLPAPER_REGISTRY_VALUE,
      checkIntervalMs: WALLPAPER_CHANGE_CHECK_MS,
      onChange: (currentPath) => {
        if (currentPath === lastPath) return
        lastPath = currentPath
        broadcast('windows/wallpaper-changed', encode(currentPath))
        notifyWallpaperPathChange(currentPath)
      },
    })
    app.on('will-quit', desktopWallpaperWatch.stop)
    if (!lastPath) lastPath = readDesktopWallpaperPath()
    replaceRemovedPreset(lastPath || saved)
  },
}
