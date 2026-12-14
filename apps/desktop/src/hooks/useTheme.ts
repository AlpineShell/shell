import { useEffect } from 'react'
import { useShellState } from './useShellState'

const fetchTheme = () => window.shell.theme.get()
const subscribeTheme = (callback: (data: ThemeState) => void) => window.shell.theme.onChanged(callback)

export function useTheme(): ThemeState {
  const theme = useShellState<ThemeState>(
    window.shell.theme.initial,
    fetchTheme,
    subscribeTheme,
  )

  useEffect(() => {
    document.documentElement.dataset.theme = theme.name
  }, [theme.name])

  useEffect(() => {
    document.documentElement.style.setProperty('--alpine-ground', theme.background)
  }, [theme.background])

  return theme
}
