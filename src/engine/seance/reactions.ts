/**
 * Reactions: the short non-verbal responses other creatures give to a line (gasp, laugh, eye-roll ...), emitted as
 * events so the Séance screen can pop animated bubbles and swap faces. Deterministic given the session seed.
 * Muted creatures still react (reactions are silent); removed creatures do not exist any more.
 */
import { makeRng } from '@shared/offline/rng'
import type { Emotion, PersonalityId, Sliders } from '@shared/schemas'
import { pickWeighted } from './intents'
import { REACTION_KINDS, type Reaction, type ReactionKind, type SeanceCreature, type SeanceSession, type TranscriptEntry, type TurnIntent } from './types'

export const REACTION_EMOTION: Record<ReactionKind, Emotion> = {
  gasp: 'shock',
  laugh: 'laugh',
  'eye-roll': 'smug',
  cheer: 'happy',
  cringe: 'recoil',
  sigh: 'sadness',
  smirk: 'smug',
  shudder: 'fear',
  glare: 'anger',
  swoon: 'happy',
  nod: 'idle',
}

/** Emoji-free; read as "<name> <label>". */
export const REACTION_LABEL: Record<ReactionKind, string> = {
  gasp: 'gasps',
  laugh: 'laughs',
  'eye-roll': 'rolls their eyes',
  cheer: 'cheers',
  cringe: 'cringes',
  sigh: 'sighs',
  smirk: 'smirks',
  shudder: 'shudders',
  glare: 'glares',
  swoon: 'swoons',
  nod: 'nods',
}

type Role = 'target' | 'bystander'

const BY_INTENT: Record<TurnIntent, Record<Role, ReactionKind[]>> = {
  roast: { target: ['gasp', 'glare', 'cringe', 'eye-roll'], bystander: ['laugh', 'gasp', 'smirk', 'cringe'] },
  argue: { target: ['glare', 'gasp', 'eye-roll'], bystander: ['cringe', 'gasp', 'nod'] },
  flirt: { target: ['swoon', 'cringe', 'shudder', 'smirk'], bystander: ['eye-roll', 'gasp', 'laugh', 'swoon'] },
  agree: { target: ['cheer', 'nod', 'smirk', 'swoon'], bystander: ['nod', 'eye-roll', 'smirk'] },
  derail: { target: ['eye-roll', 'sigh', 'laugh', 'gasp'], bystander: ['eye-roll', 'laugh', 'sigh'] },
  open: { target: ['nod'], bystander: ['nod', 'gasp', 'cheer'] },
  answer: { target: ['nod', 'cheer', 'smirk'], bystander: ['nod', 'laugh', 'smirk'] },
}

/** Multipliers on top of the intent table: how each archetype tends to show its feelings. */
const FLAVOR: Record<PersonalityId, Partial<Record<ReactionKind, number>>> = {
  'dramatic-diva': { gasp: 3, swoon: 2, glare: 1.5 },
  'sleepy-grandpa': { sigh: 3, nod: 2, cheer: 0.3 },
  'hype-monster': { cheer: 3, laugh: 2, sigh: 0.3 },
  'savage-critic': { smirk: 3, 'eye-roll': 2.5, cheer: 0.3 },
  'gym-bro': { cheer: 2, nod: 2, laugh: 1.5 },
  'royal-snob': { 'eye-roll': 3, smirk: 2, laugh: 0.4 },
  'bollywood-hero': { gasp: 2.5, swoon: 2.5, cheer: 1.5 },
  'conspiracy-uncle': { shudder: 3, gasp: 1.5, nod: 1.5 },
  'cosmic-oracle': { nod: 3, sigh: 2, gasp: 0.5 },
  'shy-ghost': { shudder: 3, cringe: 2, cheer: 0.4 },
  'grumpy-pirate': { glare: 3, laugh: 1.5, swoon: 0.3 },
  'nervous-intern': { cringe: 3, gasp: 2, shudder: 1.5 },
}

const s01 = (c: SeanceCreature, k: keyof Sliders): number => {
  const v = c.sliders[k]
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v / 100)) : 0.5
}

function chooseKind(c: SeanceCreature, intent: TurnIntent, role: Role, rng: ReturnType<typeof makeRng>): ReactionKind {
  const pool = BY_INTENT[intent][role]
  const flavor = FLAVOR[c.personality]
  const weight = (k: ReactionKind) => (flavor[k] ?? 1) * (pool.includes(k) ? 2 : 0.15)
  return pickWeighted(rng, REACTION_KINDS, weight)
}

/**
 * Reactions to `entry` (a creature line already committed to `session`): the addressed creature always reacts, bystanders
 * react with a probability that grows with drama and energy; at most `config.maxReactionsPerLine` in total.
 */
export function pickReactions(session: SeanceSession, entry: TranscriptEntry, now: number): Reaction[] {
  const cap = Math.max(0, session.config.maxReactionsPerLine)
  if (cap === 0) return []
  const intent: TurnIntent = entry.intent ?? 'answer'
  const rng = makeRng('seance', session.seed, 'reactions', entry.index)
  const reactors = session.creatures.filter((c) => c.id !== entry.speaker)
  const out: Reaction[] = []

  const make = (c: SeanceCreature, role: Role): Reaction => {
    const kind = chooseKind(c, intent, role, rng)
    const base = role === 'target' ? 350 : 650
    return {
      id: `${entry.id}:r${out.length}`,
      entryId: entry.id,
      creatureId: c.id,
      creatureName: c.name,
      kind,
      emotion: REACTION_EMOTION[kind],
      label: REACTION_LABEL[kind],
      delayMs: Math.round(base + rng.next() * 350),
      at: now,
    }
  }

  const target = entry.targetId ? reactors.find((c) => c.id === entry.targetId) : undefined
  if (target) out.push(make(target, 'target'))

  const bystanders = reactors.filter((c) => c.id !== target?.id)
  // roll for everyone first (stable draw order), then keep the most eager
  const rolled = bystanders
    .map((c) => ({ c, roll: rng.next(), p: 0.2 + 0.45 * s01(c, 'drama') + 0.15 * s01(c, 'energy') }))
    .filter((r) => r.roll < r.p)
    .sort((a, b) => a.roll / a.p - b.roll / b.p)
  for (const r of rolled) {
    if (out.length >= cap) break
    out.push(make(r.c, 'bystander'))
  }
  return out.slice(0, cap)
}
