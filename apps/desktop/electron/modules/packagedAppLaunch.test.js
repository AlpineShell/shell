import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { createRequire } from 'module'

const nodeRequire = createRequire(import.meta.url)
const { isPackagedAumid } = nodeRequire('../appActivator.js')

const ARMOURY_CRATE = { appId: 'B9ECED6F.ArmouryCrate_qmba6cd70vzyy!App', name: 'Armoury Crate' }
const UWP_MANIFEST = '<Package><Applications><Application Id="App" EntryPoint="ArmouryCrate.App"></Application></Applications></Package>'
const FULL_TRUST_MANIFEST = '<Package><Applications><Application Id="App" EntryPoint="Windows.FullTrustApplication"></Application></Applications></Package>'

const activator = { activate: vi.fn(), activateElevated: vi.fn(), isPackagedAumid }
const packages = { packageRootForFamily: vi.fn() }
const explorerShell = { shellHostedByExplorer: vi.fn() }
const notice = { show: vi.fn() }

function inject(moduleName, exports) {
  const id = nodeRequire.resolve(moduleName)
  nodeRequire.cache[id] = { id, filename: id, loaded: true, exports }
}

inject('../appActivator.js', activator)
inject('./appxPackages.js', packages)
inject('./explorerShell.js', explorerShell)
inject('./shellNotice.js', notice)

const { default: packagedAppLaunch } = await import('./packagedAppLaunch.js')

const openAppInExplorer = vi.fn()
let packageRoot = ''

function installManifest(manifest) {
  fs.writeFileSync(path.join(packageRoot, 'AppxManifest.xml'), manifest)
}

function lastNotice() {
  return notice.show.mock.calls.at(-1)[0]
}

beforeEach(() => {
  packageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alpine-packaged-app-'))
  installManifest(UWP_MANIFEST)
  activator.activate.mockReset()
  activator.activateElevated.mockReset()
  notice.show.mockReset()
  packages.packageRootForFamily.mockReset().mockImplementation(() => packageRoot)
  explorerShell.shellHostedByExplorer.mockReset().mockImplementation(() => false)
  openAppInExplorer.mockReset().mockImplementation(async () => ({ success: true, error: null }))
  packagedAppLaunch.setExplorerAppOpener(openAppInExplorer)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(packageRoot, { recursive: true, force: true })
})

describe('launching a packaged app', () => {
  it('offers Explorer at once for an app that cannot run without it', async () => {
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    expect(packages.packageRootForFamily).toHaveBeenCalledWith('B9ECED6F.ArmouryCrate_qmba6cd70vzyy')
    expect(activator.activate).not.toHaveBeenCalled()
    expect(lastNotice()).toMatchObject({ title: 'Armoury Crate', confirm: { label: 'Switch to Explorer' } })
    expect(openAppInExplorer).not.toHaveBeenCalled()
  })

  it('opens the app in Explorer only once the user agrees', async () => {
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    await lastNotice().confirm.run()
    expect(openAppInExplorer).toHaveBeenCalledWith(ARMOURY_CRATE.appId)
    expect(notice.show).toHaveBeenCalledTimes(1)
  })

  it('says why when the switch is refused', async () => {
    openAppInExplorer.mockImplementation(async () => ({ success: false, error: 'An update is in progress.' }))
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    await lastNotice().confirm.run()
    expect(lastNotice()).toMatchObject({ tone: 'error', message: 'An update is in progress.' })
  })

  it('says so when the switch throws', async () => {
    openAppInExplorer.mockImplementation(async () => { throw new Error('no helper') })
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    await lastNotice().confirm.run()
    expect(lastNotice()).toMatchObject({ tone: 'error' })
  })

  it('launches a full trust app as before', async () => {
    installManifest(FULL_TRUST_MANIFEST)
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    expect(activator.activate).toHaveBeenCalledWith(ARMOURY_CRATE.appId, expect.anything())
    expect(notice.show).not.toHaveBeenCalled()
  })

  it.each([
    ['the package is unknown', () => packages.packageRootForFamily.mockImplementation(() => null)],
    ['the manifest cannot be read', () => fs.rmSync(path.join(packageRoot, 'AppxManifest.xml'))],
  ])('tries the app when %s, and offers Explorer if Windows then refuses', async (_case, arrange) => {
    arrange()
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    expect(notice.show).not.toHaveBeenCalled()
    activator.activate.mock.calls[0][1].onExplorerMissing()
    expect(lastNotice()).toMatchObject({ title: 'Armoury Crate', confirm: { label: 'Switch to Explorer' } })
  })

  it.each([true, null])('launches as before when Explorer holds the desktop or that is unknown (%s)', async (hosted) => {
    explorerShell.shellHostedByExplorer.mockImplementation(() => hosted)
    await packagedAppLaunch.launch(ARMOURY_CRATE)
    expect(activator.activate).toHaveBeenCalledWith(ARMOURY_CRATE.appId)
    expect(notice.show).not.toHaveBeenCalled()
  })

  it('launches an app without a package as before', async () => {
    await packagedAppLaunch.launch({ appId: 'Microsoft.Windows.Explorer', name: 'File Explorer' })
    expect(activator.activate).toHaveBeenCalledWith('Microsoft.Windows.Explorer')
    expect(packages.packageRootForFamily).not.toHaveBeenCalled()
  })

  it('offers Explorer for an elevated launch of an app that cannot run without it', async () => {
    await packagedAppLaunch.launchElevated(ARMOURY_CRATE)
    expect(activator.activateElevated).not.toHaveBeenCalled()
    expect(lastNotice()).toMatchObject({ title: 'Armoury Crate', confirm: { label: 'Switch to Explorer' } })
  })

  it('activates a full trust app elevated as before', async () => {
    installManifest(FULL_TRUST_MANIFEST)
    await packagedAppLaunch.launchElevated(ARMOURY_CRATE)
    expect(activator.activateElevated).toHaveBeenCalledWith(ARMOURY_CRATE.appId)
    expect(notice.show).not.toHaveBeenCalled()
  })
})
