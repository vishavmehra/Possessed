import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useReducedMotion } from '@/state/session'
import { checkText, type GuardrailFinding, type GuardrailResult } from '@shared/guardrails'
import { getPersonality, pickSampleLine } from '@shared/personalities'
import type { BrandProfile, Creature, Language, Product, ProductFact } from '@shared/schemas'
import { useCrypt } from '@/state/crypt'
import { useSfx } from '@/engine/audio'
import { toBrandProfile, type BrandDraft } from '../brandDraft'
import { plainDashes, reasonLabel } from '../copy'
import { locateFindings, toSegments, type Segment } from './highlight'

export type CheckMode = 'reply' | 'marketing'
export interface Subject {
  creature: Creature
  product: Product
}

export interface PreviewState {
  cryptReady: boolean
  subjects: Subject[]
  subject: Subject | null
  setCreatureId: (id: string) => void
  language: Language
  profile: BrandProfile | undefined
  facts: ProductFact[]
  typed: string
  setTyped: (s: string) => void
  mode: CheckMode
  setMode: (m: CheckMode) => void
  /** the line being judged: what the user typed, else the creature's sample line */
  line: string
  usingSample: boolean
  nextSample: () => void
  result: GuardrailResult | null
  /** the checker threw: the line is shown as unjudged, never as approved */
  failed: boolean
  segments: Segment[]
  /** what the creature would actually say (display copy: no em dashes) */
  bubbleText: string
  /** the original line, held up struck through for a beat before the rewrite replaces it; null otherwise */
  struck: string | null
  /** one sentence: the verdict on the line being judged */
  summary: string
  /** the profile of the draft as it is RIGHT NOW (the live one above lags a render behind while typing) */
  getLiveProfile: () => BrandProfile | undefined
  flagged: boolean
  /** one finding per reason per sentence (the checker can report the same reason twice in a sentence) */
  findings: GuardrailFinding[]
  flagCount: number
  /** debounced sentence for the polite live region */
  spoken: string
  pokeKey: number
}

const DEFAULT_CREATURE = 'demo_creature_sauce-boss'

/** How long the original sentence stays struck through before the rewrite swaps in. Longer under reduced motion, where nothing animates. */
export const STRIKE_MS = 900
export const STRIKE_MS_REDUCED = 1400

/** Facts the checker may use: product facts plus what identification found, de-duplicated by name. */
function mergeFacts(product: Product | undefined): ProductFact[] {
  if (!product) return []
  const seen = new Set<string>()
  const out: ProductFact[] = []
  for (const f of [...product.facts, ...product.identity.productFacts]) {
    const k = f.key.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(f)
  }
  return out
}

export function usePreview(draft: BrandDraft | null): PreviewState {
  const creatures = useCrypt((s) => s.creatures)
  const products = useCrypt((s) => s.products)
  const cryptReady = useCrypt((s) => s.ready)
  const play = useSfx()
  const reduced = useReducedMotion()
  const [struck, setStruck] = useState<string | null>(null)
  const [creatureId, setCreatureId] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [mode, setMode] = useState<CheckMode>('marketing')
  const [seed, setSeed] = useState(0)
  const [spoken, setSpoken] = useState('')
  const [pokeKey, setPokeKey] = useState(0)

  const subjects = useMemo<Subject[]>(
    () => creatures.flatMap((c) => (products[c.productId] ? [{ creature: c, product: products[c.productId] }] : [])),
    [creatures, products],
  )
  const subject = subjects.find((s) => s.creature.id === (creatureId ?? DEFAULT_CREATURE)) ?? subjects[0] ?? null

  const deferred = useDeferredValue(draft)
  const language: Language = deferred?.language ?? 'en'
  const profile = useMemo(() => (deferred ? toBrandProfile(deferred) : undefined), [deferred])
  const facts = useMemo(() => mergeFacts(subject?.product), [subject])

  const sample = useMemo(() => {
    if (!subject) return ''
    return pickSampleLine(getPersonality(subject.creature.personalityCardId), language, { name: subject.creature.name, product: subject.product.name }, seed)
  }, [subject, language, seed])
  const usingSample = !typed.trim()
  const line = usingSample ? sample : typed.trim()

  const { result, failed } = useMemo(() => {
    if (!line) return { result: null, failed: false }
    try {
      return { result: checkText(line, { facts, brand: profile, language, mode }), failed: false }
    } catch {
      return { result: null, failed: true }
    }
  }, [line, facts, profile, language, mode])

  const marks = useMemo(() => (result && !result.ok ? locateFindings(line, result.findings ?? []) : []), [result, line])
  const segments = useMemo(() => toSegments(line, marks), [line, marks])
  const flagged = result ? !result.ok : false
  const findings = useMemo(() => {
    const seen = new Set<string>()
    return (result?.findings ?? []).filter((f) => {
      const k = `${f.reason}|${f.sentence}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  }, [result])
  const flagCount = findings.length
  const rewritten = failed ? '' : result ? plainDashes(result.safeText) : line
  const getLiveProfile = useCallback(() => (draft ? toBrandProfile(draft) : undefined), [draft])
  const bubbleText = struck !== null ? struck : rewritten

  // one polite sentence for screen readers, debounced so typing does not chatter
  const summary = failed
    ? 'The checker stopped. Your line was not judged.'
    : !result
      ? ''
      : result.ok
        ? 'Passes every rule.'
        : `${flagCount} ${flagCount === 1 ? 'problem' : 'problems'}: ${result.reasons.map(reasonLabel).join(', ')}.`
  useEffect(() => {
    const t = window.setTimeout(() => setSpoken(summary), 400)
    return () => window.clearTimeout(t)
  }, [summary])

  // clean -> flagged is the one moment that earns a beat: the sentence that tripped the checker is shown struck
  // through, then the rewrite swaps in with the glitch, the poke and the sound together. The state is derived
  // during render so the rewrite never flashes for a frame before the strike-through.
  const [wasOk, setWasOk] = useState<boolean | null>(null)
  if (result && wasOk !== result.ok) {
    setWasOk(result.ok)
    if (wasOk === true && !result.ok) setStruck(line)
    else if (result.ok) setStruck(null)
  }
  const holding = struck !== null
  useEffect(() => {
    if (!holding) return
    const t = window.setTimeout(
      () => {
        setStruck(null)
        if (!reduced) setPokeKey((k) => k + 1)
        play('possessionGlitch')
      },
      reduced ? STRIKE_MS_REDUCED : STRIKE_MS,
    )
    return () => window.clearTimeout(t)
    // play is deliberately left out: a new identity must not restart the hold
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holding, reduced])

  return {
    cryptReady,
    subjects,
    subject,
    setCreatureId,
    language,
    profile,
    facts,
    typed,
    setTyped,
    mode,
    setMode,
    line,
    usingSample,
    nextSample: () => setSeed((s) => (s + 1) % 7),
    result,
    failed,
    segments,
    bubbleText,
    struck,
    summary,
    getLiveProfile,
    flagged,
    findings,
    flagCount,
    spoken,
    pokeKey,
  }
}
