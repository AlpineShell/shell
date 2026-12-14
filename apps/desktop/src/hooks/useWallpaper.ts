import { useEffect, useState } from 'react'

let wallpaperCache: string | null = window.alpineBoot?.wallpaper() ?? null

export function useWallpaper() {
  const [value, setValue] = useState<string | null>(wallpaperCache)

  useEffect(() => {
    let alive = true
    window.shell.windows.wallpaper().then((w) => {
      wallpaperCache = w
      if (alive) setValue(w)
    })
    const unsubscribe = window.shell.windows.onWallpaperChanged((w) => {
      wallpaperCache = w
      if (alive) setValue(w)
    })
    return () => {
      alive = false
      unsubscribe?.()
    }
  }, [])

  return value
}
