const fs = require('fs')
const path = require('path')
const appActivator = require('../appActivator')
const { manifestNeedsExplorer } = require('../explorerOnlyApps')
const appxPackages = require('./appxPackages')
const explorerShell = require('./explorerShell')
const notice = require('./shellNotice')

const NOTICE_ID = 'explorer-only-app'
const MANIFEST_NAME = 'AppxManifest.xml'

let openAppInExplorer = null

function setExplorerAppOpener(opener) {
  openAppInExplorer = typeof opener === 'function' ? opener : null
}

async function needsExplorer(appId) {
  const [familyName, applicationId] = appId.split('!')
  const packageRoot = appxPackages.packageRootForFamily(familyName)
  if (!packageRoot) return false
  try {
    const manifest = await fs.promises.readFile(path.join(packageRoot, MANIFEST_NAME), 'utf8')
    return manifestNeedsExplorer(manifest, applicationId)
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[packagedAppLaunch] could not read the manifest of', appId, '-', e.message)
    return false
  }
}

function reportSwitchFailed(name, reason) {
  notice.show({
    id: NOTICE_ID,
    title: name,
    message: reason || 'Windows Explorer could not be started, so Alpine Shell stays open.',
    tone: 'error',
  })
}

async function switchToExplorer({ appId, name }) {
  try {
    const result = await openAppInExplorer(appId)
    if (!result.success) reportSwitchFailed(name, result.error)
  } catch (e) {
    console.error('[packagedAppLaunch] could not switch to Explorer:', e.message)
    reportSwitchFailed(name, null)
  }
}

function offerExplorer(app) {
  notice.show({
    id: NOTICE_ID,
    title: app.name,
    message: `${app.name} only runs with Windows Explorer. Start Alpine Shell from the Start menu to come back.`,
    confirm: openAppInExplorer
      ? { label: 'Switch to Explorer', cancelLabel: 'Not now', run: () => switchToExplorer(app) }
      : null,
  })
}

async function launch({ appId, name }) {
  if (!appActivator.isPackagedAumid(appId) || explorerShell.shellHostedByExplorer() !== false) {
    appActivator.activate(appId)
    return
  }
  const app = { appId, name: name || appId }
  if (await needsExplorer(appId)) {
    offerExplorer(app)
    return
  }
  appActivator.activate(appId, { onExplorerMissing: () => offerExplorer(app) })
}

async function launchElevated({ appId, name }) {
  if (!appActivator.isPackagedAumid(appId) || explorerShell.shellHostedByExplorer() !== false) {
    appActivator.activateElevated(appId)
    return
  }
  const app = { appId, name: name || appId }
  if (await needsExplorer(appId)) {
    offerExplorer(app)
    return
  }
  appActivator.activateElevated(appId)
}

module.exports = { launch, launchElevated, setExplorerAppOpener }
