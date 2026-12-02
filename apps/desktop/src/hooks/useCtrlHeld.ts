import { useEffect, useState } from 'react'

export function useCtrlHeld(): boolean {
  const [held, setHeld] = useState(false)

  useEffect(() => {
    const follow = (event: KeyboardEvent) => setHeld(event.ctrlKey)
    const release = () => setHeld(false)
    window.addEventListener('keydown', follow)
    window.addEventListener('keyup', follow)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', follow)
      window.removeEventListener('keyup', follow)
      window.removeEventListener('blur', release)
    }
  }, [])

  return held
}
