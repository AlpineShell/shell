const PACKAGED_INSTALL_PATTERN = /[\\/]program files(?: \(x86\))?[\\/]windowsapps[\\/]/i
const LOCAL_DRIVE_PATTERN = /^[a-z]:[\\/]/i

function isPackagedInstallTarget(target) {
  return PACKAGED_INSTALL_PATTERN.test(String(target || ''))
}

function isLocalDrivePath(target) {
  return LOCAL_DRIVE_PATTERN.test(String(target || ''))
}

function shouldSkipShortcutTarget({ target, isUrl, exists, hasStartApp }) {
  if (isUrl) return false
  if (isPackagedInstallTarget(target)) return true
  if (hasStartApp && isLocalDrivePath(target) && !exists) return true
  return false
}

module.exports = {
  isPackagedInstallTarget,
  isLocalDrivePath,
  shouldSkipShortcutTarget,
}
