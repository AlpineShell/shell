import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import WifiSettingsPage from './wifiSettingsPage'

const HOME: WifiNetwork = {
  ssid: 'Home',
  signal: 88,
  security: 'wpa2-personal',
  secured: true,
  saved: true,
  connected: true,
  connectable: true,
}

const GUEST: WifiNetwork = {
  ssid: 'Guest',
  signal: 62,
  security: 'open',
  secured: false,
  saved: false,
  connected: false,
  connectable: true,
}

const CORP: WifiNetwork = {
  ssid: 'Corp',
  signal: 75,
  security: 'enterprise',
  secured: true,
  saved: true,
  connected: true,
  connectable: true,
}

const NEIGHBOR: WifiNetwork = {
  ssid: 'Neighbor',
  signal: 50,
  security: 'wpa2-personal',
  secured: true,
  saved: false,
  connected: false,
  connectable: true,
}

const WIFI_DETAILS: NetworkDetails = {
  type: 'wifi',
  adapter: 'Intel Wi-Fi 6',
  macAddress: '3C:22:FB:8A:41:7E',
  ipv4Address: '192.168.1.42',
  subnetMask: '255.255.255.0',
  ipv6Address: null,
  addressSource: 'dhcp',
  gateway: '192.168.1.1',
  dnsServers: ['1.1.1.1'],
  online: true,
  linkSpeedMbps: 866,
  wifi: {
    ssid: 'Home',
    band: '5 GHz',
    channel: 36,
    signalPercent: 88,
    rssiDbm: -50,
    security: 'WPA2-Personal',
    standard: 'Wi-Fi 6',
    receiveMbps: 866,
    transmitMbps: 780,
  },
}

interface ShellHarness {
  wifiPassword: ReturnType<typeof vi.fn>
  wifiDisconnect: ReturnType<typeof vi.fn>
  pushWifiState: (next: WifiState) => void
}

function installShell(initialWifi: WifiState, initialDetails: NetworkDetails | null = WIFI_DETAILS): ShellHarness {
  let wifiListener: ((state: WifiState) => void) | null = null
  const wifiPassword = vi.fn(async () => ({ ok: true, ssid: 'Home', password: 'horse-battery-staple' }))
  const wifiDisconnect = vi.fn(async () => ({ success: true }))
  const status: NetworkStatus = {
    signal: 88,
    connected: true,
    type: 'wifi',
    ssid: 'Home',
    wifi: { connected: true, ssid: 'Home', signal: 88 },
  }

  ;(window as unknown as { shell: unknown }).shell = {
    network: {
      wifiState: vi.fn(async () => initialWifi),
      onWifiChanged: vi.fn((cb: (state: WifiState) => void) => {
        wifiListener = cb
        return () => { wifiListener = null }
      }),
      wifiSignal: vi.fn(async () => status),
      onWifiSignalChanged: vi.fn(() => () => {}),
      wifiScan: vi.fn(async () => initialWifi),
      wifiConnect: vi.fn(async () => ({ success: true })),
      wifiDisconnect,
      wifiRadioSet: vi.fn(async () => ({ success: true, state: 'on' })),
      wifiPassword,
      details: vi.fn(async () => initialDetails),
      onDetailsChanged: vi.fn(() => () => {}),
    },
  }

  return {
    wifiPassword,
    wifiDisconnect,
    pushWifiState(next: WifiState) {
      wifiListener?.(next)
    },
  }
}

function wifiStateWith(networks: WifiNetwork[]): WifiState {
  return {
    radio: 'on',
    networks,
    scanning: false,
    operation: null,
    lastError: null,
    ethernet: false,
    offForEthernet: false,
    blockedByEthernet: false,
  }
}

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async () => {}) },
    configurable: true,
  })
})

afterEach(() => {
  delete (window as unknown as { shell?: unknown }).shell
})

describe('WifiSettingsPage password viewing', () => {
  it('reveals, copies, and hides the connected Wi-Fi password without disconnecting', async () => {
    const harness = installShell(wifiStateWith([HOME, NEIGHBOR]))

    render(<WifiSettingsPage />)
    const passwordButton = await screen.findByRole('button', { name: 'Password' })
    expect(screen.getAllByRole('button', { name: 'Password' })).toHaveLength(1)

    await act(async () => { fireEvent.click(passwordButton) })

    const passwordText = await screen.findByText('horse-battery-staple')
    expect(passwordText.className).toContain('select-text')
    expect(harness.wifiDisconnect).not.toHaveBeenCalled()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy password' })) })
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('horse-battery-staple')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hide' })) })
    expect(screen.queryByText('horse-battery-staple')).toBeNull()
  })

  it('reveals the Wi-Fi password from the router node in the connection map', async () => {
    installShell(wifiStateWith([HOME]))

    render(<WifiSettingsPage />)
    const routerNode = await screen.findByRole('button', { name: /Home\s*192\.168\.1\.1/i })
    await act(async () => { fireEvent.click(routerNode) })

    const showButton = screen.getByRole('button', { name: 'Show' })
    await act(async () => { fireEvent.click(showButton) })

    expect((await screen.findAllByText('horse-battery-staple')).length).toBeGreaterThan(0)
  })

  it('does not offer a password button for open or enterprise connected networks', async () => {
    installShell(wifiStateWith([{ ...GUEST, connected: true }]), null)
    const { unmount } = render(<WifiSettingsPage />)
    await screen.findByText('Guest')
    expect(screen.queryByRole('button', { name: 'Password' })).toBeNull()
    unmount()

    installShell(wifiStateWith([CORP]), null)
    render(<WifiSettingsPage />)
    await screen.findByText('Corp')
    expect(screen.queryByRole('button', { name: 'Password' })).toBeNull()
  })

  it('stays quiet when UAC is declined and shows an alert on failure', async () => {
    const harness = installShell(wifiStateWith([HOME]), null)
    harness.wifiPassword.mockResolvedValueOnce({ ok: false, ssid: 'Home', error: 'declined' })
    harness.wifiPassword.mockResolvedValueOnce({ ok: false, ssid: 'Home', error: 'failed' })

    render(<WifiSettingsPage />)
    const passwordButton = await screen.findByRole('button', { name: 'Password' })

    await act(async () => { fireEvent.click(passwordButton) })
    expect(screen.queryByRole('alert')).toBeNull()

    await act(async () => { fireEvent.click(passwordButton) })
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't read password")
  })

  it('clears the revealed password as soon as Wi-Fi disconnects', async () => {
    const harness = installShell(wifiStateWith([HOME]), null)

    render(<WifiSettingsPage />)
    const passwordButton = await screen.findByRole('button', { name: 'Password' })
    await act(async () => { fireEvent.click(passwordButton) })
    expect(await screen.findByText('horse-battery-staple')).toBeTruthy()

    await act(async () => {
      harness.pushWifiState(wifiStateWith([{ ...HOME, connected: false }]))
    })
    expect(screen.queryByText('horse-battery-staple')).toBeNull()
  })
})
