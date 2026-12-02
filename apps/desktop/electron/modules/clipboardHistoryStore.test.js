import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import path from 'path'
import clipboardHistoryStore from './clipboardHistoryStore.js'

const { INDEX_FILE_NAME, createSealedHistoryStore, createMemoryHistoryStore, canSeal } = clipboardHistoryStore

const HISTORY_DIRECTORY = path.resolve(path.join(path.sep, 'alpine-test', 'userData', 'clipboard-history'))

function memoryFileSystem() {
  const files = new Map()
  return {
    files,
    readFileSync: (file) => {
      if (!files.has(file)) throw new Error(`ENOENT ${file}`)
      return files.get(file)
    },
    writeFileSync: (file, data) => {
      files.set(file, Buffer.from(data))
    },
    mkdirSync: () => undefined,
    renameSync: (from, to) => {
      files.set(to, files.get(from))
      files.delete(from)
    },
    unlinkSync: (file) => {
      files.delete(file)
    },
    readdirSync: (directory) => [...files.keys()].filter((file) => path.dirname(file) === directory).map((file) => path.basename(file)),
  }
}

function fakeSafeStorage({ machine = 'this-pc', available = true } = {}) {
  const key = crypto.createHash('sha256').update(machine).digest()
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => {
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
      return Buffer.concat([iv, cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
    },
    decryptString: (sealed) => {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
      decipher.setAuthTag(sealed.subarray(sealed.length - 16))
      return Buffer.concat([decipher.update(sealed.subarray(12, sealed.length - 16)), decipher.final()]).toString('utf8')
    },
  }
}

function sealedStore(fileSystem, safeStorage = fakeSafeStorage()) {
  return createSealedHistoryStore({ directory: () => HISTORY_DIRECTORY, fileSystem, safeStorage: () => safeStorage })
}

const HISTORY = {
  entries: [{ id: 'a1', kind: 'text', contentKey: 'secret note', text: 'secret note', copiedAt: 5, pinned: false, appKey: null, visual: null }],
  apps: { code: { name: 'Visual Studio Code', icon: null } },
}

describe('sealed clipboard history store', () => {
  it('saves the history and loads it back', () => {
    const fileSystem = memoryFileSystem()
    sealedStore(fileSystem).save(HISTORY)
    expect(sealedStore(fileSystem).load()).toEqual(HISTORY)
  })

  it('never writes the copied text to disk in the clear', () => {
    const fileSystem = memoryFileSystem()
    sealedStore(fileSystem).save(HISTORY)
    const written = fileSystem.files.get(path.join(HISTORY_DIRECTORY, INDEX_FILE_NAME))
    expect(written.includes('secret note')).toBe(false)
  })

  it('loads nothing from a history sealed on another PC or a broken file', () => {
    const fileSystem = memoryFileSystem()
    sealedStore(fileSystem, fakeSafeStorage({ machine: 'other-pc' })).save(HISTORY)
    expect(sealedStore(fileSystem).load()).toBeNull()
    fileSystem.files.set(path.join(HISTORY_DIRECTORY, INDEX_FILE_NAME), Buffer.from('garbage'))
    expect(sealedStore(fileSystem).load()).toBeNull()
  })

  it('drops stored entries that are missing their id, kind or time', () => {
    const fileSystem = memoryFileSystem()
    sealedStore(fileSystem).save({ entries: [...HISTORY.entries, { id: 'b2' }, null], apps: {} })
    expect(sealedStore(fileSystem).load().entries.map((entry) => entry.id)).toEqual(['a1'])
  })

  it('stores pictures sealed and reads them back by id', () => {
    const fileSystem = memoryFileSystem()
    const store = sealedStore(fileSystem)
    const id = store.putBlob(Buffer.from('png bytes'))
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(store.readBlob(id)?.toString()).toBe('png bytes')
    expect([...fileSystem.files.values()].some((data) => data.includes('png bytes'))).toBe(false)
  })

  it('refuses a picture id that could leave the history folder', () => {
    const store = sealedStore(memoryFileSystem())
    expect(store.readBlob('../licence')).toBeNull()
    expect(store.readBlob(undefined)).toBeNull()
  })

  it('deletes the pictures the history no longer needs and nothing else', () => {
    const fileSystem = memoryFileSystem()
    const store = sealedStore(fileSystem)
    store.save(HISTORY)
    const kept = store.putBlob(Buffer.from('kept'))
    const dropped = store.putBlob(Buffer.from('dropped'))
    store.retainBlobs(new Set([kept]))
    expect(store.readBlob(kept)).not.toBeNull()
    expect(store.readBlob(dropped)).toBeNull()
    expect(store.load()).toEqual(HISTORY)
  })
})

describe('memory clipboard history store', () => {
  it('keeps pictures until they are no longer needed and saves nothing', () => {
    const store = createMemoryHistoryStore()
    const kept = store.putBlob(Buffer.from('kept'))
    const dropped = store.putBlob(Buffer.from('dropped'))
    store.retainBlobs(new Set([kept]))
    expect(store.readBlob(kept)?.toString()).toBe('kept')
    expect(store.readBlob(dropped)).toBeNull()
    store.save(HISTORY)
    expect(store.load()).toBeNull()
  })
})

describe('canSeal', () => {
  it('follows whether Windows data protection is available', () => {
    expect(canSeal(() => fakeSafeStorage())).toBe(true)
    expect(canSeal(() => fakeSafeStorage({ available: false }))).toBe(false)
    expect(canSeal(() => { throw new Error('not ready') })).toBe(false)
  })
})
