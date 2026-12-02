import { useEffect, useState } from 'react'

export function useClipboardShowPreview(): boolean {
  const [showPreview, setShowPreview] = useState(true)

  useEffect(() => {
    let alive = true
    window.clipboardHistory
      .prefs()
      .then((prefs) => {
        if (alive) setShowPreview(prefs.showPreview)
      })
      .catch(() => undefined)
    const unsubscribe = window.clipboardHistory.onPrefsChanged((prefs) => setShowPreview(prefs.showPreview))
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  return showPreview
}
