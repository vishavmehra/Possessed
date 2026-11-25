import { useRef, useState, type ReactNode } from 'react'
import { MoonStar, RotateCcw, ClipboardPaste } from 'lucide-react'
import { Panel } from '@/components/ui/Panel'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { StickerButton } from '@/components/ui/StickerButton'
import { Chip } from '@/components/ui/Chip'
import { cn } from '@/lib/utils'
import {
  GhostLight,
  GhostLightItem,
  OuijaPrompt,
  ScreamButton,
  ScreamControlView,
  type GhostLightHandle,
  type IlluminateSource,
  type ScreamControlViewProps,
  type SummonSource,
} from '@/components/interactions'

/** Sandbox for the three signature interactions. Every state is reachable here without a microphone. */

function Section({ title, description, children }: { title: string; description: ReactNode; children: ReactNode }) {
  return (
    <Panel as="section" padding="lg" className="flex flex-col gap-6">
      <SectionHeading level={2} size="heading" title={title} description={description} />
      {children}
    </Panel>
  )
}

// ───────────── 1. Summon by Scream ─────────────

const NOOP = () => undefined
const BASE: ScreamControlViewProps = {
  state: 'idle',
  supported: true,
  rmsDb: -60,
  peakDb: -60,
  floorDb: -60,
  thresholdDb: -26,
  remainingMs: 0,
  errorCode: null,
  stopReason: null,
  lastTrigger: null,
  onSummonClick: NOOP,
  onToggleMic: NOOP,
  onRetry: NOOP,
}
const GALLERY: { title: string; props: Partial<ScreamControlViewProps> }[] = [
  { title: 'idle', props: {} },
  { title: 'requesting', props: { state: 'requesting', remainingMs: 20000 } },
  { title: 'listening', props: { state: 'listening', rmsDb: -33, peakDb: -27, floorDb: -57, remainingMs: 14000 } },
  { title: 'denied', props: { state: 'denied', errorCode: 'permission-denied', stopReason: 'error' } },
  { title: 'unsupported (no mic)', props: { state: 'unsupported', errorCode: 'no-device', stopReason: 'error' } },
  { title: 'unsupported (no API)', props: { state: 'unsupported', supported: false, errorCode: 'insecure-context' } },
  { title: 'triggered', props: { state: 'triggered', stopReason: 'triggered', lastTrigger: { kind: 'clap', t: 0, rmsDb: -18, peakDb: -7, floorDb: -57 } } },
]

function ScreamSection() {
  const [counts, setCounts] = useState<Record<SummonSource, number>>({ button: 0, clap: 0, shout: 0 })
  const [sensitivity, setSensitivity] = useState(0)
  return (
    <Section
      title="Summon by Scream"
      description="An ordinary Summon button that always works, plus an opt-in microphone toggle. The mic is asked for only when you press it, listens for at most 20 seconds, never records, and turns itself off on trigger, timeout, hidden tab and unmount."
    >
      <ScreamButton
        config={{ sensitivityDb: sensitivity }}
        onSummon={(source) => setCounts((c) => ({ ...c, [source]: c[source] + 1 }))}
      >
        Summon
      </ScreamButton>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-3 font-mono text-label uppercase tracking-label text-ash">
          Sensitivity
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={-sensitivity}
            onChange={(e) => setSensitivity(-Number(e.target.value))}
            className="accent-ecto"
            aria-valuetext={`${sensitivity <= 0 ? 'more' : 'less'} sensitive by ${Math.abs(sensitivity)} decibels`}
          />
          <span className="tabular-nums text-bone">{sensitivity > 0 ? '+' : ''}{sensitivity} dB</span>
        </label>
        <Chip tone="neutral">Button x{counts.button}</Chip>
        <Chip tone="neutral">Clap x{counts.clap}</Chip>
        <Chip tone="neutral">Shout x{counts.shout}</Chip>
      </div>
      <details className="group">
        <summary className="cursor-pointer font-mono text-label uppercase tracking-label text-ash outline-none focus-visible:text-ecto">
          State gallery (static props, no microphone involved)
        </summary>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {GALLERY.map((g) => (
            <Panel key={g.title} variant="inset" padding="sm" annotation={g.title} className="pt-6">
              <ScreamControlView {...BASE} {...g.props} />
            </Panel>
          ))}
        </div>
      </details>
    </Section>
  )
}

// ───────────── 2. Ghost Light ─────────────

const SLEEPERS = [
  { id: 'mug', label: 'Grandpa Mug', color: 'fill-candy', line: 'Five more minutes...' },
  { id: 'can', label: 'Hype Can', color: 'fill-ecto', line: 'WHO TURNED ON THE LIGHT' },
  { id: 'lamp', label: 'Shy Lamp', color: 'fill-bone', line: 'Oh. Oh no. You can see me.' },
  { id: 'shoe', label: 'Gym Sneaker', color: 'fill-violet', line: 'Skipping leg day. Again.' },
  { id: 'jar', label: 'Cursed Jar', color: 'fill-blood', line: 'You should not have come.' },
]

