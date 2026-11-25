import { EMOTIONS } from '../../../shared/schemas'
import type { ReelFormat, ScriptRequest } from '../../../shared/schemas'
import { getPersonality } from '../../../shared/personalities'
import { brandBlock, CORE, DATA_FENCE_NOTE, describeProduct, fence, jsonOnlyReminder, langBlock } from './common'

// 1.1.0: product and brand data fenced as <untrusted_data> (SECURITY-REVIEW finding 7)
export const SCRIPT_PROMPT_VERSION = '1.1.0'

const FORMAT_GUIDE: Record<ReelFormat, string> = {
  roast_battle:
    'ROAST BATTLE: two creatures trade playful roasts about each other\'s personality and shelf life, escalate, one lands a comeback, a verdict and call to action close it. Roast personalities and situations, never real brands or people. With only one creature it roasts itself and "everyone else on the shelf" without naming any real brand.',
  fusion_birth:
    'FUSION BIRTH: lightning over the operating table, the two creatures react, they are stitched together, the new fused creature is named and revealed, call to action. With one creature, something unseen merges with it.',
  product_confession:
    'PRODUCT CONFESSION: the creature whispers harmless confessions to the camera (shelf nerves, ego, secret wishes). At most one confession may state a provided fact, quoted exactly; otherwise say it is not on the label. Ends with a call to action.',
  launch_teaser:
    'LAUNCH TEASER: mystery build-up in the dark, the creature steps into the light, it states only the provided facts (or says details are coming), a countdown, call to action.',
  customer_qa:
    'CUSTOMER Q&A: a shopper question appears on screen, the creature answers ONLY from the provided facts (or says plainly it is not on the label), a light joke about honesty, call to action.',
}

const HOOK_GUIDE = {
  question: 'The hook must be a question that makes people stay.',
  shock: 'The hook must be a startling statement that makes people stay.',
  joke: 'The hook must be a joke that makes people stay.',
} as const

export function buildScriptPrompt(req: ScriptRequest): { system: string; user: string } {
  const n = req.creatures.length
  const schema = `SCHEMA (JSON object):
{
  "title": string, max 60,
  "format": "${req.format}",
  "hookStyle": "${req.hookStyle}",
  "targetDurationSeconds": number between 15 and 30,
  "hook": string, max 140, the opening line (also the dialogue of scene 1),
  "scenes": array of 4 to 7 objects {
    "sceneNumber": integer starting at 1,
    "durationSeconds": number 1..8, the durations of all scenes must add up to targetDurationSeconds,
    "speaker": integer 0..${n - 1} (index of the creature speaking),
    "visualDescription": string, max 200, what the camera sees (renderable: creature, props, lighting),
    "dialogue": string, max 160, spoken line; roughly 2.5 words per second of scene duration at most,
    "emotion": one of ${JSON.stringify(EMOTIONS)},
    "cameraDirection": one of ["static","push_in","pull_out","shake","pan_left","pan_right","whip"],
    "transition": one of ["cut","smoke","glitch","flash","stitch"],
    "onScreenText": string, max 60 (optional)
  },
  "caption": string, max 240, social caption,
  "hashtags": array of at most 6 strings starting with #,
  "callToAction": string, max 70,
  "language": "${req.language}"
}
RULES:
- ${HOOK_GUIDE[req.hookStyle]}
- The creatures are the stars. Keep each creature's personality. The last scene is the call to action.
- Use only the provided facts for anything factual. No health, medical, nutrition, safety, price, performance or competitor claims, no invented specifications.
- Every line must be speakable aloud in the requested language.`

  const creatures = req.creatures.map((c, i) => {
    const p = getPersonality(c.personality)
    return describeProduct(`creature_${i}`, c.name, `${p.name} (${p.tagline})`, c.identity)
  })
  const user = [
    `Write a ${req.format.replace(/_/g, ' ')} reel script. Format guide: ${FORMAT_GUIDE[req.format]}`,
    ...creatures,
    req.brief ? `Creative brief from the owner: ${fence('brief', req.brief, 400)}` : '',
    brandBlock(req.brand),
    jsonOnlyReminder(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: `${CORE}\n${DATA_FENCE_NOTE}\n\n${langBlock(req.language)}\n\nTASK: reel script.\n${schema}`, user }
}
