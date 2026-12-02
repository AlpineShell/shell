import { useEffect, useState, type ReactNode } from "react"
import { File, Star } from "lucide-react"
import { useClipboardVisual } from "../../../../hooks/useClipboardVisual"
import { copiedAgo, filesTitle } from "./clipboardCardText"

interface ClipboardCardProps {
  entry: ClipboardHistoryEntry
  app: ClipboardSourceApp | null
  selected: boolean
  reveal: boolean
  quickKey: number | null
  darkText: boolean
  now: number
  scroller: HTMLElement | null
  onHover: () => void
  onPick: () => void
  onTogglePin: () => void
}

type CardTone = "plain" | "onPicture" | "onColorDark" | "onColorLight"

const TONE_TEXT: Record<CardTone, { title: string; dim: string }> = {
  plain: { title: "", dim: "" },
  onPicture: { title: "text-white", dim: "text-white/70" },
  onColorDark: { title: "text-black", dim: "text-black/60" },
  onColorLight: { title: "text-white", dim: "text-white/75" },
}

function plainText(darkText: boolean) {
  return darkText ? { title: "text-black", dim: "text-black/50" } : { title: "text-white", dim: "text-white/50" }
}

function useSeenIn(element: HTMLElement | null, root: HTMLElement | null): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen || !element) return
    const observer = new IntersectionObserver((records) => {
      if (records.some((record) => record.isIntersecting)) setSeen(true)
    }, { root, rootMargin: "0px 200px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, root, seen])
  return seen
}

function revealInStrip(card: HTMLElement, strip: HTMLElement) {
  const inset = parseFloat(getComputedStyle(strip).paddingLeft) || 0
  const start = card.offsetLeft - inset
  const end = card.offsetLeft + card.offsetWidth + inset - strip.clientWidth
  if (strip.scrollLeft > start) strip.scrollTo({ left: start })
  else if (strip.scrollLeft < end) strip.scrollTo({ left: end })
}

function idleBorder(entry: ClipboardHistoryEntry, darkText: boolean): string {
  if (entry.kind === "color") return darkText ? "bg-clip-padding border-black/[0.15] hover:border-black/30" : "bg-clip-padding border-white/[0.15] hover:border-white/30"
  return darkText ? "border-black/10 hover:border-black/30" : "border-white/10 hover:border-white/30"
}

function cardFrame(entry: ClipboardHistoryEntry, selected: boolean, darkText: boolean): string {
  const surface = entry.kind === "color" ? "" : darkText ? "bg-black/[0.05]" : "bg-white/[0.06]"
  const border = selected ? (darkText ? "border-black" : "border-white") : idleBorder(entry, darkText)
  return `${surface} ${border}`
}

function toneOf(entry: ClipboardHistoryEntry, visual: string | null): CardTone {
  if (entry.kind === "color") return entry.darkText ? "onColorDark" : "onColorLight"
  if (visual && (entry.kind === "image" || (entry.kind === "link" && entry.previewFit === "cover"))) return "onPicture"
  return "plain"
}

function cardTitle(entry: ClipboardHistoryEntry): ReactNode {
  if (entry.kind === "link") return entry.host
  if (entry.kind === "color") return <span className="font-mono">{entry.text}</span>
  if (entry.kind === "image") return `${entry.width} × ${entry.height}`
  if (entry.kind === "files") {
    const { name, more } = filesTitle(entry.files, entry.fileCount)
    return more > 0 ? <>{name} <span className="font-normal opacity-60">+{more}</span></> : name
  }
  return null
}

function PictureBackground({ src, position }: { src: string; position: string }) {
  return (
    <>
      <img src={src} alt="" draggable={false} className={`absolute inset-0 w-full h-full object-cover ${position}`} />
      <div className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.9)_0%,rgba(0,0,0,0.7)_30%,rgba(0,0,0,0.3)_65%,transparent_100%)]" />
    </>
  )
}

function LinkBody({ entry, visual, dim }: { entry: Extract<ClipboardHistoryEntry, { kind: "link" }>; visual: string | null; dim: string }) {
  if (visual && entry.previewFit === "cover") return null
  if (!visual) return entry.path ? <p className="text-[12px] leading-[16px] break-all line-clamp-4">{entry.path}</p> : null
  return (
    <div className="flex flex-col gap-2">
      <img src={visual} alt="" draggable={false} className="w-9 h-9 rounded-lg object-contain" />
      {entry.path && <p className={`text-[11px] leading-[15px] break-all line-clamp-2 ${dim}`}>{entry.path}</p>}
    </div>
  )
}

