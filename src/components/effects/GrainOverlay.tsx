import { useReducedMotion } from '@/state/session'

/**
 * Film grain over everything (~6%, 8.5% in Midnight). Fixed, pointer-events: none, decorative.
 * Static by default (zero cost); `animated` jitters it at ~5 fps on the compositor (Entrance only).
 */
export function GrainOverlay({ animated = false }: { animated?: boolean }) {
  const reduced = useReducedMotion()
  return <div aria-hidden className="grain" data-animated={animated && !reduced ? '' : undefined} />
}
