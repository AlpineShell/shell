const keyState = require('./keyState')
const { getForegroundWindow, pasteInto } = require('./winFocus')
const clipboardHistory = require('./clipboardHistory')

const RELEASE_POLL_MS = 15
const RELEASE_WAIT_MS = 2000
const CLIPBOARD_READ_GRACE_MS = 800

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function modifiersReleased() {
  return !keyState.isCtrlHeld() && !keyState.isShiftHeld() && !keyState.isAltHeld() && !keyState.isWinHeld()
}

async function waitForModifierRelease() {
  const deadline = Date.now() + RELEASE_WAIT_MS
  while (!modifiersReleased() && Date.now() < deadline) await delay(RELEASE_POLL_MS)
}

async function pasteTextOf(imageId, targetWindow) {
  const text = await clipboardHistory.imageTextFor(imageId)
  if (!text) return
  await waitForModifierRelease()
  const textSequence = clipboardHistory.writeTextOutsideHistory(text)
  const pasted = await pasteInto(targetWindow)
  if (pasted) await delay(CLIPBOARD_READ_GRACE_MS)
  await clipboardHistory.putImageBackUnlessReplaced(imageId, textSequence)
}

function pasteCopiedImageText() {
  const imageId = clipboardHistory.currentClipboardImageId()
  if (!imageId) return false
  const targetWindow = getForegroundWindow()
  pasteTextOf(imageId, targetWindow).catch((e) => console.error('[imageTextPaste] paste failed:', e.message))
  return true
}

module.exports = { pasteCopiedImageText }
