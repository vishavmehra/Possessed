# Requirements Document - Summon

## Introduction

Summon turns a physical product photo into a clean, usable digital asset: capture or upload, interactive segmentation, a transparent cutout with polygon, a validated product identity, and a face anchor that Possess and Stitch consume. Authority: `CLAUDE.md` 3.1, `docs/06_FEATURE_SPECIFICATIONS.md` section 4 (F01-F07), `docs/05_TECHNICAL_ARCHITECTURE.md`, `docs/16_SECURITY_PRIVACY_AND_DATA.md`.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** the Summon engine is built and unit-tested in `src/engine/vision/` (`capture`, `quality`, `useCamera`, `imageMeta`, `segment` with MediaPipe Interactive Segmenter plus the `floodfill` colour fallback, `mask`, `polygon`, `anchor`, `color`/`colors`, `process`, `pipeline` with `runSummonPipeline`, `prompts` tap model, `identify` request builder, `workerClient`, `index`), `src/workers/vision.worker.ts`, the sandbox route `/lab/vision`, `shared/offline/identify.ts` and the typed Spirit client `spirit.identify` in `src/services/spirit.ts`; the screen-facing API is written up in `docs/_handoff/VISION.md`. `src/rituals/summon/SummonPage.tsx` is now a real page (no longer a placeholder): `state/useSummon.ts` + `state/machine.ts` drive camera/upload, isolation with RitualLoader steps, a labelled offline identify fallback, face placement that refuses off-product moves, the GSAP lift-off with a reduced-motion fade (`hooks/useLiftOff.ts`), save through `putBlob`/`newId` with an ErrorState on failure, PermissionState with upload as the fallback, and the Summon by Scream button. Tests present and passing on 2026-11-25: `anchor`, `capture`, `colors`, `floodfill`, `mask`, `pipeline`, `polygon`, `prompts`, `quality` (`src/engine/vision/*.test.ts`), `shared/offline/offline.test.ts`, and `src/rituals/summon/{lib/draft,lib/protocol,lib/trackingTarget,state/machine}.test.ts` (14 files, 171 tests). Still absent: `segment.test.ts` (the fallback is tested in `pipeline.test.ts`), `src/services/db.test.ts`, any test of the save-failure path or the lift-off, and tests of `hasForeground`/`resultBuffers`. typecheck and lint were not run in the reconciliation. The page has not been checked in a browser in a recorded session, and whether MediaPipe loads and segments on a real phone camera, or the scream trigger works on a real microphone, has not been verified.

Priority: P0 core demo, P1 important, P2 enhancement, P3 future.

## Requirements

### Requirement 1: Capture and upload entry

**User Story:** As a user, I want to photograph or upload a product, so that I can start a ritual even without a camera.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user opens Summon on a device with a camera THE SYSTEM SHALL request camera permission only after an explicit user action and show a framing guide.
2. IF camera permission is denied, the device has no camera, the camera is in use, or the context is insecure THEN THE SYSTEM SHALL show the specific reason, a recovery action, and an always-reachable upload alternative (`classifyCameraError`, `cameraSupportFailure`).
3. WHEN the user uploads an image THE SYSTEM SHALL validate the actual content (not the extension), enforce `MAX_UPLOAD_BYTES`, `MAX_SOURCE_PIXELS` and `MAX_WORKING_PX`, normalise orientation, and route it through the same pipeline as a camera capture.
4. IF an uploaded file is corrupt, unsupported, or oversized THEN THE SYSTEM SHALL reject it with a recoverable message and keep the user in Summon.
5. WHILE the capture preview is live THE SYSTEM SHALL score frame quality (sharpness, exposure, contrast) with `assessFrame` and surface a human hint (`QUALITY_HINTS`) when the frame is blurry, too dark, too bright or low contrast.

**Verification:** unit tests exist for `quality.ts` and `capture.ts` (camera state machine, `classifyCameraError`, `fitWithin`, `validateImageFile`); extend only missing cases.

### Requirement 2: Interactive segmentation

**User Story:** As a user, I want to tap my product and get a clean cutout, so that the creature looks like my actual product.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user taps or boxes the product THE SYSTEM SHALL produce a binary mask using MediaPipe Interactive Segmenter and fall back to the flood-fill segmenter when MediaPipe cannot load or run (`createSegmenter('auto')`).
2. THE SYSTEM SHALL keep mask and image dimensions aligned and reject an empty foreground (`hasForeground`).
3. WHEN the user adds or removes regions or resets THE SYSTEM SHALL refine the mask without discarding the original image.
4. IF segmentation fails or returns an unusable mask THEN THE SYSTEM SHALL preserve the original image, explain the failure, and let the user retry or refine; THE SYSTEM SHALL NOT build a creature from a bad mask.
5. WHEN a segmentation backend is selected THE SYSTEM SHALL report which backend ran (`mediapipe-gpu`, `mediapipe-cpu`, `floodfill`) so fallbacks are never silent.
6. THE SYSTEM SHALL run mask refinement and cutout extraction off the main thread in `src/workers/vision.worker.ts`.

