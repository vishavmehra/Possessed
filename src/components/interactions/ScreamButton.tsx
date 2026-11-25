import { Mic, MicOff, Sparkles, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { StickerButton } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { Meter } from '@/components/ui/Meter'
import { type ScreamErrorCode, type ScreamKind, type ScreamState } from '@/engine/interactions/scream'
import { useScreamTrigger, type UseScreamTrigger, type UseScreamTriggerOptions } from './useScreamTrigger'

export type SummonSource = 'button' | ScreamKind

export interface ScreamButtonProps extends Pick<UseScreamTriggerOptions, 'durationMs' | 'config' | 'stopOnTrigger'> {
  /** Runs for the plain button AND for a heard clap / shout. This is THE summon action. */
  onSummon: (source: SummonSource) => void
  /** Label of the always-available button. */
  children?: React.ReactNode
  disabled?: boolean
  className?: string
}

const ERROR_COPY: Record<ScreamErrorCode, string> = {
  'permission-denied': 'Microphone blocked. Allow it in your browser site settings, then try again. The Summon button still works.',
  'no-device': 'No microphone found. The Summon button still works.',
  'device-busy': 'The microphone is busy in another app. The Summon button still works.',
  'insecure-context': 'Browsers only allow the microphone on https or localhost. The Summon button still works.',
  'no-api': 'This browser cannot listen for a scream. The Summon button still works.',
  unknown: 'The microphone could not start. The Summon button still works.',
}

const STATE_CHIP: Record<ScreamState, { label: string; tone: 'neutral' | 'violet' | 'blood' | 'candy' | 'ecto' }> = {
  idle: { label: 'Mic off', tone: 'neutral' },
  requesting: { label: 'Waiting for permission', tone: 'violet' },
  listening: { label: 'Mic live', tone: 'blood' },
  denied: { label: 'Mic blocked', tone: 'candy' },
  unsupported: { label: 'No mic', tone: 'candy' },
  triggered: { label: 'Heard you', tone: 'ecto' },
}

/** Screen-reader sentence for the polite live region. Level updates are NOT announced. */
export function screamStatusText(s: Pick<UseScreamTrigger, 'state' | 'errorCode' | 'lastTrigger' | 'stopReason'>): string {
  switch (s.state) {
    case 'idle':
      return s.stopReason === 'timeout'
        ? 'Stopped listening. The microphone is off.'
        : s.stopReason === 'hidden'
          ? 'Stopped listening because the page was hidden.'
          : 'Microphone off. Press the button to summon, or enable the microphone to clap or shout.'
    case 'requesting':
      return 'Waiting for your browser to ask about the microphone.'
    case 'listening':
      return 'Listening. Clap or shout to summon. The microphone turns off by itself.'
    case 'triggered':
      return s.lastTrigger ? `Heard a ${s.lastTrigger.kind}. Summoning.` : 'Summoning.'
    default:
      return ERROR_COPY[s.errorCode ?? 'unknown']
  }
}

export interface ScreamControlViewProps extends Omit<UseScreamTrigger, 'start' | 'stop' | 'toggle' | 'reset'> {
  onSummonClick: () => void
  onToggleMic: () => void
  onRetry: () => void
  children?: React.ReactNode
  disabled?: boolean
  className?: string
}

/** Presentational half: every state can be rendered without a microphone (see the lab gallery). */
export function ScreamControlView({
  state,
  errorCode,
  lastTrigger,
  stopReason,
  rmsDb,
  thresholdDb,
  remainingMs,
  supported,
  onSummonClick,
  onToggleMic,
  onRetry,
  children = 'Summon',
  disabled,
  className,
}: ScreamControlViewProps) {
  const live = state === 'listening' || state === 'requesting'
  const blocked = state === 'denied' || state === 'unsupported'
  const chip = STATE_CHIP[state]
  return (
    <div className={cn('flex flex-col gap-4', className)} data-scream-state={state}>
      <div className="flex flex-wrap items-center gap-3">
        {/* The ordinary button. Never disabled by anything microphone related. */}
        <StickerButton size="lg" icon={<Sparkles strokeWidth={2} />} onClick={onSummonClick} disabled={disabled}>
          {children}
        </StickerButton>
        {supported && !blocked && (
          <StickerButton
            variant={live ? 'danger' : 'secondary'}
            size="lg"
            aria-pressed={live}
            icon={live ? <Square strokeWidth={2} /> : <Mic strokeWidth={2} />}
            onClick={onToggleMic}
            disabled={disabled}
          >
            {live ? 'Stop listening' : 'Or scream it'}
          </StickerButton>
        )}
        {blocked && supported && (
          <StickerButton variant="ghost" size="lg" icon={<MicOff strokeWidth={2} />} onClick={onRetry}>
            Try the mic again
          </StickerButton>
        )}
        <Chip tone={chip.tone} variant="soft" icon={state === 'listening' ? <span aria-hidden className="size-2 animate-pulse rounded-full bg-blood motion-off:animate-none" /> : undefined}>
          {chip.label}
        </Chip>
      </div>

      {state === 'listening' && (
        <div className="flex flex-col gap-1.5" aria-hidden>
          <Meter
            kind="meter"
            label="Mic level"
            value={rmsDb}
            min={-60}
            max={0}
            marks={[thresholdDb]}
            tone="blood"
            showValue={false}
            size="sm"
            valueText={`${Math.round(rmsDb)} dBFS`}
          />
          <p className="font-mono text-micro uppercase tracking-label text-ash">
            Tick = how loud to be. Auto-off in {Math.ceil(remainingMs / 1000)}s. Nothing is recorded.
          </p>
        </div>
      )}

      <p role="status" aria-live="polite" className={cn('max-w-prose text-small', blocked ? 'text-candy' : 'text-ash')}>
        {screamStatusText({ state, errorCode, lastTrigger, stopReason })}
      </p>
    </div>
  )
}

/**
 * Summon by Scream control: an ordinary Summon button that ALWAYS works, plus an opt-in microphone toggle
 * that triggers the same action on a clap or shout. The mic is only requested when the toggle is pressed.
 */
export function ScreamButton({ onSummon, durationMs, config, stopOnTrigger, children, disabled, className }: ScreamButtonProps) {
  const scream = useScreamTrigger({ onTrigger: (t) => onSummon(t.kind), durationMs, config, stopOnTrigger })
  return (
    <ScreamControlView
      {...scream}
      onSummonClick={() => onSummon('button')}
      onToggleMic={scream.toggle}
      onRetry={scream.start}
      disabled={disabled}
      className={className}
    >
      {children}
    </ScreamControlView>
  )
}
