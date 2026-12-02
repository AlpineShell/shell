const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const INDEX_FILE_NAME = 'history.sealed'
const BLOB_EXTENSION = '.sealed'
const BLOB_ID = /^[0-9a-f]{32}$/

function electronSafeStorage() {
  return require('electron').safeStorage
}

function newBlobId() {
  return crypto.randomBytes(16).toString('hex')
}

function isHistoryRecord(value) {
  return value !== null && typeof value === 'object' && Array.isArray(value.entries) && value.apps !== null && typeof value.apps === 'object'
}

function isStoredEntry(entry) {
  return entry !== null && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.kind === 'string' && typeof entry.copiedAt === 'number'
}

function blobIdFromFileName(fileName) {
  if (!fileName.endsWith(BLOB_EXTENSION)) return null
  const id = fileName.slice(0, -BLOB_EXTENSION.length)
  return BLOB_ID.test(id) ? id : null
}

function createSealedHistoryStore({ directory, fileSystem = fs, safeStorage = electronSafeStorage, log = () => undefined }) {
  function indexPath() {
    return path.join(directory(), INDEX_FILE_NAME)
  }

  function blobPath(id) {
    return path.join(directory(), `${id}${BLOB_EXTENSION}`)
  }

  function writeAtomically(file, data) {
    fileSystem.mkdirSync(path.dirname(file), { recursive: true })
    const tempFile = `${file}.tmp`
    fileSystem.writeFileSync(tempFile, data)
    fileSystem.renameSync(tempFile, file)
  }

  function sealText(text) {
    return safeStorage().encryptString(text)
  }

  function unsealText(file) {
    return safeStorage().decryptString(fileSystem.readFileSync(file))
  }

  function load() {
    try {
      const record = JSON.parse(unsealText(indexPath()))
      if (!isHistoryRecord(record)) return null
      return { entries: record.entries.filter(isStoredEntry), apps: record.apps }
    } catch {
      return null
    }
  }

  function save({ entries, apps }) {
    try {
      writeAtomically(indexPath(), sealText(JSON.stringify({ entries, apps })))
    } catch (error) {
      log(`could not save the clipboard history: ${error.message}`)
    }
  }

  function putBlob(data) {
    const id = newBlobId()
    try {
      writeAtomically(blobPath(id), sealText(data.toString('base64')))
      return id
    } catch (error) {
      log(`could not save a clipboard picture: ${error.message}`)
      return null
    }
  }

  function readBlob(id) {
    if (typeof id !== 'string' || !BLOB_ID.test(id)) return null
    try {
      return Buffer.from(unsealText(blobPath(id)), 'base64')
    } catch {
      return null
    }
  }

  function retainBlobs(keep) {
    let fileNames
    try {
      fileNames = fileSystem.readdirSync(directory())
    } catch {
      return
    }
    for (const fileName of fileNames) {
      const id = blobIdFromFileName(fileName)
      if (!id || keep.has(id)) continue
      try {
        fileSystem.unlinkSync(blobPath(id))
      } catch (error) {
        log(`could not delete a clipboard picture: ${error.message}`)
      }
    }
  }

  return { persistent: true, load, save, putBlob, readBlob, retainBlobs }
}

function createMemoryHistoryStore() {
  const blobs = new Map()

  function putBlob(data) {
    const id = newBlobId()
    blobs.set(id, Buffer.from(data))
    return id
  }

  function retainBlobs(keep) {
    for (const id of [...blobs.keys()]) {
      if (!keep.has(id)) blobs.delete(id)
    }
  }

  return {
    persistent: false,
    load: () => null,
    save: () => undefined,
    putBlob,
    readBlob: (id) => blobs.get(id) ?? null,
    retainBlobs,
  }
}

function canSeal(safeStorage = electronSafeStorage) {
  try {
    return safeStorage().isEncryptionAvailable() === true
  } catch {
    return false
  }
}

module.exports = { INDEX_FILE_NAME, createSealedHistoryStore, createMemoryHistoryStore, canSeal }
