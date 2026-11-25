import { useLocation } from 'react-router'
import { Moon, MoonStar, Volume2, VolumeX, Waves, Pause } from 'lucide-react'
import { AccountButton } from '@/components/auth/AccountButton'
import { useMidnight, useReducedMotion, useSession } from '@/state/session'
import { IconButton } from '@/components/ui/IconButton'
import { useAudioStatus } from '@/engine/audio'
import { cn } from '@/lib/utils'

/** Session toggles with real behaviour only: sound, Midnight Mode (manual always wins), reduced motion. */
export function useShellToggles() {
  const muted = useSession((s) => s.muted)
  const toggleMuted = useSession((s) => s.toggleMuted)
  const setMidnight = useSession((s) => s.setMidnight)
  const setMidnightAuto = useSession((s) => s.setMidnightAuto)
  const setReducedMotionOverride = useSession((s) => s.setReducedMotionOverride)
  const midnight = useMidnight()
  const reduced = useReducedMotion()
  return {
    muted,
    toggleMuted,
    midnight,
    // turning it off also stops the 00:00–04:00 auto trigger, so the manual choice sticks
    toggleMidnight: () => {
      if (midnight) {
        setMidnight(false)
        setMidnightAuto(false)
      } else setMidnight(true)
    },
    reduced,
    toggleReduced: () => setReducedMotionOverride(!reduced),
  }
}

/**
 * `compact`: below `md` the three toggles hide (on phones they live in the dock's More sheet) and only the account
 * sticker stays, so the cluster fits the 56px mobile HUD next to the mark and the Possession Meter.
 */
export function UtilityCluster({ className, size = 'md', compact = false }: { className?: string; size?: 'sm' | 'md'; compact?: boolean }) {
  const t = useShellToggles()
  // Browsers keep audio asleep until the first tap/key; say so instead of looking broken.
  const asleep = useAudioStatus() === 'locked' && !t.muted
  // Optional Google sign-in is for creators: not on the shopper AR page or an Arena voter's phone.
  const { pathname } = useLocation()
  const showAccount = !/^\/(h|arena)\/./.test(pathname)
  return (
    <div role="group" aria-label="Session settings" className={cn('flex items-center gap-1.5', className)}>
      <span className={cn('contents', compact && 'max-md:hidden')}>
        <IconButton
          size={size}
          label={asleep ? 'Mute sound (sound wakes on your first tap)' : 'Mute sound'}
          pressed={t.muted}
          onClick={t.toggleMuted}
          icon={t.muted ? <VolumeX strokeWidth={1.75} /> : <Volume2 strokeWidth={1.75} />}
        />
        <IconButton
          size={size}
          label="Midnight Mode"
          pressed={t.midnight}
          onClick={t.toggleMidnight}
          icon={t.midnight ? <MoonStar strokeWidth={1.75} /> : <Moon strokeWidth={1.75} />}
        />
        <IconButton
          size={size}
          label="Reduce motion"
          pressed={t.reduced}
          onClick={t.toggleReduced}
          icon={t.reduced ? <Pause strokeWidth={1.75} /> : <Waves strokeWidth={1.75} />}
        />
      </span>
      {showAccount && <AccountButton size={size} />}
    </div>
  )
}
