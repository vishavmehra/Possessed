/**
 * Arena-screen layer over `moodsFor` / `reactionLine` (src/engine/arena/mood.ts). Pure and read-only like the engine:
 * it looks at a RoomView and returns emotions and caption text; it never touches a count.
 *
 * Why a layer: the engine treats "no winner" as a dead heat, so a round nobody voted in turned both creatures furious
 * and stamped DEAD HEAT under a panel saying "Nobody voted". Here, silence is its own state. Runaway moods (laugh,
 * shock) also need a few votes behind them: one vote is not a rout.
 */
import type { Emotion } from '@shared/schemas'
import type { RoomView, Side } from '@shared/arena/protocol'
import { moodsFor, reactionLine, type ArenaMoods } from '@/engine/arena/mood'
import type { PersonalityId } from '@shared/schemas'
import { ARENA_PERSONALITY_LINES, ARENA_PERSONALITY_SILENT_LINES } from './arenaPersonalityLines'

/** fewer votes than this and the creatures stay out of the extremes */
export const MIN_VOTES_FOR_RUNAWAY = 3

const soften = (e: Emotion): Emotion => (e === 'laugh' ? 'smug' : e === 'shock' ? 'fear' : e)

type RoundLike = Pick<NonNullable<RoomView['round']>, 'status' | 'total' | 'a' | 'b' | 'winner' | 'tie'>

/** A closed round with no votes at all: nobody came. */
export const isSilent = (r: Pick<RoundLike, 'status' | 'total'> | null | undefined): boolean => r?.status === 'closed' && r.total === 0

/** A closed round with votes on both sides, level. */
export const isDeadHeat = (r: Pick<RoundLike, 'status' | 'total' | 'winner'> | null | undefined): boolean =>
  r?.status === 'closed' && r.total > 0 && r.winner === null

export function arenaMoods(room: Pick<RoomView, 'round'> | null): ArenaMoods {
  const r = room?.round
  if (isSilent(r)) return { a: 'idle', b: 'idle' }
  const m = moodsFor(room)
  if (r && r.total < MIN_VOTES_FOR_RUNAWAY) return { a: soften(m.a), b: soften(m.b) }
  return m
}

/** Who is ahead right now: used to re-seed the speech bubbles when the lead changes hands. */
export function leaderOf(r: Pick<RoundLike, 'a' | 'b'> | null | undefined): Side | null {
  if (!r || r.a === r.b) return null
  return r.a > r.b ? 'A' : 'B'
}

export interface LineContext {
  /** the other creature's name; written into lines that talk about them */
  opponent: string
  /** the round closed with no votes */
  silent: boolean
  /** the speaking creature's personality: its own lines come first (generic ones fill in when it is unknown) */
  personality?: PersonalityId | null
}

/** Silence lines. Flavour text written by us, not model output, not data. */
const SILENT_LINES = ['Nobody came. I will pretend that was the plan.', 'Even the dust left the room.', 'Silence. I have had warmer crowds in a drawer.'] as const

/** Lines that talk about the opponent. `{opponent}` is the other creature's name. Flavour text, not model output. */
const OPPONENT_LINES: Partial<Record<Emotion, readonly string[]>> = {
  happy: ['Look at that. Votes. Take notes, {opponent}.'],
  anger: ['{opponent} and I are neck and neck. I will remember this.', 'Do not look at me like that, {opponent}.'],
  smug: ['Tell {opponent} to bring a bigger crowd.', 'Obviously. Sorry, {opponent}.'],
  laugh: ['{opponent} never stood a chance.', 'Somebody call a ghost doctor for {opponent}.'],
  fear: ['Why is everyone leaving me for {opponent}?', 'Those numbers are wrong. Check {opponent}.'],
  shock: ['That many votes for {opponent}? I demand a recount.'],
  sadness: ['{opponent} won. I was not even trying. Fine, I was.'],
}

const MAX_NAME = 24
const clip = (name: string) => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name)

/** The pool a creature draws its line from for an emotion: its own personality's lines first, then generic ones. */
export function linePool(emotion: Emotion, ctx: LineContext): string[] {
  const name = clip(ctx.opponent)
  const fill = (l: string) => l.replaceAll('{opponent}', name)
  const persona = ctx.personality ?? null
  if (ctx.silent) return [...new Set([...(persona ? ARENA_PERSONALITY_SILENT_LINES[persona] ?? [] : []), ...SILENT_LINES].map(fill))]
  const own = [0, 1, 2].map((i) => reactionLine(emotion, i))
  const table: Partial<Record<Emotion, readonly string[]>> | undefined = persona ? ARENA_PERSONALITY_LINES[persona] : undefined
  const mine = table?.[emotion] ?? []
  if (mine.length > 0) return [...new Set([...mine.map(fill), own[0]!])]
  const talk = (OPPONENT_LINES[emotion] ?? []).map(fill)
  return [...new Set([...talk, ...own])]
}
export function arenaLine(emotion: Emotion, seed: number, ctx: LineContext): string {
  const pool = linePool(emotion, ctx)
  return pool[Math.abs(Math.trunc(seed)) % pool.length]!
}
