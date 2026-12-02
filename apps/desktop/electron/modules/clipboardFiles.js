const koffi = require('koffi')

const user32 = koffi.load('user32.dll')
const kernel32 = koffi.load('kernel32.dll')
const shell32 = koffi.load('shell32.dll')

const IsClipboardFormatAvailable = user32.func('__stdcall', 'IsClipboardFormatAvailable', 'int', ['uint32'])
const RegisterClipboardFormatW = user32.func('__stdcall', 'RegisterClipboardFormatW', 'uint32', ['str16'])
const OpenClipboard = user32.func('__stdcall', 'OpenClipboard', 'int', ['uintptr_t'])
const CloseClipboard = user32.func('__stdcall', 'CloseClipboard', 'int', [])
const EmptyClipboard = user32.func('__stdcall', 'EmptyClipboard', 'int', [])
const GetClipboardData = user32.func('__stdcall', 'GetClipboardData', 'uintptr_t', ['uint32'])
const SetClipboardData = user32.func('__stdcall', 'SetClipboardData', 'uintptr_t', ['uint32', 'uintptr_t'])
const GlobalAlloc = kernel32.func('__stdcall', 'GlobalAlloc', 'uintptr_t', ['uint32', 'size_t'])
const GlobalFree = kernel32.func('__stdcall', 'GlobalFree', 'uintptr_t', ['uintptr_t'])
const GlobalLock = kernel32.func('__stdcall', 'GlobalLock', 'void *', ['uintptr_t'])
const GlobalUnlock = kernel32.func('__stdcall', 'GlobalUnlock', 'int', ['uintptr_t'])
const RtlMoveMemory = kernel32.func('__stdcall', 'RtlMoveMemory', 'void', ['void *', 'void *', 'size_t'])
const DragQueryFileW = shell32.func('__stdcall', 'DragQueryFileW', 'uint32', ['uintptr_t', 'uint32', 'void *', 'uint32'])

const CF_HDROP = 15
const GMEM_MOVEABLE = 0x0002
const QUERY_FILE_COUNT = 0xffffffff
const DROPFILES_HEADER_BYTES = 20
const DROPFILES_WIDE_OFFSET = 16
const DROPEFFECT_COPY = 1
const MAX_FILES = 100
const UTF16_UNIT_BYTES = 2

let preferredDropEffectFormat = 0

function isFileListAvailable() {
  return IsClipboardFormatAvailable(CF_HDROP) !== 0
}

function queryDroppedFile(drop, index) {
  const length = DragQueryFileW(drop, index, null, 0)
  if (!length) return null
  const buffer = Buffer.alloc((length + 1) * UTF16_UNIT_BYTES)
  DragQueryFileW(drop, index, buffer, length + 1)
  return buffer.toString('utf16le', 0, length * UTF16_UNIT_BYTES)
}

function readFileList() {
  if (!isFileListAvailable() || !OpenClipboard(0)) return null
  try {
    const drop = GetClipboardData(CF_HDROP)
    if (!drop) return null
    const count = Math.min(DragQueryFileW(drop, QUERY_FILE_COUNT, null, 0), MAX_FILES)
    const files = []
    for (let index = 0; index < count; index++) {
      const file = queryDroppedFile(drop, index)
      if (file) files.push(file)
    }
    return files.length > 0 ? files : null
  } finally {
    CloseClipboard()
  }
}

function dropFilesPayload(files) {
  const header = Buffer.alloc(DROPFILES_HEADER_BYTES)
  header.writeUInt32LE(DROPFILES_HEADER_BYTES, 0)
  header.writeUInt32LE(1, DROPFILES_WIDE_OFFSET)
  const list = Buffer.from(`${files.map((file) => `${file}\0`).join('')}\0`, 'utf16le')
  return Buffer.concat([header, list])
}

function dwordPayload(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value, 0)
  return buffer
}

function globalCopyOf(data) {
  const handle = GlobalAlloc(GMEM_MOVEABLE, data.length)
  if (!handle) return 0
  const pointer = GlobalLock(handle)
  if (!pointer) {
    GlobalFree(handle)
    return 0
  }
  try {
    RtlMoveMemory(pointer, data, data.length)
  } finally {
    GlobalUnlock(handle)
  }
  return handle
}

function putOnClipboard(format, data) {
  const handle = globalCopyOf(data)
  if (!handle) return false
  if (SetClipboardData(format, handle)) return true
  GlobalFree(handle)
  return false
}

function dropEffectFormat() {
  if (!preferredDropEffectFormat) preferredDropEffectFormat = RegisterClipboardFormatW('Preferred DropEffect')
  return preferredDropEffectFormat
}

function writeFileList(files, ownerWindow) {
  if (!Array.isArray(files) || files.length === 0 || !ownerWindow || !OpenClipboard(ownerWindow)) return false
  try {
    if (!EmptyClipboard()) return false
    const written = putOnClipboard(CF_HDROP, dropFilesPayload(files))
    if (written) putOnClipboard(dropEffectFormat(), dwordPayload(DROPEFFECT_COPY))
    return written
  } finally {
    CloseClipboard()
  }
}

module.exports = { isFileListAvailable, readFileList, writeFileList }
