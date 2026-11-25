# Design Document - Possess

## Overview

A creature is a pure function of time: `createAnimator` produces a `RigPose` (extends `CreaturePose`) from inputs (emotion, speech sample, gaze, personality motion); renderers (studio, Crypt, reel canvas, AR) only draw it. Personality is data; voice is an engine behind the `VoiceEngine` contract; dialogue goes through the Spirit Router with deterministic guardrails and an offline fallback.

## Architecture

```mermaid
flowchart LR
  Page["PossessPage"] --> Cards["Personality cards"]
  Page --> Chat["Chat input (text or voice)"]
  Chat --> Prompt["personalityPrompts.buildSystemPrompt"]
  Prompt --> Router["POST /speak via Spirit Router"]
  Router --> Guard["guardrails.checkText"]
  Router -. failure .-> Offline["offlineSpeak (labelled)"]
  Guard --> Voice["VoiceEngine.prepare"]
  Offline --> Voice
  Voice --> Handle["SpeechHandle.sample(elapsedMs)"]
  Handle --> Anim["rig/animator createAnimator"]
  Cards --> Anim
  Anim --> Render["R3F rig mesh + face, or canvas renderer"]
```

## Components

| Concern | Path | Notes |
|---|---|---|
| Personality data | `shared/personalities.ts` | 12 presets, `applySliders`, `defaultPersonalityForCategory`, `CURSED_UNLOCK_COUNT` |
| Prompts | `shared/personalityPrompts.ts` | versioned, `lintPersonalityPrompt` |
| Offline replies | `shared/offline/speak.ts` | deterministic, labelled |
| Rig mesh | `src/engine/rig/mesh.ts` | `buildRigMesh`, `DEFORM_RANGES`, `AREA_TOLERANCE` |
| Face | `src/engine/rig/face.ts` | eye/mouth specs, `FACE_RANGES`, viseme shapes |
| Animator | `src/engine/rig/animator.ts`, `motion.ts` | blink, breath, spring impulses, viseme easing (`VISEME_EASE_MS`) |
| Visemes | `src/engine/voice/visemes.ts` | `planText`, `VISEME_OPENNESS`, pause table |
| Voice selection | `src/engine/voice/voices.ts`, `webspeech.ts`, `silent.ts` | `pickVoice`, `WebSpeechEngine` |
| Kokoro HD voice | `src/engine/voice/kokoro.ts`, `kokoroClient.ts`, `src/workers/kokoro.worker.ts`, `audioAlign.ts`, `hdVoice.ts` | opt-in, WebGPU -> WASM, audio-aligned per sentence |
| Midnight | `src/engine/voice/midnight.ts` | pitch-down + reverb chain |
| Contracts | `src/engine/contracts.ts` | `VoiceEngine`, `SpeechHandle`, `VisemeTimeline`, `CreaturePose` |
| Creature rendering | `src/engine/creature/*`, `src/components/creatures/CreatureStage.tsx` | WebGL creature from the rig pose; documented in `docs/_handoff/CREATURE.md` |
| Personality blend | `shared/personalityBlend.ts` | fused-creature personality (used by Stitch) |
| Speech input | `src/engine/voice/listen.ts`, `support.ts` | Web Speech recognition with a text fallback |
| Cards | `src/cards/{HoloCard,PersonalityCard}.tsx` | tilt, foil, selected state |
| Page | `src/rituals/possess/PossessPage.tsx` | cards, sliders, chat, states (placeholder today) |

## Data models

`Creature`, `Sliders`, `VoiceConfig`, `CreatureAppearance`, `SpeakRequest`, `SpeakResponse`, `Emotion` in `shared/schemas.ts`. `VoiceConfig.engine` is `webspeech | kokoro | silent`. Timelines are in `src/engine/contracts.ts`.

## Error handling

| Failure | Behaviour |
|---|---|
| WebGL lost/unavailable | static/2D fallback, rest of page usable |
| Kokoro unsupported/download failed | Web Speech, else silent + captions; state visible |
| Audio blocked pre-gesture | captions + retry affordance |
| `/speak` failure or invalid JSON | one bounded repair, then labelled `offlineSpeak` |
| Guardrail trips | `safeText` shown, `AskResponse.guardrail`-style reasons logged |
| Recognition denied | text input |

## Testing strategy

- Property (fast-check): mesh area/orientation under random `DeformParams`; viseme timeline ordered/gap-free/ends within 50 ms; every preset x slider extremes yields a valid `VoiceConfig`; animator determinism (same inputs -> identical poses).
- Unit: `defaultPersonalityForCategory` (longest match wins, hash fallback stable, empty -> `nervous-intern`), `lintPersonalityPrompt` over all personality x language combinations, `pickVoice`, `audioAlign` chunk assembly, `kokoroCacheKey`.
- Not node-testable: real audio output, WebGPU Kokoro, rendering. Verify in a browser; do not claim lip-sync quality beyond what `SyncQuality` reports.

## Open design decisions

OPEN-002/OPEN-003 (see requirements). Whether Hindi gets a custom Kokoro loader or stays on Web Speech.
