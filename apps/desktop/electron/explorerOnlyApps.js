const EXPLORER_MISSING_CODES = ['0x80040900', '0x80004002', '0x80070483']
const CLASSIC_ENTRY_POINTS = new Set(['windows.fulltrustapplication', 'windows.partialtrustapplication'])
const UWP_RUNTIME_BEHAVIOR = 'windowsapp'
const APPLICATION_TAG = /<(?:[\w.-]+:)?Application\s([^>]*)>/g

function isExplorerMissingError(error) {
  const text = String(error?.message ?? error ?? '').toLowerCase()
  return EXPLORER_MISSING_CODES.some((code) => text.includes(code))
}

function attributeValue(attributes, name) {
  const match = new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes)
  return match ? match[1] ?? match[2] : null
}

function applicationAttributes(manifest, applicationId) {
  const wanted = String(applicationId || '').toLowerCase()
  if (!wanted) return null
  for (const [, attributes] of String(manifest || '').matchAll(APPLICATION_TAG)) {
    const id = attributeValue(attributes, 'Id')
    if (id && id.toLowerCase() === wanted) return attributes
  }
  return null
}

function manifestNeedsExplorer(manifest, applicationId) {
  const attributes = applicationAttributes(manifest, applicationId)
  if (attributes === null) return false
  const entryPoint = attributeValue(attributes, 'EntryPoint')
  if (!entryPoint || CLASSIC_ENTRY_POINTS.has(entryPoint.toLowerCase())) return false
  const runtimeBehavior = attributeValue(attributes, 'RuntimeBehavior')
  return !runtimeBehavior || runtimeBehavior.toLowerCase() === UWP_RUNTIME_BEHAVIOR
}

module.exports = { isExplorerMissingError, manifestNeedsExplorer }