function Sleeper({ color, awake, line }: { color: string; awake: boolean; line: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <svg viewBox="0 0 80 90" className="w-16 sm:w-24" role="img" aria-label={awake ? 'awake creature' : 'sleeping creature'}>
        <path d="M10,86 V38 C10,16 24,6 40,6 C56,6 70,16 70,38 V86 L58,78 L49,86 L40,78 L31,86 L22,78 Z" className={cn(color, 'stroke-ink')} strokeWidth={3} strokeLinejoin="round" />
        {awake ? (
          <g className="fill-void">
            <circle cx={30} cy={38} r={7} className="fill-bone stroke-ink" strokeWidth={2} />
            <circle cx={50} cy={38} r={7} className="fill-bone stroke-ink" strokeWidth={2} />
            <circle cx={31.5} cy={39} r={3} />
            <circle cx={51.5} cy={39} r={3} />
            <ellipse cx={40} cy={58} rx={6} ry={4.5} />
          </g>
        ) : (
          <g className="stroke-ink" strokeWidth={3} strokeLinecap="round" fill="none">
            <path d="M23,40 Q30,45 37,40" />
            <path d="M43,40 Q50,45 57,40" />
            <path d="M34,58 H46" />
          </g>
        )}
      </svg>
      <p className="min-h-5 text-center font-sans text-small text-bone">{awake ? `"${line}"` : <span className="text-dust">zzz</span>}</p>
    </div>
  )
}

function GhostLightSection() {
  const ref = useRef<GhostLightHandle>(null)
  const [forceStatic, setForceStatic] = useState(false)
  const [log, setLog] = useState<Record<IlluminateSource, number>>({ light: 0, keyboard: 0, button: 0 })
  const total = log.light + log.keyboard + log.button
  return (
    <Section
      title="Ghost Light"
      description="Move the pointer (or drag a finger) to shine the torch. The creatures are real DOM underneath: Tab to one for its Wake button, or focus the crypt and use the arrow keys, then Enter."
    >
      <div className="flex flex-wrap items-center gap-3">
        <StickerButton
          variant="secondary"
          icon={<RotateCcw strokeWidth={2} />}
          onClick={() => {
            ref.current?.reset()
            setLog({ light: 0, keyboard: 0, button: 0 })
          }}
        >
          Put them back to sleep
        </StickerButton>
        <Chip pressed={forceStatic} onClick={() => setForceStatic((v) => !v)}>
          Static reveal (reduced motion)
        </Chip>
        <Chip tone="violet">
          Woken: {total} (light {log.light}, keyboard {log.keyboard}, button {log.button})
        </Chip>
      </div>
      <GhostLight
        ref={ref}
        label="Demo crypt"
        staticReveal={forceStatic}
        onIlluminate={(_id, source) => setLog((l) => ({ ...l, [source]: l[source] + 1 }))}
        className="min-h-72 rounded-panel border-[3px] border-bone bg-crypt"
      >
        <div className="grid grid-cols-3 gap-x-2 gap-y-8 p-4 pt-8 sm:gap-x-4 sm:p-6 sm:pt-10 lg:grid-cols-5">
          {SLEEPERS.map((s) => (
            <GhostLightItem key={s.id} id={s.id} label={s.label} className="mx-auto flex w-24 flex-col items-center gap-2 pb-12 sm:w-32 sm:gap-3">
              {({ awake }) => (
                <>
                  <Sleeper color={s.color} awake={awake} line={s.line} />
                  <span className="font-mono text-label uppercase tracking-label text-ash">{s.label}</span>
                </>
              )}
            </GhostLightItem>
          ))}
        </div>
      </GhostLight>
    </Section>
  )
}

// ───────────── 3. Ouija Prompt ─────────────

const LONG_BRIEF = 'make a roast battle between the grandpa mug and the hype can, then end it with goodbye'

function OuijaSection() {
  const [brief, setBrief] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const [forceStatic, setForceStatic] = useState(false)
  return (
    <Section
      title="Ouija Prompt"
      description="The text field is a normal textarea: type, paste, delete, select all. The planchette just follows it. Say yes, no or goodbye and it points at the corner."
    >
      <div className="flex flex-wrap items-center gap-3">
        <StickerButton variant="secondary" size="sm" icon={<ClipboardPaste strokeWidth={2} />} onClick={() => setBrief(LONG_BRIEF)}>
          Paste a long brief
        </StickerButton>
        <StickerButton variant="ghost" size="sm" onClick={() => setBrief('')}>
          Clear
        </StickerButton>
        <Chip pressed={forceStatic} icon={<MoonStar />} onClick={() => setForceStatic((v) => !v)}>
          Planchette jumps (reduced motion)
        </Chip>
      </div>
      <OuijaPrompt value={brief} onChange={setBrief} onSubmit={setSent} staticBoard={forceStatic} />
      <p role="status" className="font-mono text-label uppercase tracking-label text-ash">
        {sent === null ? 'Nothing sent yet.' : `Sent ${sent.length} characters: "${sent.length > 60 ? `${sent.slice(0, 60)}...` : sent}"`}
      </p>
    </Section>
  )
}

export default function InteractionsLabPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 md:px-8">
      <SectionHeading
        level={1}
        title="Signature interactions"
        description="Summon by Scream, Ghost Light and the Ouija Prompt. Sandbox only: the Crypt, Summon and Unleash screens consume these components."
      />
      <ScreamSection />
      <GhostLightSection />
      <OuijaSection />
    </div>
  )
}
