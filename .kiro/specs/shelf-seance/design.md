# Design Document - Shelf Seance (F50)

## Overview

`detectShelfProducts(image, options, deps)` in `src/engine/shelf/` turns one shelf photo into at most four prepared products. It reuses the Summon vision engine directly (segmenter interface, `processMask`, mask helpers, `FaceAnchor` and `NormPoint` schemas) and adds only what is specific to many products in one photo: seeds, mask scoring, NMS, assembly, shelf ordering and review.

```
seeds ── taps (tapSeeds) | grid (gridSeeds)
  │  one ShelfSegmenter.segment(image, [seed]) per seed      (browser: MediaPipe magic touch / flood-fill)
  ▼
scoreMask ── reject: empty, too-small, too-large, background, seed-outside, segment-failed
  ▼
suppressDuplicates ── rank, greedy NMS on IoU + containment, cap 4 (rest = overCap)
  ▼
per kept candidate: ShelfDeps.process ?? processMask    (cleanup, cutout, colours, polygon, anchor, identify crop)
  ▼
assembleProduct ── Zod-validate anchor + polygon; failures become `failed` products
  ▼
orderShelf ── slot by bbox centre x
  ▼
reviewShelf / awakenable ── confirm, reject, reset; at most four confirmed ready products
```

## Modules

| File | Contents | Pure |
|---|---|---|
| `types.ts` | `ShelfSeed`, `ShelfCandidate`, `ShelfProduct` (`ready` / `failed`), reasons, `SHELF_MAX_PRODUCTS = 4` | yes |
| `seeds.ts` | `gridSeeds`, `tapSeeds`, `seedToPixel` | yes |
| `score.ts` | `maskStats` (single pass area + bbox), `scoreMask`, `SCORE_DEFAULTS` | yes |
| `nms.ts` | `maskOverlap` (counts only inside the bbox intersection), `compareCandidates`, `rankCandidates`, `suppressDuplicates` | yes |
| `assemble.ts` | `assembleProduct`, `failedProduct`, `orderShelf` | yes |
| `review.ts` | `reviewShelf` reducer, `awakenable`, `reviewComplete` | yes |
| `detect.ts` | `detectShelfProducts`, `ShelfSegmenter`, `ShelfDeps` | orchestration; browser parts injected |
| `fakes.ts` | `makeShelfScene` (synthetic rectangles), `createFakeShelfSegmenter` (ground-truth masks, fault injection) | yes, synthetic, label if ever shown |

Imports go to the vision sub-modules (`@/engine/vision/types`, `process`, `segment` type-only, `synthetic`) and not to `@/engine/vision` index, which re-exports the React `useCamera` hook.

## Interfaces

```ts
interface ShelfSegmenter {               // vision's Segmenter satisfies this
  readonly backend: SegmentBackend
  segment(image, prompts, opts?): Promise<RawSegmentation>
}
interface ShelfDeps {
  segmenter: ShelfSegmenter
  process?: (input: ProcessInput) => Promise<ProcessResult> | ProcessResult   // default processMask inline
}
type ShelfMode = { kind: 'taps'; taps; tap?: TapOptions } | { kind: 'auto'; grid?: GridOptions }
```

A browser caller gets the segmenter from `acquireSegmenter()` (shared with Summon, so the model loads once) and may pass the vision worker runner as `process`. The result `ShelfDetection` holds `products`, `seeds`, `rejected`, `suppressed`, `overCap`, `backend` and `segmentCalls`.

## Scoring

`score = solidity x edgeFactor x sizeFactor x confidence`, each clamped to [0, 1]:

- solidity = area / bbox area. Bottles, boxes and jars are compact; a spill along the shelf edge is not.
- edgeFactor = 1 - 0.15 per image edge touched. Products cut by the frame are less reliable.
- sizeFactor = min(1, areaFraction / 0.02). Small but valid masks rank below full-size ones.
- confidence = segmenter confidence when reported (flood-fill reports one; MediaPipe does not), else 1.

Hard rejections come first, in this order: empty, too-small (< 0.4%, the Summon floor), too-large (> 45% grid, > 80% tap: a tap is explicit intent and may be a close-up), background (touches 3 or more edges; a close-up product may touch two), seed-outside (no mask pixel within 1% of the long side of the seed).

## Duplicate suppression

Greedy NMS in rank order (score desc, then y, x, id: a total order, so the output is independent of input order). A candidate is suppressed when, against any already kept or over-cap candidate, IoU >= 0.5 or intersection / smaller area >= 0.85. Containment is needed because a seed on a label often returns the label only, whose IoU with the whole product is low. Comparing against over-cap candidates too means a duplicate of a fifth product is reported as a duplicate, not as a sixth product.

Known limitation: score decides nested conflicts, so a better-scoring part mask (a label) can win over its product. The user sees the box in review and can reject it and tap the product instead. Preferring the outer mask was rejected because a seed between two adjacent products can return both, and the merged mask would then beat the two real products.

## Cost

Auto mode makes 24 segmenter calls (8 x 3). Each MediaPipe call reuses the image's `ImageData` and caches per tap, so this is 24 model inferences; the full pixel pipeline runs only for the kept products (at most 4). Mask overlap is counted only inside the bbox intersection. The grid density was chosen from a failing test: a 5 x 3 grid missed narrow products (six 16-px products on a 120-px shelf), 8 columns hit all of them. Real shelf photos have not been measured.

## Failure handling

- A segmenter throw or a wrong-size mask rejects only that seed (`segment-failed`).
- A preparation throw, invalid mask, schema-invalid anchor or polygon turns only that product into `failed` with a code and message; it keeps its slot so the UI can show what went wrong.
- Only an abort (`VisionError('aborted')`, checked between seeds and between products) or a malformed image (`VisionError('bad-image')`) rejects the promise.
- The image is never written to.

## Correctness properties (fast-check)

1. Grid seeds: count = cols x rows, all inside the margin, unique ids, deterministic.
2. Tap seeds: at most 4, inside [0,1], pairwise at least `minDistance` apart, an ordered subsequence of the input.
3. `maskStats` agrees with vision `maskArea` and `maskBBox`.
4. `scoreMask`: accepted scores and every breakdown factor are finite and in [0,1]; accepted masks cover the seed; deterministic.
5. `maskOverlap`: equals full-image IoU, symmetric, containment >= IoU.
6. NMS: kept, suppressed and overCap partition the input; kept <= min(max, 4); overCap non-empty only when kept is full; distinct products pairwise below both thresholds; every suppression names a better-ranked kept or over-cap candidate and meets a threshold; input order does not matter; idempotent; input not mutated.
7. `orderShelf`: slots 0..n-1, centre x non-decreasing, a permutation of the input, input not mutated, independent of input order.
8. Detection on random synthetic shelves (1 to 6 non-overlapping products): exactly min(4, reachable) products, each ready, schema-valid, matching a distinct ground-truth product, in shelf order.
9. Fault isolation: random seeds failing in the segmenter only remove products no other seed reaches; random products failing in preparation become `failed` while the rest stay `ready` and the product list is unchanged.
10. Review: under any action sequence at most 4 confirmed, no failed product confirmed, refused actions change nothing, ids and order unchanged, the input never mutated.

## Out of scope

UI (confirm overlay, shared scene), creating Product or Creature records, /identify calls, persistence, multi-creature rendering performance, a MediaPipe object detector seed source.
