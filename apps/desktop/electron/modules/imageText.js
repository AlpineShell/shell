const path = require('path')
const { spawn } = require('child_process')

const READ_TIMEOUT_MS = 20000
const MAX_TEXT_LENGTH = 20000
const SCRIPT_NAME = 'imageText.ps1'

let queueTail = Promise.resolve()

function scriptPath() {
  const { app } = require('electron')
  const directory = app.isPackaged ? path.join(process.resourcesPath, 'scripts') : path.join(__dirname, '..', 'scripts')
  return path.join(directory, SCRIPT_NAME)
}

function tidyRecognizedText(output) {
  const lines = output.split(/\r?\n/).map((line) => line.trimEnd())
  return lines.join('\n').trim().slice(0, MAX_TEXT_LENGTH)
}

function runRecognizer(png) {
  return new Promise((resolve) => {
    let output = ''
    let settled = false
    const finish = (text) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(text)
    }
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath()], { windowsHide: true })
    const timer = setTimeout(() => {
      try { child.kill() } catch { void 0 }
      finish(null)
    }, READ_TIMEOUT_MS)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => { output += chunk })
    child.on('error', () => finish(null))
    child.on('close', (code) => finish(code === 0 ? tidyRecognizedText(output) : null))
    child.stdin.on('error', () => undefined)
    child.stdin.end(png.toString('base64'))
  })
}

function readTextInImage(png) {
  const outcome = queueTail.then(() => runRecognizer(png))
  queueTail = outcome.catch(() => null)
  return outcome
}

module.exports = { readTextInImage, tidyRecognizedText }
