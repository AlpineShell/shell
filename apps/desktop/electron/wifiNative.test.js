import { describe, it, expect } from 'vitest'
import { decodeAvailableNetworks, decodeCurrentConnection, formatGuid } from './wifiNative.js'

const WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES = 8
const WLAN_AVAILABLE_NETWORK_BYTES = 628

function availableNetworksBuffer(entries) {
  const buffer = Buffer.alloc(WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + entries.length * WLAN_AVAILABLE_NETWORK_BYTES)
  buffer.writeUInt32LE(entries.length, 0)
  entries.forEach((entry, index) => {
    const base = WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + index * WLAN_AVAILABLE_NETWORK_BYTES
    if (entry.profileName) buffer.write(entry.profileName, base, 512, 'utf16le')
    const ssid = Buffer.from(entry.ssid, 'utf8')
    buffer.writeUInt32LE(ssid.length, base + 512)
    ssid.copy(buffer, base + 516)
    buffer.writeUInt32LE(entry.connectable ? 1 : 0, base + 556)
    buffer.writeUInt32LE(entry.signal, base + 604)
    buffer.writeUInt32LE(entry.securityEnabled ? 1 : 0, base + 608)
    buffer.writeUInt32LE(entry.authAlgorithm, base + 612)
    buffer.writeUInt32LE(entry.cipherAlgorithm, base + 616)
    buffer.writeUInt32LE((entry.connected ? 1 : 0) | (entry.hasProfile ? 2 : 0), base + 620)
  })
  return buffer
}

describe('decodeAvailableNetworks', () => {
  it('decodes multiple networks and all specified fields', () => {
    expect(decodeAvailableNetworks(availableNetworksBuffer([
      { profileName: 'Cafe', ssid: 'Café ☕', signal: 87, connectable: true, securityEnabled: true, authAlgorithm: 7, cipherAlgorithm: 4, connected: true, hasProfile: true },
      { profileName: '', ssid: 'Guest', signal: 42, connectable: false, securityEnabled: false, authAlgorithm: 1, cipherAlgorithm: 0, connected: false, hasProfile: false },
    ]))).toEqual([
      { profileName: 'Cafe', ssid: 'Café ☕', signal: 87, connectable: true, securityEnabled: true, authAlgorithm: 7, cipherAlgorithm: 4, connected: true, hasProfile: true },
      { profileName: '', ssid: 'Guest', signal: 42, connectable: false, securityEnabled: false, authAlgorithm: 1, cipherAlgorithm: 0, connected: false, hasProfile: false },
    ])
  })

  it('returns an empty SSID for a hidden network', () => {
    expect(decodeAvailableNetworks(availableNetworksBuffer([
      { profileName: '', ssid: '', signal: 0, connectable: true, securityEnabled: true, authAlgorithm: 4, cipherAlgorithm: 4, connected: false, hasProfile: false },
    ]))[0].ssid).toBe('')
  })

  it('returns only complete entries from a truncated buffer', () => {
    const buffer = availableNetworksBuffer([
      { profileName: 'First', ssid: 'First', signal: 70, connectable: true, securityEnabled: false, authAlgorithm: 1, cipherAlgorithm: 0, connected: false, hasProfile: false },
      { profileName: 'Second', ssid: 'Second', signal: 30, connectable: true, securityEnabled: true, authAlgorithm: 7, cipherAlgorithm: 4, connected: false, hasProfile: true },
    ])
    const decoded = decodeAvailableNetworks(buffer.subarray(0, WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + WLAN_AVAILABLE_NETWORK_BYTES + 40))
    expect(decoded).toHaveLength(1)
    expect(decoded[0].ssid).toBe('First')
    expect(decodeAvailableNetworks(buffer.subarray(0, WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES))).toEqual([])
  })

  it('clamps an invalid SSID length to the fixed SSID field', () => {
    const buffer = availableNetworksBuffer([
      { profileName: '', ssid: '', signal: 10, connectable: false, securityEnabled: false, authAlgorithm: 0, cipherAlgorithm: 0, connected: false, hasProfile: false },
    ])
    buffer.writeUInt32LE(4096, WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + 512)
    buffer.fill(0x41, WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + 516, WLAN_AVAILABLE_NETWORK_LIST_HEADER_BYTES + 548)
    expect(decodeAvailableNetworks(buffer)[0].ssid).toBe('A'.repeat(32))
  })
})

describe('formatGuid', () => {
  it('formats a Windows mixed-endian 16-byte GUID buffer', () => {
    const guid = Buffer.from([
      0x78, 0x56, 0x34, 0x12,
      0xbc, 0x9a,
      0xf0, 0xde,
      0x11, 0x22,
      0x33, 0x44, 0x55, 0x66, 0x77, 0x88,
    ])
    expect(formatGuid(guid)).toBe('12345678-9abc-def0-1122-334455667788')
  })

  it('returns null for a short or missing buffer', () => {
    expect(formatGuid(Buffer.alloc(12))).toBeNull()
    expect(formatGuid(null)).toBeNull()
  })
})

describe('decodeCurrentConnection', () => {
  function connectionBuffer({ state, profileName, ssid }) {
    const buffer = Buffer.alloc(604)
    buffer.writeUInt32LE(state, 0)
    if (profileName) buffer.write(profileName, 8, 512, 'utf16le')
    if (ssid) {
      const ssidBytes = Buffer.from(ssid, 'utf8')
      buffer.writeUInt32LE(ssidBytes.length, 520)
      ssidBytes.copy(buffer, 524)
    }
    return buffer
  }

  it('decodes the connected profile name and SSID', () => {
    expect(decodeCurrentConnection(connectionBuffer({
      state: 1,
      profileName: 'Home 2',
      ssid: 'Café ☕',
    }))).toEqual({ profileName: 'Home 2', ssid: 'Café ☕' })
  })

  it('returns null when disconnected or truncated', () => {
    expect(decodeCurrentConnection(connectionBuffer({ state: 4, profileName: 'Home', ssid: 'Home' }))).toBeNull()
    expect(decodeCurrentConnection(Buffer.alloc(100))).toBeNull()
    expect(decodeCurrentConnection(null)).toBeNull()
  })
})