function CardBody({ entry, visual, dim }: { entry: ClipboardHistoryEntry; visual: string | null; dim: string }) {
  if (entry.kind === "text") {
    return <p className="text-[12px] leading-[16px] whitespace-pre-line break-words line-clamp-4">{entry.text.trim()}</p>
  }
  if (entry.kind === "code") {
    return <pre className={`font-mono text-[11px] leading-[15px] whitespace-pre overflow-hidden max-h-[75px] ${dim}`}>{entry.text.replace(/^\s*\n/, "")}</pre>
  }
  if (entry.kind === "link") return <LinkBody entry={entry} visual={visual} dim={dim} />

  if (entry.kind === "files") {
    return visual ? <img src={visual} alt="" draggable={false} className="w-8 h-8" /> : <File size={28} strokeWidth={1.5} className={dim} />
  }
  return null
}

function showsAppIcon(entry: ClipboardHistoryEntry): boolean {
  return entry.kind !== "text" && entry.kind !== "code"
}

function tabFill(darkText: boolean, overBackdrop: boolean): string {
  if (overBackdrop) return darkText ? "bg-[#dcdcdc]" : "bg-[#3b3b3e]"
  return darkText ? "bg-black/10" : "bg-white/10"
}

function QuickKeyBadge({ digit, darkText }: { digit: number; darkText: boolean }) {
  const look = darkText ? "bg-black/85 text-white" : "bg-white/90 text-black"
  return <span className={`absolute top-1.5 left-1.5 grid place-items-center min-w-5 h-5 px-1 rounded-md text-[11px] font-semibold shadow ${look}`}>{digit}</span>
}

function CornerButton({ label, alwaysShown, darkText, onPress, children }: { label: string; alwaysShown: boolean; darkText: boolean; onPress: () => void; children: ReactNode }) {
  const color = darkText ? "text-black/70" : "text-white/85"
  return (
    <button
      type="button"
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation()
        onPress()
      }}
      className={`grid place-items-center w-4 h-4 cursor-pointer ${color} ${alwaysShown ? "" : "hidden group-hover:grid"}`}
    >
      {children}
    </button>
  )
}

interface CornerTabProps {
  app: ClipboardSourceApp | null
  pinned: boolean
  darkText: boolean
  overBackdrop: boolean
  onTogglePin: () => void
}

function CornerTab({ app, pinned, darkText, overBackdrop, onTogglePin }: CornerTabProps) {
  const icon = app?.icon || null
  const surface = icon ? `rounded-bl-[10px] rounded-tr-[10.5px] ${tabFill(darkText, overBackdrop)}` : ""
  return (
    <div className={`absolute top-0 right-0 flex items-center gap-1 p-1.5 ${surface}`}>
      <CornerButton label={pinned ? "Unpin" : "Pin"} alwaysShown={pinned} darkText={darkText} onPress={onTogglePin}>
        <Star size={12} fill={pinned ? "currentColor" : "none"} />
      </CornerButton>
      {icon && <img src={icon} alt="" title={app?.name} draggable={false} className="w-4 h-4 shrink-0 rounded-[4px]" />}
    </div>
  )
}

export function ClipboardCard({ entry, app, selected, reveal, quickKey, darkText, now, scroller, onHover, onPick, onTogglePin }: ClipboardCardProps) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const seen = useSeenIn(element, scroller)
  const visual = useClipboardVisual(entry.id, entry.visual, seen)
  const tone = toneOf(entry, visual)
  const text = tone === "plain" ? plainText(darkText) : TONE_TEXT[tone]
  const title = cardTitle(entry)
  const iconApp = showsAppIcon(entry) ? app : null

  useEffect(() => {
    if (reveal && element && scroller) revealInStrip(element, scroller)
  }, [reveal, element, scroller])

  return (
    <div
      ref={setElement}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={(event) => {
        if (!selected && (event.movementX !== 0 || event.movementY !== 0)) onHover()
      }}
      onClick={onPick}
      style={entry.kind === "color" ? { backgroundColor: entry.text } : undefined}
      className={`group relative shrink-0 w-[184px] h-[124px] rounded-xl overflow-hidden cursor-pointer flex flex-col p-2.5 border-[1.5px] transition-colors ${cardFrame(entry, selected, darkText)}`}
    >
      {tone === "onPicture" && visual && <PictureBackground src={visual} position={entry.kind === "link" ? "object-top" : "object-center"} />}
      <div className={`relative flex-1 min-h-0 ${iconApp?.icon || entry.pinned ? "pr-8" : ""} ${text.title}`}>
        <CardBody entry={entry} visual={visual} dim={text.dim} />
      </div>
      <div className="relative flex items-baseline gap-2 min-w-0">
        {title && <div className={`flex-1 min-w-0 text-[13px] font-semibold truncate ${text.title}`}>{title}</div>}
        <span className={`shrink-0 ml-auto text-[11px] ${text.dim}`}>{copiedAgo(entry.copiedAt, now)}</span>
      </div>
      {quickKey !== null && <QuickKeyBadge digit={quickKey} darkText={darkText} />}
      <CornerTab app={iconApp} pinned={entry.pinned} darkText={darkText} overBackdrop={tone !== "plain"} onTogglePin={onTogglePin} />
    </div>
  )
}
