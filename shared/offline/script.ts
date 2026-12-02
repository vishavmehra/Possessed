/**
 * Offline script: templated ReelScript for all 5 formats x 3 hook styles x 3 languages, 15-30 s.
 * Dialogue quotes product facts only when they are not model inferences; otherwise it says "not on my label".
 * Deterministic: same request => same script. Scene durations always sum to targetDurationSeconds.
 */
import { getPersonality } from '../personalities'
import { ReelScript as ReelScriptSchema } from '../schemas'
import type { Emotion, HookStyle, Language, ReelFormat, ReelScene, ReelScript, ScriptRequest } from '../schemas'
import { portmanteau, signatureWord } from './fuse'
import { makeRng } from './rng'
import { capitalize, fill, fit, hashtagSlug } from './text'

type L3 = Record<Language, string>
const L = (en: string, hinglish: string, hi: string): L3 => ({ en, hinglish, hi })

/** hook per format x style */
const HOOKS: Record<ReelFormat, Record<HookStyle, L3>> = {
  roast_battle: {
    question: L(
      'Who is the most roastable thing on this shelf?',
      'Is shelf par sabse roastable cheez kaun hai?',
      'इस शेल्फ़ पर सबसे ज़्यादा रोस्ट होने लायक कौन है?',
    ),
    shock: L(
      'Two products just started a fight and the shelf is not stopping it.',
      'Do products ne fight shuru kar di aur shelf rok hi nahi rahi.',
      'दो प्रोडक्ट्स में लड़ाई छिड़ गई और शेल्फ़ रोक ही नहीं रही।',
    ),
    joke: L(
      "I'm not saying {b} is boring, but even the barcode yawned.",
      'Main nahi keh raha ki {b} boring hai, par barcode ne bhi jamhai le li.',
      'मैं नहीं कह रहा कि {b} बोरिंग है, पर बारकोड ने भी जम्हाई ले ली।',
    ),
  },
  fusion_birth: {
    question: L(
      'What happens when two products are stitched together?',
      'Do products ko ek saath stitch kar do toh kya hoga?',
      'दो प्रोडक्ट्स को एक साथ सिल दें तो क्या होगा?',
    ),
    shock: L(
      'Lightning just hit the lab and two products became one.',
      'Bijli lab par giri aur do products ek ho gaye.',
      'लैब पर बिजली गिरी और दो प्रोडक्ट्स एक हो गए।',
    ),
    joke: L(
      '{a} and {b} walked into a lab. Only {name} walked out.',
      '{a} aur {b} lab mein gaye. Bahar sirf {name} aaya.',
      '{a} और {b} लैब में गए। बाहर सिर्फ़ {name} आया।',
    ),
  },
  product_confession: {
    question: L(
      'Want to hear what a {pa} really thinks about you?',
      'Sunna chahoge ek {pa} tumhare baare mein kya sochta hai?',
      'सुनना चाहेंगे कि एक {pa} आपके बारे में क्या सोचता है?',
    ),
    shock: L(
      'I have been hiding something from you for a very long time.',
      'Main bahut time se tumse kuch chhupa raha hoon.',
      'मैं बहुत समय से आपसे कुछ छुपा रहा हूँ।',
    ),
    joke: L(
      "Confession: I look this good and I still can't reach the top shelf.",
      'Confession: itna accha dikhta hoon, phir bhi top shelf tak nahi pahunch pata.',
      'कन्फ़ेशन: इतना अच्छा दिखता हूँ, फिर भी ऊपर वाली शेल्फ़ तक नहीं पहुँच पाता।',
    ),
  },
  launch_teaser: {
    question: L('What if your shelf could talk back?', 'Agar tumhari shelf bol padti toh?', 'अगर आपकी शेल्फ़ बोल पड़े तो?'),
    shock: L(
      'Something on this shelf just woke up.',
      'Is shelf par kuch abhi abhi jaag gaya.',
      'इस शेल्फ़ पर कुछ अभी-अभी जाग गया।',
    ),
    joke: L(
      'Coming soon: a {pa} that finally has something to say.',
      'Jald aa raha hai: ek {pa} jiske paas finally kehne ko kuch hai.',
      'जल्द आ रहा है: एक {pa} जिसके पास आख़िरकार कहने को कुछ है।',
    ),
  },
  customer_qa: {
    question: L(
      'Got a question? Ask the {pa} itself.',
      'Koi sawaal hai? Seedha {pa} se pooch lo.',
      'कोई सवाल है? सीधे {pa} से पूछ लें।',
    ),
    shock: L(
      'This {pa} answers questions and it will not guess.',
      'Yeh {pa} sawaalon ke jawaab deta hai aur andaza nahi lagata.',
      'यह {pa} सवालों के जवाब देता है और अंदाज़ा नहीं लगाता।',
    ),
    joke: L(
      "Ask me anything. I've had a lot of time to read my own label.",
      'Kuch bhi pooch lo. Apna label padhne ka mujhe kaafi time mila hai.',
      'कुछ भी पूछ लो। अपना लेबल पढ़ने का मुझे काफ़ी वक़्त मिला है।',
    ),
  },
}

