const { runPowerShell } = require('./powershell')

const HKEY_LOCAL_MACHINE = 0x80000002
const KEY_READ = 0x20019
const ERROR_SUCCESS = 0
const HP_SWITCHING_SERVICE_KEY = 'SYSTEM\\CurrentControlSet\\Services\\LanWlanWwanSwitchingServiceUWP'

const SWITCHING_PROBE_COMMAND = [
  '$bios = $null;',
  "try { $entry = Get-CimInstance -Namespace root\\HP\\InstrumentedBIOS -ClassName HP_BIOSEnumeration -ErrorAction Stop | Where-Object { $_.Name -match '^LAN\\s*/\\s*WLAN.*Switch' } | Select-Object -First 1; if ($entry) { $bios = [string]$entry.CurrentValue } } catch { $bios = $null };",
  '$service = Get-Service LanWlanWwanSwitchingServiceUWP -ErrorAction SilentlyContinue;',
  '$status = if ($service) { [string]$service.Status } else { $null };',
  '[pscustomobject]@{ bios = $bios; service = $status } | ConvertTo-Json -Compress',
].join(' ')

const ENABLED_BIOS_VALUES = new Set(['enable', 'enabled'])

function hpSwitchingServiceInstalled() {
  if (process.platform !== 'win32') return false
  try {
    const koffi = require('koffi')
    const advapi32 = koffi.load('advapi32.dll')
    const RegOpenKeyExW = advapi32.func('__stdcall', 'RegOpenKeyExW', 'int32', ['uintptr_t', 'str16', 'uint32', 'uint32', koffi.out(koffi.pointer('uintptr_t'))])
    const RegCloseKey = advapi32.func('__stdcall', 'RegCloseKey', 'int32', ['uintptr_t'])
    const handle = [0]
    const status = RegOpenKeyExW(HKEY_LOCAL_MACHINE, HP_SWITCHING_SERVICE_KEY, 0, KEY_READ, handle)
    if (status === ERROR_SUCCESS) {
      if (handle[0]) RegCloseKey(handle[0])
      return true
    }
    return false
  } catch {
    return true
  }
}

function parseSwitchingProbe(stdout) {
  try {
    const probe = JSON.parse(stdout)
    const bios = typeof probe?.bios === 'string' ? probe.bios.trim().toLowerCase() : ''
    return ENABLED_BIOS_VALUES.has(bios) && probe?.service === 'Running'
  } catch {
    return false
  }
}

async function readEthernetSwitchesWifiOff() {
  if (!hpSwitchingServiceInstalled()) return false
  try {
    return parseSwitchingProbe(await runPowerShell(SWITCHING_PROBE_COMMAND))
  } catch {
    return false
  }
}

module.exports = { SWITCHING_PROBE_COMMAND, parseSwitchingProbe, readEthernetSwitchesWifiOff }
