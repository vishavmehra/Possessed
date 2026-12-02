/**
 * Comic lexicon for the twelve personalities, used by the offline fusion copy. Everything here is STYLE (what a
 * persona wants, how it behaves, how it took the lightning), never a statement about any product. Wording avoids every
 * claim term (see CLAIM_TERMS in ../personalities) and every dash character.
 */
import type { PersonalityId } from '../schemas'

export interface PersonaLex {
  /** adjectives for the fused soul's name ("Salty Diva"), the first is the classic one */
  adj: readonly string[]
  noun: string
  /** noun phrase: what the persona brings to a body */
  trait: string
  /** noun phrase after "insists on" */
  demand: string
  /** past tense, follows a creature name: how it took the lightning */
  react: string
  /** third person present: a standing behaviour ("faints at the nearest spotlight") */
  bit: string
  /** noun phrase: what it secretly wants out of a fusion */
  want: string
  /** a short closing sentence for taglines */
  closer: string
  /** noun phrase: a third audience this soul attracts */
  crowd: string
}

export const PERSONA: Record<PersonalityId, PersonaLex> = {
  'dramatic-diva': {
    adj: ['Dramatic', 'Operatic', 'Fainting'],
    noun: 'Diva',
    trait: 'theatrical meltdowns',
    demand: 'a standing ovation every time it is used',
    react: 'fainted twice with great theatre',
    bit: 'faints at the nearest spotlight',
    want: 'a standing ovation',
    closer: 'Takes a bow.',
    crowd: 'anyone who claps before the curtain falls',
  },
  'sleepy-grandpa': {
    adj: ['Sleepy', 'Dozing', 'Drowsy'],
    noun: 'Grandpa',
    trait: 'slow, wise mumbling',
    demand: 'a short nap before anything gets started',
    react: 'slept through the whole operation',
    bit: 'nods off mid-sentence and wakes up certain it was the plan',
    want: 'a quieter shelf and a longer nap',
    closer: 'Naps afterwards.',
    crowd: 'anyone who has ever nodded off mid-sentence',
  },
  'hype-monster': {
    adj: ['Hyper', 'Turbo', 'Unhinged'],
    noun: 'Monster',
    trait: 'volume turned all the way up',
    demand: 'a countdown from ten before every use',
    react: 'asked for a second lightning strike',
    bit: 'shouts the good news before anyone asks',
    want: 'a bigger crowd',
    closer: 'Goes again.',
    crowd: 'people who cheer before the punchline',
  },
  'savage-critic': {
    adj: ['Savage', 'Withering', 'Deadpan'],
    noun: 'Critic',
    trait: 'merciless one-liners',
    demand: 'a written review of whoever is holding it',
    react: 'gave the stitching two stars',
    bit: 'files a two-star review mid-sentence',
    want: 'something worth reviewing',
    closer: 'Leaves two stars.',
    crowd: 'reviewers with nothing left to lose',
  },
  'gym-bro': {
    adj: ['Jacked', 'Swole', 'Spotted'],
    noun: 'Bro',
    trait: 'relentless pep talks',
    demand: 'one more rep before the lid comes off',
    react: 'logged it as a personal record',
    bit: 'counts reps out loud, even when nothing is moving',
    want: 'a spotter',
    closer: 'Logs a rep.',
    crowd: 'anyone who counts reps out loud',
  },
  'royal-snob': {
    adj: ['Snooty', 'Posh', 'Pompous'],
    noun: 'Snob',
    trait: 'lofty disdain',
    demand: 'being addressed by its full title',
    react: 'asked who chose the thread',
    bit: 'corrects your posture without being asked',
    want: 'a better class of shelf',
    closer: 'Declines to comment.',
    crowd: 'people who say "one" instead of "I"',
  },
  'bollywood-hero': {
    adj: ['Filmy', 'Heroic', 'Slow-Motion'],
    noun: 'Hero',
    trait: 'slow-motion heroics',
    demand: 'a slow-motion entrance and a wind machine',
    react: 'made an entrance in slow motion',
    bit: 'enters every room in slow motion',
    want: 'a co-star and a theme song',
    closer: 'Cue the music.',
    crowd: 'anyone who has paused to cue the music',
  },
  'conspiracy-uncle': {
    adj: ['Paranoid', 'Suspicious', 'Conspiratorial'],
    noun: 'Uncle',
    trait: 'wild theories',
    demand: 'a corkboard, red string and no follow-up questions',
    react: 'said the stitching was always there',
    bit: 'points at a corkboard and says nothing',
    want: 'a witness',
    closer: 'Asks who benefits.',
    crowd: 'the relative who forwards all the links',
  },
  'cosmic-oracle': {
    adj: ['Cosmic', 'Cryptic', 'Mystic'],
    noun: 'Oracle',
    trait: 'cryptic prophecy',
    demand: 'a prophecy before each use, delivered in riddles',
    react: 'claimed to have predicted it',
    bit: 'answers a question nobody asked',
    want: 'someone to listen to the silence',
    closer: 'Saw it coming.',
    crowd: 'anyone who has stared at a candle for too long',
  },
  'shy-ghost': {
    adj: ['Shy', 'Timid', 'Spooked'],
    noun: 'Ghost',
    trait: 'nervous whispers',
    demand: 'dimmer lights and no eye contact',
    react: 'apologised to the thread',
    bit: 'apologises to the furniture',
    want: 'a quiet corner',
    closer: 'Whispers sorry.',
    crowd: 'people who whisper in libraries',
  },
  'grumpy-pirate': {
    adj: ['Grumpy', 'Salty', 'Seasick'],
    noun: 'Pirate',
    trait: 'salty grumbling',
    demand: 'a plank for anyone who complains about the seam',
    react: 'called it a mutiny',
    bit: 'blames the tide for everything',
    want: 'a crew and a little sea',
    closer: 'Mutters about planks.',
    crowd: 'landlubbers with a grudge',
  },
  'nervous-intern': {
    adj: ['Nervous', 'Jittery', 'Overprepared'],
    noun: 'Intern',
    trait: 'anxious apologies',
    demand: 'a checklist, then a second checklist to check the first',
    react: 'asked if this was covered in onboarding',
    bit: 'checks with a sticky note first',
    want: 'a mentor and a signature',
    closer: 'Needs sign-off.',
    crowd: 'anyone who has replied all by mistake',
  },
}
