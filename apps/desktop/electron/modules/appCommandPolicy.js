const { VK_VOLUME_MUTE, VK_VOLUME_DOWN, VK_VOLUME_UP } = require('./virtualKeys')

const HSHELL_APPCOMMAND = 12
const APPCOMMAND_VOLUME_MUTE = 8
const APPCOMMAND_VOLUME_DOWN = 9
const APPCOMMAND_VOLUME_UP = 10
const APPCOMMAND_WITHOUT_DEVICE_BITS = 0x0FFF
const VOLUME_KEY_STEP_PERCENT = 2

function appCommandFromLParam(lParam) {
  return (Number(lParam) >>> 16) & APPCOMMAND_WITHOUT_DEVICE_BITS
}

function shellHookAppCommand(hookCode, lParam) {
  if (Number(hookCode) !== HSHELL_APPCOMMAND) return null
  return appCommandFromLParam(lParam)
}

function volumeKeyAction(appCommand) {
  if (appCommand === APPCOMMAND_VOLUME_UP) return { kind: 'step', delta: VOLUME_KEY_STEP_PERCENT }
  if (appCommand === APPCOMMAND_VOLUME_DOWN) return { kind: 'step', delta: -VOLUME_KEY_STEP_PERCENT }
  if (appCommand === APPCOMMAND_VOLUME_MUTE) return { kind: 'toggle-mute' }
  return null
}

function volumeActionForVirtualKey(vkCode) {
  if (vkCode === VK_VOLUME_UP) return { kind: 'step', delta: VOLUME_KEY_STEP_PERCENT }
  if (vkCode === VK_VOLUME_DOWN) return { kind: 'step', delta: -VOLUME_KEY_STEP_PERCENT }
  if (vkCode === VK_VOLUME_MUTE) return { kind: 'toggle-mute' }
  return null
}

module.exports = {
  HSHELL_APPCOMMAND,
  APPCOMMAND_VOLUME_MUTE,
  APPCOMMAND_VOLUME_DOWN,
  APPCOMMAND_VOLUME_UP,
  VOLUME_KEY_STEP_PERCENT,
  appCommandFromLParam,
  shellHookAppCommand,
  volumeKeyAction,
  volumeActionForVirtualKey,
}
