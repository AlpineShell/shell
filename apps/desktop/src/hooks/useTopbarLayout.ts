import { useMemo } from 'react'
import { useShellState } from './useShellState'
import { EMPTY_TOPBAR_LAYOUT, resolveTopbarLayout } from '../components/topbar/layout/topbarLayout'

const fetchTopbarLayout = () => window.topbar.layout()
const subscribeTopbarLayout = (callback: (data: StoredTopbarLayout) => void) => window.topbar.onLayoutChanged(callback)

export function useTopbarLayout(): TopbarLayoutItem[] {
  const stored = useShellState<StoredTopbarLayout>(
    window.topbar?.initialLayout ?? EMPTY_TOPBAR_LAYOUT,
    fetchTopbarLayout,
    subscribeTopbarLayout,
  )

  return useMemo(() => resolveTopbarLayout(stored), [stored])
}
