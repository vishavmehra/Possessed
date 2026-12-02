import { EMOTIONS } from '../../../shared/schemas'
import type { ReelFormat, ScriptRequest } from '../../../shared/schemas'
import { getPersonality } from '../../../shared/personalities'
import { parseNewborn, TAGLINE_SPOKEN } from '../../../shared/offline/script'
import { brandBlock, CORE, DATA_FENCE_NOTE, describeProduct, fence, jsonOnlyReminder, langBlock } from './common'

// 1.1.0: product and brand data fenced as <untrusted_data> (SECURITY-REVIEW finding 7)
// 1.2.0: Fusion Birth gets its own cast (parents + newborn), structure and honesty rules; Launch Teaser is finished
export const SCRIPT_PROMPT_VERSION = '1.2.0'

const FORMAT_GUIDE: Record<ReelFormat, string> = {
  roast_battle:
    'ROAST BATTLE: two creatures trade playful roasts about each other\'s personality and shelf life, escalate, one lands a comeback, a verdict and call to action close it. Roast personalities and situations, never real brands or people. With only one creature it roasts itself and "everyone else on the shelf" without naming any real brand.',
  fusion_birth:
    'FUSION BIRTH: the Frankenstein story of two products. Lightning over the operating table, the two parents react (nervous banter, someone touches the lever), the seam stitches shut, the newborn fused creature speaks its first lines in its own voice, call to action. See FUSION CAST below.',
  product_confession:
    'PRODUCT CONFESSION: the creature whispers harmless confessions to the camera (shelf nerves, ego, secret wishes). At most one confession may state a provided fact, quoted exactly; otherwise say it is not on the label. Ends with a call to action.',
  launch_teaser:
    'LAUNCH TEASER: mystery build-up in the dark, the creature steps into the light and introduces itself, it states only the provided facts (or says plainly that details are coming), a short countdown, call to action. Never announce a date, a price or availability.',
  customer_qa:
    'CUSTOMER Q&A: a shopper question appears on screen, the creature answers ONLY from the provided facts (or says plainly it is not on the label), a light joke about honesty, call to action.',
}

const HOOK_GUIDE = {
  question: 'The hook must be a question that makes people stay.',
  shock: 'The hook must be a startling statement that makes people stay.',
  joke: 'The hook must be a joke that makes people stay.',
} as const

/** the creature list a Fusion Birth request carries (parents or the lone newborn) and its marker, read from the brief */
const fusionOf = (req: ScriptRequest) => {
  const parsed = req.format === 'fusion_birth' ? parseNewborn(req.brief) : { newborn: null, rest: req.brief ?? '' }
  return { newborn: parsed.newborn, brief: parsed.rest, withParents: !!parsed.newborn && req.creatures.length === 2 }
}

/** how many speakers a script may use: a Fusion Birth with both parents has a third, the newborn (speaker 2) */
export const speakerCount = (req: ScriptRequest): number => (fusionOf(req).withParents ? 3 : req.creatures.length)

const fusionCast = (req: ScriptRequest): string => {
  const f = fusionOf(req)
  if (req.format !== 'fusion_birth') return ''
  const honesty =
    'The newborn is a FICTIONAL concept created in a lab, not a product on sale: never say it is available, never give a price, never state facts, ingredients, health or performance claims about it or its parents.'
  if (f.withParents) {
    return [
      `FUSION CAST: speaker 0 is creature_0 and speaker 1 is creature_1, the two parents strapped to the operating table. Speaker 2 is the NEWBORN (see the newborn block): it exists only after the seam closes.`,
      `FUSION STRUCTURE: the opening scenes are parents only (speaker 0 or 1): lightning, nervous banter, someone touches the lever. The newborn's first scene is never scene 1: that scene has speaker 2 and "transition": "stitch", and its line is the newborn's first words, in its own voice, as something made of both parents (use the newborn's name). Every scene after it is speaker 2. Use "flash" for lightning moments, never "stitch" anywhere else. The last scene is the newborn's call to action. The hook is spoken by a parent. Keep every line to about 10 words or fewer.`,
      f.newborn?.tagline && f.newborn.tagline.length <= TAGLINE_SPOKEN ? 'The newborn tagline is short enough to be spoken: the last scene may say it word for word.' : 'Do not speak the newborn tagline aloud: it is for the pack, not for the mouth.',
      honesty,
    ].join('\n')
  }
  return [
    'FUSION CAST: creature_0 is the NEWBORN itself, the only speaker (speaker 0 in every scene). It tells its own origin as a flashback: it used to be one product, another product was brought in, someone touched the lever, lightning, stitches, and now it is the newborn. Name the two parent PRODUCTS only by their product category, as written in its product line (the category joins them with a plus sign). The reveal scene has "transition": "stitch".',
    honesty,
  ].join('\n')
}

export function buildScriptPrompt(req: ScriptRequest): { system: string; user: string } {
  const n = speakerCount(req)
  const f = fusionOf(req)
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
    "speaker": integer 0..${n - 1} (who is speaking: ${n === 3 ? 'creature_0, creature_1 or the newborn as 2' : 'the index of the creature speaking'}),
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
${fusionCast(req)}
- Use only the provided facts for anything factual. No health, medical, nutrition, safety, price, performance or competitor claims, no invented specifications.
- Every line must be speakable aloud in the requested language.`

  const creatures = req.creatures.map((c, i) => {
    const p = getPersonality(c.personality)
    return describeProduct(`creature_${i}`, c.name, `${p.name} (${p.tagline})`, c.identity)
  })
  const user = [
    `Write a ${req.format.replace(/_/g, ' ')} reel script. Format guide: ${FORMAT_GUIDE[req.format]}`,
    ...creatures,
    f.newborn
      ? `The newborn: ${fence('newborn', [`name: ${f.newborn.name}`, f.newborn.tagline && `tagline: ${f.newborn.tagline}`, f.newborn.pitch && `pitch: ${f.newborn.pitch}`].filter(Boolean).join('; '), 320)}`
      : '',
    f.brief ? `Creative brief from the owner: ${fence('brief', f.brief, 400)}` : '',
    brandBlock(req.brand),
    jsonOnlyReminder(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: `${CORE}\n${DATA_FENCE_NOTE}\n\n${langBlock(req.language)}\n\nTASK: reel script.\n${schema}`, user }
}
