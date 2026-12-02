const PREVIEW_PARTITION = 'clipboard-link-previews'

let configuredSession = null

function lockDown(previewSession) {
  previewSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  previewSession.setPermissionCheckHandler(() => false)
  previewSession.on('will-download', (event) => event.preventDefault())
}

function previewSession() {
  if (configuredSession) return configuredSession
  configuredSession = require('electron').session.fromPartition(PREVIEW_PARTITION, { cache: false })
  lockDown(configuredSession)
  return configuredSession
}

function isPreviewSession(candidate) {
  return configuredSession !== null && candidate === configuredSession
}

module.exports = { previewSession, isPreviewSession }
