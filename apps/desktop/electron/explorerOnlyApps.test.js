import { describe, it, expect } from 'vitest'
import explorerOnlyApps from './explorerOnlyApps.js'

const { isExplorerMissingError, manifestNeedsExplorer } = explorerOnlyApps

function manifest(...applications) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<Package>\n  <Applications>\n    ${applications.join('\n    ')}\n  </Applications>\n</Package>`
}

describe('manifestNeedsExplorer', () => {
  it('spots a UWP app by its own entry point', () => {
    expect(manifestNeedsExplorer(manifest('<Application Id="App" Executable="ArmouryCrate.exe" EntryPoint="ArmouryCrate.App">'), 'App')).toBe(true)
  })

  it('reads attributes spread over several lines and in single quotes', () => {
    expect(manifestNeedsExplorer(manifest("<Application\n  Id='App'\n  EntryPoint='Contoso.App'\n>"), 'App')).toBe(true)
  })

  it('leaves full trust and partial trust apps alone', () => {
    expect(manifestNeedsExplorer(manifest('<Application Id="App" EntryPoint="Windows.FullTrustApplication">'), 'App')).toBe(false)
    expect(manifestNeedsExplorer(manifest('<Application Id="App" EntryPoint="windows.partialTrustApplication">'), 'App')).toBe(false)
  })

  it('leaves an app without an entry point alone', () => {
    expect(manifestNeedsExplorer(manifest('<Application Id="App" Executable="App.exe" uap10:TrustLevel="mediumIL" uap10:RuntimeBehavior="packagedClassicApp">'), 'App')).toBe(false)
  })

  it('lets the runtime behaviour decide when an entry point is given too', () => {
    expect(manifestNeedsExplorer(manifest('<Application Id="App" EntryPoint="Contoso.App" uap10:RuntimeBehavior="win32App">'), 'App')).toBe(false)
    expect(manifestNeedsExplorer(manifest('<Application Id="App" EntryPoint="Contoso.App" uap10:RuntimeBehavior="windowsApp">'), 'App')).toBe(true)
  })

  it('looks only at the application that is launched', () => {
    const mixed = manifest(
      '<Application Id="Helper" EntryPoint="Windows.FullTrustApplication">',
      '<Application Id="App" EntryPoint="Contoso.App">',
    )
    expect(manifestNeedsExplorer(mixed, 'Helper')).toBe(false)
    expect(manifestNeedsExplorer(mixed, 'App')).toBe(true)
    expect(manifestNeedsExplorer(mixed, 'Missing')).toBe(false)
  })

  it('matches the application id without depending on case', () => {
    expect(manifestNeedsExplorer(manifest('<Application Id="App" EntryPoint="Contoso.App">'), 'app')).toBe(true)
    expect(manifestNeedsExplorer(manifest('<Application Id="Contoso.MainApp" EntryPoint="Contoso.App">'), 'contoso.mainapp')).toBe(true)
  })

  it('makes nothing of an empty or broken manifest', () => {
    expect(manifestNeedsExplorer('', 'App')).toBe(false)
    expect(manifestNeedsExplorer(null, 'App')).toBe(false)
    expect(manifestNeedsExplorer('<Package>', 'App')).toBe(false)
  })
})

describe('isExplorerMissingError', () => {
  it('knows the codes Windows answers with while Explorer is not the shell', () => {
    expect(isExplorerMissingError(new Error('could not activate Contoso!App: 0x80040900'))).toBe(true)
    expect(isExplorerMissingError(new Error('could not activate Contoso!App: 0x80004002 No such interface supported'))).toBe(true)
    expect(isExplorerMissingError('0x80070483')).toBe(true)
  })

  it('leaves other failures to the ordinary fallback', () => {
    expect(isExplorerMissingError(new Error('0x80270254 not registered'))).toBe(false)
    expect(isExplorerMissingError(new Error('0x800702E4 elevation required'))).toBe(false)
    expect(isExplorerMissingError(null)).toBe(false)
  })
})
