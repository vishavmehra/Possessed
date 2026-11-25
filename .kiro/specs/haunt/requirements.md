# Requirements Document - Haunt

## Introduction

Haunt brings the creature back to reality: a QR code per product, an AR session that anchors the creature to the physical packaging (MindAR image tracking + Three.js), a non-AR fallback page, grounded "ask the product" Q&A, and anonymous Whispers that become business insight. Authority: `CLAUDE.md` 3.5, `docs/06_FEATURE_SPECIFICATIONS.md` section 8 (F32-F35), `docs/05_TECHNICAL_ARCHITECTURE.md` section 12, `docs/16_SECURITY_PRIVACY_AND_DATA.md`.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** built: `src/engine/ar/*` (camera, MindAR loader, session, `useArSession`, tracking state machine, pose smoothing, placement, viewport, `creaturePlane`, QR, non-AR fallback, target compile, print label kit, speech input clock; tests for `anchor`, `camera`, `fallback`, `labelKit`, `placement`, `pose`, `qr`, `quality`, `speechInput`, `target`, `target.compile`, `tracking`, `viewport`), vendored MindAR in `public/mindar/v1.2.5/`, the sandbox `/lab/ar`, `shared/whispers/*` (scrub, normalise, lang, topics, lexicon, insights, csv, `api.ts` reader, `live.ts`, `whisperBack.ts`; tests for each), `src/data/demoWhispers.ts` (135 hand-written demo questions, all `isDemo: true`), `shared/offline/ask.ts`, `shared/guardrails/*`, the typed client `spirit.ask` / `logWhisper` / `listWhispers`, and the Worker routes `/ask` and `/whispers` (KV when bound, otherwise per-instance memory; no D1 is used). The pages are now real: `src/rituals/haunt/HauntPage.tsx` (owner view at `/haunt/:id`, shopper view at `/h/:id`, not-found state) with `ShopperExperience`, `ArStage`, `TalkPanel`, `useAsk` (sanitised question, `spirit.ask`, `checkText` re-check, labelled offline answers, voice with captions, typed fallback for speech input, Dexie + `spirit.logWhisper` with consent) and `lib.test.ts`; `src/rituals/whispers/WhispersPage.tsx` (loading, empty, demo-labelled, live and router-sync states, CSV export) with `view.test.ts`. Still absent: `src/engine/ar/session.test.ts`, a prompt-injection test for `offlineAsk`, and any screen using Whisper Back (engine only). Property tests in `labelKit.test.ts` and `guardrails.property.test.ts` each failed once intermittently during the 2026-11-25 runs. AR anchoring has NOT been verified on a real printed package or phone (`docs/_handoff/AR.md` records only a headless fake-camera run), and no screenshots of the Haunt or Whispers pages are recorded.

Whispers dashboard data must be real collected data or explicitly labelled demo data (`isDemo`). No invented numbers presented as real analytics.

## Requirements

### Requirement 1: AR packaging experience

**User Story:** As a shopper, I want the creature to appear on the actual package, so that the product feels alive.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user starts AR THE SYSTEM SHALL request camera permission after an explicit action and use the product's tracking target (compiled from the Summon photo, `TargetCompileError` handled) with the vendored MindAR controller.
2. WHILE the target is tracked THE SYSTEM SHALL anchor the creature as a child of the tracked pose so that it moves, rotates and scales with the packaging and is never placed in screen space except in an explicitly labelled passthrough mode.
3. WHEN tracking is lost THE SYSTEM SHALL fade the creature and show guidance (`ArHint`: `point-at-packaging`, `not-recognised`, `lost-reacquire`), and re-emerge it when the target is reacquired.
4. THE SYSTEM SHALL smooth poses adaptively (`smoothPoseToward`) without lagging fast motion.
5. IF camera permission is denied, the camera is unavailable, MindAR fails to load, or the target cannot be compiled THEN THE SYSTEM SHALL show the specific cause and fall back to the public creature page (non-AR) with the product question interface.
6. WHEN the AR session stops or the page unmounts THE SYSTEM SHALL release the camera, tracker worker, GPU resources and listeners (`stop()` idempotent).