const CTA: L3 = L('Scan the pack. Talk to the product.', 'Pack scan karo. Product se baat karo.', 'पैक स्कैन करो। प्रोडक्ट से बात करो।')
const WATERMARK: L3 = L('Made with Possessed', 'Possessed se bana', 'Possessed से बना')
const NO_FACT: L3 = L(
  "That's not on my label, so I won't guess.",
  'Yeh meri label par nahi hai, toh main andaza nahi lagaunga.',
  'यह मेरे लेबल पर नहीं है, इसलिए मैं अंदाज़ा नहीं लगाऊँगा।',
)

type Camera = ReelScene['cameraDirection']
type Transition = ReelScene['transition']

interface SceneTpl {
  weight: number
  /**
   * 0 = first creature, 1 = second (falls back to 0 when only one creature).
   * 2 = the newborn of a Fusion Birth reel (only meaningful when the request carries a newborn, see `trio`).
   */
  speaker: 0 | 1 | 2
  emotion: Emotion
  camera: Camera
  transition: Transition
  visual: string
  /** 'hook' = use the hook line */
  say: L3 | 'hook'
  /** used instead of `say` when the reel has only one creature */
  saySolo?: L3
  /** used instead of `say` when a line that needs a fact has none (default NO_FACT) */
  noFact?: L3
  /** used instead of `say` when the newborn has a short tagline (<= TAGLINE_SPOKEN chars) */
  sayTagline?: L3
  text?: string
}

interface Ctx {
  a: string
  b: string
  pa: string
  pb: string
  fact: string
  name: string
  tagline: string
  solo: boolean
}

/* ───────────────────────── Fusion Birth: the newborn rides in the brief ───────────────────────── */

/**
 * ScriptRequest has room for two creatures and no field for a third, so a Fusion Birth request carries the newborn as
 * one marker line at the start of `brief` (both parents stay in `creatures`). The Worker prompt, the offline script and
 * the Unleash screen all read it through these two functions. A typed `ScriptRequest.newborn` would replace them.
 */
export interface Newborn {
  name: string
  tagline?: string
  pitch?: string
}
const NEWBORN_PREFIX = 'FUSION NEWBORN '
export const NEWBORN_MARKER_MAX = 330

export function newbornBrief(n: Newborn): string {
  const o: Record<string, string> = { name: fit(n.name, 60) }
  if (n.tagline?.trim()) o.tagline = fit(n.tagline, 100)
  if (n.pitch?.trim()) o.pitch = fit(n.pitch, 140)
  const line = () => NEWBORN_PREFIX + JSON.stringify(o)
  // JSON escaping can grow a line past the budget: drop the pitch, then the tagline, never the name
  if (line().length > NEWBORN_MARKER_MAX) delete o.pitch
  if (line().length > NEWBORN_MARKER_MAX) delete o.tagline
  return line()
}

