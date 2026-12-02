import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Star } from "lucide-react"
import { useClipboardHistory } from "../../../../hooks/useClipboardHistory"
import { useMinuteTick } from "../../../../hooks/useMinuteTick"
import { launcherColors } from "../launcherColors"
import { ClipboardCard } from "./clipboardCard"
import { availableFilter, clipboardFilterChips, entriesForFilter, matchesClipboardQuery, steppedFilter } from "./clipboardFilters"

interface ClipboardViewProps {
  query: string
  darkText: boolean
  registerKeys: (handler: ((event: React.KeyboardEvent) => boolean) | null) => void
}

async function pasteEntry(entry: ClipboardHistoryEntry) {
  const restored = await window.clipboardHistory.restore(entry.id).catch(() => ({ ok: false }))
  if (restored.ok) await window.launcher.paste().catch(() => {})
  else window.launcher.hide()
}

function togglePin(entry: ClipboardHistoryEntry) {
  window.clipboardHistory.pin(entry.id, !entry.pinned).catch(() => {})
}

function FilterChips({ chips, active, darkText, onPick }: { chips: ClipboardFilterChip[]; active: ClipboardFilter; darkText: boolean; onPick: (filter: ClipboardFilter) => void }) {
  const colors = launcherColors(darkText)
  const activeChip = darkText ? "bg-black/85 text-white" : "bg-white/90 text-black"
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap gap-1.5 px-3 pt-3">
      {chips.map((chip) => {
        const isActive = chip.id === active
        return (
          <button
            key={chip.id}
            type="button"
            aria-label={chip.label}
            aria-pressed={isActive}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(chip.id)}
            className={`shrink-0 flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[12px] cursor-pointer transition-colors ${isActive ? activeChip : colors.chip}`}
          >
            {chip.id === "pinned" ? <Star size={13} fill="currentColor" /> : chip.label}
            {chip.id !== "pinned" && chip.id !== "history" && <span className="opacity-60">{chip.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ClipboardView({ query, darkText, registerKeys }: ClipboardViewProps) {
  const colors = launcherColors(darkText)
  const { entries: history, apps } = useClipboardHistory()
  const now = useMinuteTick().getTime()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [chosenFilter, setChosenFilter] = useState<ClipboardFilter>("history")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [revealSelected, setRevealSelected] = useState(false)

  const matching = useMemo(() => history.filter((entry) => matchesClipboardQuery(entry, apps, query)), [history, apps, query])
  const chips = useMemo(() => clipboardFilterChips(matching), [matching])
  const filter = availableFilter(chosenFilter, chips)
  const entries = useMemo(() => entriesForFilter(matching, filter), [matching, filter])
  const selectedIndex = Math.max(0, entries.findIndex((entry) => entry.id === selectedId))
  const selected = entries[selectedIndex] ?? null
  const latest = useRef({ entries, selectedIndex, chips, filter })

  useLayoutEffect(() => {
    latest.current = { entries, selectedIndex, chips, filter }
  })

  const chooseFilter = useCallback((next: ClipboardFilter) => {
    setChosenFilter(next)
    setSelectedId(null)
  }, [])

  const move = useCallback((step: number) => {
    const { entries: shown, selectedIndex: current } = latest.current
    const next = shown[Math.min(shown.length - 1, Math.max(0, current + step))]
    if (!next) return
    setSelectedId(next.id)
    setRevealSelected(true)
  }, [])

  const hover = useCallback((entry: ClipboardHistoryEntry) => {
    setSelectedId(entry.id)
    setRevealSelected(false)
  }, [])

  const removeSelected = useCallback(() => {
    const { entries: shown, selectedIndex: current } = latest.current
    const entry = shown[current]
    if (!entry) return
    setSelectedId(shown[current + 1]?.id ?? shown[current - 1]?.id ?? null)
    window.clipboardHistory.remove(entry.id).catch(() => {})
  }, [])

  useEffect(() => {
    registerKeys((event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowDown") { move(1); return true }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") { move(-1); return true }
      if (event.key === "Tab") { chooseFilter(steppedFilter(latest.current.chips, latest.current.filter, event.shiftKey ? -1 : 1)); return true }
      if (event.key === "Enter") { if (selected) pasteEntry(selected); return true }
      if (event.key === "Delete" && query === "") { removeSelected(); return true }
      if (event.ctrlKey && event.key.toLowerCase() === "p") { if (selected) togglePin(selected); return true }
      return false
    })
    return () => registerKeys(null)
  })

  if (history.length === 0) return <div className={`px-4 py-6 text-[13px] ${colors.dim}`}>Nothing copied yet</div>

  return (
    <div className="flex flex-col">
      <FilterChips chips={chips} active={filter} darkText={darkText} onPick={chooseFilter} />
      {entries.length === 0 ? (
        <div className={`px-4 py-6 text-[13px] ${colors.dim}`}>No matches</div>
      ) : (
        <div
          ref={setScroller}
          onWheel={(event) => {
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
          }}
          className="relative flex gap-2.5 p-3 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {entries.map((entry) => (
            <ClipboardCard
              key={entry.id}
              entry={entry}
              app={entry.appKey ? apps[entry.appKey] ?? null : null}
              selected={entry.id === selected?.id}
              reveal={revealSelected && entry.id === selected?.id}
              darkText={darkText}
              now={now}
              scroller={scroller}
              onHover={() => hover(entry)}
              onPick={() => pasteEntry(entry)}
              onTogglePin={() => togglePin(entry)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
