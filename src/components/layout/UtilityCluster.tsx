import { useLocation } from 'react-router'
import { Moon, MoonStar, Volume1, Volume2, VolumeX, Waves, Pause } from 'lucide-react'
import { AccountButton } from '@/components/auth/AccountButton'
import { useMidnight, useReducedMotion, useSession } from '@/state/session'
import { IconButton } from '@/components/ui/IconButton'
import { Slider } from '@/components/ui/slider'
import { audio, useAudioStatus, useMasterVolume, useSfx } from '@/engine/audio'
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
 * Master volume as a percentage (0..100, steps of 5) with its setter. Volume lives in the audio engine (and its own
 * localStorage key); mute stays in the session store and always wins, so the slider keeps working while muted.
 */
export function useVolumeControl() {
  const percent = Math.round(useMasterVolume() * 100)
  const muted = useSession((s) => s.muted)
  const play = useSfx()
  return {
    percent,
    muted,
    set: (v: number) => audio.setMasterVolume(v / 100),
    // a soft tick at the new level when the thumb is released; the engine no-ops it while muted or locked
    commit: () => void play('uiPress', { intensity: 0.45 }),
    valueText: (v: number) => (muted ? `${v} percent, sound is muted` : `${v} percent`),
  }
}

/** The volume slider (Radix: arrows, Page keys, Home/End). The name is "Volume"; a muted session dims it but never blocks it. */
export function VolumeSlider({ className, labelledBy }: { className?: string; labelledBy?: string }) {
  const v = useVolumeControl()
  return (
    <Slider
      value={[v.percent]}
      min={0}
      max={100}
      step={5}
      onValueChange={([n]) => v.set(n)}
      onValueCommit={v.commit}
      aria-label={labelledBy ? undefined : 'Volume'}
      aria-labelledby={labelledBy}
      getAriaValueText={v.valueText}
      data-muted={v.muted || undefined}
      className={cn('transition-opacity data-[muted]:opacity-50', className)}
    />
  )
}

/**
 * `compact`: below `md` the three toggles hide (on phones they live in the dock's More sheet) and only the account
 * sticker stays, so the cluster fits the 56px mobile HUD next to the mark and the Possession Meter.
 */
export function UtilityCluster({ className, size = 'md', compact = false }: { className?: string; size?: 'sm' | 'md'; compact?: boolean }) {
  const t = useShellToggles()
  // Browsers keep audio asleep until the first tap/key; say so instead of looking broken.
  const asleep = useAudioStatus() === 'locked' && !t.muted
  const percent = Math.round(useMasterVolume() * 100)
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
          icon={t.muted ? <VolumeX strokeWidth={1.75} /> : percent < 50 ? <Volume1 strokeWidth={1.75} /> : <Volume2 strokeWidth={1.75} />}
        />
        <VolumeSlider className="w-16 shrink-0 data-[orientation=horizontal]:h-9 xl:w-20" />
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
