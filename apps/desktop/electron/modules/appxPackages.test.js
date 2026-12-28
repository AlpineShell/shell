import { describe, it, expect } from 'vitest'
import appxPackages from './appxPackages.js'

const { familyNameOfPackage, indexPackageFamilies, preferPackageFullName } = appxPackages

describe('familyNameOfPackage', () => {
  it('joins the package name and publisher id', () => {
    expect(familyNameOfPackage('Microsoft.WindowsCalculator_11.2210.0.0_x64__8wekyb3d8bbwe'))
      .toBe('Microsoft.WindowsCalculator_8wekyb3d8bbwe')
  })

  it('handles a populated resource id segment', () => {
    expect(familyNameOfPackage('Clipchamp.Clipchamp_4.5.10920.0_x64_neutral_yxz26nhyzhsrt'))
      .toBe('Clipchamp.Clipchamp_yxz26nhyzhsrt')
  })

  it('rejects a name that is not a package full name', () => {
    expect(familyNameOfPackage('Microsoft.WindowsCalculator_8wekyb3d8bbwe')).toBeNull()
    expect(familyNameOfPackage('')).toBeNull()
    expect(familyNameOfPackage(null)).toBeNull()
  })
})

describe('indexPackageFamilies', () => {
  it('prefers the main package over split resource packages regardless of registry order', () => {
    const main = 'Microsoft.WindowsAlarms_11.2607.20.0_x64__8wekyb3d8bbwe'
    const split = 'Microsoft.WindowsAlarms_11.2607.6.0_neutral_split.scale-150_8wekyb3d8bbwe'

    expect(indexPackageFamilies([main, split]).get('microsoft.windowsalarms_8wekyb3d8bbwe')).toBe(main)
    expect(indexPackageFamilies([split, main]).get('microsoft.windowsalarms_8wekyb3d8bbwe')).toBe(main)
  })

  it('prefers a newer numeric version when several main packages exist for one family', () => {
    const older = 'Microsoft.ECApp_10.0.26100.4061_neutral__8wekyb3d8bbwe'
    const newer = 'Microsoft.ECApp_10.0.26100.10000_neutral__8wekyb3d8bbwe'

    expect(indexPackageFamilies([newer, older]).get('microsoft.ecapp_8wekyb3d8bbwe')).toBe(newer)
    expect(indexPackageFamilies([older, newer]).get('microsoft.ecapp_8wekyb3d8bbwe')).toBe(newer)
  })

  it('treats a neutral resource id as a main package rather than a split package', () => {
    const main = 'Microsoft.Windows.ShellExperienceHost_10.0.26100.8115_neutral_neutral_cw5n1h2txyewy'
    const split = 'Microsoft.Windows.ShellExperienceHost_10.0.26100.9000_neutral_split.scale-150_cw5n1h2txyewy'

    expect(preferPackageFullName(main, split)).toBe(main)
    expect(preferPackageFullName(split, main)).toBe(main)
  })

  it('prefers x64 over x86 when versions match', () => {
    const x64 = 'Microsoft.DirectXRuntime_9.29.1974.0_x64__8wekyb3d8bbwe'
    const x86 = 'Microsoft.DirectXRuntime_9.29.1974.0_x86__8wekyb3d8bbwe'

    expect(preferPackageFullName(x86, x64)).toBe(x64)
    expect(preferPackageFullName(x64, x86)).toBe(x64)
  })
})
