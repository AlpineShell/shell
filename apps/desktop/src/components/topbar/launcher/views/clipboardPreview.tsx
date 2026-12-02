import { useEffect, type ReactNode, type RefObject } from "react"
import { Code2, File, Image as ImageIcon, Link2, Loader2, Palette, Star, Type, type LucideIcon } from "lucide-react"
import { useTopbarBg } from "../../../themeContext"
import { useClipboardPicture } from "../../../../hooks/useClipboardPicture"
import { launcherColors } from "../launcherColors"
import { KeyChip, KeyHint } from "../launcherFooter"
import { colorFormats, copiedAgo, fileNameOf, textStats } from "./clipboardCardText"

interface ClipboardPreviewProps {
  entry: ClipboardHistoryEntry
  app: ClipboardSourceApp | null
  darkText: boolean
  now: number
  scrollRef: RefObject<HTMLDivElement | null>
  notice: ReactNode
  onPaste: () => void
  onPasteText: () => void
  onTogglePin: () => void
}

const KIND_LABELS: Record<ClipboardEntryKind, { label: string; icon: LucideIcon }> = {
  text: { label: "Text", icon: Type },
  code: { label: "Code", icon: Code2 },
  link: { label: "Link", icon: Link2 },
  color: { label: "Color", icon: Palette },
  image: { label: "Image", icon: ImageIcon },
  files: { label: "Files", icon: File },
}

function folderOf(filePath: string): string {
  const name = fileNameOf(filePath)
  return filePath.slice(0, Math.max(0, filePath.length - name.length)).replace(/[\\/]+$/, "")
}

function detailLine(entry: ClipboardHistoryEntry): string | null {
  if (entry.kind === "text" || entry.kind === "code") return textStats(entry.counts)
  if (entry.kind === "image") return `${entry.width} × ${entry.height}`
  if (entry.kind === "files") return `${entry.fileCount} ${entry.fileCount === 1 ? "item" : "items"}`
  return null
}

const FRAMED_PICTURE_MAX_HEIGHT = 276

function placeholderFill(darkText: boolean): string {
  return darkText ? "bg-black/[0.06]" : "bg-white/[0.06]"
}

function PagePicture({ src, darkText }: { src: string | null; darkText: boolean }) {
  if (!src) return <div className={`w-full h-[280px] rounded-lg ${placeholderFill(darkText)}`} />
  return <img src={src} alt="" draggable={false} className="block w-full h-[280px] rounded-lg object-cover object-top" />
}

function framedPictureSize(width: number, height: number) {
  const safeWidth = Math.max(1, width)
  const safeHeight = Math.max(1, height)
  const widthAtMaxHeight = (FRAMED_PICTURE_MAX_HEIGHT * safeWidth) / safeHeight
  return { width: `min(100%, ${safeWidth}px, ${widthAtMaxHeight}px)`, aspectRatio: `${safeWidth} / ${safeHeight}` }
}

function FramedPicture({ src, width, height, darkText }: { src: string | null; width: number; height: number; darkText: boolean }) {
  const size = framedPictureSize(width, height)
  return (
    <div className={`flex justify-center rounded-lg p-3 ${darkText ? "bg-black/[0.04]" : "bg-white/[0.04]"}`}>
      {src ? (
        <img src={src} alt="" draggable={false} style={size} className="block rounded-md object-contain shadow-[0_4px_16px_rgba(0,0,0,0.35)]" />
      ) : (
        <div style={size} className={`rounded-md ${placeholderFill(darkText)}`} />
      )}
    </div>
  )
}

function LinkDetails({ entry, picture, darkText }: { entry: Extract<ClipboardHistoryEntry, { kind: "link" }>; picture: string | null; darkText: boolean }) {
  const colors = launcherColors(darkText)
  const hasPicture = Boolean(entry.visual)
  const cover = hasPicture && entry.previewFit === "cover"
  return (
    <div className="flex flex-col gap-2.5">
      {cover && <PagePicture src={picture} darkText={darkText} />}
      <div className="flex items-start gap-3">
        {hasPicture && !cover && (picture ? <img src={picture} alt="" draggable={false} className="w-10 h-10 shrink-0 rounded-lg object-contain" /> : <div className="w-10 h-10 shrink-0" />)}
        <div className="flex flex-col gap-1 min-w-0">
          <p className={`text-[14px] font-semibold leading-[19px] ${colors.text}`}>{entry.title ?? entry.host}</p>
          {entry.description && <p className={`text-[12px] leading-[17px] line-clamp-3 ${colors.dim}`}>{entry.description}</p>}
          <p className={`text-[12px] leading-[16px] break-all line-clamp-2 select-text ${darkText ? "text-sky-700" : "text-sky-400"}`}>{entry.text}</p>
        </div>
      </div>
    </div>
  )
}

