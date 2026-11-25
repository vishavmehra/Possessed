import { useEffect, useRef, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import { Chip, Field, Input, RitualLoader, StickerButton } from '@/components/ui'
import { checkText } from '@shared/guardrails'
import { BrandProfile, type SpeakRequest } from '@shared/schemas'
import { spirit, SpiritError, useSpiritStatus } from '@/services/spirit'
import type { SpiritMode } from '@shared/schemas'
import { useReducedMotion } from '@/state/session'
import { plainDashes, reasonLabel } from '../copy'
import type { PreviewState } from './usePreview'

type Answer =
  | { status: 'idle' }
  | { status: 'asking' }
  | { status: 'error'; message: string; issues: string[] }
  | { status: 'done'; mode: SpiritMode; text: string; rewrote: boolean; reasons: string[]; fallbackReason?: string }

const MODE_LABEL: Record<SpiritMode, string> = { live: 'Live spirit', cache: 'Cached', offline: 'Offline spirit' }

/**
 * Sends the UNSAVED draft to the creature as the `brand` of a real spirit.speak call and re-checks what comes back.
 * Nothing is sent until the user presses the button. Without a router the answer comes from the deterministic
 * local spirit and says so: those are written lines, not AI.
 */
export function AskCreature({ preview }: { preview: PreviewState }) {
  const [question, setQuestion] = useState('Is it vegan?')
  const [answer, setAnswer] = useState<Answer>({ status: 'idle' })
  const abort = useRef<AbortController | null>(null)
  const status = useSpiritStatus()
  const reduced = useReducedMotion()
  const answerRef = useRef<HTMLDivElement>(null)
  const { subject, profile, facts, language, getLiveProfile } = preview

  useEffect(() => () => abort.current?.abort(), [])

  // the answer is the point of the button: bring it into view inside whatever scrolls (aside, sheet or page)
  useEffect(() => {
    const el = answerRef.current
    if (!el || (answer.status !== 'done' && answer.status !== 'error')) return
    // inside the mobile sheet the stage is sticky: keep the answer clear of it
    const stage = el.closest('section')?.querySelector<HTMLElement>('[data-stage-primary]')
    el.style.scrollMarginTop = stage && getComputedStyle(stage).position === 'sticky' ? `${stage.offsetHeight + 12}px` : '0px'
    el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  }, [answer.status, reduced])

  const profileOk = profile ? BrandProfile.safeParse(profile).success : false
  const disabledReason = !subject ? 'Summon a creature first' : !profileOk ? 'Name the brand first' : !question.trim() ? 'Type a question first' : undefined

  const ask = async () => {
    // the request carries the draft as it is at this instant, not the deferred copy the live checks run on
    const live = getLiveProfile()
    if (!subject || !live) return
    abort.current?.abort()
    const ac = new AbortController()
    abort.current = ac
    setAnswer({ status: 'asking' })
    const { creature, product } = subject
    const req: SpeakRequest = {
      creature: { name: creature.name, personality: creature.personalityCardId, sliders: creature.sliders, language, catchphrase: creature.catchphrase },
      identity: { category: product.identity.category, productName: product.name, brandGuess: product.identity.brandGuess, likelyUse: product.identity.likelyUse, productFacts: facts.slice(0, 30) },
      history: [],
      message: question.trim(),
      brand: live,
    }
    try {
      const r = await spirit.speak(req, { signal: ac.signal })
      const g = checkText(r.data.text, { facts, brand: live, language, mode: 'reply' })
      setAnswer({ status: 'done', mode: r.mode, text: plainDashes(g.safeText), rewrote: !g.ok || Boolean(r.guardrail), reasons: g.reasons, fallbackReason: r.fallbackReason })
    } catch (e) {
      if (e instanceof SpiritError && e.code === 'ABORTED') return
      if (e instanceof SpiritError && e.code === 'INVALID_INPUT') {
        setAnswer({ status: 'error', message: 'The brand is not complete yet.', issues: (e.details ?? []).map((d) => `${d.path}: ${d.message}`) })
      } else {
        setAnswer({ status: 'error', message: 'The spirit did not answer. Try again in a moment.', issues: [] })
      }
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-slab pt-4">
      <Field label="Ask the creature" hint="Sends this unsaved brand with your question. Nothing leaves the device until you press the button.">
        <Input id="brand-ask" value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !disabledReason && void ask()} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <StickerButton variant="secondary" size="sm" className="coarse:min-h-11" icon={<MessageCircleQuestion strokeWidth={2} />} onClick={() => void ask()} loading={answer.status === 'asking'} loadingLabel="Listening…" disabled={Boolean(disabledReason)} disabledReason={disabledReason}>
          Ask the creature
        </StickerButton>
        {status.routerReachable === false && answer.status !== 'done' && <span className="font-mono text-micro uppercase text-dust">Spirit Router not reachable</span>}
      </div>
      <div ref={answerRef} aria-live="polite" className="min-h-6 scroll-mb-10">
        {answer.status === 'asking' && <RitualLoader size="sm" layout="inline" steps={['Packing the rules', 'Waiting for the creature']} activeStep={1} />}
        {answer.status === 'error' && (
          <div className="flex flex-col gap-1 text-small text-candy">
            <p>{answer.message}</p>
            {answer.issues.length > 0 && <p className="font-mono text-micro">{answer.issues.join(' | ')}</p>}
          </div>
        )}
        {answer.status === 'done' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Chip size="sm" tone={answer.mode === 'offline' ? 'candy' : 'ecto'} variant={answer.mode === 'offline' ? 'outline' : 'soft'} title={answer.fallbackReason ? `Why: ${answer.fallbackReason}` : undefined}>
                {MODE_LABEL[answer.mode]}
              </Chip>
              {answer.rewrote && (
                <Chip size="sm" tone="candy" variant="outline" title={answer.reasons.map(reasonLabel).join(', ') || undefined}>
                  Guardrail rewrote this
                </Chip>
              )}
            </div>
            <p className="rounded-control border border-slab bg-tomb px-3 py-2 text-body text-bone">{answer.text}</p>
            {answer.mode === 'offline' && <p className="text-micro leading-snug text-dust">Local lines, not AI. Start the Spirit Router for live answers.{answer.fallbackReason ? ` (${answer.fallbackReason})` : ''}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
