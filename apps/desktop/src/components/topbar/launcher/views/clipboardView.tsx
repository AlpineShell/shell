import { createPortal } from "react-dom"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { Star, Trash2 } from "lucide-react"
import { useClipboardHistory } from "../../../../hooks/useClipboardHistory"
import { useClipboardShowPreview } from "../../../../hooks/useClipboardShowPreview"
import { useCtrlHeld } from "../../../../hooks/useCtrlHeld"
import { useMinuteTick } from "../../../../hooks/useMinuteTick"
import { launcherColors } from "../launcherColors"
import { KeyHint } from "../launcherFooter"
import { ClipboardCard } from "./clipboardCard"
import { ClipboardPreview } from "./clipboardPreview"
import { availableFilter, clipboardFilterChips, entriesForFilter, isInClipboardHistory, matchesClipboardQuery, steppedFilter } from "./clipboardFilters"

interface ClipboardViewProps {
  query: string
  darkText: boolean
  previewSlot: HTMLElement | null
  registerKeys: (handler: ((event: KeyboardEvent) => boolean) | null) => void
}

const QUICK_PASTE_COUNT = 9
const UNDO_NOTICE_MS = 5000
const PREVIEW_SCROLL_STEP = 60

async function pasteEntry(entry: ClipboardHistoryEntry) {
  const restored = await window.clipboardHistory.restore(entry.id).catch(() => ({ ok: false }))
  if (restored.ok) await window.launcher.paste().catch(() => {})
  else window.launcher.hide()
}

function hasImageText(entry: ClipboardHistoryEntry | null): entry is Extract<ClipboardHistoryEntry, { kind: "image" }> {
  return entry?.kind === "image" && Boolean(entry.imageText)
}

async function pasteImageText(entry: ClipboardHistoryEntry) {
  const restored = await window.clipboardHistory.restoreImageText(entry.id).catch(() => ({ ok: false }))
  if (restored.ok) await window.launcher.paste().catch(() => {})
}

async function copyEntry(entry: ClipboardHistoryEntry) {
  await window.clipboardHistory.restore(entry.id).catch(() => undefined)
  window.launcher.hide({ restoreFocus: true })
}

function togglePin(entry: ClipboardHistoryEntry) {
  window.clipboardHistory.pin(entry.id, !entry.pinned).catch(() => {})
}

function isCtrl(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey
}

function quickPasteIndex(event: KeyboardEvent): number | null {
  if (!isCtrl(event) || event.shiftKey || event.altKey) return null
  const digit = Number(event.key)
  return Number.isInteger(digit) && digit >= 1 && digit <= QUICK_PASTE_COUNT ? digit - 1 : null
}

function FilterChips({ chips, active, darkText, onPick }: { chips: ClipboardFilterChip[]; active: ClipboardFilter; darkText: boolean; onPick: (filter: ClipboardFilter) => void }) {
  const colors = launcherColors(darkText)
  const activeChip = darkText ? "bg-black/85 text-white" : "bg-white/90 text-black"
  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap gap-1.5">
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

function ClearButton({ darkText, onClear }: { darkText: boolean; onClear: () => void }) {
  const colors = launcherColors(darkText)
  const hoverText = darkText ? "hover:text-black" : "hover:text-white"
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClear}
      className={`ml-auto shrink-0 flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-lg text-[12px] cursor-pointer transition-colors ${colors.dim} ${colors.hover} ${hoverText}`}
    >
      <Trash2 size={13} />
      Clear all
      <KeyHint label="Ctrl Shift Del" darkText={darkText} />
    </button>
  )
}

function UndoNotice({ label, darkText, onUndo }: { label: string; darkText: boolean; onUndo: () => void }) {
  const colors = launcherColors(darkText)
  return (
    <span role="status" className="flex items-center gap-1.5">
      {label}
      <span aria-hidden>·</span>
      <button
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onUndo}
        className={`inline-flex items-center gap-1.5 cursor-pointer transition-colors ${colors.text} hover:underline`}
      >
        Undo
        <KeyHint label="Ctrl Z" darkText={darkText} />
      </button>
    </span>
  )
}

