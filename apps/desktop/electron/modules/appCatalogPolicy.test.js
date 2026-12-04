import { describe, it, expect } from 'vitest'
import policy from './appCatalogPolicy.js'

const { isPackagedInstallTarget, isLocalDrivePath, shouldSkipShortcutTarget } = policy

describe('isPackagedInstallTarget', () => {
  it('matches binaries inside Program Files WindowsApps', () => {
    expect(isPackagedInstallTarget('C:\\Program Files\\WindowsApps\\B9ECED6F.ArmouryCrate_5.9.9.0_x64__qmba6cd70vzyy\\ArmouryCrate.exe')).toBe(true)
    expect(isPackagedInstallTarget('D:\\Program Files (x86)\\WindowsApps\\Vendor.App\\App.exe')).toBe(true)
  })

  it('leaves AppExecutionAlias paths and ordinary installs alone', () => {
    expect(isPackagedInstallTarget('C:\\Users\\user\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe')).toBe(false)
    expect(isPackagedInstallTarget('C:\\Program Files\\ASUS\\Armoury Crate\\ArmouryCrate.exe')).toBe(false)
  })
})

describe('isLocalDrivePath', () => {
  it('recognizes drive-letter paths and skips UNC paths', () => {
    expect(isLocalDrivePath('C:\\Program Files\\App\\app.exe')).toBe(true)
    expect(isLocalDrivePath('\\\\server\\share\\app.exe')).toBe(false)
    expect(isLocalDrivePath('https://example.com')).toBe(false)
  })
})

describe('shouldSkipShortcutTarget', () => {
  it('skips shortcuts that point directly into Program Files WindowsApps', () => {
    expect(shouldSkipShortcutTarget({
      target: 'C:\\Program Files\\WindowsApps\\B9ECED6F.ArmouryCrate_5.9.9.0_x64__qmba6cd70vzyy\\ArmouryCrate.exe',
      isUrl: false,
      exists: true,
      hasStartApp: false,
    })).toBe(true)
  })

  it('skips a broken local shortcut when StartApps has a matching app', () => {
    expect(shouldSkipShortcutTarget({
      target: 'C:\\Program Files\\ASUS\\Armoury Crate\\ArmouryCrate.exe',
      isUrl: false,
      exists: false,
      hasStartApp: true,
    })).toBe(true)
  })

  it('keeps an existing local shortcut even when StartApps also lists the app', () => {
    expect(shouldSkipShortcutTarget({
      target: 'C:\\Program Files\\ASUS\\Armoury Crate\\ArmouryCrate.exe',
      isUrl: false,
      exists: true,
      hasStartApp: true,
    })).toBe(false)
  })

  it('keeps a missing shortcut when StartApps has no replacement', () => {
    expect(shouldSkipShortcutTarget({
      target: 'G:\\My Drive\\Hub',
      isUrl: false,
      exists: false,
      hasStartApp: false,
    })).toBe(false)
  })

  it('never skips URL shortcuts', () => {
    expect(shouldSkipShortcutTarget({
      target: 'steam://rungameid/284160',
      isUrl: true,
      exists: false,
      hasStartApp: true,
    })).toBe(false)
  })
})
