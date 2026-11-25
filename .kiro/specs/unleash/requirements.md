# Requirements Document - Unleash

## Introduction

Unleash turns creatures into marketing reels: a brief, an AI or offline script, three hook styles, a deterministic 9:16 renderer shared by preview and export, kinetic captions, audio, and a validated MP4. Authority: `CLAUDE.md` 3.4, `docs/06_FEATURE_SPECIFICATIONS.md` section 7 (F23-F31), `docs/07_AI_AND_VOICE_ARCHITECTURE.md` section 15, `docs/18_TESTING_AND_QA_STRATEGY.md` section 8.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** the reel engine is built in `src/engine/reel/` (`plan`, `timing`, `renderer`, `captions`, `transitions`, `backdrops`, `draw`, `overlays`, `themes`, `palette`, `fonts`, `math`, `poses`, `slots`, `audio`, `audioPlan`, `musicBed`, `export`, `useReelExport`, `ReelPreview.tsx`, `types`), `shared/offline/script.ts`, the typed client `spirit.script` and the sandbox `/lab/reel`; the screen-facing API is in `docs/_handoff/REEL.md`. `src/rituals/unleash/UnleashPage.tsx` is now a real screen (no longer a placeholder): `useUnleash.ts` (one `spirit.script` call per hook, guarded script, one `ReelPlan` for preview and export, drafts and exports saved to `db.reels`, `bumpPossession('reelExport')`), `reelOps.ts`, `formats.ts` (Roast Battle and Product Confession ready, the other three disabled with a reason) and `components/*` (offline-spirit label, brand approval switch, export meter with cancel and retry). Tests run in the reconciliation: `src/engine/reel/{timing,timing.invariants,renderer,audioPlan,export,musicBed}.test.ts` (70 tests) and `src/rituals/unleash/reelOps.test.ts` (10 tests), all passing. A real MP4 export is recorded in `docs/_handoff/REEL.md` (Kiro pass, 2026-11-25: Chrome 158 and Edge 158 on `/lab/reel`, 14/14 files validated with ffprobe); no export through the `/unleash` screen is recorded, Firefox and Safari are untested, and nothing was verified on a real phone. Without Kokoro `AudioBuffer`s the exported file has captions, music and SFX but no voice. The shareable reel page is not built.

Must-have scope (ADR-008): two complete formats plus reliable MP4 export. The other three formats are stretch.

## Requirements

### Requirement 1: Brief, formats and hooks

**User Story:** As a seller, I want to pick a format and hook, so that I can produce a reel in a few taps.

**Priority:** P0 (two formats), P1 (three hooks)

#### Acceptance Criteria

1. THE SYSTEM SHALL offer the five `REEL_FORMATS` (`roast_battle`, `fusion_birth`, `product_confession`, `launch_teaser`, `customer_qa`) and mark any format that is not fully implemented as unavailable rather than faking it.
2. THE SYSTEM SHALL fully implement at least two formats end to end (script, preview, export).
3. WHEN the user chooses a format THE SYSTEM SHALL pre-fill language (`en | hi | hinglish`), hook style (`question | shock | joke`), duration (15-30 s) and CTA with useful defaults, requiring no more than format and creature selection.
4. WHEN the user compares hooks THE SYSTEM SHALL keep core facts identical across the three variants.

### Requirement 2: Script generation

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user generates a script THE SYSTEM SHALL request `/script` through the Spirit Router and validate against `ReelScript` (2..10 scenes, durations > 0, valid `speaker` index, supported `cameraDirection` and `transition`, caption <= 300 chars).
2. IF generation fails or the output is invalid THEN THE SYSTEM SHALL use one bounded repair, then the labelled deterministic `offlineScript`, never presented as live AI.
3. THE SYSTEM SHALL run every dialogue line, caption and on-screen text through `checkText` in `marketing` mode and respect brand banned words, rules and `requireHumanApproval`.
4. THE SYSTEM SHALL never include unsupported medical, nutrition, safety, price or competitor claims.
5. THE SYSTEM SHALL keep the scene total within `MIN_REEL_SECONDS`..`MAX_REEL_SECONDS` (15..30 s).

### Requirement 3: Deterministic rendering

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL render each frame as a pure function of time (`renderFrame(ctx, tMs, plan)`) at 1080x1920 (`REEL_W`, `REEL_H`) and `REEL_FPS`, so that preview and export share one scene description.
2. THE SYSTEM SHALL compute frame count as exactly `round(durationSeconds x FPS)` (`frameCount`, documented invariant in `timing.ts`) with no tolerance, and frame timestamps (`frameTimeMs`) SHALL be ordered on a fixed grid, never wall-clock.
3. THE SYSTEM SHALL keep captions within the safe area, readable on mobile, with the active speaker identified, and word-level kinetic timing where word timestamps exist.
4. IF a creature asset fails to load THEN THE SYSTEM SHALL substitute a placeholder frame for that creature and continue rendering.

**Verification:** `src/engine/reel/timing.test.ts` (extend with fast-check: frames = FPS x duration, ordered timestamps, scene sum = total), `renderer.test.ts` (same plan + time -> same pixels via a fake context).

### Requirement 4: Audio

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL schedule dialogue, SFX and music from a plan (`planAudio`) with music ducking under dialogue, using only generated or licensed audio.
2. WHERE the user mutes THE SYSTEM SHALL mute preview audio and SHALL still show captions.
3. IF voice generation fails for a line THEN THE SYSTEM SHALL fall back (Web Speech, then silent with captions) and report it.

### Requirement 5: MP4 export

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user exports THE SYSTEM SHALL run `exportReel` with staged progress (`checking`, `audio`, `rendering`, `finalizing`, `validating`, `done`), supporting cancel.
2. THE SYSTEM SHALL show success only after the produced file passes validation (non-zero, expected duration, video and audio tracks).
3. IF WebCodecs or the codec is unsupported THEN THE SYSTEM SHALL report `unsupported` before starting and offer an alternative; THE SYSTEM SHALL NOT pretend an export succeeded.
4. IF export fails or is cancelled THEN THE SYSTEM SHALL keep the source creature and script and allow retry.
5. WHEN export completes THE SYSTEM SHALL bump the Possession Meter (`bumpPossession('reelExport')`).

### Requirement 6: Screen and sharing

**Priority:** P0 screen, P1 sharing

#### Acceptance Criteria

1. THE SYSTEM SHALL provide loading, processing, success, error, empty, disabled states, desktop and mobile layouts, keyboard operability and `useReducedMotion()` handling in the UI chrome (the reel itself is content).
2. WHERE sharing is implemented THE SYSTEM SHALL state privacy settings explicitly before publishing a public reel link.

## Open questions

- OPEN-008: export implementation validation (WebCodecs + mediabunny target browsers; ffmpeg.wasm fallback or not).
- Audio/video duration tolerance for validation is not specified in the docs.
- Which two formats ship first.
