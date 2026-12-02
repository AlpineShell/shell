import { useShellState } from './useShellState'

const EMPTY_HISTORY: ClipboardHistory = { entries: [], apps: {} }

export function useClipboardHistory(): ClipboardHistory {
  return useShellState(EMPTY_HISTORY, window.clipboardHistory.entries, window.clipboardHistory.onChanged)
}