**Verification:** property tests for mask/polygon invariants; worker message contract test; manual browser check via `scripts/shot.mjs`.

### Requirement 3: Cutout, polygon and storage

**User Story:** As a developer, I want a transparent cutout plus polygon persisted locally, so that Possess, Stitch, Unleash and Haunt can reuse it.

**Priority:** P0

#### Acceptance Criteria

1. WHEN refinement succeeds THE SYSTEM SHALL produce a transparent PNG cutout, a polygon outline, and `cutoutSize` consistent with the mask.
2. WHEN the user confirms THE SYSTEM SHALL persist a `Product` (validated by `shared/schemas.ts`) in IndexedDB through `src/services/db.ts` with blob references (`ImageRef.kind === 'blob'`).
3. IF an IndexedDB write fails THEN THE SYSTEM SHALL show an error and SHALL NOT claim the product was saved.
4. WHEN processing is cancelled or fails THE SYSTEM SHALL clear temporary image data.

**Verification:** `processMask` result tests; Dexie write-failure test (to create).

### Requirement 4: Product identity extraction

**User Story:** As a user, I want the app to recognise my product's category, brand guess, colours and facts, so that the creature has the right personality and says only true things.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user confirms the cutout THE SYSTEM SHALL send only a product crop of at most `IDENTIFY_DEFAULT_PX` (hard cap `IDENTIFY_MAX_PX_CAP`) to the Spirit Router `/identify`, never the full camera frame or stream.
2. WHEN `/identify` returns THE SYSTEM SHALL validate the body against `ProductIdentity`; IF validation fails THEN THE SYSTEM SHALL use one bounded repair attempt and otherwise fall back to a labelled offline identity (`offlineIdentify`) or a manual description form.
3. THE SYSTEM SHALL mark each `ProductFact` with its `source` and `verified` flag and SHALL NOT present a guessed brand or attribute as verified.
4. WHEN the user edits identity fields THE SYSTEM SHALL persist the edits and treat them as `user_provided`.
5. WHEN identity returns a category THE SYSTEM SHALL select a default personality via `defaultPersonalityForCategory` unless the model returns a valid `PersonalityId`.
6. IF the Spirit Router is unreachable or quota is exhausted THEN THE SYSTEM SHALL continue with a clearly labelled offline/demo identity and SHALL NOT show it as live AI success.

**Verification:** schema tests with valid/invalid fixtures; fallback labelling test; cache-key determinism (shared with spirit-router).

### Requirement 5: Face anchor

**User Story:** As a user, I want the face placed sensibly on my product, so that the creature reads as the product itself.

**Priority:** P0

#### Acceptance Criteria

1. WHEN a cutout exists THE SYSTEM SHALL compute a deterministic `FaceAnchor` (normalised 0..1, origin top-left, y down) inside the product mask (`computeFaceAnchor`, `anchorInsideMask`).
2. THE SYSTEM SHALL keep the anchor stable under resize and persist it with the `Product`.
3. WHEN the user drags or scales the anchor THE SYSTEM SHALL clamp it inside the mask bounds and save the adjustment.
4. IF the model supplies an anchor outside the product THEN THE SYSTEM SHALL clamp or replace it with the computed anchor.

**Verification:** property test: for any non-empty mask the computed anchor is within [0,1] and inside the foreground; model-anchor clamping test.

### Requirement 6: Ritual experience and states

**User Story:** As a user, I want the scan to feel like a ritual, so that it is memorable.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL present the five stages (`frame`, `isolate`, `refine`, `extract`, `anchor`) with real progress only (no fake percentages) and a meaningful ritual loader.
2. WHEN segmentation has succeeded THE SYSTEM SHALL play the smoke lift-off transition into Possess; IF decorative effects fail THEN THE SYSTEM SHALL still deliver the asset.
3. WHILE `useReducedMotion()` is true THE SYSTEM SHALL replace particles and smoke with a fade and keep activation feedback.
4. THE SYSTEM SHALL provide initial, loading, processing, success, error, empty, disabled and permission-denied states, with desktop and mobile layouts, keyboard operability and accessible names.
5. WHEN the user triggers Summon by Scream (stretch, P1) THE SYSTEM SHALL require explicit microphone permission and keep an ordinary button available (building blocks exist: `src/engine/interactions/scream.ts`, `src/components/interactions/ScreamButton.tsx`, `useScreamTrigger.ts`).

**Verification:** browser inspection (`node scripts/shot.mjs summon scratch/shots/summon.png [--mobile] [--reduced-motion]`), accessibility review.

## Open questions

- Model/segmentation fallback decision (OPEN-001 in `docs/14`): is SlimSAM via Transformers.js in scope, or is flood-fill the only fallback?
- Which brand-estimation confidence threshold hides the brand guess in the UI?
