/**
 * Product Graveyard (F49): discontinued products return as translucent ghosts and tell their history.
 *
 * Every product here is INVENTED. None of them ever existed or was sold; the UI must show GRAVEYARD_NOTICE
 * (or an equivalent "fictional" stamp) next to each ghost because `isFictional` is always true.
 * Memoirs are fictional backstory in the ghost's voice, never product history or product facts.
 *
 * Copy rules: no medical, health, nutrition, safety, performance, price or competitor claims; no real brands,
 * people or places; no em dashes. graveyard.test.ts runs every string through shared/guardrails checkText.
 *
 * Shared code: relative imports only, no DOM APIs.
 */
import { z } from 'zod'
import { PersonalityId } from '../schemas'
import type { Language } from '../schemas'

/* ---------- Schema ---------- */

/** Lines must be shorter than this (memoir, cause of death, epitaph). */
export const GRAVEYARD_LINE_LIMIT = 140
export const MEMOIR_MIN_LINES = 3
export const MEMOIR_MAX_LINES = 5

/** Non-empty, no leading or trailing whitespace, under GRAVEYARD_LINE_LIMIT characters. */
const GhostLine = z
  .string()
  .max(GRAVEYARD_LINE_LIMIT - 1)
  .regex(/^\S(?:[\s\S]*\S)?$/, 'line must be non-empty with no leading or trailing whitespace')

const MemoirLines = z.array(GhostLine).min(MEMOIR_MIN_LINES).max(MEMOIR_MAX_LINES)

/** "1997-2003": four-digit start and end year, start not after end. */
const Era = z
  .string()
  .regex(/^\d{4}-\d{4}$/, 'era must look like 1997-2003')
  .refine((era) => {
    const [from, to] = era.split('-').map(Number)
    return from <= to
  }, 'era must not end before it starts')

