import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, act, fireEvent, within } from "@testing-library/react"
import type { KeyboardEvent } from "react"
import { ClipboardView } from "./clipboardView"

const BASE = { copiedAt: Date.now(), pinned: false, appKey: null, visual: null }

const HISTORY: ClipboardHistory = {
  entries: [
    { ...BASE, id: "link", kind: "link", text: "https://alpineshell.com/docs", host: "alpineshell.com", path: "/docs", previewFit: "cover", title: "Alpine Shell docs", description: "Everything about the shell", appKey: "chrome", visual: "shot" },
    { ...BASE, id: "color", kind: "color", text: "#0080FF", darkText: false, channels: [0, 128, 255], appKey: "figma" },
    { ...BASE, id: "files", kind: "files", files: ["C:\\Docs\\Q4-report.pdf", "C:\\Docs\\Q4.xlsx"], fileCount: 2 },
    { ...BASE, id: "note", kind: "text", text: "Move the review to Thursday", counts: { characters: 27, words: 5, lines: 1 } },
  ],
  apps: {
    chrome: { name: "Google Chrome", icon: "data:image/png;base64,AA==" },
    figma: { name: "Figma", icon: null },
  },
}

type KeyHandler = (event: KeyboardEvent) => boolean

let clipboardHistory: Record<string, ReturnType<typeof vi.fn>>
let emitHistoryChanged: ((history: ClipboardHistory) => void) | null
let launcher: Record<string, ReturnType<typeof vi.fn>>
let keyHandler: KeyHandler | null

class VisibleEverywhere {
  report: (records: { isIntersecting: boolean }[]) => void
  constructor(report: (records: { isIntersecting: boolean }[]) => void) {
    this.report = report
  }
  observe() {
    this.report([{ isIntersecting: true }])
  }
  disconnect() {}
}

function stubBridges(history: ClipboardHistory = HISTORY, prefs: ClipboardPrefs = { retention: "month", websitePreviews: true, showPreview: true }) {
  emitHistoryChanged = null
  clipboardHistory = {
    entries: vi.fn(() => Promise.resolve(history)),
    onChanged: vi.fn((callback: (next: ClipboardHistory) => void) => {
      emitHistoryChanged = callback
      return () => { emitHistoryChanged = null }
    }),
    visual: vi.fn(() => Promise.resolve("data:image/jpeg;base64,AA==")),
    restore: vi.fn(() => Promise.resolve({ ok: true })),
    remove: vi.fn(() => Promise.resolve(history)),
    undoRemove: vi.fn(() => Promise.resolve({ id: "link" })),
    restoreImageText: vi.fn(() => Promise.resolve({ ok: true })),
    readImageText: vi.fn(() => Promise.resolve()),
    pin: vi.fn(() => Promise.resolve(history)),
    clear: vi.fn(() => Promise.resolve({ entries: [], apps: {} })),
    picture: vi.fn(() => Promise.resolve(null)),
    prefs: vi.fn(() => Promise.resolve(prefs)),
    onPrefsChanged: vi.fn(() => () => {}),
  }
  launcher = { paste: vi.fn(() => Promise.resolve({ ok: true })), hide: vi.fn(() => Promise.resolve()) }
  Object.assign(window, { clipboardHistory, launcher, IntersectionObserver: VisibleEverywhere })
  Element.prototype.scrollTo = vi.fn()
}

async function openView(query = "", previewSlot: HTMLElement | null = null) {
  keyHandler = null
  const view = render(<ClipboardView query={query} darkText={false} previewSlot={previewSlot} registerKeys={(handler) => { keyHandler = handler }} />)
  await act(async () => {})
  return view
}

async function press(key: string, options: Partial<KeyboardEvent> = {}) {
  await act(async () => {
    keyHandler?.({ key, shiftKey: false, ctrlKey: false, ...options } as KeyboardEvent)
  })
}

function chipLabels() {
  return within(screen.getByRole("group", { name: "Filters" })).getAllByRole("button").map((chip) => chip.getAttribute("aria-label"))
}