function useUndoNotice() {
  const [label, setLabel] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const show = useCallback((nextLabel: string) => {
    clearTimeout(timer.current)
    setLabel(nextLabel)
    timer.current = setTimeout(() => setLabel(null), UNDO_NOTICE_MS)
  }, [])

  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setLabel(null)
  }, [])

  return { label, show, hide }
}

export function ClipboardView({ query, darkText, previewSlot, registerKeys }: ClipboardViewProps) {
  const colors = launcherColors(darkText)
  const { entries: history, apps } = useClipboardHistory()
  const now = useMinuteTick().getTime()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [chosenFilter, setChosenFilter] = useState<ClipboardFilter>("history")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [revealSelected, setRevealSelected] = useState(false)
  const showPreview = useClipboardShowPreview()
  const ctrlHeld = useCtrlHeld()
  const { label: undoLabel, show: showUndo, hide: hideUndo } = useUndoNotice()
  const previewScroll = useRef<HTMLDivElement | null>(null)

  const searching = query.trim().length > 0
  const matching = useMemo(() => history.filter((entry) => matchesClipboardQuery(entry, apps, query)), [history, apps, query])
  const chips = useMemo(() => clipboardFilterChips(matching), [matching])
  const filter = availableFilter(chosenFilter, chips, searching)
  const entries = useMemo(() => entriesForFilter(matching, filter), [matching, filter])
  const selectedIndex = Math.max(0, entries.findIndex((entry) => entry.id === selectedId))
  const selected = entries[selectedIndex] ?? null
  const canClear = history.some(isInClipboardHistory) && filter !== "pinned"
  const latest = useRef({ entries, selectedIndex, chips, filter, canClear })

  useLayoutEffect(() => {
    latest.current = { entries, selectedIndex, chips, filter, canClear }
  })

  const chooseFilter = useCallback((next: ClipboardFilter) => {
    setChosenFilter(next)
    setSelectedId(null)
  }, [])

  const selectByKeyboard = useCallback((id: string) => {
    setSelectedId(id)
    setRevealSelected(true)
  }, [])

  const moveTo = useCallback((index: number) => {
    const { entries: shown } = latest.current
    const next = shown[Math.min(shown.length - 1, Math.max(0, index))]
    if (next) selectByKeyboard(next.id)
  }, [selectByKeyboard])

  const move = useCallback((step: number) => moveTo(latest.current.selectedIndex + step), [moveTo])

  const hover = useCallback((entry: ClipboardHistoryEntry) => {
    setSelectedId(entry.id)
    setRevealSelected(false)
  }, [])

  const removeSelected = useCallback(() => {
    const { entries: shown, selectedIndex: current, filter: activeFilter } = latest.current
    const entry = shown[current]
    if (!entry) return
    setSelectedId(shown[current + 1]?.id ?? shown[current - 1]?.id ?? null)
    const removal = activeFilter === "pinned"
      ? window.clipboardHistory.remove(entry.id, { includePinned: true })
      : window.clipboardHistory.remove(entry.id)
    removal.catch(() => {})
    showUndo("Deleted")
  }, [showUndo])

  const clearHistory = useCallback(() => {
    setSelectedId(null)
    window.clipboardHistory.clear().catch(() => {})
    showUndo("Cleared")
  }, [showUndo])

  const undoRemove = useCallback(() => {
    hideUndo()
    window.clipboardHistory
      .undoRemove()
      .then(({ id }) => {
        if (id) selectByKeyboard(id)
      })
      .catch(() => {})
  }, [hideUndo, selectByKeyboard])

  useEffect(() => {
    registerKeys((event) => {
      const key = event.key
      const quick = quickPasteIndex(event)
      if (quick !== null) {
        const entry = latest.current.entries[quick]
        if (entry) pasteEntry(entry)
        return true
      }
      if (key === "ArrowRight" || key === "ArrowLeft") { move(key === "ArrowRight" ? 1 : -1); return true }
      if (key === "ArrowDown" || key === "ArrowUp") { previewScroll.current?.scrollBy({ top: key === "ArrowDown" ? PREVIEW_SCROLL_STEP : -PREVIEW_SCROLL_STEP }); return true }
      if ((key === "Home" || key === "End") && query === "") { moveTo(key === "Home" ? 0 : latest.current.entries.length - 1); return true }
      if (key === "Tab") { chooseFilter(steppedFilter(latest.current.chips, latest.current.filter, event.shiftKey ? -1 : 1)); return true }
      if (key === "Enter" && event.shiftKey && hasImageText(selected)) { pasteImageText(selected); return true }
      if (key === "Enter") { if (selected) (isCtrl(event) ? copyEntry : pasteEntry)(selected); return true }
      if (isCtrl(event) && event.shiftKey && !event.altKey && key === "Delete" && latest.current.canClear) { clearHistory(); return true }
      if (!isCtrl(event) && key === "Delete" && (event.shiftKey || query === "")) { removeSelected(); return true }
      if (isCtrl(event) && key.toLowerCase() === "z" && undoLabel) { undoRemove(); return true }
      if (isCtrl(event) && key.toLowerCase() === "p") { if (selected) togglePin(selected); return true }
      return false
    })
    return () => registerKeys(null)
  })

  if (history.length === 0) {
    return (
      <div className={`flex items-center justify-between gap-4 px-4 py-6 text-[13px] ${colors.dim}`}>
        <span>Nothing copied yet</span>
        {undoLabel && (
          <span className="text-[11px]">
            <UndoNotice label={undoLabel} darkText={darkText} onUndo={undoRemove} />
          </span>
        )}
      </div>
    )
  }

  const previewShown = Boolean(previewSlot && selected && showPreview && entries.length > 0)

  return (
    <div className="flex flex-col">
      <div className="flex items-start gap-2 px-3 pt-3">
        <FilterChips chips={chips} active={filter} darkText={darkText} onPick={chooseFilter} />
        {canClear && <ClearButton darkText={darkText} onClear={clearHistory} />}
      </div>
      {entries.length === 0 ? (
        <div className={`flex items-center justify-between gap-4 px-4 py-6 text-[13px] ${colors.dim}`}>
          <span>{searching ? "No matches" : "Nothing copied yet"}</span>
          {undoLabel && (
            <span className="text-[11px]">
              <UndoNotice label={undoLabel} darkText={darkText} onUndo={undoRemove} />
            </span>
          )}
        </div>
      ) : (
        <div
          ref={setScroller}
          role="listbox"
          aria-label="Clipboard history"
          onWheel={(event) => {
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
          }}
          className="relative flex gap-2.5 p-3 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {entries.map((entry, index) => (
            <ClipboardCard
              key={entry.id}
              entry={entry}
              app={entry.appKey ? apps[entry.appKey] ?? null : null}
              selected={entry.id === selected?.id}
              reveal={revealSelected && entry.id === selected?.id}
              quickKey={ctrlHeld && index < QUICK_PASTE_COUNT ? index + 1 : null}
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
      {undoLabel && !previewShown && entries.length > 0 && (
        <div className={`px-4 pb-3 text-[11px] ${colors.dim}`}>
          <UndoNotice label={undoLabel} darkText={darkText} onUndo={undoRemove} />
        </div>
      )}
      {previewShown && selected && previewSlot && createPortal(
        <ClipboardPreview
          entry={selected}
          app={selected.appKey ? apps[selected.appKey] ?? null : null}
          darkText={darkText}
          now={now}
          scrollRef={previewScroll}
          notice={undoLabel ? <UndoNotice label={undoLabel} darkText={darkText} onUndo={undoRemove} /> : null}
          onPaste={() => pasteEntry(selected)}
          onPasteText={() => pasteImageText(selected)}
          onTogglePin={() => togglePin(selected)}
        />,
        previewSlot
      )}
    </div>
  )
}
