import { Volume2, VolumeX } from 'lucide-react'
import { audio, useAudioStatus } from '@/engine/audio'
import { cn } from '@/lib/utils'
import { COPY } from '../copy'

/**
 * Audio unlock at the doorway. Nothing plays before a gesture: while the context is locked this is a real button
 * ("Wake the sound"); afterwards it becomes a status line. Mute lives in the shell's UtilityCluster.
 */
export function SoundChip({ className }: { className?: string }) {
  const status = useAudioStatus()
  const base =
    'inline-flex min-h-11 items-center gap-2 rounded-pill border-2 px-4 font-sans text-small font-bold uppercase tracking-[0.04em]'

  if (status === 'locked') {
    return (
      <button
        type="button"
        onClick={() => void audio.unlock()}
        className={cn(base, 'border-bone/70 bg-crypt/80 text-bone backdrop-blur-sm transition-colors hover:border-ecto hover:text-ecto', className)}
      >
        <Volume2 aria-hidden className="size-4" strokeWidth={1.75} />
        {COPY.sound.locked}
      </button>
    )
  }

  const text =
    status === 'running'
      ? COPY.sound.running
      : status === 'muted'
        ? COPY.sound.muted
        : status === 'suspended'
          ? COPY.sound.suspended
          : COPY.sound.unsupported
  const on = status === 'running'
  return (
    <p role="status" className={cn(base, 'border-transparent px-2 text-dust', className)}>
      {on ? (
        <span aria-hidden className="relative grid size-4 place-items-center">
          <span className="absolute size-2 rounded-full bg-ecto" />
          <span className="absolute size-4 animate-ping rounded-full bg-ecto/30 motion-off:hidden" />
        </span>
      ) : (
        <VolumeX aria-hidden className="size-4" strokeWidth={1.75} />
      )}
      {text}
    </p>
  )
}
