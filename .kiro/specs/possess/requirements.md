# Requirements Document - Possess

## Introduction

Possess turns a summoned product into an expressive creature: a deformable rig, an animated face with nine viseme mouth shapes, one of twelve personalities with slider customisation, a voice, lip-sync, and conversation. Authority: `CLAUDE.md` 3.2 and 7.4, `docs/06_FEATURE_SPECIFICATIONS.md` section 5 (F08-F16), `docs/07_AI_AND_VOICE_ARCHITECTURE.md`, `docs/04_3D_AND_MOTION_BIBLE.md`.

**Implementation baseline (honest status, re-audited 2026-11-25 (reconciliation pass)):** built and unit-tested: `shared/personalities.ts` (12 presets, `buildVoiceConfig`, `applySliders`, `defaultPersonalityForCategory`), `shared/personalityPrompts.ts`, `shared/personalityBlend.ts`, `shared/offline/speak.ts`, `src/engine/rig/{mesh,face,animator,motion,math}.ts`, `src/engine/creature/*` (WebGL creature renderer, `CreatureView`, materials, frame renderer), `src/components/creatures/CreatureStage.tsx`, `src/cards/{HoloCard,PersonalityCard,glyphs}.tsx` (no tests), `src/engine/voice/*` (visemes, voices, webspeech, silent, midnight, handle, calibration, listen, kokoro + worker client, audioAlign, hdVoice), `src/state/possession.ts` and `src/components/possession/*`, the typed client `spirit.speak`, and sandbox routes `/lab/creature` and `/lab/voice`. Screen-facing APIs are in `docs/_handoff/{PERSONA,CREATURE,VOICE}.md`. `src/rituals/possess/PossessPage.tsx` is now a real page (no longer a placeholder): loading, empty (unknown id) and error (missing product) states, then `PossessStudio.tsx` with the personality deck and Cursed toggle (`Deck.tsx`), sliders with restore, language, voice and face/accessory panels (`Panels.tsx`), the stage with stop/pause and captions (`Stage.tsx`), chat through `spirit.speak` with an offline label and mic PermissionState (`Talk.tsx`, `hooks.ts`), autosave via `upsertCreature`, mobile Tabs, and a static no-WebGL fallback. Tests present and passing on 2026-11-25: rig (`animator`, `face`, `mesh`), voice (`audioAlign`, `engines`, `renderToBuffer`, `sync`, `visemes`), `shared/personalities`, `personalityPrompts`, `personalityBlend`, `shared/offline`, `src/rituals/possess/logic.test.ts`, `src/state/crypt.test.ts`. Still absent: `handle.test.ts` (lifecycle is tested through the engine handles), a test that offline speak output passes `checkText`, and WebGL context-loss handling for the creature stage. typecheck and lint were not run in the reconciliation, and the page has not been checked in a browser or listened to in a recorded session. Voice truth (do not overstate): Kokoro sync is audio-aligned per sentence, not phoneme-aligned; Hindi cannot be spoken by kokoro-js 1.2.1 (falls back to Web Speech `hi-IN` or captions).

## Requirements

### Requirement 1: Creature rig from the cutout

**User Story:** As a user, I want my product to become a deformable creature body, so that it can breathe, squash and react without distortion.

**Priority:** P0

#### Acceptance Criteria

1. WHEN a product cutout and polygon exist THE SYSTEM SHALL build a rig mesh locally (`buildRigMesh`) with no cloud call.
2. WHILE the creature animates THE SYSTEM SHALL keep every triangle un-flipped and total area within `AREA_TOLERANCE` (+-15%) of the rest area, with no NaN/Infinity vertices.
3. WHEN deformation parameters are reset THE SYSTEM SHALL return the mesh to its original valid state (`REST_PARAMS`).
4. IF the cutout alpha is empty or degenerate THEN THE SYSTEM SHALL fall back to a valid minimal mesh or a clear error, never an invalid mesh.
5. WHILE a scene is off-screen or the tab is hidden THE SYSTEM SHALL pause animation and dispose GPU resources on unmount.

**Verification:** property tests in `src/engine/rig/mesh.test.ts` (extend); browser inspection.

### Requirement 2: Face, expressions and idle life

**User Story:** As a user, I want a face that blinks, looks at me and reacts, so that the creature feels alive.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL place the face at the product's `FaceAnchor` and support eye styles (`EYE_STYLES`), mouth styles (`MOUTH_STYLES`), eyebrows and optional removable accessories.
2. THE SYSTEM SHALL support the nine `VisemeId` mouth shapes (`rest, closed, open, wide, round, narrow, teeth, smile, frown`) with ~40 ms easing between shapes.
3. WHILE idle THE SYSTEM SHALL blink (personality-specific interval), breathe, sway, and follow the cursor/touch with the eyes.
4. WHEN an `Emotion` is applied THE SYSTEM SHALL animate the matching expression and squash/stretch reaction, scaled by the personality's `squashResponse`.
5. THE SYSTEM SHALL drive all poses from a deterministic time-based animator (`createAnimator`) so that identical input sequences give identical `CreaturePose`s across studio, reel and AR.
6. WHILE `useReducedMotion()` is true THE SYSTEM SHALL pause or reduce idle sway and shake while preserving expression changes.

