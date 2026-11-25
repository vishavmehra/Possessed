import { useEffect, useState } from 'react'

const KEY = 'possessed.entrance.intro'

/** The door plays once per browser session. Storage can be blocked: absence means "play". */
export function readIntroSeen(): boolean {
  try {
    return window.sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(KEY, '1')
  } catch {
    // storage blocked: the intro will simply play again next visit
  }
}

/**
 * true once the page has loaded and the main thread has been idle for `delayMs`.
 * The 3D layer waits for this so the hero paints from static HTML first (docs/10 §2.2).
 */
export function useAfterLoadIdle(delayMs = 300): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    let timer = 0
    let idle = 0
    const ric: (cb: () => void) => number =
      typeof window.requestIdleCallback === 'function'
        ? (cb) => window.requestIdleCallback(cb, { timeout: 1500 })
        : (cb) => window.setTimeout(cb, 16)
    const go = () => {
      idle = ric(() => {
        timer = window.setTimeout(() => {
          if (!cancelled) setReady(true)
        }, delayMs)
      })
    }
    if (document.readyState === 'complete') go()
    else window.addEventListener('load', go, { once: true })
    return () => {
      cancelled = true
      window.removeEventListener('load', go)
      window.clearTimeout(timer)
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle)
    }
  }, [delayMs])
  return ready
}

/** navigator.onLine, live. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

/** true while `ref` is within `margin` of the viewport. */
export function useNearViewport(ref: React.RefObject<Element | null>, margin = '200px'): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(([e]) => setNear(Boolean(e?.isIntersecting)), { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, margin])
  return near
}
