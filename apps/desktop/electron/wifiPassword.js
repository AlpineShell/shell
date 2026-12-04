const crypto = require('crypto')
const net = require('net')
const { runElevatedPowerShell } = require('./powershell')
const { readConnectedProfileXml } = require('./wifiNative')
const { extractProfilePassword } = require('./wifiProfiles')

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PIPE_NAME_PATTERN = /^[a-z0-9-]+$/i
const MAX_XML_BYTES = 256 * 1024
const PIPE_CONNECT_TIMEOUT_MS = 5000
const SOCKET_DRAIN_TIMEOUT_MS = 1000

const ELEVATED_WLAN_TYPE = [
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class AlpineWlanProfile {',
  '  [DllImport("wlanapi.dll")] private static extern uint WlanOpenHandle(uint clientVersion, IntPtr reserved, out uint negotiatedVersion, out IntPtr clientHandle);',
  '  [DllImport("wlanapi.dll")] private static extern uint WlanCloseHandle(IntPtr clientHandle, IntPtr reserved);',
  '  [DllImport("wlanapi.dll", CharSet = CharSet.Unicode)] private static extern uint WlanGetProfile(IntPtr clientHandle, ref Guid interfaceGuid, string profileName, IntPtr reserved, out IntPtr profileXml, ref uint flags, out uint grantedAccess);',
  '  [DllImport("wlanapi.dll")] private static extern void WlanFreeMemory(IntPtr memory);',
  '  public static string Read(string guidText, string profileName) {',
  '    uint negotiatedVersion;',
  '    IntPtr handle;',
  '    if (WlanOpenHandle(2, IntPtr.Zero, out negotiatedVersion, out handle) != 0) return null;',
  '    try {',
  '      Guid guid = new Guid(guidText);',
  '      IntPtr xmlPointer = IntPtr.Zero;',
  '      uint flags = 4;',
  '      uint grantedAccess;',
  '      if (WlanGetProfile(handle, ref guid, profileName, IntPtr.Zero, out xmlPointer, ref flags, out grantedAccess) != 0 || xmlPointer == IntPtr.Zero) return null;',
  '      try {',
  '        return Marshal.PtrToStringUni(xmlPointer);',
  '      } finally {',
  '        WlanFreeMemory(xmlPointer);',
  '      }',
  '    } finally {',
  '      WlanCloseHandle(handle, IntPtr.Zero);',
  '    }',
  '  }',
  '}',
].join('\n')

function buildElevatedProfileReadScript(interfaceGuid, profileName, pipeName) {
  if (typeof interfaceGuid !== 'string' || !GUID_PATTERN.test(interfaceGuid)) {
    throw new Error('Invalid Wi-Fi interface GUID')
  }
  if (typeof profileName !== 'string' || profileName.length === 0) {
    throw new Error('Invalid Wi-Fi profile name')
  }
  if (typeof pipeName !== 'string' || !PIPE_NAME_PATTERN.test(pipeName)) {
    throw new Error('Invalid named pipe name')
  }
  const encodedProfileName = Buffer.from(profileName, 'utf8').toString('base64')
  return [
    "Add-Type -TypeDefinition @'",
    ELEVATED_WLAN_TYPE,
    "'@",
    `$profileName = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedProfileName}'))`,
    `$xml = [AlpineWlanProfile]::Read('${interfaceGuid}', $profileName)`,
    'if (-not $xml) { exit 1 }',
    `$pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', '${pipeName}', [System.IO.Pipes.PipeDirection]::Out)`,
    'try {',
    `  $pipe.Connect(${PIPE_CONNECT_TIMEOUT_MS})`,
    '  $bytes = [System.Text.Encoding]::UTF8.GetBytes($xml)',
    '  $pipe.Write($bytes, 0, $bytes.Length)',
    '  $pipe.Flush()',
    '} finally {',
    '  $pipe.Dispose()',
    '}',
  ].join('\n')
}

function waitForTimeout(delayMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, delayMs)
    timer.unref?.()
  })
}

