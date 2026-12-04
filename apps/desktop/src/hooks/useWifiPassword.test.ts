import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useWifiPassword } from './useWifiPassword'

function installShell(wifiPassword: ReturnType<typeof vi.fn>) {
  ;(window as unknown as { shell: unknown }).shell = { network: { wifiPassword } }
}

afterEach(() => {
  delete (window as unknown as { shell?: unknown }).shell
  vi.useRealTimers()
})

describe('useWifiPassword', () => {
  it('reveals and hides the password for the connected network', async () => {
    const wifiPassword = vi.fn(async () => ({ ok: true, ssid: 'Home', password: 'correct-horse' }))
    installShell(wifiPassword)

    const { result } = renderHook(() => useWifiPassword('Home'))
    expect(result.current.password).toBeNull()

    await act(async () => result.current.reveal())
    expect(result.current.password).toBe('correct-horse')
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(false)

    act(() => result.current.hide())
    expect(result.current.password).toBeNull()
  })

  it('stays quiet when the administrator prompt is declined', async () => {
    const wifiPassword = vi.fn(async () => ({ ok: false, ssid: 'Home', error: 'declined' as const }))
    installShell(wifiPassword)

    const { result } = renderHook(() => useWifiPassword('Home'))
    await act(async () => result.current.reveal())

    expect(result.current.password).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('surfaces errors other than declined', async () => {
    const wifiPassword = vi.fn(async () => ({ ok: false, ssid: 'Home', error: 'failed' as const }))
    installShell(wifiPassword)

    const { result } = renderHook(() => useWifiPassword('Home'))
    await act(async () => result.current.reveal())

    expect(result.current.password).toBeNull()
    expect(result.current.error).toBe('failed')
  })

  it('clears the revealed password when the connected network changes and stays hidden on reconnect', async () => {
    const wifiPassword = vi.fn(async () => ({ ok: true, ssid: 'Home', password: 'correct-horse' }))
    installShell(wifiPassword)

    const { result, rerender } = renderHook(({ ssid }: { ssid: string | null }) => useWifiPassword(ssid), {
      initialProps: { ssid: 'Home' as string | null },
    })

    await act(async () => result.current.reveal())
    expect(result.current.password).toBe('correct-horse')

    rerender({ ssid: null })
    expect(result.current.password).toBeNull()

    rerender({ ssid: 'Home' })
    expect(result.current.password).toBeNull()
  })

  it('ignores a stale response when hidden while loading', async () => {
    let finish: ((value: WifiPasswordResult) => void) | null = null
    const wifiPassword = vi.fn(() => new Promise<WifiPasswordResult>((resolve) => { finish = resolve }))
    installShell(wifiPassword)

    const { result } = renderHook(() => useWifiPassword('Home'))
    let revealPromise: Promise<void>
    act(() => { revealPromise = result.current.reveal() })
    expect(result.current.loading).toBe(true)

    act(() => result.current.hide())
    expect(result.current.loading).toBe(false)

    await act(async () => {
      finish?.({ ok: true, ssid: 'Home', password: 'late-password' })
      await revealPromise!
    })
    expect(result.current.password).toBeNull()
  })

  it('copies the password and resets copied feedback after the timeout', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    installShell(vi.fn(async () => ({ ok: true, ssid: 'Home', password: 'correct-horse' })))

    const { result } = renderHook(() => useWifiPassword('Home'))
    await act(async () => result.current.reveal())
    await act(async () => result.current.copy())

    expect(writeText).toHaveBeenCalledWith('correct-horse')
    expect(result.current.copied).toBe(true)

    act(() => { vi.advanceTimersByTime(1500) })
    expect(result.current.copied).toBe(false)
  })
})
