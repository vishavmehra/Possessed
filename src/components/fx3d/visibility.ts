/**
 * Pause-when-unseen helpers (docs/04 §18 "pause hidden scenes", docs/10 §5.5).
 * LabStage uses both to switch the R3F frameloop to 'never'; other scenes can do the same.
 */
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'

const subscribe = (cb: () => void) => {
  document.addEventListener('visibilitychange', cb)
  return () => document.removeEventListener('visibilitychange', cb)
}

/** false while the browser tab is hidden */
export function usePageVisibility(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => document.visibilityState !== 'hidden',
    () => true,
  )
}

/** false while the element is scrolled fully out of the viewport (true until measured) */
export function useInView(ref: RefObject<Element | null>, rootMargin = '64px'): boolean {
  const [inView, setInView] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, rootMargin])
  return inView
}
