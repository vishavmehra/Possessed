/**
 * The Whispers sample on the Entrance. It is NOT typed in: it is what the real Whispers engine (@shared/whispers) says
 * about the hand-written demo questions (src/data/demoWhispers.ts) for the Demo Crypt ketchup, the same numbers
 * /whispers?data=demo shows. Everything derived from it is shown with a Demo tag.
 *
 * Loaded with a dynamic import only when the band nears the viewport (the lexicon and engine are not first-paint code).
 */
import { createWhisperReader, whisperFacts } from '@shared/whispers'
import { DEMO_PRODUCTS } from '@/data/demoCrypt'
import { DEMO_WHISPERS } from '@/data/demoWhispers'
import { noDash } from './noDash'

/** The product the story is told about (a Demo Crypt product id). */
export const SAMPLE_PRODUCT_ID = 'demo_sauce-boss'

export interface SampleBar {
  id: string
  label: string
  count: number
  /** no verified product fact answers this topic */
  gap: boolean
}

export interface SampleQuestion {
  text: string
  lang: 'en' | 'hi' | 'hi-Latn'
}

export interface SampleFix {
  kind: 'label' | 'product_page' | 'marketing'
  /** the engine's advice sentence (its "Evidence:" tail is dropped: the headline already carries the count) */
  advice: string
}

export interface WhisperSample {
  /** every question in the demo wall (all products) */
  wallTotal: number
  /** questions about the sample product */
  questions: number
  /** the engine's own headline for the biggest information gap, with engine punctuation scrubbed of dashes */
  headline: string
  support: string
  gapCount: number
  /** up to two real example questions behind the headline, with the language tag for the lang attribute */
  examples: SampleQuestion[]
  bars: SampleBar[]
  fixes: SampleFix[]
}

const LANG_ATTR = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' } as const
const langOf = (text: string, behind: ReadonlyArray<{ question: string; language: keyof typeof LANG_ATTR }>): SampleQuestion['lang'] =>
  LANG_ATTR[behind.find((q) => q.question === text)?.language ?? 'en']

export function buildWhisperSample(): WhisperSample | null {
  const reader = createWhisperReader(DEMO_WHISPERS, whisperFacts(DEMO_PRODUCTS))
  const ins = reader.insights(SAMPLE_PRODUCT_ID)
  const gap = ins.gaps[0]
  if (!gap || ins.totals.questions === 0) return null
  const gapTopics = new Set(ins.gaps.map((g) => g.topicId))
  const behind = reader.questionsForEvidence({ topicId: gap.topicId, productId: SAMPLE_PRODUCT_ID })
  const seen = new Set<string>()
  const fixes: SampleFix[] = []
  // one suggestion per kind, for the biggest gap only: the three places a brand can act
  for (const s of ins.suggestions) {
    if (s.topicId !== gap.topicId || seen.has(s.kind)) continue
    seen.add(s.kind)
    fixes.push({ kind: s.kind, advice: noDash(s.body.split(' Evidence:')[0] ?? s.body) })
  }
  return {
    wallTotal: reader.total,
    questions: ins.totals.questions,
    headline: noDash(gap.headline),
    support: noDash(gap.detail),
    gapCount: gap.count,
    examples: gap.examples.slice(0, 2).map((text) => ({ text, lang: langOf(text, behind) })),
    bars: ins.topics.slice(0, 5).map((t) => ({ id: t.id, label: t.label, count: t.count, gap: gapTopics.has(t.id) })),
    fixes,
  }
}
