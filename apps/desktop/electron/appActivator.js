const { isExplorerMissingError } = require('./explorerOnlyApps')

const FILE_EXPLORER_AUMID = 'Microsoft.Windows.Explorer'
const ELEVATION_REQUIRED_CODE = '0x800702e4'

function isPackagedAumid(appId) {
  const value = String(appId || '')
  if (!value || /[\\/:]/.test(value)) return false
  const parts = value.split('!')
  return parts.length === 2 && parts[0].length > 0 && parts[1].length > 0
}

function isElevationRequiredError(error) {
  return String(error?.message ?? error ?? '').toLowerCase().includes(ELEVATION_REQUIRED_CODE)
}

function prefersPowerShellActivation(isPackaged, env) {
  return !isPackaged && env.ALPINE_APP_ACTIVATION_BACKEND === 'powershell'
}

function runningUnpackagedPowerShellPreference() {
  const { app } = require('electron')
  return prefersPowerShellActivation(app.isPackaged, process.env)
}

function logActivationFailure(error) {
  console.error('[appActivator]', error?.message ?? error)
}

function createAppActivator({
  loadNative,
  loadPowerShell,
  prefersPowerShell,
  openAppsFolderItem,
  openAppsFolderItemElevated,
  logFailure,
}) {
  let backend = null

  function activationBackend() {
    if (backend) return backend
    backend = (!prefersPowerShell() && loadNative()) || loadPowerShell()
    console.log(`[appActivator] activation backend: ${backend.kind}`)
    return backend
  }

  function runOnBackend(work, onFailure = logFailure) {
    Promise.resolve()
      .then(() => work(activationBackend()))
      .catch(onFailure)
  }

  function fallbackToAppsFolder(appId, error) {
    logFailure(error)
    if (isElevationRequiredError(error) && openAppsFolderItemElevated) {
      openAppsFolderItemElevated(appId)
    } else {
      openAppsFolderItem(appId)
    }
  }

  function activate(appId, { onExplorerMissing = null } = {}) {
    if (!appId) return
    if (isPackagedAumid(appId)) {
      runOnBackend(
        (chosen) => chosen.activatePackaged(appId),
        (error) => {
          if (onExplorerMissing && isExplorerMissingError(error)) {
            logFailure(error)
            onExplorerMissing()
          } else {
            fallbackToAppsFolder(appId, error)
          }
        },
      )
    } else {
      openAppsFolderItem(appId)
    }
  }

  function activateElevated(appId) {
    if (!appId) return
    if (openAppsFolderItemElevated) openAppsFolderItemElevated(appId)
    else openAppsFolderItem(appId)
  }

  function openFileExplorer() {
    activate(FILE_EXPLORER_AUMID)
  }

  function warm() {
    runOnBackend((chosen) => chosen.warm())
  }

  return { activate, activateElevated, openFileExplorer, warm }
}

function openAppsFolderItemThroughShell(appId) {
  const { shellExecute } = require('./shellExecute')
  shellExecute(`shell:AppsFolder\\${appId}`, null).catch(() => {})
}

function openAppsFolderItemElevatedThroughShell(appId) {
  const { shellExecuteElevated } = require('./shellExecute')
  shellExecuteElevated(`shell:AppsFolder\\${appId}`).catch(() => {})
}

const shellAppActivator = createAppActivator({
  loadNative: () => require('./appActivatorNative').loadNativeAppActivator(),
  loadPowerShell: () => require('./appActivatorPowerShell'),
  prefersPowerShell: runningUnpackagedPowerShellPreference,
  openAppsFolderItem: openAppsFolderItemThroughShell,
  openAppsFolderItemElevated: openAppsFolderItemElevatedThroughShell,
  logFailure: logActivationFailure,
})

module.exports = {
  activate: shellAppActivator.activate,
  activateElevated: shellAppActivator.activateElevated,
  openFileExplorer: shellAppActivator.openFileExplorer,
  warm: shellAppActivator.warm,
  createAppActivator,
  isPackagedAumid,
  isElevationRequiredError,
  prefersPowerShellActivation,
}
