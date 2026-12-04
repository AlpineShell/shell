import { createRequire } from 'module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nodeRequire = createRequire(import.meta.url)

const readConnectedWifiPassword = vi.fn(async () => ({ ok: true, ssid: 'Home', password: 'secret' }))

function stubModule(relativePath, exports) {
  const moduleId = nodeRequire.resolve(relativePath)
  nodeRequire.cache[moduleId] = { id: moduleId, filename: moduleId, loaded: true, exports }
}

stubModule('./batterySaver.js', { startAdaptivePolling: () => () => {} })
stubModule('../wifiPassword.js', { readConnectedWifiPassword })

delete nodeRequire.cache[nodeRequire.resolve('./network.js')]
const network = nodeRequire('./network.js')
const { setTrustedWindowsAccessor, SETTINGS_WINDOW, SETUP_WINDOW, UNTRUSTED_SENDER } = nodeRequire('../trustedSenders.js')

const settingsWindow = { webContents: { id: 10 }, isDestroyed: () => false }
const setupWindow = { webContents: { id: 11 }, isDestroyed: () => false }
const desktopWindow = { webContents: { id: 12 }, isDestroyed: () => false }

beforeEach(() => {
  readConnectedWifiPassword.mockClear()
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
    expect(readConnectedWifiPassword).not.toHaveBeenCalled()
  })

  it('refuses subframes of the settings window', () => {
    const handler = network.handlers['network/wifi-password']
    const mainFrame = { id: 1 }
    const subframe = { id: 2 }

    expect(() => handler({ sender: { ...settingsWindow.webContents, mainFrame }, senderFrame: subframe })).toThrow(UNTRUSTED_SENDER)
    expect(readConnectedWifiPassword).not.toHaveBeenCalled()
  })

  it('allows the settings window main frame to read the connected Wi-Fi password', async () => {
    const handler = network.handlers['network/wifi-password']
    const mainFrame = { id: 1 }

    await expect(handler({ sender: { ...settingsWindow.webContents, mainFrame }, senderFrame: mainFrame })).resolves.toEqual({
      ok: true,
      ssid: 'Home',
      password: 'secret',
    })
    expect(readConnectedWifiPassword).toHaveBeenCalledOnce()
  })
})
