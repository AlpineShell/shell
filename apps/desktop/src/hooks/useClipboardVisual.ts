import { useEffect, useState } from 'react'

const MAX_CACHED_VISUALS = 120

const visualsByKey = new Map<string, string | null>()

function rememberVisual(key: string, visual: string | null) {
  visualsByKey.delete(key)
  visualsByKey.set(key, visual)
  if (visualsByKey.size <= MAX_CACHED_VISUALS) return
  const oldest = visualsByKey.keys().next().value
  if (oldest !== undefined) visualsByKey.delete(oldest)
}

export function useClipboardVisual(entryId: string, visualKey: string | null, wanted: boolean): string | null {
  const [loaded, setLoaded] = useState<{ key: string; visual: string | null } | null>(null)

  useEffect(() => {
    if (!visualKey || !wanted || visualsByKey.has(visualKey)) return
    let alive = true
    window.clipboardHistory
      .visual(entryId)
      .catch(() => null)
      .then((visual) => {
        rememberVisual(visualKey, visual)
        if (alive) setLoaded({ key: visualKey, visual })
      })
    return () => {
      alive = false
    }
  }, [entryId, visualKey, wanted])

  if (!visualKey) return null
  if (loaded?.key === visualKey) return loaded.visual
  return visualsByKey.get(visualKey) ?? null
}