function startOneShotPipeServer(pipePath) {
  return new Promise((resolve) => {
    let accepted = false
    let activeSocket = null
    let resolveXml
    const receivedXml = new Promise((done) => {
      resolveXml = done
    })

    const server = net.createServer((socket) => {
      if (accepted) {
        socket.destroy()
        return
      }
      accepted = true
      activeSocket = socket
      const chunks = []
      let totalBytes = 0

      socket.on('data', (chunk) => {
        totalBytes += chunk.length
        if (totalBytes > MAX_XML_BYTES) {
          socket.destroy()
          resolveXml(null)
          return
        }
        chunks.push(chunk)
      })
      socket.on('error', () => resolveXml(null))
      socket.on('end', () => resolveXml(Buffer.concat(chunks).toString('utf8')))
      socket.on('close', () => {
        activeSocket = null
        resolveXml(Buffer.concat(chunks).toString('utf8'))
      })
      server.close()
    })

    function close() {
      resolveXml(null)
      if (activeSocket && !activeSocket.destroyed) activeSocket.destroy()
      try { server.close() } catch { void 0 }
    }

    server.once('error', () => {
      close()
      resolve(null)
    })

    server.listen(pipePath, () => {
      resolve({ receivedXml, close })
    })
  })
}

async function readElevatedProfileXml(interfaceGuid, profileName, runElevated = runElevatedPowerShell) {
  let script
  const pipeName = `alpine-wifi-key-${crypto.randomBytes(16).toString('hex')}`
  try {
    script = buildElevatedProfileReadScript(interfaceGuid, profileName, pipeName)
  } catch {
    return { status: 'failed' }
  }

  const pipeServer = await startOneShotPipeServer(`\\\\.\\pipe\\${pipeName}`)
  if (!pipeServer) return { status: 'failed' }

  try {
    const outcome = await runElevated(script)
    if (outcome.declined) return { status: 'declined' }
    if (!outcome.ok) return { status: 'failed' }
    const xml = await Promise.race([
      pipeServer.receivedXml,
      waitForTimeout(SOCKET_DRAIN_TIMEOUT_MS).then(() => null),
    ])
    return typeof xml === 'string' && xml.length > 0 ? { status: 'xml', xml } : { status: 'failed' }
  } finally {
    pipeServer.close()
  }
}

function passwordResultFromXml(xml, ssid) {
  const extracted = extractProfilePassword(xml)
  if (extracted.status === 'ok') return { ok: true, ssid, password: extracted.password }
  if (extracted.status === 'none') return { ok: false, ssid, error: 'no-password' }
  return { ok: false, ssid, error: 'failed' }
}

async function readConnectedWifiPassword({
  readProfileXml = readConnectedProfileXml,
  readElevatedXml = readElevatedProfileXml,
} = {}) {
  const initial = await readProfileXml()
  if (!initial || initial.status === 'failed') return { ok: false, error: 'failed' }
  if (initial.status === 'not-connected') return { ok: false, error: 'not-connected' }

  const ssid = initial.ssid ?? null
  if (initial.status === 'xml') {
    const extracted = extractProfilePassword(initial.xml)
    if (extracted.status === 'ok') return { ok: true, ssid, password: extracted.password }
    if (extracted.status === 'none') return { ok: false, ssid, error: 'no-password' }
  }

  if (!initial.interfaceGuid || !initial.profileName) return { ok: false, ssid, error: 'failed' }
  const elevated = await readElevatedXml(initial.interfaceGuid, initial.profileName)
  if (elevated.status === 'declined') return { ok: false, ssid, error: 'declined' }
  if (elevated.status !== 'xml') return { ok: false, ssid, error: 'failed' }
  return passwordResultFromXml(elevated.xml, ssid)
}

module.exports = {
  buildElevatedProfileReadScript,
  readConnectedWifiPassword,
  readElevatedProfileXml,
}
