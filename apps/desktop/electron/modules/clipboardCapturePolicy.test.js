import { describe, it, expect } from 'vitest'
import clipboardCapturePolicy from './clipboardCapturePolicy.js'

const { isExcludedApp, looksSecret } = clipboardCapturePolicy

describe('looksSecret', () => {
  it('spots well-known key and token formats', () => {
    const fakeBody = 'Fake0Value1For2Tests3Only4'
    const secrets = [
      ['-----BEGIN OPENSSH', 'PRIVATE KEY-----'].join(' ') + '\nAAAA\n-----END OPENSSH PRIVATE KEY-----',
      ['AKIA', 'FAKE0TEST1VALUE2'].join(''),
      ['ghp', 'a1B2'.repeat(9)].join('_'),
      ['xoxb', '0000000000', 'faketesttoken'].join('-'),
      ['sk', 'live', fakeBody].join('_'),
      ['sk', 'ant', fakeBody].join('-'),
      ['eyJ' + 'fakeHeader0', 'eyJ' + 'fakeClaims1', 'fakeSignature2'].join('.'),
    ]
    for (const secret of secrets) expect(looksSecret(secret)).toBe(true)
  })

  it('spots a secret assigned in an env file but not a reference to one', () => {
    expect(looksSecret('DATABASE_PASSWORD=hunter2hunter2')).toBe(true)
    expect(looksSecret('export GITHUB_TOKEN="abcdef1234567890"')).toBe(true)
    expect(looksSecret('API_KEY = os.environ["API_KEY"]')).toBe(false)
    expect(looksSecret('const API_KEY = process.env.API_KEY')).toBe(false)
  })

  it('spots a card number only when it passes the checksum and stands alone', () => {
    expect(looksSecret('4111 1111 1111 1111')).toBe(true)
    expect(looksSecret('4111-1111-1111-1112')).toBe(false)
    expect(looksSecret('Order 4111111111111111 shipped')).toBe(false)
  })

  it('spots a generated password but leaves ids, hashes, dates and names alone', () => {
    expect(looksSecret('Xk9#mQ2$vL7pR4wZ')).toBe(true)
    expect(looksSecret('3f2a9c1e-8b4d-4e2f-9a7c-1d2e3f4a5b6c')).toBe(false)
    expect(looksSecret('50b7083c1f9e2d4a6b8c0e1f2a3b4c5d6e7f8091')).toBe(false)
    expect(looksSecret('2026-12-01T10:00:00Z')).toBe(false)
    expect(looksSecret('getClipboardSequenceNumber2')).toBe(false)
    expect(looksSecret('Meeting moved to Thursday')).toBe(false)
  })
})

describe('apps', () => {
  it('excludes password managers whatever the case of the exe name', () => {
    expect(isExcludedApp('KeePassXC.exe')).toBe(true)
    expect(isExcludedApp('1Password.exe')).toBe(true)
    expect(isExcludedApp('code.exe')).toBe(false)
    expect(isExcludedApp(null)).toBe(false)
  })
})
