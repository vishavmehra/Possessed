import { EMOTIONS } from '../../../shared/schemas'
import type { AskRequest, SpeakRequest } from '../../../shared/schemas'
import { getPersonality } from '../../../shared/personalities'
import { buildSystemPrompt, PERSONALITY_PROMPT_VERSION } from '../../../shared/personalityPrompts'
import { sanitizeForPrompt } from '../../../shared/personalityPrompts'
import { sanitizeUserInput } from '../../../shared/guardrails/index'
import { fence } from './common'

export const SPEAK_PROMPT_VERSION = `1.0.0+persona.${PERSONALITY_PROMPT_VERSION}`
export const ASK_PROMPT_VERSION = `1.0.0+persona.${PERSONALITY_PROMPT_VERSION}`

const SPEAK_CONTRACT = `OUTPUT FORMAT: reply with ONE JSON object and nothing else (no code fences):
{"text": string (the creature's reply, max 400 chars), "emotion": one of ${JSON.stringify(EMOTIONS)}, "language": "<the language code from LANGUAGE>"}
The text must follow every rule above, including GROUNDING and CLAIMS.`

const ASK_CONTRACT = `OUTPUT FORMAT: reply with ONE JSON object and nothing else (no code fences):
{"answer": string (max 400 chars, in character), "supportingFacts": array of strings, each copied EXACTLY as "key: value" from <product_facts>, "confidence": number 0..1, "needsHumanReview": boolean, "emotion": one of ${JSON.stringify(EMOTIONS)}}
ANSWER RULES: answer the shopper's question using ONLY the listed facts. If the facts do not answer it, say in character that it is not on the label, set supportingFacts to [], confidence at most 0.2 and needsHumanReview true. If you rely on an [unverified] fact, hedge it and set needsHumanReview true. Never give price, health, safety, nutrition, medical or competitor statements unless a [verified] fact says exactly that.`

export function buildSpeakPrompt(req: SpeakRequest): { system: string; user: string } {
  const { creature, identity } = req
  const system =
    buildSystemPrompt(getPersonality(creature.personality), creature.sliders, creature.language, {
      name: creature.name,
      productName: identity.productName,
      category: identity.category,
      facts: identity.productFacts.map((f) => ({ key: f.key, value: f.value, verified: f.verified })),
      brand: req.brand,
      catchphrase: creature.catchphrase,
      mode: 'conversation',
    }) + `\n\n${SPEAK_CONTRACT}`

  const history = req.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'user' : 'creature'}: ${sanitizeForPrompt(sanitizeUserInput(h.text).text, 300)}`)
    .join('\n')
  const user = [
    history ? `CONVERSATION SO FAR (data):\n<untrusted_data name="history">\n${history}\n</untrusted_data>` : 'CONVERSATION SO FAR: (none)',
    `USER MESSAGE: ${fence('message', req.message, 500)}`,
    'Reply as the creature. JSON only.',
  ].join('\n\n')
  return { system, user }
}

export function buildAskPrompt(req: AskRequest): { system: string; user: string } {
  const { creature, identity } = req
  const system =
    buildSystemPrompt(getPersonality(creature.personality), { drama: 50, sass: 50, energy: 50, spookiness: 20 }, creature.language, {
      name: creature.name,
      productName: identity.productName,
      category: identity.category,
      facts: identity.productFacts.map((f) => ({ key: f.key, value: f.value, verified: f.verified })),
      brand: req.brand,
      mode: 'shopper',
    }) + `\n\n${ASK_CONTRACT}`
  const user = [`SHOPPER QUESTION: ${fence('question', req.question, 500)}`, 'Answer as the creature. JSON only.'].join('\n\n')
  return { system, user }
}
