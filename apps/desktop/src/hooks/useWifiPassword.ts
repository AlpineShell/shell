import { useCallback, useEffect, useRef, useState } from 'react'

const COPIED_FEEDBACK_MS = 1500

interface WifiPasswordRecord {
  password: string | null
  error: WifiPasswordError | null
}

const EMPTY_RECORD: WifiPasswordRecord = { password: null, error: null }

export function useWifiPassword(connectedSsid: string | null): WifiPasswordView {
  const [trackedSsid, setTrackedSsid] = useState<string | null>(connectedSsid)
  const [record, setRecord] = useState<WifiPasswordRecord>(EMPTY_RECORD)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const requestIdRef = useRef(0)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  if (trackedSsid !== connectedSsid) {
    setTrackedSsid(connectedSsid)
    setRecord(EMPTY_RECORD)
    setLoading(false)
    setCopied(false)
  }

  const clearCopyTimer = useCallback(() => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    requestIdRef.current += 1
    clearCopyTimer()
    return () => {
      requestIdRef.current += 1
      clearCopyTimer()
    }
  }, [connectedSsid, clearCopyTimer])

  const hide = useCallback(() => {
    requestIdRef.current += 1
    clearCopyTimer()
    setRecord(EMPTY_RECORD)
    setLoading(false)
    setCopied(false)
  }, [clearCopyTimer])

  const reveal = useCallback(async () => {
    if (!connectedSsid) return
    const targetSsid = connectedSsid
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    clearCopyTimer()
    setCopied(false)
    setLoading(true)
    setRecord(EMPTY_RECORD)
    try {
      const result = await window.shell.network.wifiPassword()
      if (requestIdRef.current !== requestId) return
      if (result.ok && typeof result.password === 'string') {
        if (result.ssid && result.ssid !== targetSsid) {
          setRecord(EMPTY_RECORD)
          return
        }
        setRecord({ password: result.password, error: null })
      } else if (result.error === 'declined') {
        setRecord(EMPTY_RECORD)
      } else {
        setRecord({ password: null, error: result.error ?? 'failed' })
      }
    } catch {
      if (requestIdRef.current !== requestId) return
      setRecord({ password: null, error: 'failed' })
    } finally {
      if (requestIdRef.current === requestId) setLoading(false)
    }
  }, [connectedSsid, clearCopyTimer])

  const copy = useCallback(async () => {
    if (record.password === null) return
    try {
      await navigator.clipboard.writeText(record.password)
      clearCopyTimer()
      setCopied(true)
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, COPIED_FEEDBACK_MS)
    } catch {
      void 0
    }
  }, [record.password, clearCopyTimer])

  return {
    password: record.password,
    loading,
    error: record.error,
    copied,
    reveal,
    hide,
    copy,
  }
}
