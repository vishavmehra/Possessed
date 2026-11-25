import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  createScreamController,
  type ScreamConfig,
  type ScreamSnapshot,
  type ScreamTrigger,
} from '@/engine/interactions/scream'

export interface UseScreamTriggerOptions {
  /** Fired once per clap / shout. The mic is already off when this runs unless `stopOnTrigger` is false. */
  onTrigger?: (trigger: ScreamTrigger) => void
  /** Auto-stop listening after this long (default 20 s). */
  durationMs?: number
  /** Turn the mic off the moment it triggers (default true). */
  stopOnTrigger?: boolean
  /** Detector tuning, e.g. `{ sensitivityDb: -6 }`. */
  config?: Partial<ScreamConfig>
}

export interface UseScreamTrigger extends ScreamSnapshot {
  /** Request the mic and start listening. Call it from a click / key handler (user gesture). */
  start: () => void
  stop: () => void
  toggle: () => void
  /** Back to idle (clears denied / triggered). */
  reset: () => void
}

/**
 * Summon by Scream. Listening starts ONLY from start() (a user gesture), never on mount, and always ends:
 * auto-stop timer, tab hidden, stop(), unmount. Audio is analysed in memory and never recorded.
 * Pair it with a normal button: the scream is an extra, not a requirement (see <ScreamButton/>).
 */
export function useScreamTrigger({ onTrigger, durationMs, stopOnTrigger, config }: UseScreamTriggerOptions = {}): UseScreamTrigger {
  const cb = useRef(onTrigger)
  useEffect(() => {
    cb.current = onTrigger
  })
  const [controller] = useState(() =>
    createScreamController({ durationMs, stopOnTrigger, config, onTrigger: (t) => cb.current?.(t) }),
  )
  const configKey = JSON.stringify(config ?? {})
  useEffect(() => {
    controller.configure({ durationMs, stopOnTrigger, config: JSON.parse(configKey) as Partial<ScreamConfig> })
  }, [controller, durationMs, stopOnTrigger, configKey])
  useEffect(() => () => controller.dispose(), [controller])

  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const start = useCallback(() => void controller.start(), [controller])
  const stop = useCallback(() => controller.stop('user'), [controller])
  const reset = useCallback(() => controller.reset(), [controller])
  const toggle = useCallback(() => {
    const s = controller.getSnapshot().state
    if (s === 'listening' || s === 'requesting' || (s === 'triggered' && controller.getSnapshot().stopReason !== 'triggered')) {
      controller.stop('user')
    } else void controller.start()
  }, [controller])

  return { ...snap, start, stop, toggle, reset }
}