function ColorDetails({ entry, darkText }: { entry: Extract<ClipboardHistoryEntry, { kind: "color" }>; darkText: boolean }) {
  const colors = launcherColors(darkText)
  return (
    <div className="flex gap-4">
      <div className="w-40 h-28 shrink-0 rounded-lg" style={{ backgroundColor: entry.text }} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 content-center text-[12px]">
        {(entry.channels ? colorFormats(entry.channels) : [{ label: "Value", value: entry.text }]).map((format) => (
          <div key={format.label} className="contents">
            <dt className={colors.dim}>{format.label}</dt>
            <dd className={`font-mono select-text ${colors.text}`}>{format.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function FilesDetails({ entry, darkText }: { entry: Extract<ClipboardHistoryEntry, { kind: "files" }>; darkText: boolean }) {
  const colors = launcherColors(darkText)
  const more = entry.fileCount - entry.files.length
  return (
    <ul className="flex flex-col gap-1.5">
      {entry.files.map((file) => (
        <li key={file} className="flex flex-col min-w-0">
          <span className={`text-[13px] truncate ${colors.text}`}>{fileNameOf(file)}</span>
          <span className={`text-[11px] truncate select-text ${colors.dim}`}>{folderOf(file)}</span>
        </li>
      ))}
      {more > 0 && <li className={`text-[12px] ${colors.dim}`}>+{more} more</li>}
    </ul>
  )
}

function PreviewBody({ entry, picture, darkText }: { entry: ClipboardHistoryEntry; picture: string | null; darkText: boolean }): ReactNode {
  const colors = launcherColors(darkText)
  if (entry.kind === "link") return <LinkDetails entry={entry} picture={picture} darkText={darkText} />
  if (entry.kind === "color") return <ColorDetails entry={entry} darkText={darkText} />
  if (entry.kind === "files") return <FilesDetails entry={entry} darkText={darkText} />
  if (entry.kind === "image") return <ImageDetails entry={entry} picture={picture} darkText={darkText} />
  if (entry.kind === "code") {
    return <pre className={`font-mono text-[12px] leading-[17px] whitespace-pre overflow-x-auto select-text ${colors.text}`}>{entry.text}</pre>
  }
  return <p className={`text-[13px] leading-[19px] whitespace-pre-wrap break-words select-text ${colors.text}`}>{entry.text}</p>
}

function useImageTextRead(entry: ClipboardHistoryEntry) {
  const unread = entry.kind === "image" && entry.imageText === null
  useEffect(() => {
    if (unread) window.clipboardHistory.readImageText(entry.id).catch(() => undefined)
  }, [entry.id, unread])
}

function ImageDetails({ entry, picture, darkText }: { entry: Extract<ClipboardHistoryEntry, { kind: "image" }>; picture: string | null; darkText: boolean }) {
  return <FramedPicture src={picture} width={entry.width} height={entry.height} darkText={darkText} />
}

function PasteTextButton({ entry, darkText, onPasteText }: { entry: Extract<ClipboardHistoryEntry, { kind: "image" }>; darkText: boolean; onPasteText: () => void }) {
  const colors = launcherColors(darkText)
  const reading = entry.imageText === null
  if (entry.imageText === "") return null
  return (
    <button
      type="button"
      disabled={reading}
      aria-busy={reading}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPasteText}
      className={`flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-lg text-[12px] transition-colors ${reading ? colors.dim : `cursor-pointer ${colors.text} ${colors.hover}`}`}
    >
      Paste text
      <span className="relative grid">
        <span className={reading ? "invisible" : ""}>
          <KeyHint label="Shift ↵" darkText={darkText} />
        </span>
        {reading && <Loader2 size={13} aria-label="Reading text" className={`absolute inset-0 m-auto animate-spin ${colors.icon}`} />}
      </span>
    </button>
  )
}

export function ClipboardPreview({ entry, app, darkText, now, scrollRef, notice, onPaste, onPasteText, onTogglePin }: ClipboardPreviewProps) {
  const background = useTopbarBg()
  const colors = launcherColors(darkText)
  const picture = useClipboardPicture(entry.id, entry.visual, entry.kind === "image")
  useImageTextRead(entry)
  const kind = KIND_LABELS[entry.kind]
  const KindIcon = kind.icon
  const detail = detailLine(entry)
  const border = darkText ? "border-black/10" : "border-white/10"

  return (
    <section
      aria-label="Preview"
      style={{ backgroundColor: background }}
      className={`flex flex-col rounded-[14px] border overflow-hidden shadow-[0_12px_40px_rgba(0,0,0,0.45)] ${border}`}
    >
      <header className="flex items-center gap-2 pl-3 pr-2 h-11">
        <span className={`flex items-center gap-1.5 h-6 px-2 rounded-md text-[12px] ${colors.chip}`}>
          <KindIcon size={13} />
          {kind.label}
        </span>
        {app && (
          <span className={`flex items-center gap-1.5 min-w-0 text-[12px] ${colors.dim}`}>
            {app.icon && <img src={app.icon} alt="" draggable={false} className="w-4 h-4 shrink-0 rounded-[4px]" />}
            <span className="truncate">{app.name}</span>
          </span>
        )}
        <div className="flex-1" />
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onPaste}
          className={`flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-lg text-[12px] cursor-pointer transition-colors ${colors.text} ${colors.hover}`}
        >
          Paste
          <KeyChip shortcut="enter" darkText={darkText} />
        </button>
        {entry.kind === "image" && <PasteTextButton entry={entry} darkText={darkText} onPasteText={onPasteText} />}
        <button
          type="button"
          aria-label={entry.pinned ? "Unpin" : "Pin"}
          title={entry.pinned ? "Unpin" : "Pin"}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onTogglePin}
          className={`flex items-center gap-1.5 h-7 px-1.5 rounded-lg cursor-pointer transition-colors ${colors.hover} ${entry.pinned ? colors.text : colors.icon}`}
        >
          <Star size={15} fill={entry.pinned ? "currentColor" : "none"} />
          <KeyHint label="Ctrl P" darkText={darkText} />
        </button>
      </header>
      <div ref={scrollRef} className="px-3 max-h-[320px] overflow-y-auto [scrollbar-width:thin]">
        <PreviewBody entry={entry} picture={picture} darkText={darkText} />
      </div>
      <footer className={`flex items-center gap-1.5 px-3 h-9 text-[11px] ${colors.dim}`}>
        <span>{copiedAgo(entry.copiedAt, now)}</span>
        {detail && <span aria-hidden>·</span>}
        {detail && <span>{detail}</span>}
        {notice && <span className="ml-auto">{notice}</span>}
      </footer>
    </section>
  )
}
