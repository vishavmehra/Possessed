/**
 * Haptic possession: short `navigator.vibrate` patterns for exactly four meanings.
 *
 *   wake    the creature wakes (a two-beat heartbeat)
 *   lock    the creature climbs onto the tracked label in AR (one firm tap)
 *   vote    the Arena room accepted this phone's vote (one short tap)
 *   strike  the host strikes Midnight (a rising rumble, about a third of a second)
 *
 * Rules, in order:
 *   1. Muted means no buzz at all. Sound and haptics are one "quiet" switch (CLAUDE.md A5.6).
 *   2. Reduced motion softens `wake` and `vote` to one 15 ms pulse so the cue survives, and drops `strike`
 *      entirely (FEATURE-PROPOSALS N5: "Reduced motion: colour flip only").
 *   3. Where the Vibration API does not exist (iOS Safari, most desktops) every call is a no-op that says so.
 *
 * `buzz` never throws and returns what actually happened, so a screen can show a visual cue when it returns
 * 'unsupported' or 'blocked' and never claims a vibration that did not run. There is no network, timer or
 * AudioContext here; the only side effect is one `navigator.vibrate` call.
 *
 *   import { haptics } from '@/engine/audio/haptics'
 *   haptics.buzz('vote')          // from a handler, ideally inside a user gesture
 */
import { useSession } from '@/state/session'

export const HAPTIC_MEANINGS = ['wake', 'lock', 'vote', 'strike'] as const
export type HapticMeaning = (typeof HAPTIC_MEANINGS)[number]

/** Vibrate / pause durations in milliseconds, starting with a vibration (the Vibration API convention). */
export type HapticPattern = readonly number[]

/** Full-strength patterns. Odd length (ends on a vibration), every entry positive, total <= MAX_HAPTIC_MS. */
export const HAPTIC_PATTERNS: Readonly<Record<HapticMeaning, HapticPattern>> = Object.freeze({
  wake: Object.freeze([14, 90, 26]),
  lock: Object.freeze([32]),
  vote: Object.freeze([35]),
  strike: Object.freeze([60, 40, 60, 40, 140]),
})

/** The single pulse that stands in for `wake`, `lock` and `vote` under reduced motion. */
export const HAPTIC_SOFT_PULSE: HapticPattern = Object.freeze([15])

/** No pattern may run longer than this; a long buzz is a nuisance, not a cue. */
export const MAX_HAPTIC_MS = 400

export interface HapticQuiet {
  readonly muted: boolean
  readonly reducedMotion: boolean
}

/** The pattern to play for a meaning under the quiet rules, or null for silence. Pure. */
export function hapticPatternFor(meaning: HapticMeaning, quiet: HapticQuiet): HapticPattern | null {
  if (quiet.muted) return null
  if (quiet.reducedMotion) return meaning === 'strike' ? null : HAPTIC_SOFT_PULSE
  return HAPTIC_PATTERNS[meaning]
}

/** Total vibrating plus paused time of a pattern, in milliseconds. */
export const hapticDurationMs = (p: HapticPattern): number => p.reduce((a, b) => a + b, 0)

/** The slice of `Navigator` this module touches. `vibrate` is absent on iOS Safari. */
export interface VibrateTarget {
  vibrate?: (pattern: number | number[]) => boolean
}

export interface HapticsEnv {
  /** The navigator to vibrate, or null/undefined outside a browser. Read on every call, never cached. */
  getNavigator(): VibrateTarget | null | undefined
  getQuiet(): HapticQuiet
}

/**
 * What a `buzz` call did.
 *  played       vibrate() accepted the pattern
 *  muted        silent because the session is muted
 *  reduced      silent because reduced motion is on and this meaning has no soft form (strike)
 *  unsupported  no Vibration API on this device
 *  blocked      the browser refused (no user gesture yet, battery saver, or the call threw)
 */
export type HapticResult = 'played' | 'muted' | 'reduced' | 'unsupported' | 'blocked'

export interface Haptics {
  /** True when this device exposes the Vibration API. Says nothing about mute or motion settings. */
  supported(): boolean
  buzz(meaning: HapticMeaning): HapticResult
  /** Stop a running vibration (for example when the user mutes mid-pattern). Safe to call anywhere. */
  cancel(): void
}

const canVibrate = (nav: VibrateTarget | null | undefined): nav is VibrateTarget & { vibrate: (p: number | number[]) => boolean } =>
  !!nav && typeof nav.vibrate === 'function'

export function createHaptics(env: HapticsEnv): Haptics {
  return {
    supported: () => canVibrate(env.getNavigator()),
    buzz(meaning) {
      const quiet = env.getQuiet()
      const pattern = hapticPatternFor(meaning, quiet)
      if (!pattern) return quiet.muted ? 'muted' : 'reduced'
      const nav = env.getNavigator()
      if (!canVibrate(nav)) return 'unsupported'
      try {
        // Call as a method: a detached `vibrate` throws "Illegal invocation" in real browsers.
        return nav.vibrate([...pattern]) ? 'played' : 'blocked'
      } catch {
        return 'blocked'
      }
    },
    cancel() {
      const nav = env.getNavigator()
      if (!canVibrate(nav)) return
      try {
        nav.vibrate(0)
      } catch {
        /* nothing to stop */
      }
    },
  }
}

const mediaReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/** Session binding: mute and the in-app reduced-motion override come from the session store, then the OS setting. */
export const sessionHapticsEnv: HapticsEnv = {
  getNavigator: () => (typeof navigator === 'undefined' ? null : navigator),
  getQuiet() {
    const s = useSession.getState()
    return { muted: s.muted, reducedMotion: s.reducedMotionOverride ?? mediaReducedMotion() }
  },
}

/** App-wide instance. Importing it creates nothing and touches no device API until `buzz` is called. */
export const haptics: Haptics = createHaptics(sessionHapticsEnv)
