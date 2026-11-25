# Design Document - Unleash

## Overview

One scene description (`ReelPlan`) drives both the on-screen preview and the offline MP4 export. Rendering is a pure function of `tMs`; encoding steps through a fixed timestep. This is what makes preview and export identical and the frame-count property testable.

## Architecture

```mermaid
flowchart LR
  Brief["Brief: format, hook, language, brand"] --> Script["POST /script (or offlineScript)"]
  Script --> Guard["guardrails.checkText (marketing)"]
  Guard --> Plan["reel/plan.buildReelPlan"]
  Plan --> Timeline["reel/timing: scenes, captions, transitions"]
  Plan --> Audio["reel/audioPlan.planAudio"]
  Timeline --> Render["reel/renderer.renderFrame(ctx, tMs, plan)"]
  Render --> Preview["ReelPreview (canvas)"]
  Render --> Export["reel/export.exportReel (WebCodecs + mediabunny)"]
  Audio --> Export
  Export --> Validate["validate file"] --> Result["download / share"]
```

## Components

| Concern | Path |
|---|---|
| Types, size, fps | `src/engine/reel/types.ts` (`REEL_W`, `REEL_H`, `REEL_FPS`, `ReelTimeline`) |
| Timing, frame math, captions tokens | `src/engine/reel/timing.ts` (`frameCount`, `frameTimeMs`, `MIN/MAX_REEL_SECONDS`) |
| Plan | `src/engine/reel/plan.ts` (`buildReelPlan`, `speakerSlot`) |
| Frame renderer | `src/engine/reel/renderer.ts`, `draw.ts`, `backdrops.ts`, `overlays.ts`, `transitions.ts`, `captions.ts`, `poses.ts`, `stubCreature.ts` |
| Audio | `src/engine/reel/audioPlan.ts`, `audio.ts` |
| Export | `src/engine/reel/export.ts` (`checkExportSupport`, `exportReel`, `ExportErrorCode`), `useReelExport.ts` (capability probe, soundtrack mix, export state machine) |
| Creature slots | `src/engine/reel/slots.ts` (`createReelSlots`, real WebGL creature renderer per slot) |
| Preview | `src/engine/reel/ReelPreview.tsx` |
| Offline script | `shared/offline/script.ts` |
| Page | `src/rituals/unleash/UnleashPage.tsx`; sandbox `src/rituals/lab/reel/ReelLabPage.tsx` |
| Contracts | `shared/schemas.ts`: `ReelScript`, `ReelScene`, `ScriptRequest`, `ReelFormat`, `HookStyle`, `Emotion` |

## Data model

`Reel` rows (IndexedDB `reels`) store the script, plan inputs and status; exported video blobs go to the `blobs` table. Creatures are drawn through `CreatureFrameRenderer` (`src/engine/contracts.ts`) so reel, studio and AR share one pose model.

## Error handling

| Failure | Behaviour |
|---|---|
| `/script` failure/invalid | one repair, labelled `offlineScript` |
| Guardrail trips | `safeText` used; reasons recorded; approval gate if brand requires |
| Asset load failure | placeholder creature, render continues |
| WebCodecs/codec unsupported | `unsupported` before start, alternative offered |
| Encode failure / invalid output | `encode_failed` / `invalid_output`, source preserved, retry |
| User cancel | `cancelled`, resources released |

## Testing strategy

- Property (fast-check): frame count equals FPS x duration exactly for any valid duration in 15..30 and fps; frame timestamps strictly ordered; scene durations sum to total; same plan + t gives identical draw-call sequence on a fake 2D context; caption groups stay inside the safe area.
- Unit: `planAudio` ducking windows do not overlap dialogue incorrectly; `offlineScript` output parses as `ReelScript` and passes `checkText`.
- Not node-testable: real WebCodecs encode and MP4 playback. Verify manually in a supported browser, record browser/version and the actual file validation result; do not claim export works without producing and opening a file.
