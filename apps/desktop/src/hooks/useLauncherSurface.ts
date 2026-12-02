import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { RADIUS } from '../components/topbar/chrome/chromeShape'
import { clearChromeSurface, nextSurfaceId, setChromeSurface } from '../components/topbar/chrome/chromeStore'

const BELOW_PANEL_GAP = 8

function placeBelow(belowEl: HTMLElement, panelBottom: number): number {
  const top = panelBottom + BELOW_PANEL_GAP
  belowEl.style.top = `${top}px`
  const height = Math.ceil(belowEl.getBoundingClientRect().height)
  return height > 0 ? top + height : 0
}

export function useLauncherSurface(
  panelRef: RefObject<HTMLDivElement | null>,
  bodyRef: RefObject<HTMLDivElement | null>,
  width: number,
  barBottom: number,
  reservedHeight: number,
  belowEl: HTMLElement | null = null
): number {
  const [surfaceId] = useState(nextSurfaceId)
  const firstLayout = useRef(true)

  useLayoutEffect(() => {
    function register() {
      const body = bodyRef.current
      const panel = panelRef.current
      if (!body || !panel) return
      const height = Math.round(body.getBoundingClientRect().height)
      if (firstLayout.current) {
        panel.style.height = `${height}px`
        panel.style.clipPath = `inset(0 0 ${height}px 0 round 0 0 ${RADIUS}px ${RADIUS}px)`
        firstLayout.current = false
      }
      setChromeSurface({
        id: surfaceId,
        centerX: Math.round(window.innerWidth / 2),
        bodyWidth: width,
        fullHeight: height,
        anchor: 'center',
        contentEl: panel,
      })
      const panelBottom = barBottom + Math.max(height, reservedHeight)
      window.launcher.reportPanelBottom(belowEl ? Math.max(panelBottom, placeBelow(belowEl, barBottom + height)) : panelBottom)
    }

    register()
    const body = bodyRef.current
    if (!body) return
    const observer = new ResizeObserver(register)
    observer.observe(body)
    if (belowEl) observer.observe(belowEl)
    window.addEventListener('resize', register)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', register)
    }
  }, [panelRef, bodyRef, width, barBottom, reservedHeight, surfaceId, belowEl])

  useEffect(() => {
    const offStartClose = window.launcher.onStartClose(() => clearChromeSurface(surfaceId))
    return () => {
      offStartClose()
      clearChromeSurface(surfaceId)
    }
  }, [surfaceId])

  return surfaceId
}