**Verification:** `src/engine/ar/tracking.test.ts`, `pose.test.ts`, `placement.test.ts`, `fallback.test.ts`, `camera.test.ts`, `viewport.test.ts` (extend); on-device check with a real printed label recorded honestly.

### Requirement 2: QR access

**Priority:** P0

#### Acceptance Criteria

1. WHEN a product is possessed THE SYSTEM SHALL generate a QR code (`qrcode`) for the stable product route `/haunt/:creatureId` (or `/h/:id`), high-contrast with a quiet zone and print-grade error correction, downloadable as PNG.
2. IF the id is unknown THEN THE SYSTEM SHALL show a not-found state with a path back to the Crypt.
3. THE SYSTEM SHALL not expose private brand data through a public QR page.

**Verification:** `src/engine/ar/qr.test.ts` (extend: decodable matrix, quiet zone).

### Requirement 3: Ask the product

**Priority:** P0

#### Acceptance Criteria

1. WHEN a shopper types or speaks a question THE SYSTEM SHALL send it to `/ask` with the product identity and brand and validate the response against `AskResponse`.
2. THE SYSTEM SHALL answer only from approved `ProductFact`s; WHEN facts are missing THE SYSTEM SHALL say it does not know and point to the label, never inventing ingredients, certifications, safety or price.
3. THE SYSTEM SHALL pass every answer through `checkText` and set `AskResponse.guardrail` and `needsHumanReview` appropriately; the question is treated as untrusted input (`sanitizeUserInput`).
4. IF the Spirit Router is unavailable THEN THE SYSTEM SHALL use the labelled `offlineAsk` fallback.
5. WHEN speech recognition is unavailable or denied THE SYSTEM SHALL fall back to text input.
6. THE SYSTEM SHALL speak the answer in the creature's voice honouring mute, with captions.
7. WHEN a shopper asks a question THE SYSTEM SHALL bump the Possession Meter (`bumpPossession('haunt')` on AR start).

**Verification:** guardrail tests, `shared/offline/offline.test.ts` (offlineAsk with no facts says "unknown"), injection tests.

### Requirement 4: Anonymous Whispers

**Priority:** P0

#### Acceptance Criteria

1. WHEN a question is asked THE SYSTEM SHALL store it per product with language, timestamp and topic, after `scrubPII`, with no name, account, IP or microphone recording.
2. THE SYSTEM SHALL aggregate stored questions into topic clusters with counts and confidence (`summarizeWhispers`), and only show insights supported by the stored data (`confidenceForCount`).
3. WHERE data is seeded demo data THE SYSTEM SHALL mark `isDemo: true` and label it "demo" in the Whispers UI and CSV.
4. WHEN there are no whispers THE SYSTEM SHALL show the empty state (`EMPTY_MESSAGE`) instead of sample numbers.
5. WHEN the brand exports THE SYSTEM SHALL provide CSV (`shared/whispers/csv.ts`) that contains no personal data.
6. THE SYSTEM SHALL derive suggestions (label improvements, product-page improvements, marketing ideas) from detected gaps and show the evidence count behind each.
7. WHERE Whisper Back (stretch) is enabled THE SYSTEM SHALL keep the last question on the shopper's device only, with a clear-local control and explicit consent.

**Verification:** `shared/whispers/*.test.ts` (extend: scrub never leaks emails/phones/names; counts equal stored records; CSV round-trips).

### Requirement 5: Screen states and accessibility

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL provide initial, loading, tracking, lost, error, permission-denied and non-AR states for Haunt, and empty/loading/demo-labelled states for Whispers, on desktop and mobile.
2. THE SYSTEM SHALL keep Haunt usable without AR (public page with the creature and Q&A) and SHALL NOT require camera access for the Demo Crypt.
3. WHILE `useReducedMotion()` is true THE SYSTEM SHALL reduce AR flourish animation; the creature remains anchored.

## Open questions

- OPEN-007: Haunt tracking fallback strategy; is a screen-space passthrough acceptable for the demo?
- Public Haunt `/ask` flood limits and answer storage rules are unspecified numerically (see `spirit-router`).
