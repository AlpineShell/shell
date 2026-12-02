const fs = require('fs')
const os = require('os')
const path = require('path')
const koffi = require('koffi')
const windowEnum = require('./windowEnum')
const shellSurfaces = require('./shellSurfaces')
const switcherWindows = require('./switcherWindows')
const { friendlyAppName } = require('../appNames')

const user32 = koffi.load('user32.dll')
const shell32 = koffi.load('shell32.dll')

const GetClipboardOwner = user32.func('__stdcall', 'GetClipboardOwner', 'uintptr_t', [])
const GetForegroundWindow = user32.func('__stdcall', 'GetForegroundWindow', 'uintptr_t', [])
const ExtractIconExW = shell32.func('__stdcall', 'ExtractIconExW', 'uint32', ['str16', 'int', 'void *', 'void *', 'uint32'])

const COUNT_ICONS = -1
const PACKAGED_APP_PATH = /\\WindowsApps\\/i

const ownIconByExe = new Map()

function hasOwnIcon(exePath) {
  if (PACKAGED_APP_PATH.test(exePath)) return true
  const key = exePath.toLowerCase()
  if (!ownIconByExe.has(key)) ownIconByExe.set(key, ExtractIconExW(exePath, COUNT_ICONS, null, null, 0) > 0)
  return ownIconByExe.get(key)
}

function toHandle(value) {
  return typeof value === 'bigint' ? Number(value) : value
}

function processIdOf(hwnd) {
  return hwnd ? windowEnum.windowProcessId(hwnd) : 0
}

function sourceWindow(foreground, foregroundProcessId, ownerProcessId) {
  if (!foreground || shellSurfaces.isShellSurface(foreground)) return 0
  return !ownerProcessId || ownerProcessId === foregroundProcessId ? foreground : 0
}

async function describeSource(hwnd, exePath) {
  const described = hwnd ? await switcherWindows.describeWindow(hwnd) : null
  if (described) return { name: described.processName, icon: described.icon || null }
  const processName = windowEnum.processNameFromPath(exePath)
  return { name: friendlyAppName({ path: exePath, processName }), icon: (await switcherWindows.exeIcon(exePath)) || null }
}

const MISSING_EXE_PATH = path.join(os.tmpdir(), 'alpine-no-such-app', 'missing.exe')

let genericExeIconAttempt = null

function genericExeIcon() {
  if (!genericExeIconAttempt) {
    const { app } = require('electron')
    genericExeIconAttempt = app.getFileIcon(MISSING_EXE_PATH, { size: 'normal' }).then((image) => image.toDataURL()).catch(() => null)
  }
  return genericExeIconAttempt
}

async function realIconOrNull(exePath, icon) {
  if (!icon || !hasOwnIcon(exePath)) return null
  return icon === await genericExeIcon() ? null : icon
}

async function readClipboardSource() {
  const owner = toHandle(GetClipboardOwner())
  const foreground = toHandle(GetForegroundWindow())
  const ownerProcessId = processIdOf(owner)
  const foregroundProcessId = processIdOf(foreground)
  const hwnd = sourceWindow(foreground, foregroundProcessId, ownerProcessId)
  const processId = hwnd ? foregroundProcessId : ownerProcessId
  if (!processId || processId === process.pid) return null
  const exePath = windowEnum.processImagePath(processId)
  if (!exePath) return null
  const { name, icon } = await describeSource(hwnd, exePath)
  return { appKey: `${exePath}|${name}`.toLowerCase(), name, icon: await realIconOrNull(exePath, icon), exeName: path.win32.basename(exePath).toLowerCase() }
}

function exePathOfAppKey(appKey) {
  return appKey.split('|')[0]
}

async function keptIcon(appKey, icon) {
  if (!icon) return null
  const exePath = exePathOfAppKey(appKey)
  if (fs.existsSync(exePath) && !hasOwnIcon(exePath)) return null
  return icon === await genericExeIcon() ? null : icon
}

async function withoutGenericIcons(apps) {
  const cleaned = await Promise.all(Object.entries(apps).map(async ([appKey, app]) => [appKey, { ...app, icon: await keptIcon(appKey, app.icon) }]))
  return Object.fromEntries(cleaned)
}

module.exports = { readClipboardSource, withoutGenericIcons }