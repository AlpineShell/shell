import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'

export function useIconAnimation(
  ref: Ref<AnimatedIconHandle> | undefined,
  animate: () => void,
) {
  const animateRef = useRef(animate)

  useEffect(() => {
    animateRef.current = animate
  }, [animate])

  useImperativeHandle(ref, () => ({
    startAnimation: () => animateRef.current(),
  }), [])
}
