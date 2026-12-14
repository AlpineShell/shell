import { useShellState } from "./useShellState"

const fetchTopbarColor = () => window.topbar.color()
const subscribeTopbarColor = (cb: (data: TopBarColor | null) => void) => window.topbar.onColorChanged(cb)

export function useTopbarColor() {
    return useShellState<TopBarColor | null>(null, fetchTopbarColor, subscribeTopbarColor)
}
