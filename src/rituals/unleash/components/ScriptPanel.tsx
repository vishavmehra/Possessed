/**
 * Right column, Script tab: where the words came from (spirit mode), the three hooks compared before render,
 * then every scene as an editable transcript row (speaker, emotion, time, guard chip, "Hear it").
 */
import { useRef, useSyncExternalStore } from 'react'
import { Check, RotateCcw, Volume2 } from 'lucide-react'
import { motion } from 'motion/react'
import { RadioGroup as RG } from 'radix-ui'
import { HOOK_STYLES, type HookStyle } from '@shared/schemas'
import { Chip, GlitchText, IconButton, Input, Panel, Textarea, WithTooltip } from '@/components/ui'
import { cn } from '@/lib/utils'
import { speakerSlot } from '@/engine/reel'
import { useSpiritStatus } from '@/services/spirit'
import { useReducedMotion } from '@/state/session'
import { duration, ease, stagger } from '@/styles/motion'
import { fmtClock, HOOK_LABEL, LINE_MAX, type LineKey } from '../reelOps'
import type { Unleash } from '../useUnleash'

const subscribeOnline = (cb: () => void) => {
  window.addEventListener('online', cb)
  window.addEventListener('offline', cb)
  return () => {
    window.removeEventListener('online', cb)
    window.removeEventListener('offline', cb)
  }
}
/** the browser's own network flag: lets the offline note show before the first spirit call fails */
export const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)

export function ScriptPanel({ u, current, headingRef }: { u: Unleash; current: number; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const status = useSpiritStatus()
  const online = useOnline()
  const s = u.script
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h2 ref={headingRef} tabIndex={-1} className="font-sans text-heading font-semibold text-bone outline-none">
          Script
        </h2>
        <SpiritChip u={u} />
      </div>

      {u.writeError && u.script && (
        <p role="alert" className="text-small text-candy">
          {u.writeError} Your previous script is still here.
        </p>
      )}

      {u.fixLocked && s && (
        <p className="text-small text-ash">These lines come from Whispers and passed the claim checks. Edits still run through the guardrail.</p>
      )}

      {/* one offline message: once the offline chip explains the script, this note would repeat it */}
      {(status.routerReachable === false || !online) && !HOOK_STYLES.some((h) => u.variants[h]?.status === 'ready' && u.variants[h].mode === 'offline') && (
        <Panel variant="plain" padding="sm" className="border-candy/40 text-small text-ash">
          Offline. The Crypt, demo creatures, previews and exports still work. Scripts use the offline spirit.
        </Panel>
      )}

      {!s && !u.writing && (
        <p className="text-small text-ash">
          Pick a format and press <span className="text-bone">Write the reel</span>. Three hooks arrive side by side; you choose one before anything renders.
        </p>
      )}
      <HookCompare u={u} />
      {s && <SceneList u={u} current={current} />}
      {s && <Extras u={u} />}
    </div>
  )
}

function SpiritChip({ u }: { u: Unleash }) {
  const ready = HOOK_STYLES.map((h) => u.variants[h]).filter((v) => v?.status === 'ready')
  if (ready.length === 0) return null
  const offline = ready.find((v) => v.mode === 'offline')
  if (offline) {
    return (
      <div className="flex flex-col items-start gap-1">
        <Chip tone="candy" variant="solid" size="sm">
          Offline spirit
        </Chip>
        <p className="max-w-[34ch] text-small text-ash">
          {offline.reason === 'rate_limited' ? 'The spirit is busy. ' : offline.reason ? 'The live spirit is unreachable. ' : ''}Template script. Your brief is only used by the live
          spirit.
        </p>
        {offline.reason && (
          <WithTooltip label={`Technical reason: ${offline.reason.replace(/_/g, ' ')}`}>
            <button type="button" className="min-h-11 font-mono text-micro uppercase tracking-label text-dust underline decoration-slab underline-offset-4">
              Why offline?
            </button>
          </WithTooltip>
        )}
      </div>
    )
  }
  const cached = ready.every((v) => v.mode === 'cache')
  return (
    <Chip tone={cached ? 'neutral' : 'ecto'} variant="solid" size="sm">
      {cached ? 'Cached' : 'Live spirit'}
    </Chip>
  )
}

