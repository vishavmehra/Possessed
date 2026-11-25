import { useCallback, useEffect, useRef, useSyncExternalStore, type Ref, type RefCallback } from 'react'
import { useSpring } from 'motion/react'
import { useReducedMotion } from '@/state/session'
import { spring } from '@/styles/motion'

/** Subscribe to a CSS media query (SSR-safe, tear-free). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {}
      const mql = window.matchMedia(query)
      mql.addEventListener('change', notify)
      return () => mql.removeEventListener('change', notify)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  )
}

/** True on devices with a precise hovering pointer (mouse/trackpad). Hover-only effects require this. */
export const useFinePointer = () => useMediaQuery('(hover: hover) and (pointer: fine)')

/** Merge several refs (React 19 ref-as-prop friendly). */
export function mergeRefs<T>(...refs: Array<Ref<T> | undefined | null>): RefCallback<T> {
  return (value) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(value)
      else if (ref && typeof ref === 'object') (ref as { current: T | null }).current = value
    }
  }
}

/**
 * Magnetic pull toward the cursor (decorative). Writes the CSS `translate` property, so it composes with
 * any transform the element already has. Off for touch, coarse pointers and reduced motion.
 */
export function useMagnetic<T extends HTMLElement>(enabled = true, strength = 0.28, max = 7) {
  const ref = useRef<T>(null)
  const rect = useRef<DOMRect | null>(null)
  const reduced = useReducedMotion()
  const fine = useFinePointer()
  const active = enabled && fine && !reduced
  const x = useSpring(0, spring.magnetic)
  const y = useSpring(0, spring.magnetic)

  useEffect(() => {
    const apply = () => {
      const el = ref.current
      if (el) el.style.translate = `${x.get().toFixed(2)}px ${y.get().toFixed(2)}px`
    }
    const offX = x.on('change', apply)
    const offY = y.on('change', apply)
    return () => {
      offX()
      offY()
    }
  }, [x, y])

  useEffect(() => {
    if (!active) {
      x.jump(0)
      y.jump(0)
      if (ref.current) ref.current.style.translate = ''
    }
  }, [active, x, y])

  const onPointerEnter = useCallback((e: React.PointerEvent<T>) => {
    rect.current = e.currentTarget.getBoundingClientRect()
  }, [])
  const onPointerMove = useCallback(
    (e: React.PointerEvent<T>) => {
      if (!active || e.pointerType !== 'mouse') return
      const r = rect.current ?? e.currentTarget.getBoundingClientRect()
      const clamp = (v: number) => Math.max(-max, Math.min(max, v))
      x.set(clamp((e.clientX - (r.left + r.width / 2)) * strength))
      y.set(clamp((e.clientY - (r.top + r.height / 2)) * strength))
    },
    [active, max, strength, x, y],
  )
  const onPointerLeave = useCallback(() => {
    rect.current = null
    x.set(0)
    y.set(0)
  }, [x, y])

  return { ref, handlers: { onPointerEnter, onPointerMove, onPointerLeave } }
}