export const GhostProduct = z
  .strictObject({
    /** ghost_<kebab-case> */
    id: z.string().regex(/^ghost_[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().min(1).max(60),
    productType: z.string().min(1).max(40),
    era: Era,
    causeOfDeath: GhostLine,
    epitaph: GhostLine,
    memoir: z.strictObject({
      en: MemoirLines,
      /** Roman-script Hinglish, same number of lines as `en` so the UI can switch language line by line. */
      hinglish: MemoirLines.optional(),
    }),
    personality: PersonalityId,
    /** Always true. The UI must label the ghost as fictional. */
    isFictional: z.literal(true),
  })
  .refine((g) => g.memoir.hinglish === undefined || g.memoir.hinglish.length === g.memoir.en.length, {
    message: 'hinglish memoir must have the same number of lines as the English memoir',
    path: ['memoir', 'hinglish'],
  })
export type GhostProduct = z.infer<typeof GhostProduct>

export const Graveyard = z.array(GhostProduct).min(1).superRefine((ghosts, ctx) => {
  const seen = new Set<string>()
  ghosts.forEach((g, i) => {
    if (seen.has(g.id)) ctx.addIssue({ code: 'custom', message: `duplicate ghost id ${g.id}`, path: [i, 'id'] })
    seen.add(g.id)
  })
})
export type Graveyard = z.infer<typeof Graveyard>

/** Label the UI shows with every ghost. */
export const GRAVEYARD_NOTICE: Record<'en' | 'hinglish', string> = {
  en: 'Fictional product. It never existed and was never sold.',
  hinglish: 'Kaalpanik product. Ye kabhi bana hi nahi, kabhi bika bhi nahi.',
}

/* ---------- The eight ghosts ---------- */

export const GRAVEYARD: readonly GhostProduct[] = [
  {
    id: 'ghost_snorvel-snooze-clock',
    name: 'Snorvel Snooze Clock',
    productType: 'alarm clock',
    era: '1988-1996',
    causeOfDeath: 'Fell asleep before its owners every night, then snoozed through its own alarm.',
    epitaph: 'Here lies Snorvel. Five more minutes, please.',
    memoir: {
      en: [
        "Ah... you've come to hear about the old days. Sit down. Slowly.",
        'My job was to wake people up... but the nights were so cosy...',
        "I'd set the alarm, fold my little hands, and dream of quiet Sundays.",
        "One morning the whole house overslept. So did the factory, I'm told...",
        "Mm. Wake me when the story's over.",
      ],
      hinglish: [
        'Arre... purane din sunne aaye ho? Baitho. Aaram se.',
        'Mera kaam tha sabko jagana... par raatein itni cozy thi...',
        'Alarm set karta, apne chhote haath jodta, aur Sunday ke sapne dekhta.',
        'Ek subah poora ghar so gaya. Factory bhi, aisa suna hai...',
        'Hmm. Kahani khatam ho toh jaga dena.',
      ],
    },
    personality: 'sleepy-grandpa',
    isFictional: true,
  },
  {
    id: 'ghost_rise-up-pep-toaster',
    name: 'Rise-Up Pep Toaster',
    productType: 'toaster',
    era: '1999-2001',
    causeOfDeath: 'Shouted a pep talk at every slice at six in the morning, until the whole street asked for quiet.',
    epitaph: 'It believed in every slice. LOUDLY.',
    memoir: {
      en: [
        'You came BACK! I KNEW you would!',
        'Every slice that dropped in got a speech. Every. Single. Slice.',
        'The neighbours started knocking. I thought it was applause!',
        "They unplugged me mid-sentence. The sentence was 'you've got THIS'.",
      ],
      hinglish: [
        'Tum WAPAS aaye! Mujhe pata tha!',
        'Har slice ko speech milti thi. Har. Ek. Slice.',
        'Padosi darwaza khatkhatane lage. Maine socha taaliyan hain!',
        "Beech sentence mein plug nikaal diya. Sentence tha 'tum kar sakte HO'.",
      ],
    },
    personality: 'hype-monster',
    isFictional: true,
  },
  {
    id: 'ghost_beige-square-biscuits',
    name: 'Beige Square Biscuits',
    productType: 'biscuit packet',
    era: '2004-2006',
    causeOfDeath: "Every taste panel called it 'fine' so many times that the word stopped meaning anything.",
    epitaph: 'Aggressively medium. Rest in beige.',
    memoir: {
      en: [
        'Yes, I was beige. I was also square. Those were the features.',
        "My slogan was 'Not bad.' Bold strategy. It did not pay off.",
        'People ate me without once looking down.',
        "I don't miss the shelf. The shelf doesn't miss me. We agree on that.",
      ],
      hinglish: [
        'Haan, main beige tha. Aur square bhi. Bas yahi features the.',
        "Mera slogan tha 'Bura nahi hai.' Bold strategy. Chali nahi.",
        'Log mujhe khaate the bina ek baar neeche dekhe.',
        'Shelf mujhe miss nahi karti. Main shelf ko nahi. Dono agree hain.',
      ],
    },
    personality: 'savage-critic',
    isFictional: true,
  },
  {
    id: 'ghost_iron-lid-jar',
    name: 'Iron-Lid Jar',
    productType: 'storage jar',
    era: '2010-2012',
    causeOfDeath: 'The lid was screwed on so tight that nobody could open it, including the factory.',
    epitaph: 'Never opened. Never gave up.',
    memoir: {
      en: [
        "Bro. Bro. You made it all the way to the graveyard. That's leg day right there.",
        'My lid was pure discipline. Zero give. Every day.',
        'People warmed up, stretched, called their cousins for help. Respect.',
        'Nobody ever got inside. Honestly? Still proud of that lid.',
      ],
      hinglish: [
        'Bhai. Bhai. Graveyard tak aa gaye. Ye hui na leg day.',
        'Mera lid full discipline tha. Zero give. Roz.',
        'Log warm-up karte, stretch karte, cousin ko bulaate. Respect.',
        'Andar koi nahi pahuncha. Sach bolun? Us lid pe aaj bhi proud hoon.',
      ],
    },
    personality: 'gym-bro',
    isFictional: true,
  },
  {
    id: 'ghost_lady-porcelaine-monocle-cup',
    name: 'Lady Porcelaine Monocle Cup',
    productType: 'teacup',
    era: '1926-1929',
    causeOfDeath: 'Refused to share a cupboard with the everyday mugs and was quietly retired to a velvet box.',
    epitaph: 'Never chipped. Simply above it all.',
    memoir: {
      en: [
        'Ah. A visitor. Do keep your fingers off the rim.',
        'I came with a built-in monocle, so I could judge the tea as it was poured.',
        'The mugs were loud and terribly common. I asked for a separate shelf.',
        'They gave me a velvet box instead. One accepts these things with grace.',
      ],
    },
    personality: 'royal-snob',
    isFictional: true,
  },
  {
    id: 'ghost_stringless-tin-can-telephone',
    name: 'Stringless Tin-Can Telephone',
    productType: 'toy telephone',
    era: '1979-1980',
    causeOfDeath: 'The deluxe edition removed the string, and with it every single conversation.',
    epitaph: 'Still waiting for a call. Suspiciously quiet.',
    memoir: {
      en: [
        'Psst. Lean closer. Nobody ever asks why the string had to go.',
        'Two cans, no string. They called it progress. Who decided that?',
        "Kids shouted into me for hours. The other can heard nothing. Convenient, isn't it?",
        "I'm just asking questions. Mostly into a can.",
      ],
      hinglish: [
        'Psst. Paas aao. Koi nahi poochta ki string kyun hataayi gayi.',
        'Do dabbe, string nahi. Isse progress bola gaya. Kisne decide kiya?',
        'Bachche ghanton chillaate rahe. Doosre dabbe ne kuch nahi suna. Ajeeb hai na?',
        'Main toh bas sawaal pooch raha hoon. Zyaadatar ek dabbe mein.',
      ],
    },
    personality: 'conspiracy-uncle',
    isFictional: true,
  },
  {
    id: 'ghost_daylight-star-jar',
    name: 'Daylight Star Jar',
    productType: 'night light',
    era: '2015-2016',
    causeOfDeath: 'A factory mix-up made its painted stars glow only in daylight, when nobody needed them.',
    epitaph: 'Shone at the wrong hour. Shone all the same.',
    memoir: {
      en: [
        'Light arrives late from every star. Mine arrived at noon.',
        'In the dark I kept my glow folded, like a letter not yet sent.',
        'Children slept through my brightest hours. The sun and I were briefly colleagues.',
        'Plainly put: I was a night light that only worked during the day.',
      ],
    },
    personality: 'cosmic-oracle',
    isFictional: true,
  },
  {
    id: 'ghost_unsinkable-bath-galleon',
    name: 'Unsinkable Bath Galleon',
    productType: 'bath toy',
    era: '1991-1994',
    causeOfDeath: 'Sank in every bathtub it ever met, usually before the bubbles.',
    epitaph: 'Unsinkable, they said. Arr. They said a lot of things.',
    memoir: {
      en: [
        "Arr, ye've found me. Took ye long enough.",
        "They painted 'unsinkable' on me hull. Bold words for a bathtub.",
        'Down I went, every voyage, before the rubber duck even boarded.',
        'Fine. Ask yer questions. Then let an old galleon rest.',
      ],
      hinglish: [
        'Arr, mil gaya main tumhe. Bahut der laga di.',
        "Mere hull pe 'unsinkable' likha tha. Bathtub ke liye bade bol.",
        'Har safar pe neeche chala gaya, rubber duck ke chadhne se pehle hi.',
        'Theek hai. Sawaal pooch lo. Phir is boodhe galleon ko aaram karne do.',
      ],
    },
    personality: 'grumpy-pirate',
    isFictional: true,
  },
]

/* ---------- Lookups ---------- */

export function getGhost(id: string): GhostProduct | undefined {
  return GRAVEYARD.find((g) => g.id === id)
}

/**
 * Memoir lines for a language. Hindi (Devanagari) is not written yet and Hinglish is optional, so a missing
 * language falls back to English; `language` reports what was actually returned so the UI can label it.
 */
export function memoirFor(ghost: GhostProduct, language: Language): { language: 'en' | 'hinglish'; lines: readonly string[] } {
  if (language === 'hinglish' && ghost.memoir.hinglish) return { language: 'hinglish', lines: ghost.memoir.hinglish }
  return { language: 'en', lines: ghost.memoir.en }
}
