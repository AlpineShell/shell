const HEX_COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const ALPHA = String.raw`(?:\s*[,/]\s*(?:\d*\.?\d+%?))?`
const RGB_COLOR = new RegExp(String.raw`^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})${ALPHA}\s*\)$`, 'i')
const HSL_COLOR = new RegExp(String.raw`^hsla?\(\s*(\d{1,3}(?:\.\d+)?)(?:deg)?\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%\s*[,\s]\s*(\d{1,3}(?:\.\d+)?)%${ALPHA}\s*\)$`, 'i')
const WEB_LINK = /^https?:\/\/\S+$/i
const CODE_KEYWORD_LINE = /^(?:import|export|const|let|var|function|def|class|return|if|for|while|public|private|protected|static|async|await|fn|func|package|using|namespace|#include|SELECT|INSERT|UPDATE|DELETE|CREATE)\b.*[(=:{]/
const CODE_LINE_ENDING = /(?:[;{}[(]|\):|=>)$/
const CODE_LINE_START = /^(?:[}\])]|\/\/|\/\*|\*\/|<\/?[a-z][\w-]*[\s>/])/i
const CODE_OPERATOR = /=>|::|===|!==|&&|\|\||->/
const DARK_TEXT_BRIGHTNESS = 150
const CODE_LINE_SHARE = 0.5

function expandShortHex(digits) {
  return digits.length <= 4 ? [...digits].map((digit) => digit + digit).join('') : digits
}

function hexChannels(digits) {
  const full = expandShortHex(digits)
  return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16))
}

function hslChannels(hue, saturation, lightness) {
  const s = saturation / 100
  const l = lightness / 100
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  const section = (hue % 360) / 60
  const second = chroma * (1 - Math.abs((section % 2) - 1))
  const [r, g, b] = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second],
  ][Math.floor(section) % 6]
  const lift = l - chroma / 2
  return [r, g, b].map((channel) => Math.round((channel + lift) * 255))
}

function colorChannels(text) {
  const hex = HEX_COLOR.exec(text)
  if (hex) return hexChannels(hex[1])
  const rgb = RGB_COLOR.exec(text)
  if (rgb) {
    const channels = rgb.slice(1, 4).map(Number)
    return channels.every((channel) => channel <= 255) ? channels : null
  }
  const hsl = HSL_COLOR.exec(text)
  if (hsl) {
    const [hue, saturation, lightness] = hsl.slice(1, 4).map(Number)
    return hue <= 360 && saturation <= 100 && lightness <= 100 ? hslChannels(hue, saturation, lightness) : null
  }
  return null
}

function prefersDarkText([red, green, blue]) {
  return (red * 299 + green * 587 + blue * 114) / 1000 >= DARK_TEXT_BRIGHTNESS
}

function detectColor(text) {
  const channels = colorChannels(text)
  return channels ? { kind: 'color', darkText: prefersDarkText(channels) } : null
}

function linkParts(url) {
  const host = url.hostname.replace(/^www\./i, '')
  const rest = `${url.pathname}${url.search}${url.hash}`
  return { host, path: rest === '/' ? '' : rest }
}

function detectLink(text) {
  if (!WEB_LINK.test(text)) return null
  try {
    const url = new URL(text)
    return url.hostname ? { kind: 'link', ...linkParts(url) } : null
  } catch {
    return null
  }
}

function isCodeLine(line) {
  const trimmed = line.trim()
  return CODE_LINE_ENDING.test(trimmed) || CODE_LINE_START.test(trimmed) || CODE_KEYWORD_LINE.test(trimmed) || CODE_OPERATOR.test(trimmed)
}

function looksLikeCode(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim())
  if (lines.length < 2) return false
  return lines.filter(isCodeLine).length / lines.length >= CODE_LINE_SHARE
}

function detectTextKind(text) {
  const trimmed = text.trim()
  return detectColor(trimmed) ?? detectLink(trimmed) ?? (looksLikeCode(text) ? { kind: 'code' } : { kind: 'text' })
}

module.exports = { detectTextKind, colorChannels }
