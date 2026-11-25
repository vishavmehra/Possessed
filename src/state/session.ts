/**
 * Session-wide UI state: sound, motion, Midnight Mode. CLAUDE.md §4.7, §5.6, §16.
 * Possession Meter lives in src/state/possession.ts (owned by the invariants agent).
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

const isMidnightHour = () => {
  const h = new Date().getHours()
  return h >= 0 && h < 4
}

interface SessionState {
  muted: boolean
  /** user override; null = follow OS setting */
  reducedMotionOverride: boolean | null
  /** manual toggle always available; auto only suggests */
  midnight: boolean
  midnightAuto: boolean
  setMuted: (m: boolean) => void
  toggleMuted: () => void
  setReducedMotionOverride: (v: boolean | null) => void
  setMidnight: (m: boolean) => void
  setMidnightAuto: (a: boolean) => void
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      muted: false,
      reducedMotionOverride: null,
      midnight: false,
      midnightAuto: true,
      setMuted: (muted) => set({ muted }),
      toggleMuted: () => set((s) => ({ muted: !s.muted })),
      setReducedMotionOverride: (reducedMotionOverride) => set({ reducedMotionOverride }),
      setMidnight: (midnight) => set({ midnight }),
      setMidnightAuto: (midnightAuto) => set({ midnightAuto }),
    }),
    { name: 'possessed.session' },
  ),
)

/** Effective reduced-motion flag. Use this everywhere instead of reading the media query directly. */
export const useReducedMotion = () => useSession((s) => s.reducedMotionOverride ?? prefersReducedMotion())

/** Midnight is on when toggled manually, or when auto is enabled and the local hour is 00–04. */
export const useMidnight = () => useSession((s) => s.midnight || (s.midnightAuto && isMidnightHour()))
