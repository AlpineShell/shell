import { describe, expect, it, vi } from 'vitest'
import { buildElevatedProfileReadScript, readConnectedWifiPassword } from './wifiPassword.js'

const GUID = '12345678-9abc-def0-1122-334455667788'
const PLAINTEXT_XML = '<WLANProfile><MSM><security><sharedKey><protected>false</protected><keyMaterial>s3cr3t&amp;pass</keyMaterial></sharedKey></security></MSM></WLANProfile>'
const PROTECTED_XML = '<WLANProfile><MSM><security><sharedKey><protected>true</protected><keyMaterial>01000000D08C9DDF</keyMaterial></sharedKey></security></MSM></WLANProfile>'
const OPEN_XML = '<WLANProfile><MSM><security><authEncryption><authentication>open</authentication></authEncryption></security></MSM></WLANProfile>'

describe('buildElevatedProfileReadScript', () => {
  it('calls WlanGetProfile natively with base64-encoded profile name and never uses netsh', () => {
    const profileName = `Bob's "Café" $(calc)`
    const script = buildElevatedProfileReadScript(GUID, profileName, 'alpine-wifi-key-abc123')

    expect(script).toContain('WlanGetProfile')
    expect(script).toContain(GUID)
    expect(script).toContain('alpine-wifi-key-abc123')
    expect(script).toContain(Buffer.from(profileName, 'utf8').toString('base64'))
    expect(script).not.toContain(profileName)
    expect(script.toLowerCase()).not.toContain('netsh')
  })

  it('rejects invalid GUIDs, empty profile names, and unsafe pipe names', () => {
    expect(() => buildElevatedProfileReadScript('not-a-guid', 'Home', 'alpine-wifi-key-1')).toThrow()
    expect(() => buildElevatedProfileReadScript(GUID, '', 'alpine-wifi-key-1')).toThrow()
    expect(() => buildElevatedProfileReadScript(GUID, 'Home', "bad'pipe")).toThrow()
  })
})

describe('readConnectedWifiPassword', () => {
  it('returns the plaintext password directly without elevating when Windows provides it', async () => {
    const readElevatedXml = vi.fn()
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: PLAINTEXT_XML, interfaceGuid: GUID, profileName: 'Home', ssid: 'Home' }),
      readElevatedXml,
    })

    expect(result).toEqual({ ok: true, ssid: 'Home', password: 's3cr3t&pass' })
    expect(readElevatedXml).not.toHaveBeenCalled()
  })

  it('reports no-password without elevating for an open or enterprise profile', async () => {
    const readElevatedXml = vi.fn()
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: OPEN_XML, interfaceGuid: GUID, profileName: 'Cafe', ssid: 'Cafe' }),
      readElevatedXml,
    })

    expect(result).toEqual({ ok: false, ssid: 'Cafe', error: 'no-password' })
    expect(readElevatedXml).not.toHaveBeenCalled()
  })

  it('reports not-connected when no Wi-Fi interface is connected', async () => {
    const readElevatedXml = vi.fn()
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'not-connected' }),
      readElevatedXml,
    })

    expect(result).toEqual({ ok: false, error: 'not-connected' })
    expect(readElevatedXml).not.toHaveBeenCalled()
  })

  it('elevates to decrypt when the non-elevated profile XML has a protected key', async () => {
    const readElevatedXml = vi.fn(async () => ({ status: 'xml', xml: PLAINTEXT_XML }))
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: PROTECTED_XML, interfaceGuid: GUID, profileName: 'Office 2', ssid: 'Office' }),
      readElevatedXml,
    })

    expect(readElevatedXml).toHaveBeenCalledWith(GUID, 'Office 2')
    expect(result).toEqual({ ok: true, ssid: 'Office', password: 's3cr3t&pass' })
  })

  it('elevates when the non-elevated WlanGetProfile call returns access denied', async () => {
    const readElevatedXml = vi.fn(async () => ({ status: 'xml', xml: PLAINTEXT_XML }))
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'access-denied', interfaceGuid: GUID, profileName: 'Home', ssid: 'Home' }),
      readElevatedXml,
    })

    expect(readElevatedXml).toHaveBeenCalledWith(GUID, 'Home')
    expect(result).toEqual({ ok: true, ssid: 'Home', password: 's3cr3t&pass' })
  })

  it('reports declined when the user cancels the administrator prompt', async () => {
    const result = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: PROTECTED_XML, interfaceGuid: GUID, profileName: 'Home', ssid: 'Home' }),
      readElevatedXml: async () => ({ status: 'declined' }),
    })

    expect(result).toEqual({ ok: false, ssid: 'Home', error: 'declined' })
  })

  it('reports failed when elevation fails or still returns a protected key', async () => {
    const failedElevation = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: PROTECTED_XML, interfaceGuid: GUID, profileName: 'Home', ssid: 'Home' }),
      readElevatedXml: async () => ({ status: 'failed' }),
    })
    const stillProtected = await readConnectedWifiPassword({
      readProfileXml: async () => ({ status: 'xml', xml: PROTECTED_XML, interfaceGuid: GUID, profileName: 'Home', ssid: 'Home' }),
      readElevatedXml: async () => ({ status: 'xml', xml: PROTECTED_XML }),
    })

    expect(failedElevation).toEqual({ ok: false, ssid: 'Home', error: 'failed' })
    expect(stillProtected).toEqual({ ok: false, ssid: 'Home', error: 'failed' })
  })
})
