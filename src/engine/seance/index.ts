/**
 * Séance engine — public API. See docs/_handoff/SEANCE-ENGINE.md.
 *
 *   const ctrl = new SeanceController(createSeance({ creatures, topic, seed }))
 *   for await (const ev of runSeance(ctrl, { speak: (req) => spirit.speak(req) })) { ... }
 */
export * from './types'
export { SeanceController } from './controller'
export {
  DEFAULT_CONFIG,
  SeanceError,
  activeCreatures,
  addCreature,
  canAddCreature,
  canConverse,
  createSeance,
  creatureEntries,
  getCreature,
  interject,
  removeCreature,
  reorder,
  seatCreature,
  setCue,
  setMuted,
  setTopic,
  speakerStreak,
  toSeanceCreature,
  type SeanceInit,
} from './session'
export { decideNextTurn, peekNextSpeaker, silenceOf } from './turns'
export { PAIR_BOOSTS, buildSpeakRequest, chooseIntent, chooseUserIntent, intentWeights } from './intents'
export { REACTION_EMOTION, REACTION_LABEL, pickReactions } from './reactions'
export { REFUSALS, moderateUserText, moderationMessage, playfulCheck, refusalLine, type PlayfulReason, type UserTextReason, type UserTextVerdict } from './moderation'
export { runSeance, driveSeance } from './runner'
export { cleanLine, visibleText } from './text'
