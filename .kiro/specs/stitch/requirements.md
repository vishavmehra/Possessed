# Requirements Document - Stitch

## Introduction

Stitch fuses two creatures into a new product and character: a generated fusion concept (name, pitch, three features, buyer, price band, tagline, collaboration reason, fused personality), a validated cut plan that composes both parents' images along a seam, animated stitching, and a new independent creature. Authority: `CLAUDE.md` 3.3, `docs/06_FEATURE_SPECIFICATIONS.md` section 6 (F17-F22), `docs/07_AI_AND_VOICE_ARCHITECTURE.md` section 14, `docs/04_3D_AND_MOTION_BIBLE.md`.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** the data half of Stitch is built and tested: `src/engine/fusion/{cutPlan,geometry,seams,compose,analysis,outline,table,persist,runFusion,util}.ts` (`runFusion` is the orchestrator the screen calls, `persistFusion` writes blobs, product, creature and fusion with rollback, `table.ts` places parents and the fused plane on the operating-table GLB), `shared/offline/fuse.ts`, `shared/personalityBlend.ts` (fused personality), `src/engine/particles/{seam,bolt}.ts`, `src/components/fx3d/{StitchSeam,Lightning}.tsx`, the typed client `spirit.fuse`, and the sandbox `/lab/fusion`. `src/rituals/stitch/StitchPage.tsx` is now a real screen (no longer a placeholder): `data.ts` (runFusion then persistFusion), `model.ts` (slot rules, refusals, spirit-mode badge, price band as tier label), `timeline.ts` (one GSAP master timeline with a reduced-motion `calm` variant), `Shelf.tsx`, `Panels.tsx`, `TableScene.tsx`, with a flat no-WebGL path and a phone Tabs layout; it calls `bumpPossession('fusion')` and fused creatures show a "Fused" mark in Crypt and Codex. Tests run in the reconciliation: 9 files in `src/engine/fusion` (96 tests), `src/rituals/stitch/{model,timeline}.test.ts` (11 tests), all passing. `compose.ts` still has no node test and no Stitch golden frame exists. The Collab Matchmaker logic (`shared/matchmaker/`, 26 passing tests) is not shown on any screen. The `/stitch` screen has no recorded screenshot or browser check; nothing was verified on a real phone. OPEN-004 (fusion implementation strategy) is unresolved in `docs/14`; the implementation is a 2D cutout composite along a validated seam, not a mesh fusion.

## Requirements

### Requirement 1: Operating table selection

**User Story:** As a user, I want to place two creatures on an operating table, so that I can fuse them.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL provide two slots filled by drag and drop, and a keyboard/click alternative for every drag action.
2. IF a selected creature has missing assets THEN THE SYSTEM SHALL block fusion and explain which asset is missing.
3. IF the same creature is placed in both slots THEN THE SYSTEM SHALL block fusion unless a documented self-fusion mode exists.
4. WHEN both slots are valid THE SYSTEM SHALL enable the lever and show both parents unchanged until fusion succeeds.

**Verification:** component behaviour reviewed in browser; selection-validity logic is `checkFusionPair` in `src/engine/fusion/runFusion.ts` (unit tested in `runFusion.test.ts`).

### Requirement 2: Fusion concept generation

**User Story:** As a user and as a brand, I want an original product concept from two products, so that fusions are shareable and commercially meaningful.

**Priority:** P0

#### Acceptance Criteria

1. WHEN fusion is triggered THE SYSTEM SHALL request `/fuse` with both identities and personalities and validate the body against `FuseResponse` (`FusionConcept` with exactly three features, `FusionCutPlan`).
2. IF the response is invalid THEN THE SYSTEM SHALL allow one bounded repair attempt and then use the labelled deterministic fallback (`offlineFuse`), never showing it as live AI.
3. THE SYSTEM SHALL pass the concept through the guardrails: no health, nutrition, safety, competitor or real-price claims; `priceBand` is displayed as an indicative generated band, not a quote.
4. THE SYSTEM SHALL map the fused personality to one of the twelve presets (`personalityCardId`) and blend voice, style, sliders and eyes deterministically; the result SHALL remain independently customisable.
5. WHERE a brand profile is active THE SYSTEM SHALL apply its tone, banned words and restrictions to the concept text.

**Verification:** `shared/offline/offline.test.ts` (offlineFuse output always parses as `FuseResponse`), guardrail tests on concept fields.

### Requirement 3: Cut plan and geometry

**User Story:** As a developer, I want every fusion to produce valid geometry, so that the stitched creature is never broken.

**Priority:** P0

#### Acceptance Criteria

1. WHEN a `FusionCutPlan` is produced THE SYSTEM SHALL validate it (`validateCutPlan`/`analysePlan`): versioned, finite values, closed non-empty polygon with at least three distinct vertices, inside the canvas, no forbidden self-intersection.
2. IF the plan is invalid or a region is empty THEN THE SYSTEM SHALL fall back to a deterministic default split (`defaultCutHint`/`buildCutPlan`) and report the fallback.
3. WHEN composing THE SYSTEM SHALL combine meaningful visual elements of both parents (`composeFusion`) and reference both source creatures in the result.
4. IF fusion fails at any stage THEN THE SYSTEM SHALL leave both parent creatures and their data unmodified and offer retry.
5. THE SYSTEM SHALL be deterministic for the same inputs and seed (`fuseSeed`).

**Verification:** fast-check: any plan from `buildCutPlan(hint, seed)` passes `validateCutPlan`; garbage plans are rejected with errors; parents not mutated (deep equality before/after).

### Requirement 4: Animated seams and reveal

**User Story:** As a viewer, I want to watch the fusion happen, so that it feels like a ritual.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the lever is pulled THE SYSTEM SHALL run an orchestrated timeline (machinery, lightning, merge, seams sew shut, reveal) as one cinematic sequence rather than unrelated effects.
2. THE SYSTEM SHALL draw stitches along the real fusion boundary (`stitchMarks`, `threadPath`), progressing monotonically with `stitchProgress`, attached to the geometry and not obscuring the product.
3. WHILE `useReducedMotion()` is true THE SYSTEM SHALL replace lightning and shake with a static emphasis and still complete the stitch reveal.
4. WHERE sound is enabled and not muted THE SYSTEM SHALL play fusion SFX and SHALL keep captions for scary sounds.

**Verification:** `src/engine/fusion/seams.test.ts` (stitch progress monotonic, bounded); browser inspection via `scripts/shot.mjs stitch ...`.

### Requirement 5: Result and persistence

**Priority:** P0

#### Acceptance Criteria

1. WHEN fusion succeeds THE SYSTEM SHALL create a new `Creature` with `isFusion: true`, `parentCreatureIds` (two ids) and a `Fusion` record, persisted in IndexedDB.
2. WHEN the user returns to the Crypt THE SYSTEM SHALL show the fusion alongside its unchanged parents, and the Codex SHALL display parentage.
3. WHEN a fusion completes THE SYSTEM SHALL bump the Possession Meter (`bumpPossession('fusion')`).
4. THE SYSTEM SHALL provide loading, error, empty, disabled and permission states, desktop and mobile layouts, and accessible controls.

### Requirement 6: Collab Matchmaker (stretch)

**Priority:** P2

#### Acceptance Criteria

1. WHEN at least three candidates exist THE SYSTEM SHALL suggest exactly three pairings with reasons, not ranked by category alone, and leave source creatures unchanged.

## Open questions

- OPEN-004: hero fusion hand-tuning vs fully generated cut plans; fallback is stylised collage per ADR-007.
- Is the geometry validation metric "closed, non-empty polygon" sufficient, or is a minimum area ratio also required?
