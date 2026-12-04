import { createRequire } from 'module'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const nodeRequire = createRequire(import.meta.url)
const network = nodeRequire('./network.js')
const { setTrustedWindowsAccessor, SETTINGS_WINDOW, SETUP_WINDOW, UNTRUSTED_SENDER } = nodeRequire('../trustedSenders.js')

const settingsWindow = { webContents: { id: 10 }, isDestroyed: () => false }
const setupWindow = { webContents: { id: 11 }, isDestroyed: () => false }
const desktopWindow = { webContents: { id: 12 }, isDestroyed: () => false }

beforeEach(() => {
  setTrustedWindowsAccessor(() => ({ [SETTINGS_WINDOW]: settingsWindow, [SETUP_WINDOW]: setupWindow }))
})

afterEach(() => {
  setTrustedWindowsAccessor(null)
})

describe('network/wifi-password sender guard', () => {
  it('refuses calls from non-settings windows', () => {
    const handler = network.handlers['network/wifi-password']

    expect(() => handler({ sender: desktopWindow.webContents })).toThrow(UNTRUSTED_SENDER)
    expect(() => handler({ sender: setupWindow.webContents })).toThrow(UNTRUSTED_SENDER)
  })

  it('refuses subframes of the settings window', () => {
    const handler = network.handlers['network/wifi-password']
    const mainFrame = { id: 1 }
    const subframe = { id: 2 }

    expect(() => handler({ sender: { ...settingsWindow.webContents, mainFrame }, senderFrame: subframe })).toThrow(UNTRUSTED_SENDER)
  })
})