function HookCompare({ u }: { u: Unleash }) {
  const reduced = useReducedMotion()
  const arrow = useRef(false)
  const chosen = u.script?.hookStyle
  return (
    <section aria-labelledby="unleash-hooks-h" className="flex flex-col gap-2.5">
      <h3 id="unleash-hooks-h" className="font-mono text-label uppercase tracking-label text-ash">
        Pick the hook
      </h3>
      <RG.Root
        value={chosen ?? ''}
        onValueChange={(v) => u.chooseHook(v as HookStyle)}
        // native radio pattern: an arrow key moves AND selects (focus alone, by Tab or click, never changes the hook)
        onKeyDownCapture={(e) => (arrow.current = e.key.startsWith('Arrow'))}
        onKeyUpCapture={() => (arrow.current = false)}
        aria-label="Hook"
        className="flex flex-col gap-2"
      >
        {HOOK_STYLES.map((h) => {
          const v = u.variants[h]
          const ok = v?.status === 'ready'
          const enter = reduced ? { opacity: 0 } : { opacity: 0, y: 6 }
          return (
            <div key={h} className="flex items-stretch gap-2">
              <RG.Item
                value={h}
                disabled={!ok || u.stale || u.exp.status === 'running'}
                onFocus={() => {
                  if (arrow.current && ok && chosen !== h) u.chooseHook(h)
                }}
                className={cn(
                  'flex min-h-14 flex-1 items-start gap-3 rounded-sticker border-2 bg-crypt px-3.5 py-3 text-left transition-colors duration-150',
                  'focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-(--color-focus) disabled:cursor-not-allowed',
                  chosen === h ? 'border-violet' : 'border-slab enabled:hover:border-bone/50',
                )}
              >
                <Chip
                  size="sm"
                  tone={chosen === h ? 'violet' : 'neutral'}
                  variant={chosen === h ? 'solid' : 'soft'}
                  icon={chosen === h ? <Check aria-hidden className="size-3.5" strokeWidth={3} /> : undefined}
                  className="shrink-0"
                >
                  {HOOK_LABEL[h]}
                </Chip>
                <span className="min-w-0 flex-1 text-small leading-snug">
                  {ok ? (
                    // dealt in on REAL arrival (keyed on the text), never on a timer
                    <motion.span
                      key={v.data.hook}
                      className="block text-bone"
                      initial={enter}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: duration.card, ease: ease.out, delay: reduced ? 0 : HOOK_STYLES.indexOf(h) * stagger.base }}
                    >
                      {v.data.hook}
                    </motion.span>
                  ) : v?.status === 'error' ? (
                    <span className="text-candy">Could not write this hook.</span>
                  ) : !v ? (
                    <span className="text-dust">Not written yet</span>
                  ) : (
                    <span className="block space-y-1.5" aria-label="Writing this hook">
                      <span className="block h-3 w-11/12 animate-pulse rounded-pill bg-tomb motion-off:animate-none" />
                      <span className="block h-3 w-2/3 animate-pulse rounded-pill bg-tomb motion-off:animate-none" />
                    </span>
                  )}
                </span>
              </RG.Item>
              {v?.status === 'error' && <IconButton label={`Retry the ${HOOK_LABEL[h]} hook`} icon={<RotateCcw strokeWidth={1.75} />} onClick={() => void u.retryHook(h)} />}
            </div>
          )
        })}
      </RG.Root>
      {u.script && (
        <p className="text-small text-ash">
          Only the opening changes between hooks. The rest of the script stays the same. On screen now:{' '}
          <GlitchText className="text-bone" text={HOOK_LABEL[u.script.hookStyle]} />
        </p>
      )}
    </section>
  )
}

function LineEditor({
  value,
  label,
  onCommit,
  disabled,
  lang,
  multiline = true,
  max = LINE_MAX,
}: {
  value: string
  label: string
  onCommit: (text: string) => void
  disabled?: boolean
  lang?: string
  multiline?: boolean
  max?: number
}) {
  const commit = (e: React.FocusEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (e.target.value !== value) onCommit(e.target.value)
  }
  return multiline ? (
    <Textarea key={value} defaultValue={value} aria-label={label} maxLength={max} onBlur={commit} disabled={disabled} lang={lang} rows={2} className="min-h-0 text-small" />
  ) : (
    <Input key={value} defaultValue={value} aria-label={label} maxLength={max} onBlur={commit} disabled={disabled} lang={lang} />
  )
}

