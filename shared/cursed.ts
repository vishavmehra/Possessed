/**
 * Cursed variant unlock rule (F12, CLAUDE.md §3.2). Kept apart from shared/personalities.ts so cheap callers
 * (the Crypt store, startup UI) do not pull the 12 presets, shared/schemas or zod. Re-exported by personalities.ts.
 * Pure, no imports.
 */

export const CURSED_UNLOCK_COUNT = 10

/** Cursed variants unlock after the player has CREATED `CURSED_UNLOCK_COUNT` creatures (CLAUDE.md §3.2). Pure; persist the count yourself. */
export function isCursedUnlocked(createdCreatureCount: number): boolean {
  return Number.isFinite(createdCreatureCount) && Math.floor(createdCreatureCount) >= CURSED_UNLOCK_COUNT
}

/** Progress toward the unlock for UI ("3 / 10"). `have` is clamped to 0..need. */
export function cursedUnlockProgress(createdCreatureCount: number): { have: number; need: number; unlocked: boolean } {
  const have = Number.isFinite(createdCreatureCount)
    ? Math.min(CURSED_UNLOCK_COUNT, Math.max(0, Math.floor(createdCreatureCount)))
    : 0
  return { have, need: CURSED_UNLOCK_COUNT, unlocked: have >= CURSED_UNLOCK_COUNT }
}

/** Text for a locked Cursed card, e.g. "Unlocks after 10 creatures (3 / 10)". */
export function cursedLockedReason(createdCreatureCount: number): string {
  const { have, need } = cursedUnlockProgress(createdCreatureCount)
  return `Unlocks after ${need} creatures (${have} / ${need})`
}

/**
 * The secret thirteenth card. It is NOT a PersonalityId and never joins PERSONALITY_IDS / PERSONALITY_LIST: it is a
 * collectible relic that a hidden key sequence unlocks (see src/components/effects/EasterEggs.tsx). Data lives in
 * shared/personalities.ts (SECRET_CARD); only the id is here so cheap callers can name it without the 12 presets.
 */
export const SECRET_CARD_ID = 'the-unnamed' as const
