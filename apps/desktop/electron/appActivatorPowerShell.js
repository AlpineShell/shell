const { spawn } = require('child_process')
const { escapePowerShellSingleQuoted } = require('./powershell')

const TYPE_DEFINITION = [
  'Add-Type -TypeDefinition @\'',
  'using System;',
  'using System.Runtime.InteropServices;',
  'public enum ActivateOptions { None = 0, DesignMode = 1, NoErrorUI = 2, NoSplashScreen = 4 }',
  '[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'public interface IApplicationActivationManager {',
  '    [PreserveSig] int ActivateApplication([In] string appUserModelId, [In] string arguments, [In] ActivateOptions options, [Out] out uint processId);',
  '    [PreserveSig] int ActivateForFile([In] string appUserModelId, [In] IntPtr itemArray, [In] string verb, [Out] out uint processId);',
  '    [PreserveSig] int ActivateForProtocol([In] string appUserModelId, [In] IntPtr itemArray, [Out] out uint processId);',
  '}',
  'public static class AlpineAppActivator {',
  '    static readonly Guid Clsid = new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C");',
  '    static readonly Guid Iid = new Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D");',
  '    const uint ClsctxLocalServer = 4;',
  '    const uint ClsctxAll = 23;',
  '    [DllImport("ole32.dll")] static extern int CoCreateInstance(ref Guid clsid, IntPtr outer, uint clsctx, ref Guid iid, out IntPtr obj);',
  '    [DllImport("ole32.dll")] static extern int CoAllowSetForegroundWindow(IntPtr pUnk, IntPtr reserved);',
  '    public static int Activate(string aumid) {',
  '        Guid clsid = Clsid;',
  '        Guid iid = Iid;',
  '        IntPtr raw;',
  '        int hr = CoCreateInstance(ref clsid, IntPtr.Zero, ClsctxLocalServer, ref iid, out raw);',
  '        if (hr != 0) hr = CoCreateInstance(ref clsid, IntPtr.Zero, ClsctxAll, ref iid, out raw);',
  '        if (hr != 0) return hr;',
  '        try {',
  '            CoAllowSetForegroundWindow(raw, IntPtr.Zero);',
  '            var manager = (IApplicationActivationManager)Marshal.GetObjectForIUnknown(raw);',
  '            uint processId;',
  '            return manager.ActivateApplication(aumid, null, ActivateOptions.None, out processId);',
  '        } finally {',
  '            Marshal.Release(raw);',
  '        }',
  '    }',
  '}',
  '\'@',
].join('\n')

let ps = null
let lineBuffer = ''
let nextId = 0
const pending = new Map()

function settleAll(error) {
  for (const [id, entry] of pending) {
    pending.delete(id)
    entry.reject(error)
  }
}

function handleOutput(chunk) {
  lineBuffer += chunk.toString()
  let newlineIndex
  while ((newlineIndex = lineBuffer.indexOf('\n')) !== -1) {
    const line = lineBuffer.slice(0, newlineIndex).trim()
    lineBuffer = lineBuffer.slice(newlineIndex + 1)
    const match = line.match(/^ALPINE_ACT_(OK|FAIL) (\d+)(?: (.*))?$/)
    if (!match) continue
    const id = Number(match[2])
    const entry = pending.get(id)
    if (!entry) continue
    pending.delete(id)
    if (match[1] === 'OK') entry.resolve()
    else entry.reject(new Error(match[3] || 'activation failed'))
  }
}

function ensureProcess() {
  if (ps) return
  ps = spawn('powershell', ['-NoProfile', '-NoExit', '-Sta', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  ps.stdout.on('data', handleOutput)
  ps.on('exit', () => {
    ps = null
    lineBuffer = ''
    settleAll(new Error('PowerShell activation helper exited'))
  })
  ps.stdin.write(`${TYPE_DEFINITION}\n\n`)
}

function escapeForSingleQuote(value) {
  return escapePowerShellSingleQuoted(value).replace(/[\r\n]/g, '')
}

function activatePackaged(aumid) {
  ensureProcess()
  const id = ++nextId
  const safe = escapeForSingleQuote(aumid)
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ps.stdin.write(`try { $__hr = [AlpineAppActivator]::Activate('${safe}'); if ($__hr -eq 0) { [Console]::Out.WriteLine('ALPINE_ACT_OK ${id}') } else { [Console]::Out.WriteLine('ALPINE_ACT_FAIL ${id} ${safe} ' + ('0x{0:X8}' -f $__hr)) } } catch { [Console]::Out.WriteLine('ALPINE_ACT_FAIL ${id} ${safe} ' + $_.Exception.Message) }\n`)
  })
}

module.exports = { kind: 'powershell', warm: ensureProcess, activatePackaged }