describe("ClipboardView", () => {
  beforeEach(() => stubBridges())

  it("shows a chip for History and for each kind that is in the history", async () => {
    await openView()
    expect(screen.getByRole("button", { name: "History", pressed: true })).toBeTruthy()
    expect(chipLabels()).toEqual(["History", "Colors", "Files", "Texts", "Links"])
    expect(screen.queryByRole("button", { name: "Images" })).toBeNull()
  })

  it("draws each copy as a card for its kind, with the app it came from", async () => {
    const { container } = await openView()
    expect(screen.getByText("alpineshell.com")).toBeTruthy()
    expect(screen.getByText("#0080FF")).toBeTruthy()
    expect(screen.getByText("Q4-report.pdf")).toBeTruthy()
    expect(screen.getByText("+1")).toBeTruthy()
    expect(screen.getByText("Move the review to Thursday")).toBeTruthy()
    expect(screen.getByTitle("Google Chrome")).toBeTruthy()
    expect(container.querySelector('img[src="data:image/jpeg;base64,AA=="]')).not.toBeNull()
  })

  it("moves between chips with Tab and shows only that kind", async () => {
    await openView()
    await press("Tab")
    expect(screen.getByRole("button", { name: "Colors", pressed: true })).toBeTruthy()
    expect(screen.getByText("#0080FF")).toBeTruthy()
    expect(screen.queryByText("alpineshell.com")).toBeNull()
    await press("Tab", { shiftKey: true })
    expect(screen.getByRole("button", { name: "History", pressed: true })).toBeTruthy()
  })

  it("narrows the chips to what the search finds, including the app name", async () => {
    await openView("figma")
    expect(chipLabels()).toEqual(["History", "Colors"])
    expect(screen.getByText("#0080FF")).toBeTruthy()
  })

  it("pastes the card picked with the arrow keys", async () => {
    await openView()
    await press("ArrowRight")
    await press("Enter")
    expect(clipboardHistory.restore).toHaveBeenCalledWith("color")
    expect(launcher.paste).toHaveBeenCalled()
  })

  it("pins the selected card with Ctrl+P and from its star", async () => {
    await openView()
    await press("p", { ctrlKey: true })
    expect(clipboardHistory.pin).toHaveBeenCalledWith("link", true)
    fireEvent.click(screen.getAllByRole("button", { name: "Pin" })[1])
    expect(clipboardHistory.pin).toHaveBeenCalledWith("color", true)
    expect(clipboardHistory.restore).not.toHaveBeenCalled()
  })

  it("shows a Pinned chip once something is pinned", async () => {
    stubBridges({ ...HISTORY, entries: HISTORY.entries.map((entry) => (entry.id === "note" ? { ...entry, pinned: true } : entry)) })
    await openView()
    expect(screen.getByRole("button", { name: "Pinned" })).toBeTruthy()
  })

  it("previews the selected card below the launcher and follows the selection", async () => {
    const slot = document.body.appendChild(document.createElement("div"))
    await openView("", slot)
    const preview = within(slot).getByRole("region", { name: "Preview" })
    expect(within(preview).getByText("Alpine Shell docs")).toBeTruthy()
    expect(within(preview).getByText("Everything about the shell")).toBeTruthy()
    fireEvent.click(within(preview).getByRole("button", { name: "Pin" }))
    expect(clipboardHistory.pin).toHaveBeenCalledWith("link", true)
    fireEvent.click(within(preview).getByRole("button", { name: /Paste/ }))
    await act(async () => {})
    expect(clipboardHistory.restore).toHaveBeenCalledWith("link")
    await press("ArrowRight")
    expect(within(slot).getByText("rgb(0, 128, 255)")).toBeTruthy()
    slot.remove()
  })

  it("shows no preview when the Preview panel setting is off", async () => {
    stubBridges(HISTORY, { retention: "month", websitePreviews: true, showPreview: false })
    const slot = document.body.appendChild(document.createElement("div"))
    await openView("", slot)
    expect(within(slot).queryByRole("region", { name: "Preview" })).toBeNull()
    slot.remove()
  })

  it("pastes one of the first nine cards straight away with Ctrl and its number, and shows the numbers while Ctrl is held", async () => {
    await openView()
    expect(screen.queryByText("3")).toBeNull()
    fireEvent.keyDown(window, { key: "Control", ctrlKey: true })
    expect(screen.getByText("3")).toBeTruthy()
    fireEvent.keyUp(window, { key: "Control", ctrlKey: false })
    expect(screen.queryByText("3")).toBeNull()
    await press("2", { ctrlKey: true })
    expect(clipboardHistory.restore).toHaveBeenCalledWith("color")
    expect(launcher.paste).toHaveBeenCalled()
  })

  it("copies without pasting on Ctrl+Enter", async () => {
    await openView()
    await press("Enter", { ctrlKey: true })
    expect(clipboardHistory.restore).toHaveBeenCalledWith("link")
    expect(launcher.paste).not.toHaveBeenCalled()
    expect(launcher.hide).toHaveBeenCalledWith({ restoreFocus: true })
  })

  it("jumps to the first and last card with Home and End, and leaves Up and Down to the preview", async () => {
    await openView()
    await press("End")
    await press("ArrowDown")
    await press("Enter")
    expect(clipboardHistory.restore).toHaveBeenLastCalledWith("note")
    await press("Home")
    await press("ArrowUp")
    await press("Enter")
    expect(clipboardHistory.restore).toHaveBeenLastCalledWith("link")
  })

  it("deletes with Delete only while the search is empty, with Shift+Delete always, and undoes it with Ctrl+Z", async () => {
    await openView("move")
    await press("Delete")
    expect(clipboardHistory.remove).not.toHaveBeenCalled()
    await press("Delete", { shiftKey: true })
    expect(clipboardHistory.remove).toHaveBeenCalledWith("note")
    expect(screen.getByRole("status").textContent).toContain("Deleted")
    await press("z", { ctrlKey: true })
    expect(clipboardHistory.undoRemove).toHaveBeenCalled()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("leaves Ctrl+Z to the search box when nothing was just deleted", async () => {
    await openView()
    let handled = true
    await act(async () => {
      handled = keyHandler?.({ key: "z", ctrlKey: true, shiftKey: false } as KeyboardEvent) ?? true
    })
    expect(handled).toBe(false)
    expect(clipboardHistory.undoRemove).not.toHaveBeenCalled()
  })

  it("offers the text read from an image as a button, without showing it, and pastes it with Shift+Enter", async () => {
    const image: ClipboardHistoryEntry = { ...BASE, id: "shot", kind: "image", width: 400, height: 200, imageText: "Invoice 2026-114", visual: "thumb" }
    stubBridges({ entries: [image], apps: {} })
    const slot = document.body.appendChild(document.createElement("div"))
    await openView("", slot)
    expect(within(slot).queryByText("Invoice 2026-114")).toBeNull()
    expect((within(slot).getByRole("button", { name: /Paste text/ }) as HTMLButtonElement).disabled).toBe(false)
    await press("Enter", { shiftKey: true })
    expect(clipboardHistory.restoreImageText).toHaveBeenCalledWith("shot")
    expect(launcher.paste).toHaveBeenCalled()
    expect(clipboardHistory.restore).not.toHaveBeenCalled()
    slot.remove()
  })

  it("asks for the text of an image that has not been read yet", async () => {
    const image: ClipboardHistoryEntry = { ...BASE, id: "old", kind: "image", width: 400, height: 200, imageText: null, visual: "thumb" }
    stubBridges({ entries: [image], apps: {} })
    const slot = document.body.appendChild(document.createElement("div"))
    await openView("", slot)
    expect(clipboardHistory.readImageText).toHaveBeenCalledWith("old")
    const button = within(slot).getByRole("button", { name: /Paste text/ }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.getAttribute("aria-busy")).toBe("true")
    slot.remove()
  })

  it("leaves the button out when the image has no text", async () => {
    const image: ClipboardHistoryEntry = { ...BASE, id: "photo", kind: "image", width: 400, height: 200, imageText: "", visual: "thumb" }
    stubBridges({ entries: [image], apps: {} })
    const slot = document.body.appendChild(document.createElement("div"))
    await openView("", slot)
    expect(within(slot).queryByRole("button", { name: /Paste text/ })).toBeNull()
    slot.remove()
  })

  it("clears the clipboard from the Clear all button and lets you undo even after the list empties", async () => {
    await openView()
    fireEvent.click(screen.getByRole("button", { name: /Clear all/ }))
    expect(clipboardHistory.clear).toHaveBeenCalled()
    await act(async () => {
      emitHistoryChanged?.({ entries: [], apps: {} })
    })
    expect(screen.getByText("Nothing copied yet")).toBeTruthy()
    expect(screen.getByRole("status").textContent).toContain("Cleared")
    fireEvent.click(screen.getByRole("button", { name: /Undo/ }))
    expect(clipboardHistory.undoRemove).toHaveBeenCalled()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("clears all with Ctrl+Shift+Delete and undoes with Ctrl+Z after the list empties", async () => {
    await openView()
    await press("Delete", { ctrlKey: true, shiftKey: true })
    expect(clipboardHistory.clear).toHaveBeenCalled()
    expect(clipboardHistory.remove).not.toHaveBeenCalled()
    await act(async () => {
      emitHistoryChanged?.({ entries: [], apps: {} })
    })
    await press("z", { ctrlKey: true })
    expect(clipboardHistory.undoRemove).toHaveBeenCalled()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("keeps cleared favorites in Pinned while leaving History empty and hiding Clear all", async () => {
    const pinnedNote: ClipboardHistoryEntry = { ...HISTORY.entries[3], pinned: true, inHistory: false }
    await openView()
    fireEvent.click(screen.getByRole("button", { name: /Clear all/ }))
    await act(async () => {
      emitHistoryChanged?.({ entries: [pinnedNote], apps: {} })
    })
    expect(screen.getByText("Nothing copied yet")).toBeTruthy()
    expect(screen.getByRole("status").textContent).toContain("Cleared")
    expect(screen.queryByRole("button", { name: /Clear all/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Pinned" }))
    expect(screen.getByText("Move the review to Thursday")).toBeTruthy()
    await press("Delete")
    expect(clipboardHistory.remove).toHaveBeenCalledWith("note", { includePinned: true })
  })

  it("hides Clear all on the Pinned tab and finds cleared favorites when searching", async () => {
    const pinnedNote: ClipboardHistoryEntry = { ...HISTORY.entries[3], pinned: true, inHistory: false }
    stubBridges({ entries: [pinnedNote], apps: {} })
    await openView("Thursday")
    expect(screen.getByText("Move the review to Thursday")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Clear all/ })).toBeNull()
  })

  it("says so when nothing has been copied", async () => {
    stubBridges({ entries: [], apps: {} })
    await openView()
    expect(screen.getByText("Nothing copied yet")).toBeTruthy()
  })
})