function SceneList({ u, current }: { u: Unleash; current: number }) {
  const s = u.script!
  const lang = s.language === 'hi' ? 'hi' : undefined
  const busy = u.exp.status === 'running'
  return (
    <section aria-labelledby="unleash-scenes-h" className="flex flex-col gap-2.5">
      <h3 id="unleash-scenes-h" className="font-mono text-label uppercase tracking-label text-ash">
        Scenes and captions
      </h3>
      <ol className="flex flex-col gap-2">
        {s.scenes.map((sc, i) => {
          const t = u.plan?.timeline.scenes[i]
          const who = u.plan ? u.plan.creatures[speakerSlot(u.plan, sc.speaker)]?.name : sc.speaker === 1 && u.rival ? u.rival.creature.name : u.main.creature.name
          const key: LineKey = `scene:${i}`
          const hearing = u.hearing?.index === i ? u.hearing : null
          return (
            <li
              key={i}
              aria-current={current === i ? 'step' : undefined}
              className={cn('flex flex-col gap-2 rounded-panel border bg-crypt p-3 transition-colors duration-150', current === i ? 'border-violet' : 'border-slab')}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-label text-dust tabular-nums">{String(sc.sceneNumber).padStart(2, '0')}</span>
                <Chip size="sm" tone={sc.speaker === 0 ? 'bone' : 'neutral'}>
                  {who}
                </Chip>
                <span className="flex-1" />
                {t && <span className="shrink-0 font-mono text-micro tabular-nums text-dust">{fmtClock(t.startMs)}</span>}
                <IconButton
                  label={`Hear scene ${sc.sceneNumber}`}
                  icon={<Volume2 strokeWidth={1.75} />}
                  size="md"
                  onClick={() => void u.hear(i)}
                  disabled={!sc.dialogue || hearing?.status === 'generating'}
                />
              </div>
              <p className="-mt-1 font-mono text-micro uppercase tracking-label text-dust">{sc.emotion}</p>
              <LineEditor value={sc.dialogue} label={`Scene ${sc.sceneNumber} line, spoken by ${who}`} onCommit={(x) => u.editLine(key, x)} disabled={busy} lang={lang} />
              {u.rewritten.includes(key) && (
                <Chip size="sm" tone="candy" className="self-start">
                  Guardrail rewrote this line
                </Chip>
              )}
              {hearing && (
                <p role="status" className={cn('font-mono text-micro uppercase tracking-label', hearing.status === 'error' ? 'text-candy' : 'text-ash')}>
                  {hearing.status === 'generating' ? 'Generating voice…' : hearing.label}
                  {hearing.status === 'playing' || hearing.status === 'done'
                    ? u.plan && u.plan.audio.dialogueMode !== 'none'
                      ? ' · The file uses the recorded track'
                      : ' · Not in the export'
                    : ''}
                </p>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Extras({ u }: { u: Unleash }) {
  const s = u.script!
  const busy = u.exp.status === 'running'
  const lang = s.language === 'hi' ? 'hi' : undefined
  return (
    <section aria-labelledby="unleash-post-h" className="flex flex-col gap-4">
      <h3 id="unleash-post-h" className="font-mono text-label uppercase tracking-label text-ash">
        Post copy
      </h3>
      <div className="flex flex-col gap-2">
        <span className="text-small font-medium text-bone">Caption</span>
        <LineEditor value={s.caption} label="Caption" onCommit={(x) => u.editLine('caption', x)} disabled={busy} lang={lang} />
        {u.rewritten.includes('caption') && (
          <Chip size="sm" tone="candy" className="self-start">
            Guardrail rewrote this line
          </Chip>
        )}
        {s.hashtags.length > 0 && (
          <ul aria-label="Hashtags" className="flex flex-wrap gap-1.5">
            {s.hashtags.map((h) => (
              <li key={h}>
                <Chip size="sm">{h}</Chip>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-small font-medium text-bone">Call to action on the end card</span>
        <LineEditor value={s.callToAction} label="Call to action" onCommit={(x) => u.editLine('cta', x)} disabled={busy} multiline={false} max={80} lang={lang} />
        {u.rewritten.includes('cta') && (
          <Chip size="sm" tone="candy" className="self-start">
            Guardrail rewrote this line
          </Chip>
        )}
      </div>
    </section>
  )
}
