import { useShellState } from './useShellState'

const EMPTY_DATA: CalendarData = { events: [], tasks: [], fetchedAt: null, error: null }
const fetchCalendarData = () => window.shell?.calendar?.data?.() ?? Promise.resolve(EMPTY_DATA)
const subscribeCalendarData = (callback: (data: CalendarData) => void) => window.shell?.calendar?.onDataChanged?.(callback)

export function useCalendarData() {
  return useShellState<CalendarData>(EMPTY_DATA, fetchCalendarData, subscribeCalendarData)
}
