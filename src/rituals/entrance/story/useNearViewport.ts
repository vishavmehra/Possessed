import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * true once the element has come within `margin` of the viewport, and it stays true. Used to keep code and bytes the
 * visitor has not scrolled toward (engines, data) out of the first load. Without IntersectionObserver it is true at once.
 */
export function useNearViewport<T extends Element>(margin = '700px'): [(el: T | null) => void, boolean] {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  const io = useRef<IntersectionObserver | null>(null)
  useEffect(() => () => io.current?.disconnect(), [])
  const ref = useCallback(
    (el: T | null) => {
      io.current?.disconnect()
      io.current = null
      if (!el || near || typeof IntersectionObserver === 'undefined') return
      const o = new IntersectionObserver(
        ([e]) => {
          if (!e?.isIntersecting) return
          o.disconnect()
          setNear(true)
        },
        { rootMargin: `${margin} 0px` },
      )
      o.observe(el)
      io.current = o
    },
    [margin, near],
  )
  return [ref, near]
}
