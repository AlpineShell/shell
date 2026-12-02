import { useEffect, useState } from 'react'
import { useClipboardVisual } from './useClipboardVisual'

const FULL_PICTURE_DELAY_MS = 60
const MAX_CACHED_PICTURES = 6

const fullPicturesByKey = new Map<string, string | null>()

function rememberFullPicture(key: string, picture: string | null) {
  fullPicturesByKey.delete(key)
  fullPicturesByKey.set(key, picture)
  if (fullPicturesByKey.size <= MAX_CACHED_PICTURES) return
  const oldest = fullPicturesByKey.keys().next().value
  if (oldest !== undefined) fullPicturesByKey.delete(oldest)
}

function useFullPicture(entryId: string, visualKey: string | null, wanted: boolean): string | null {
  const [loaded, setLoaded] = useState<{ key: string; picture: string | null } | null>(null)

  useEffect(() => {
    if (!wanted || !visualKey || fullPicturesByKey.has(visualKey)) return
    let alive = true
    const timer = setTimeout(() => {
      window.clipboardHistory
        .picture(entryId)
        .catch(() => null)
        .then((picture) => {
          rememberFullPicture(visualKey, picture)
          if (alive) setLoaded({ key: visualKey, picture })
        })
    }, FULL_PICTURE_DELAY_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [entryId, visualKey, wanted])

  if (!wanted || !visualKey) return null
  if (loaded?.key === visualKey) return loaded.picture
  return fullPicturesByKey.get(visualKey) ?? null
}

export function useClipboardPicture(entryId: string, visualKey: string | null, wantsFullPicture: boolean): string | null {
  const thumbnail = useClipboardVisual(entryId, visualKey, !wantsFullPicture)
  const full = useFullPicture(entryId, visualKey, wantsFullPicture)
  return wantsFullPicture ? full : thumbnail
}