**Verification:** `src/engine/rig/animator.test.ts`, `face.test.ts` (extend); determinism property test.

### Requirement 3: Twelve personalities and customisation

**User Story:** As a user, I want to pick and tune a personality, so that my creature feels unique.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL offer exactly the twelve `PERSONALITY_IDS` as selectable collectible cards, each with description, voice config, animation config, eye style, mouth style, writing style, stats, tilt and a selected state.
2. WHEN a product category is known THE SYSTEM SHALL recommend a default personality (`defaultPersonalityForCategory`) and let the user override it.
3. WHEN the user changes Drama, Sass, Energy or Spookiness (0..100) THE SYSTEM SHALL apply the effects relative to the preset (`applySliders`) to voice rate/pitch, blink rate and movement, and persist the sliders.
4. WHEN the user restores a preset THE SYSTEM SHALL return to the preset values losslessly.
5. THE SYSTEM SHALL support English, Hindi and Hinglish selection and expose only supported language+voice combinations.
6. WHEN ten creatures have been created THE SYSTEM SHALL unlock Cursed variants persistently (stretch, P2).
7. IF a slider value is non-finite or out of range THEN THE SYSTEM SHALL clamp it to 0..100 and never produce an invalid `VoiceConfig`.

**Verification:** `shared/personalities.test.ts` (every preset x extreme sliders gives a valid `VoiceConfig`: rate and pitch within 0.5..2).

### Requirement 4: Voice and lip-sync

**User Story:** As a user, I want the creature to speak with a mouth that matches the audio, so that it feels real.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the creature speaks THE SYSTEM SHALL select an engine by availability (Kokoro HD voice when opted in and supported, else Web Speech, else silent with captions) and always show the current `VoiceState`.
2. THE SYSTEM SHALL build a `VisemeTimeline` that is ordered, gap-free, non-negative, covers [0, duration], and whose last viseme ends within 50 ms of the audio duration.
3. WHEN playback is paused, stopped, interrupted or finishes THE SYSTEM SHALL close the mouth and SHALL NOT keep speaking from an old timeline, including after a creature switch.
4. THE SYSTEM SHALL report sync honestly via `SyncQuality` (`estimated`, `boundary-anchored`, `audio-aligned`) and SHALL NOT claim phoneme-level sync it does not have.
5. IF no voice is available or audio is blocked until a user gesture THEN THE SYSTEM SHALL show captions and a retry affordance instead of failing silently.
6. WHEN Midnight Mode is on THE SYSTEM SHALL apply the deeper-voice and reverb chain and revert cleanly when it is off.
7. WHERE the muted setting is on (`useSession(s => s.muted)`) THE SYSTEM SHALL not output audio and SHALL still show captions.
8. THE SYSTEM SHALL cache generated audio by a deterministic key that includes text, voice id and speed.

**Verification:** `src/engine/voice/visemes.test.ts` (extend for timeline invariants), `audioAlign.test.ts` and `kokoroCacheKey` cases in `engines.test.ts` (both exist), `sync.test.ts` (timeline vs audio end per engine); manual listening check recorded honestly.

### Requirement 5: Grounded conversation

**User Story:** As a user, I want to chat by text or voice and get in-character answers that never invent product facts.

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user sends a message THE SYSTEM SHALL build a versioned prompt (`buildSystemPrompt`, `PERSONALITY_PROMPT_VERSION`) containing identity, verified facts, personality, sliders, language and brand rules, with user text fenced as untrusted.
2. WHEN the Spirit Router returns THE SYSTEM SHALL validate against `SpeakResponse` and pass the text through `checkText` before display or speech.
3. IF the Spirit Router fails, times out or returns invalid output THEN THE SYSTEM SHALL fall back to a labelled offline reply (`offlineSpeak`), never presented as live AI.
4. WHEN speech recognition is unavailable or permission is denied THE SYSTEM SHALL fall back to text input.
5. THE SYSTEM SHALL offer a stop-speaking control that takes effect immediately.
6. WHEN a message is sent or a personality is selected THE SYSTEM SHALL bump the Possession Meter (`bumpPossession`).

**Verification:** `shared/personalityPrompts.test.ts` (`lintPersonalityPrompt` for every personality x language), `shared/offline/offline.test.ts`, guardrail tests.

### Requirement 6: Persistence and screen states

**Priority:** P0

#### Acceptance Criteria

1. WHEN the user finishes configuring THE SYSTEM SHALL persist a `Creature` (validated against `shared/schemas.ts`) in IndexedDB and restore it on reload.
2. THE SYSTEM SHALL provide loading, error, empty and permission-denied states, desktop and mobile layouts, keyboard operability, and accessible card selection state.
3. IF the WebGL context is lost or unavailable THEN THE SYSTEM SHALL fall back to a static or 2D creature view and keep the rest of the page usable.

## Open questions

- OPEN-002 (rig representation) and OPEN-003 (viseme-to-mouth mapping) in `docs/14` remain unresolved; this spec records what the code does today, not a final decision.
- `docs/19` names a project skill `pixi-mesh-rigging`, but the renderer is Three.js/R3F; decide the skill name when it is written from the real implementation.
