import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, act, fireEvent, within } from "@testing-library/react"
import type { KeyboardEvent } from "react"
import { ClipboardView } from "./clipboardView"

const BASE = { copiedAt: Date.now(), pinned: false, appKey: null, visual: null }

const HISTORY: ClipboardHistory = {
  entries: [
    { ...BASE, id: "link", kind: "link", text: "https://alpineshell.com/docs", host: "alpineshell.com", path: "/docs", previewFit: "cover", appKey: "chrome", visual: "shot" },
    { ...BASE, id: "color", kind: "color", text: "#0080FF", darkText: false, appKey: "figma" },
    { ...BASE, id: "files", kind: "files", files: ["C:\\Docs\\Q4-report.pdf", "C:\\Docs\\Q4.xlsx"], fileCount: 2 },
    { ...BASE, id: "note", kind: "text", text: "Move the review to Thursday" },
  ],
  apps: {
    chrome: { name: "Google Chrome", icon: "data:image/png;base64,AA==" },
    figma: { name: "Figma", icon: null },
  },
}

type KeyHandler = (event: KeyboardEvent) => boolean

let clipboardHistory: Record<string, ReturnType<typeof vi.fn>>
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

function stubBridges(history: ClipboardHistory = HISTORY) {
  clipboardHistory = {
    entries: vi.fn(() => Promise.resolve(history)),
    onChanged: vi.fn(() => () => {}),
    visual: vi.fn(() => Promise.resolve("data:image/jpeg;base64,AA==")),
    restore: vi.fn(() => Promise.resolve({ ok: true })),
    remove: vi.fn(() => Promise.resolve(history)),
    pin: vi.fn(() => Promise.resolve(history)),
  }
  launcher = { paste: vi.fn(() => Promise.resolve({ ok: true })), hide: vi.fn(() => Promise.resolve()) }
  Object.assign(window, { clipboardHistory, launcher, IntersectionObserver: VisibleEverywhere })
  Element.prototype.scrollTo = vi.fn()
}

async function openView(query = "") {
  keyHandler = null
  const view = render(<ClipboardView query={query} darkText={false} registerKeys={(handler) => { keyHandler = handler }} />)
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

  it("says so when nothing has been copied", async () => {
    stubBridges({ entries: [], apps: {} })
    await openView()
    expect(screen.getByText("Nothing copied yet")).toBeTruthy()
  })
})
