const PASSWORD_MANAGER_EXE_NAMES = new Set([
  '1password.exe',
  'bitwarden.exe',
  'dashlane.exe',
  'enpass.exe',
  'keepass.exe',
  'keepassxc.exe',
  'keeperpasswordmanager.exe',
  'lastpass.exe',
  'nordpass.exe',
  'proton pass.exe',
  'roboform.exe',
  'credentialuibroker.exe',
])

const SECRET_PATTERNS = [
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/,
  /\b[rs]k_live_[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /^\s*(?:export\s+)?[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY|ACCESS_KEY)[A-Z0-9_]*\s*[=:]\s*["']?[^\s"'()$[\]{}.]{8,}["']?\s*$/m,
]

const CARD_NUMBER = /^\d(?:[ -]?\d){12,18}$/
const MIN_TOKEN_LENGTH = 16
const MAX_TOKEN_LENGTH = 512
const REQUIRED_TOKEN_CLASSES = ['lower', 'upper', 'digit']
const MIN_CLASS_CHANGE_SHARE = 0.4

function exeNameOf(exeName) {
  return typeof exeName === 'string' ? exeName.toLowerCase() : ''
}

function isExcludedApp(exeName) {
  return PASSWORD_MANAGER_EXE_NAMES.has(exeNameOf(exeName))
}

function passesLuhn(digits) {
  let sum = 0
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index])
    if (index % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

function isCardNumber(text) {
  return CARD_NUMBER.test(text) && passesLuhn(text.replace(/\D/g, ''))
}

function characterClass(character) {
  if (/[a-z]/.test(character)) return 'lower'
  if (/[A-Z]/.test(character)) return 'upper'
  if (/\d/.test(character)) return 'digit'
  return 'symbol'
}

function looksLikeRandomToken(text) {
  if (text.length < MIN_TOKEN_LENGTH || text.length > MAX_TOKEN_LENGTH) return false
  if (/\s|:\/\/|[\\/@]/.test(text)) return false
  const classes = [...text].map(characterClass)
  if (!REQUIRED_TOKEN_CLASSES.every((required) => classes.includes(required))) return false
  const changes = classes.filter((current, index) => index > 0 && current !== classes[index - 1]).length
  return changes / (classes.length - 1) >= MIN_CLASS_CHANGE_SHARE
}

function looksSecret(text) {
  if (typeof text !== 'string') return false
  const trimmed = text.trim()
  return SECRET_PATTERNS.some((pattern) => pattern.test(text)) || isCardNumber(trimmed) || looksLikeRandomToken(trimmed)
}

module.exports = { isExcludedApp, looksSecret }
