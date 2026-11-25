import { PERSONALITY_IDS } from '../../../shared/schemas'
import type { FuseRequest } from '../../../shared/schemas'
import { getPersonality } from '../../../shared/personalities'
import { brandBlock, CORE, DATA_FENCE_NOTE, describeProduct, jsonOnlyReminder, langBlock } from './common'

// 1.1.0: product and brand data fenced as <untrusted_data> (SECURITY-REVIEW finding 7)
export const FUSE_PROMPT_VERSION = '1.1.0'

const SCHEMA = `SCHEMA (JSON object):
{
  "name": string, max 40, a pun or portmanteau of the two parents,
  "tagline": string, max 100,
  "pitch": string, max 220, one sentence,
  "features": array of EXACTLY 3 strings, each max 140: playful concept features that draw on BOTH parents. No specifications, numbers or claims,
  "targetBuyer": string, max 160,
  "priceBand": one of "Budget-friendly" | "Mid-range" | "Premium" (a concept tier, never a number or currency),
  "collaborationReason": string, max 320, why these two products make sense together,
  "personalityName": string, max 40, a blend of the two personalities,
  "personalityDescription": string, max 240,
  "personalityCardId": one of ${JSON.stringify(PERSONALITY_IDS)}, the preset closest to the blended personality,
  "cutHint": {"aRegion": "top" | "bottom" | "left" | "right", "proportionA": number 0.3..0.7}
}
RULES:
- Both parents must contribute recognisable traits; the result is one coherent new creature, not two descriptions side by side. Neither parent is erased.
- cutHint says which half of the child's body comes from parent A and what share of the body it takes (parent B gets the rest).
- This is a creative CONCEPT, not a real product. Never claim it exists, is for sale, or has any health, safety, nutrition, performance, price or competitor claim. Do not invent specifications.
- Use only the parents' facts if you mention a fact at all.`

export function buildFusePrompt(req: FuseRequest): { system: string; user: string } {
  const pa = getPersonality(req.a.personality)
  const pb = getPersonality(req.b.personality)
  const user = [
    'Fuse these two possessed products into one new creature and product concept.',
    describeProduct('parent_a', req.a.name, `${pa.name} (${pa.tagline})`, req.a.identity),
    describeProduct('parent_b', req.b.name, `${pb.name} (${pb.tagline})`, req.b.identity),
    brandBlock(req.brand),
    jsonOnlyReminder(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: `${CORE}\n${DATA_FENCE_NOTE}\n\n${langBlock('en')}\n\nTASK: product fusion.\n${SCHEMA}`, user }
}
