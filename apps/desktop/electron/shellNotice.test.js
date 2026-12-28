import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'

const { default: notice } = await import('./modules/shellNotice.js')
const { default: topBarZOrder } = await import('./modules/topBarZOrder.js')

const { PASSIVE_RESTORE_DELAY_MS } = topBarZOrder

let sent

function fakeTopBar(overrides = {}) {
  return {
    isDestroyed: () => false,
    setAlwaysOnTop: vi.fn(),
    isAlwaysOnTop: () => true,
    cancelPendingPassiveRestore: vi.fn(),
    restorePassiveTopBar: vi.fn(),
    topBarState: { activeRegion: null, passiveRestore: { isPending: () => false } },
    ...overrides,
  }
}

beforeEach(() => {
  sent = []
  notice.setTopbarProvider(null)
  notice.start(null, (channel, payload) => sent.push({ channel, payload }))
  notice.handlers['notice/dismiss']()
  sent = []
})

afterEach(() => {
  notice.setTopbarProvider(null)
  vi.useRealTimers()
})

const lastShown = () => sent.filter((e) => e.channel === 'notice/show').at(-1)?.payload

describe('shellNotice confirmations', () => {
  it('carries the confirm labels, defaulting the cancel one', () => {
    notice.show({ id: 'x', message: 'Update Instagram?', confirm: { label: 'Update', run: () => {} } })
    expect(lastShown()).toMatchObject({
      message: 'Update Instagram?',
      confirm: { label: 'Update', cancelLabel: 'Cancel' },
    })
  })

  it('is never a pill, because a pill has no way to answer', () => {
    notice.show({ id: 'x', message: 'ask', pill: true, confirm: { label: 'Go', run: () => {} } })
    expect(lastShown().pill).toBe(false)
  })

  it('runs the confirm once and then hides', () => {
    const run = vi.fn()
    notice.show({ id: 'x', message: 'ask', confirm: { label: 'Go', run } })
    expect(notice.handlers['notice/confirm']()).toEqual({ ok: true })
    expect(run).toHaveBeenCalledTimes(1)
    expect(sent.at(-1).channel).toBe('notice/hide')
    expect(notice.handlers['notice/confirm']()).toEqual({ ok: false })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('treats a dismissed question as a cancellation', () => {
    const onCancel = vi.fn()
    notice.show({ id: 'x', message: 'ask', confirm: { label: 'Go', run: () => {}, onCancel } })
    notice.handlers['notice/dismiss']()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('does not cancel when the question was answered', () => {
    const onCancel = vi.fn()
    notice.show({ id: 'x', message: 'ask', confirm: { label: 'Go', run: () => {}, onCancel } })
    notice.handlers['notice/confirm']()
    notice.handlers['notice/dismiss']()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('does not cancel a plain notice that replaces the question', () => {
    const onCancel = vi.fn()
    notice.show({ id: 'x', message: 'ask', confirm: { label: 'Go', run: () => {}, onCancel } })
    notice.handlers['notice/confirm']()
    notice.show({ id: 'x', message: 'Installing…', busy: true, pill: true, timeoutMs: 0 })
    expect(lastShown()).toMatchObject({ pill: true, busy: true, confirm: null })
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('keeps a question on screen regardless of the requested timeout', () => {
    vi.useFakeTimers()
    notice.show({ id: 'x', message: 'ask', timeoutMs: 10, confirm: { label: 'Go', run: () => {} } })
    vi.advanceTimersByTime(5000)
    expect(sent.some((e) => e.channel === 'notice/hide')).toBe(false)
    vi.useRealTimers()
  })

  it('still auto-dismisses a plain notice', () => {
    vi.useFakeTimers()
    notice.show({ id: 'x', message: 'done', timeoutMs: 10 })
    vi.advanceTimersByTime(50)
    expect(sent.at(-1).channel).toBe('notice/hide')
    vi.useRealTimers()
  })
})

describe('shellNotice topbar z-order', () => {
  it('waits for the close animation before lowering the topbar when a notice hides', () => {
    vi.useFakeTimers()
    const topBar = fakeTopBar()
    notice.setTopbarProvider(() => [topBar])

    notice.show({ id: 'x', message: 'done', timeoutMs: 0 })
    notice.handlers['notice/dismiss']()

    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()
    vi.advanceTimersByTime(PASSIVE_RESTORE_DELAY_MS - 1)
    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(topBar.restorePassiveTopBar).toHaveBeenCalledTimes(1)
  })

  it('cancels the pending lower when another notice appears during the close animation', () => {
    vi.useFakeTimers()
    const topBar = fakeTopBar()
    notice.setTopbarProvider(() => [topBar])

    notice.show({ id: 'first', message: 'first', timeoutMs: 0 })
    notice.handlers['notice/dismiss']()
    vi.advanceTimersByTime(100)
    notice.show({ id: 'second', message: 'second', timeoutMs: 0 })

    vi.advanceTimersByTime(PASSIVE_RESTORE_DELAY_MS)
    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()
  })

  it('leaves the topbar raised when a menu owns a region as the notice finishes hiding', () => {
    vi.useFakeTimers()
    const topBar = fakeTopBar()
    notice.setTopbarProvider(() => [topBar])

    notice.show({ id: 'x', message: 'done', timeoutMs: 0 })
    notice.handlers['notice/dismiss']()
    topBar.topBarState.activeRegion = { top: 24, bottom: 200, left: 0, right: 300 }

    vi.advanceTimersByTime(PASSIVE_RESTORE_DELAY_MS)
    expect(topBar.restorePassiveTopBar).not.toHaveBeenCalled()
  })

  it('reports ownership of a topbar while a notice is active and releases it on dismiss', () => {
    const topBar = fakeTopBar({ topBarState: { displayId: 1, activeRegion: null, passiveRestore: { isPending: () => false } } })
    expect(notice.ownsTopBar(topBar)).toBe(false)

    notice.show({ id: 'x', message: 'ask', confirm: { label: 'Go', run: () => {} } })
    expect(notice.ownsTopBar(topBar)).toBe(true)

    notice.handlers['notice/dismiss']()
    expect(notice.ownsTopBar(topBar)).toBe(false)
  })
})