/** index just past the JSON object that starts at `from`, or -1 (string-aware, so a brace inside a name cannot end it) */
function objectEnd(t: string, from: number): number {
  let depth = 0
  let inString = false
  for (let i = from; i < t.length; i++) {
    const c = t[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** the newborn (or null) and the brief without its marker (whitespace between the marker and the rest may have been collapsed) */
export function parseNewborn(brief: string | undefined): { newborn: Newborn | null; rest: string } {
  const text = brief ?? ''
  if (!text.startsWith(NEWBORN_PREFIX)) return { newborn: null, rest: text }
  const end = objectEnd(text, NEWBORN_PREFIX.length)
  if (end < 0) return { newborn: null, rest: text }
  try {
    const o: unknown = JSON.parse(text.slice(NEWBORN_PREFIX.length, end))
    const r = o && typeof o === 'object' ? (o as Record<string, unknown>) : {}
    const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
    const name = s(r.name)
    if (!name) return { newborn: null, rest: text }
    return { newborn: { name, tagline: s(r.tagline), pitch: s(r.pitch) }, rest: text.slice(end).trim() }
  } catch {
    return { newborn: null, rest: text }
  }
}

/** a tagline this short fits a three-second line; longer ones stay on the pack, not in the mouth */
export const TAGLINE_SPOKEN = 48

export type FusionMode = 'trio' | 'duo' | 'solo'
/**
 * trio: both parents + the newborn (speakers 0, 1 = parents, 2 = newborn).
 * duo:  two creatures and no newborn marker (older callers): the newborn's lines go to creature 0 under a blended name.
 * solo: one creature, which is the newborn; the parents are only named by product ("I used to be a ketchup bottle").
 */
export function fusionModeOf(creatureCount: number, newborn: Newborn | null): FusionMode {
  return creatureCount < 2 ? 'solo' : newborn ? 'trio' : 'duo'
}

const SCENES: Record<ReelFormat, SceneTpl[]> = {
  roast_battle: [
    { weight: 0.16, speaker: 0, emotion: 'smug', camera: 'push_in', transition: 'cut', visual: '{a} centre frame under a hard spotlight, {b} blurred behind', say: 'hook', text: 'ROAST BATTLE' },
    {
      weight: 0.24, speaker: 0, emotion: 'smug', camera: 'static', transition: 'cut', visual: '{a} leans toward camera, pointing at {b}',
      say: L(
        "{b}, you've got the personality of an unlabelled box.",
        '{b}, tumhari personality bina label wale dibbe jaisi hai.',
        '{b}, तुम्हारी पर्सनैलिटी बिना लेबल वाले डिब्बे जैसी है।',
      ),
    },
    {
      weight: 0.22, speaker: 1, emotion: 'anger', camera: 'shake', transition: 'glitch', visual: '{b} snaps back, screen glitches',
      say: L(
        'Says the one who needs a spotlight to be noticed!',
        'Yeh woh bol raha hai jise notice hone ke liye spotlight chahiye!',
        'यह वो बोल रहा है जिसे दिखने के लिए स्पॉटलाइट चाहिए!',
      ),
      saySolo: L(
        'Okay, that one hurt, and I said it myself.',
        'Okay, yeh lag gayi, aur maine khud hi bola.',
        'ठीक है, यह लग गई, और मैंने खुद ही बोला।',
      ),
    },
    {
      weight: 0.22, speaker: 0, emotion: 'laugh', camera: 'whip', transition: 'flash', visual: '{a} laughs, confetti of label scraps',
      say: L('Oof, that landed. Rematch whenever you are ready.', 'Oof, lag gayi. Rematch jab bolo.', 'ऊफ़, सही लगी। जब बोलो, रीमैच।'),
    },
    {
      weight: 0.16, speaker: 1, emotion: 'happy', camera: 'pull_out', transition: 'smoke', visual: 'both creatures side by side, end card',
      say: L('You decide who won. Scan the pack and pick a side.', 'Kaun jeeta, tum decide karo. Pack scan karo aur side chuno.', 'कौन जीता, तुम तय करो। पैक स्कैन करो और अपनी साइड चुनो।'),
      saySolo: CTA,
      text: 'WHO WON?',
    },
  ],
  fusion_birth: [
    { weight: 0.2, speaker: 0, emotion: 'shock', camera: 'push_in', transition: 'flash', visual: 'lightning over the operating table, {a} and {b} strapped in', say: 'hook', text: 'FUSION BIRTH' },
    {
      weight: 0.16, speaker: 1, emotion: 'fear', camera: 'static', transition: 'cut', visual: '{b} eyes the humming machinery',
      say: L(
        'Is the table humming? The table is humming.',
        'Table gungunane lagi hai? Haan, gungunane lagi hai.',
        'क्या टेबल गुनगुना रही है? हाँ, गुनगुना रही है।',
      ),
      saySolo: L(
        'I used to be the {pa}. Then the humming started.',
        'Main pehle ek {pa} tha. Phir gungunana shuru hua.',
        'मैं पहले एक {pa} था। फिर गुनगुनाहट शुरू हुई।',
      ),
    },
    {
      weight: 0.16, speaker: 0, emotion: 'surprise', camera: 'shake', transition: 'glitch', visual: 'sparks pull {a} and {b} together',
      say: L(
        'Is my {pa} fusing with your {pb}? Awkward.',
        'Kya mera {pa} tumhare {pb} se mil raha hai? Awkward.',
        'क्या मेरा {pa} तुम्हारे {pb} से मिल रहा है? अजीब है।',
      ),
      saySolo: L(
        'Then somebody brought in the {pb}. Awkward.',
        'Phir koi ek {pb} le aaya. Awkward.',
        'फिर कोई एक {pb} ले आया। अजीब था।',
      ),
    },
    {
      weight: 0.14, speaker: 1, emotion: 'shock', camera: 'whip', transition: 'flash', visual: 'a hand on the lever, the whole lab flares',
      say: L(
        'Nobody touch the lever. Who touched the lever?',
        'Lever ko haath mat lagana. Kisne chhua?',
        'लीवर को हाथ मत लगाना। किसने छुआ?',
      ),
      saySolo: L(
        'One lever. Lightning. Stitches.',
        'Ek lever. Bijli. Taanke.',
        'एक लीवर। बिजली। टाँके।',
      ),
    },
    {
      weight: 0.18, speaker: 2, emotion: 'happy', camera: 'pull_out', transition: 'stitch', visual: 'the glowing seam stitches shut and {name} sits up on the table',
      say: L(
        'Hello. I am {name}. I have both of your opinions.',
        'Main {name} hoon. Mere paas tum dono ki raay hai.',
        'मैं {name} हूँ। मेरे पास तुम दोनों की राय है।',
      ),
      saySolo: L(
        'Now I am {name}: stitched, sealed, opinionated.',
        'Ab main {name} hoon: stitched, sealed, opinionated.',
        'अब मैं {name} हूँ: सिला, सील और राय वाला।',
      ),
      text: '{name}',
    },
    {
      weight: 0.16, speaker: 2, emotion: 'smug', camera: 'push_in', transition: 'smoke', visual: '{name} poses under the tesla arcs, end card',
      say: L(
        'Fictional, obviously. Stitch your own.',
        'Fictional hai, obviously. Apna stitch karo.',
        'काल्पनिक है, ज़ाहिर है। अपना सिलो।',
      ),
      sayTagline: L('{tagline}', '{tagline}', '{tagline}'),
    },
  ],
  product_confession: [
    { weight: 0.18, speaker: 0, emotion: 'fear', camera: 'push_in', transition: 'smoke', visual: '{a} alone in dim light, whispering to camera', say: 'hook', text: 'CONFESSION' },
    {
      weight: 0.22, speaker: 0, emotion: 'sadness', camera: 'static', transition: 'cut', visual: '{a} looks down, shelf lights flicker',
      say: L(
        'Confession one: I get nervous when someone picks me up.',
        'Confession ek: jab koi mujhe uthata hai toh main nervous ho jaata hoon.',
        'कन्फ़ेशन एक: जब कोई मुझे उठाता है तो मैं नर्वस हो जाता हूँ।',
      ),
    },
    {
      weight: 0.24, speaker: 0, emotion: 'smug', camera: 'push_in', transition: 'cut', visual: '{a} faces camera, a label detail glows',
      say: L('Confession two, and this one is true: {fact}.', 'Confession do, aur yeh sach hai: {fact}.', 'कन्फ़ेशन दो, और यह सच है: {fact}।'),
    },
    {
      weight: 0.2, speaker: 0, emotion: 'happy', camera: 'pan_right', transition: 'flash', visual: '{a} grins as smoke clears',
      say: L(
        'Last confession: I have enjoyed being possessed.',
        'Aakhri confession: possessed hone mein mujhe maza aaya.',
        'आख़िरी कन्फ़ेशन: पॉज़ेस्ड होकर मुझे मज़ा आया।',
      ),
    },
    { weight: 0.16, speaker: 0, emotion: 'smug', camera: 'pull_out', transition: 'smoke', visual: '{a} centred, end card', say: L('Scan me. I have more to confess.', 'Mujhe scan karo. Aur bhi confessions baaki hain.', 'मुझे स्कैन करो। और भी कन्फ़ेशन बाकी हैं।') },
  ],
  launch_teaser: [
    { weight: 0.22, speaker: 0, emotion: 'surprise', camera: 'push_in', transition: 'flash', visual: 'dark shelf, one product glowing', say: 'hook', text: 'COMING SOON' },
    {
      weight: 0.22, speaker: 0, emotion: 'smug', camera: 'static', transition: 'cut', visual: '{a} steps into the light',
      say: L('Introducing {a}, the {pa} with a voice.', 'Introducing {a}, awaaz wala {pa}.', 'पेश है {a}, आवाज़ वाला {pa}।'),
    },
    {
      weight: 0.24, speaker: 0, emotion: 'happy', camera: 'pan_left', transition: 'glitch', visual: '{a} beside floating label details',
      say: L('What I can tell you for sure: {fact}.', 'Jo main pakka bata sakta hoon: {fact}.', 'जो मैं पक्का बता सकता हूँ: {fact}।'),
      noFact: L('The details are still a secret.', 'Details abhi secret hain.', 'डिटेल्स अभी सीक्रेट हैं।'),
    },
    {
      weight: 0.16, speaker: 0, emotion: 'shock', camera: 'shake', transition: 'flash', visual: 'countdown over the shelf',
      say: L('Three, two, one...', 'Teen, do, ek...', 'तीन, दो, एक...'),
      text: '3 · 2 · 1',
    },
    { weight: 0.18, speaker: 0, emotion: 'happy', camera: 'pull_out', transition: 'smoke', visual: '{a} waves, end card', say: L('Scan the pack. Say hello.', 'Pack scan karo. Hello bolo.', 'पैक स्कैन करो। नमस्ते बोलो।') },
  ],
  customer_qa: [
    { weight: 0.16, speaker: 0, emotion: 'happy', camera: 'push_in', transition: 'cut', visual: '{a} centred with a chat bubble forming', say: 'hook', text: 'ASK ME' },
    {
      weight: 0.22, speaker: 1, emotion: 'surprise', camera: 'static', transition: 'cut', visual: 'a question bubble pops over {a}',
      say: L('A shopper asked: {q}', 'Ek shopper ne poocha: {q}', 'एक ग्राहक ने पूछा: {q}'),
      saySolo: L('A shopper asked: {q}', 'Ek shopper ne poocha: {q}', 'एक ग्राहक ने पूछा: {q}'),
    },
    {
      weight: 0.26, speaker: 0, emotion: 'smug', camera: 'push_in', transition: 'cut', visual: '{a} answers calmly, a label detail glows',
      say: L('Here is what I know: {fact}.', 'Mere paas yeh info hai: {fact}.', 'मेरे पास यह जानकारी है: {fact}।'),
    },
    {
      weight: 0.2, speaker: 0, emotion: 'laugh', camera: 'pan_right', transition: 'flash', visual: '{a} chuckles',
      say: L(
        'Honest answers only. Imagine that, from a product.',
        'Sirf honest jawaab. Ek product se aisi ummeed, socho!',
        'सिर्फ़ ईमानदार जवाब। एक प्रोडक्ट से, सोचिए!',
      ),
    },
    { weight: 0.16, speaker: 0, emotion: 'happy', camera: 'pull_out', transition: 'smoke', visual: '{a} waves, end card', say: L('Ask me yourself: scan the pack.', 'Khud pooch lo: pack scan karo.', 'खुद पूछ लो: पैक स्कैन करो।') },
  ],
}

/** exported so the Unleash format cards can be tested against it (card seconds = this + the 2.6 s end card) */
export const TARGET_SECONDS: Record<ReelFormat, number> = {
  roast_battle: 20,
  fusion_birth: 25,
  product_confession: 20,
  launch_teaser: 20,
  customer_qa: 24,
}

const TITLES: Record<ReelFormat, string> = {
  roast_battle: '{a} vs {b}: Roast Battle',
  fusion_birth: 'The Birth of {name}',
  product_confession: "{a}'s Confession",
  launch_teaser: 'Meet {a}',
  customer_qa: 'Ask {a}',
}

const FORMAT_TAG: Record<ReelFormat, string> = {
  roast_battle: 'RoastBattle',
  fusion_birth: 'FusionBirth',
  product_confession: 'ProductConfession',
  launch_teaser: 'LaunchTeaser',
  customer_qa: 'AskTheProduct',
}

const SOLO_RIVAL: L3 = L('everyone else on this shelf', 'is shelf ke baaki sab', 'इस शेल्फ़ के बाकी सब')

/** halves, then fixes the last scene so the sum is exact */
function allocateDurations(weights: number[], total: number): number[] {
  const sumW = weights.reduce((s, w) => s + w, 0)
  const raw = weights.map((w) => Math.max(1.5, Math.round(((w / sumW) * total) * 2) / 2))
  const diff = total - raw.reduce((s, d) => s + d, 0)
  raw[raw.length - 1] = Math.max(1.5, (raw[raw.length - 1] ?? 1.5) + diff)
  // final safety: if rounding pushed the sum off (tiny totals), scale proportionally
  const sum = raw.reduce((s, d) => s + d, 0)
  return Math.abs(sum - total) < 1e-9 ? raw : raw.map((d) => Math.round((d / sum) * total * 100) / 100)
}

const OTHER_PRODUCT: L3 = L('another product', 'ek aur product', 'एक और प्रोडक्ट')

/** the two parents of a fused product, from its category ("ketchup bottle + energy drink") */
function parentsOfCategory(category: string, lang: Language): [string, string] {
  const [x, y] = category.split(/\s+\+\s+/u).map((p) => p.trim()).filter(Boolean)
  return [x ?? category, y ?? OTHER_PRODUCT[lang]]
}

export function offlineScript(req: ScriptRequest): ReelScript {
  const { format, hookStyle, language: lang, creatures, brand } = req
  const first = creatures[0]!
  const second = creatures[1]
  const fusion = format === 'fusion_birth'
  const { newborn } = fusion ? parseNewborn(req.brief) : { newborn: null }
  const mode = fusionModeOf(creatures.length, newborn)
  // one creature on screen and speaking: every format with a single creature, and a Fusion Birth told by the newborn alone
  const solo = fusion ? mode === 'solo' : !second
  const trio = fusion && mode === 'trio'
  const rng = makeRng('script', format, hookStyle, lang, first.name, second?.name ?? '')
  const persona = getPersonality(first.personality)

  let pa = first.identity.productName ?? first.identity.category
  let pb = second ? (second.identity.productName ?? second.identity.category) : ''
  const facts = [...first.identity.productFacts, ...(brand?.facts ?? [])].filter((f) => f.source !== 'model_inference')
  const factText = facts.length ? `${facts[0]!.key}: ${facts[0]!.value}`.replace(/[.!?।]+$/u, '') : ''
  const blended = second ? portmanteau(signatureWord(pa), signatureWord(pb), rng) : first.name
  const fusionName = trio || (fusion && solo) ? (newborn?.name ?? first.name) : blended
  let a = first.name
  let b = second ? second.name : SOLO_RIVAL[lang]
  if (fusion && solo) {
    // the newborn tells it alone: its two parents are only known as products
    ;[pa, pb] = parentsOfCategory(first.identity.category, lang)
    a = capitalize(pa)
    b = capitalize(pb)
  }

  const ctx: Ctx = { a, b, pa, pb, fact: factText, name: fusionName, tagline: newborn?.tagline ?? '', solo }
  const qText = facts.length
    ? L(`what about ${facts[0]!.key}?`, `${facts[0]!.key} ke baare mein kya?`, `${facts[0]!.key} के बारे में क्या?`)[lang]
    : L('what are you for?', 'tum kis kaam ke ho?', 'आप किस काम के हो?')[lang]
  const vars = (): Record<string, string | undefined> => ({
    a: ctx.a, b: ctx.b, pa: ctx.pa, pb: ctx.pb || ctx.pa, name: ctx.name, tagline: ctx.tagline, fact: ctx.fact, q: qText,
  })

  const hookLine = fill(HOOKS[format][hookStyle][lang], vars())
  const tpls = SCENES[format]
  const total = TARGET_SECONDS[format]
  const durations = allocateDurations(tpls.map((t) => t.weight), total)

  const scenes: ReelScene[] = tpls.map((t, i) => {
    let say: L3 | 'hook' = t.say
    if (solo && t.saySolo) say = t.saySolo
    if (t.sayTagline && ctx.tagline && ctx.tagline.length <= TAGLINE_SPOKEN) say = t.sayTagline
    let dialogue = say === 'hook' ? hookLine : fill(say[lang], vars())
    // a fact line with no fact must not state anything: swap in the honest line
    const needsFact = typeof t.say !== 'string' && t.say.en.includes('{fact}')
    if (needsFact && !ctx.fact) dialogue = (t.noFact ?? NO_FACT)[lang]
    const isLast = i === tpls.length - 1
    return {
      sceneNumber: i + 1,
      durationSeconds: durations[i]!,
      // speaker 2 is the newborn: only a three-creature reel has a third face, otherwise creature 0 speaks for it
      speaker: solo ? 0 : t.speaker === 2 && !trio ? 0 : t.speaker,
      visualDescription: fit(fill(t.visual, vars()), 300),
      dialogue: fit(dialogue, 300),
      emotion: t.emotion,
      cameraDirection: t.camera,
      transition: t.transition,
      onScreenText: fit(isLast ? (brand?.name ? brand.name : WATERMARK[lang]) : fill(t.text ?? '', vars()), 80) || undefined,
    }
  })

  const catchphrase = rng.pick(persona.catchphrases[lang])
  const tags = ['Possessed', FORMAT_TAG[format], hashtagSlug(first.name), second ? hashtagSlug(second.name) : '', hashtagSlug(pa), fusion ? hashtagSlug(ctx.name) : '']
    .filter(Boolean)
    .map((t) => `#${t}`)
  const hashtags = [...new Set(tags)].slice(0, 8)

  const script: ReelScript = {
    title: fit(fill(TITLES[format], vars()), 80),
    format,
    hookStyle,
    targetDurationSeconds: total,
    hook: fit(hookLine, 160),
    scenes,
    caption: fit(`${hookLine} ${catchphrase}`, 300),
    hashtags,
    callToAction: fit(CTA[lang], 80),
    language: lang,
  }
  return ReelScriptSchema.parse(script)
}
