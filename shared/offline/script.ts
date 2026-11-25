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
import { fill, fit, hashtagSlug } from './text'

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
      '{a} and {b} walked into a lab. Only one walked out.',
      '{a} aur {b} lab mein gaye. Bahar sirf ek aaya.',
      '{a} और {b} लैब में गए। बाहर सिर्फ़ एक आया।',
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
  /** 0 = first creature, 1 = second (falls back to 0 when only one creature) */
  speaker: 0 | 1
  emotion: Emotion
  camera: Camera
  transition: Transition
  visual: string
  /** 'hook' = use the hook line */
  say: L3 | 'hook'
  /** used instead of `say` when the reel has only one creature */
  saySolo?: L3
  text?: string
}

interface Ctx {
  a: string
  b: string
  pa: string
  pb: string
  fact: string
  name: string
  solo: boolean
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
      weight: 0.18, speaker: 0, emotion: 'fear', camera: 'static', transition: 'cut', visual: '{a} eyes the humming machinery',
      say: L('Wait, why is the table humming?', 'Ruko, yeh table gungunane kyun lagi?', 'रुको, ये टेबल गुनगुना क्यों रही है?'),
    },
    {
      weight: 0.2, speaker: 1, emotion: 'surprise', camera: 'shake', transition: 'glitch', visual: '{b} and {a} pulled together by sparks',
      say: L(
        'Is my {pb} merging with your {pa}? Awkward.',
        'Kya mera {pb} tumhare {pa} se mil raha hai? Awkward.',
        'क्या मेरा {pb} तुम्हारे {pa} से मिल रहा है? अजीब है।',
      ),
      saySolo: L('Is something merging with my {pa}? Awkward.', 'Kya mere {pa} se kuch mil raha hai? Awkward.', 'क्या मेरे {pa} से कुछ मिल रहा है? अजीब है।'),
    },
    {
      weight: 0.24, speaker: 0, emotion: 'happy', camera: 'pull_out', transition: 'stitch', visual: 'glowing seam stitches shut, new creature revealed',
      say: L(
        'Meet {name}: stitched, sealed and ready for the shelf.',
        'Milo {name} se: stitched, sealed aur shelf ke liye ready.',
        'मिलिए {name} से: सिला हुआ, सील और शेल्फ़ के लिए तैयार।',
      ),
      text: '{name}',
    },
    {
      weight: 0.18, speaker: 1, emotion: 'smug', camera: 'static', transition: 'smoke', visual: 'new creature poses, end card',
      say: L('Stitch your own. Scan the pack.', 'Apna khud ka stitch karo. Pack scan karo.', 'अपना खुद का स्टिच करो। पैक स्कैन करो।'),
      saySolo: CTA,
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
    { weight: 0.2, speaker: 0, emotion: 'surprise', camera: 'push_in', transition: 'flash', visual: 'dark shelf, one product glowing', say: 'hook', text: 'COMING SOON' },
    {
      weight: 0.22, speaker: 0, emotion: 'smug', camera: 'static', transition: 'cut', visual: '{a} steps into the light',
      say: L('Introducing {a}, the {pa} with a voice.', 'Introducing {a}, awaaz wala {pa}.', 'पेश है {a}, आवाज़ वाला {pa}।'),
    },
    {
      weight: 0.24, speaker: 0, emotion: 'happy', camera: 'pan_left', transition: 'glitch', visual: '{a} beside floating label details',
      say: L('What I can tell you for sure: {fact}.', 'Jo main pakka bata sakta hoon: {fact}.', 'जो मैं पक्का बता सकता हूँ: {fact}।'),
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

const TARGET_SECONDS: Record<ReelFormat, number> = {
  roast_battle: 20,
  fusion_birth: 22,
  product_confession: 20,
  launch_teaser: 18,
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

export function offlineScript(req: ScriptRequest): ReelScript {
  const { format, hookStyle, language: lang, creatures, brand } = req
  const first = creatures[0]!
  const second = creatures[1]
  const solo = !second
  const rng = makeRng('script', format, hookStyle, lang, first.name, second?.name ?? '')
  const persona = getPersonality(first.personality)

  const pa = first.identity.productName ?? first.identity.category
  const pb = second ? (second.identity.productName ?? second.identity.category) : ''
  const facts = [...first.identity.productFacts, ...(brand?.facts ?? [])].filter((f) => f.source !== 'model_inference')
  const factText = facts.length ? `${facts[0]!.key}: ${facts[0]!.value}`.replace(/[.!?।]+$/u, '') : ''
  const fusionName = second ? portmanteau(signatureWord(pa), signatureWord(pb), rng) : first.name

  const ctx: Ctx = {
    a: first.name,
    b: second ? second.name : SOLO_RIVAL[lang],
    pa,
    pb,
    fact: factText,
    name: fusionName,
    solo,
  }
  const qText = facts.length
    ? L(`what about ${facts[0]!.key}?`, `${facts[0]!.key} ke baare mein kya?`, `${facts[0]!.key} के बारे में क्या?`)[lang]
    : L('what are you for?', 'tum kis kaam ke ho?', 'आप किस काम के हो?')[lang]
  const vars = (): Record<string, string | undefined> => ({
    a: ctx.a, b: ctx.b, pa: ctx.pa, pb: ctx.pb || ctx.pa, name: ctx.name, fact: ctx.fact, q: qText,
  })

  const hookLine = fill(HOOKS[format][hookStyle][lang], vars())
  const tpls = SCENES[format]
  const total = TARGET_SECONDS[format]
  const durations = allocateDurations(tpls.map((t) => t.weight), total)

  const scenes: ReelScene[] = tpls.map((t, i) => {
    let say: L3 | 'hook' = t.say
    if (solo && t.saySolo) say = t.saySolo
    let dialogue = say === 'hook' ? hookLine : fill(say[lang], vars())
    // a fact line with no fact must not state anything: swap in the honest line
    const needsFact = typeof t.say !== 'string' && t.say.en.includes('{fact}')
    if (needsFact && !ctx.fact) dialogue = NO_FACT[lang]
    const isLast = i === tpls.length - 1
    return {
      sceneNumber: i + 1,
      durationSeconds: durations[i]!,
      speaker: solo ? 0 : t.speaker,
      visualDescription: fit(fill(t.visual, vars()), 300),
      dialogue: fit(dialogue, 300),
      emotion: t.emotion,
      cameraDirection: t.camera,
      transition: t.transition,
      onScreenText: fit(isLast ? (brand?.name ? brand.name : WATERMARK[lang]) : fill(t.text ?? '', vars()), 80) || undefined,
    }
  })

  const catchphrase = rng.pick(persona.catchphrases[lang])
  const tags = ['Possessed', FORMAT_TAG[format], hashtagSlug(first.name), second ? hashtagSlug(second.name) : '', hashtagSlug(pa)]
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
