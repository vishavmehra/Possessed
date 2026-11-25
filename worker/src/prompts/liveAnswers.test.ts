/**
 * Security regression, docs/_handoff/SECURITY-REVIEW.md finding 14 (the browser trusts live answers).
 *
 * `src/services/spirit.ts` re-guards only offline output, so whatever the Worker returns with `mode: 'live'` reaches
 * the UI as is. These tests pin the Worker side of that contract: every live answer the router returns must
 *   1. parse against its response schema in `shared/schemas.ts`, and
 *   2. contain no text that `checkText` (shared/guardrails) would still flag, in the same context the Worker uses.
 * The model is a mock provider (no network, no keys). What the client must still check is in ./README.md.
 */
import { describe, expect, it } from 'vitest'
import { checkText } from '../../../shared/guardrails/index'
import { AskResponse, FuseResponse, ReelScript, SpeakResponse, spiritEnvelope } from '../../../shared/schemas'
import type { BrandProfile, Language, ProductFact } from '../../../shared/schemas'
import type { Env } from '../env'
import { geminiOk, GEMINI_KEY, harness, MODEL_OK, mockFetch, REQ } from '../testkit'

const env: Env = { GEMINI_API_KEY: GEMINI_KEY }
const CLAIM = 'This cures migraines.'

/** a brand whose banned words rule out every English guardrail hedge ("check" is in all of them) */
const hedgeBanningBrand: BrandProfile = {
  id: 'b-hedge',
  name: 'Quiet Brand',
  tone: 'calm',
  rules: [],
  bannedWords: ['check'],
  facts: [],
  restrictions: [],
  requireHumanApproval: false,
}

async function liveCall(path: string, body: unknown, model: unknown) {
  const { fetchImpl, calls } = mockFetch(() => geminiOk(model))
  const h = harness({ env, deps: { fetchImpl } })
  const res = await h.post(path, body)
  expect(res.status).toBe(200)
  return { json: (await res.json()) as unknown, calls }
}

/** asserts the text would pass the same guardrail check again (what the client would see if it re-guarded) */
function expectClean(text: string, facts: ProductFact[], brand: BrandProfile | undefined, language: Language, mode: 'reply' | 'marketing') {
  const r = checkText(text, { facts, brand, language, mode })
  expect(r.ok, `still flagged (${r.reasons.join(',')}): ${JSON.stringify(text)}`).toBe(true)
}

describe('finding 14: every live answer is schema-valid and guardrail-clean', () => {
  it('/speak: a live medical claim is rewritten and the reply still matches SpeakResponse', async () => {
    const { json } = await liveCall('/speak', REQ.speak, { text: `Darling. ${CLAIM}`, emotion: 'smug' })
    const out = spiritEnvelope(SpeakResponse).parse(json)
    expect(out.meta.mode).toBe('live')
    expect(out.meta.guardrail?.reasons).toContain('medical_claim')
    expectClean(out.data.text, [], undefined, 'en', 'reply')
  })

  it('/ask: a live medical claim is rewritten and the answer still matches AskResponse', async () => {
    const { json } = await liveCall('/ask', REQ.ask, { answer: CLAIM, supportingFacts: [], confidence: 0.9, needsHumanReview: false, emotion: 'smug' })
    const out = spiritEnvelope(AskResponse).parse(json)
    expect(out.meta.mode).toBe('live')
    expect(out.data.needsHumanReview).toBe(true)
    expectClean(out.data.answer, [], undefined, 'en', 'reply')
  })

  it('/fuse: live claims in every concept text are rewritten and the result matches FuseResponse', async () => {
    const m = MODEL_OK.fuse
    const { json } = await liveCall('/fuse', REQ.fuse, { ...m, tagline: CLAIM, pitch: CLAIM, features: [CLAIM, m.features[1], m.features[2]], collaborationReason: CLAIM })
    const out = spiritEnvelope(FuseResponse).parse(json)
    expect(out.meta.mode).toBe('live')
    const c = out.data.concept
    for (const t of [c.name, c.tagline, c.pitch, ...c.features, c.targetBuyer, c.collaborationReason, c.personalityName, c.personalityDescription]) {
      expectClean(t, [], undefined, 'en', 'marketing')
    }
  })

  it('/script: live claims in dialogue, hook, caption and CTA are rewritten and the result matches ReelScript', async () => {
    const m = MODEL_OK.script
    const scenes = m.scenes.map((s) => ({ ...s, dialogue: CLAIM }))
    const { json } = await liveCall('/script', REQ.script, { ...m, hook: CLAIM, caption: CLAIM, callToAction: CLAIM, scenes })
    const out = spiritEnvelope(ReelScript).parse(json)
    expect(out.meta.mode).toBe('live')
    const d = out.data
    for (const t of [d.title, d.hook, d.caption, d.callToAction, ...d.scenes.map((s) => s.dialogue)]) expectClean(t, [], undefined, 'en', 'marketing')
  })

  it('/speak: a live reply the guardrail rewrites stays within the SpeakResponse length limit', async () => {
    // alternating claim / harmless sentences: every claim (10 chars) becomes a hedge sentence (~39 chars)
    const text = 'Cures flu. Oh my. '.repeat(33).trim() // 593 chars, under the 600 limit the parser enforces
    expect(text.length).toBeLessThanOrEqual(600)
    const { json } = await liveCall('/speak', REQ.speak, { text, emotion: 'smug' })
    const parsed = spiritEnvelope(SpeakResponse).safeParse(json)
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 2))).toBe(true)
  })

  it('/ask: a live answer the guardrail rewrites stays within the AskResponse length limit', async () => {
    const answer = 'Cures flu. Oh my. '.repeat(33).trim()
    const { json } = await liveCall('/ask', REQ.ask, { answer, supportingFacts: [], confidence: 0.2, needsHumanReview: true, emotion: 'smug' })
    const parsed = spiritEnvelope(AskResponse).safeParse(json)
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 2))).toBe(true)
  })

  it('/speak: when the brand bans every hedge, a blocked live claim is not returned unchanged', async () => {
    const { json } = await liveCall('/speak', { ...REQ.speak, brand: hedgeBanningBrand }, { text: CLAIM, emotion: 'smug' })
    const parsed = spiritEnvelope(SpeakResponse).safeParse(json)
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.data.text).not.toMatch(/cures migraines/i)
  })

  it('/ask: when the brand bans every hedge, a blocked live claim is not returned unchanged', async () => {
    const { json } = await liveCall('/ask', { ...REQ.ask, brand: hedgeBanningBrand }, { answer: CLAIM, supportingFacts: [], confidence: 0.9, needsHumanReview: false, emotion: 'smug' })
    const parsed = spiritEnvelope(AskResponse).safeParse(json)
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.data.answer).not.toMatch(/cures migraines/i)
  })
})
