# Design Document - Collab Matchmaker (F22)

## Overview

A pure module `shared/matchmaker/index.ts`. Input: creatures, products, options. Output: up to three `Pairing` objects. No I/O, no randomness, no clock. Types come from `shared/schemas.ts` via `import type` only, with relative imports, so both the app and the Worker can use it.

## API

```ts
suggestPairings(creatures: readonly Creature[], products: readonly Product[], options?: MatchmakerOptions): MatchmakerResult

interface MatchmakerOptions { includeFusions?: boolean; excludePairs?: ReadonlyArray<readonly [string, string]> }
interface MatchmakerResult { pairings: Pairing[]; candidateCount: number; insufficient: boolean }
interface Pairing {
  creatureIds: [string, string]   // sorted ascending, so the pair is canonical
  productIds: [string, string]
  score: number                   // 0..1, weighted sum, rounded to 4 dp
  signals: SignalScores           // each 0..1
  reason: string                  // <= 280 chars, names both creatures
}
```

Scoring helpers (exported, individually tested): `useCaseDomains`, `scoreUseCase`, `scoreBuyer`, `scoreColor`, `scoreMaterial`, `scorePersonality`, `scorePair`, `buildReason`.

## Pipeline

1. Build a product map by id (first product wins on duplicate ids).
2. Candidates: unique creature ids (first by sorted order), `productId` resolves, fusion filter, then sort by id.
3. Score every unordered pair `(i<j)`: `score = 0.30 use + 0.15 buyer + 0.15 colour + 0.10 material + 0.30 personality`, multiplied by 0.6 when the two products share a normalised category.
4. Sort pairs by score descending, then by `idA`, then `idB`.
5. Greedy pick with a per-creature cap of 2. If fewer than 3 are picked, fill from the remaining pairs in sorted order (the cap is relaxed only when needed).
6. Build the reason for each picked pair from its two strongest signals.

## Signals

| Signal | Method |
|---|---|
| Use case | Keyword match of `likelyUse`, `category`, `name` into domains (food, drink, fitness, comfort, beauty, tech, travel, home, play, fashion). A symmetric complement table scores domain pairs (food + drink = 1). Same domain only: 0.2. No domain on either side: 0.3. Different, unlisted domains: 0.4. |
| Buyer | Jaccard overlap of lower-cased content words in `targetBuyer`; neutral 0.3 when either is missing. Shared audience makes a collab sellable. |
| Colour | Hue distance between saturated colours of the two palettes. Analogous (within 40 degrees) or complementary (180 +- 40) score high. Neutral-only palettes score 0.5. |
| Material | Different materials 1 (tactile contrast), same 0.4, unknown 0.5. |
| Personality | Table of 14 hand-picked chemistry pairs (diva + critic, grandpa + hype monster, ...). Otherwise slider contrast: energy gap rewarded, drama gap penalised, capped at 0.6. |

Weights and tables are named constants (`SIGNAL_WEIGHTS`, `SAME_CATEGORY_FACTOR`, `DOMAIN_COMPLEMENTS`, `PERSONALITY_CHEMISTRY`).

## Reasons

Template phrases per signal, picked from the two highest weighted contributions. Each phrase embeds data from the products or creatures (domains, hex colours, materials, personality ids). Format: `"<Name A> and <Name B>: <phrase 1>; <phrase 2>."`, truncated at 280 characters with an ellipsis. These are templates, not AI output, and the UI must say "suggested by Possessed rules", not "AI".

## Correctness properties

1. Count: candidates >= 3 gives exactly 3 pairings; fewer gives all possible pairs and `insufficient`.
2. Distinctness: unordered pairs unique; `creatureIds[0] !== creatureIds[1]`.
3. Determinism and order independence.
4. Inputs deep-frozen produce no error and no change.
5. Reasons non-empty, name both creatures, <= 280 chars.
6. Scores finite and within 0..1.

## Error handling

Malformed hex, missing materials or buyers produce neutral signal values. Unknown product ids drop the creature from the candidate set. The function never throws on schema-valid input.

## Out of scope

UI, persistence, calling `/fuse`, AI-written reasons, brand-profile restrictions (to be applied by the caller when generating the fusion concept).
