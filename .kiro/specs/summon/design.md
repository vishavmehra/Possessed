# Design Document - Summon

## Overview

Summon is a browser-first pipeline. The main thread owns UI, camera and the ritual visuals; a Web Worker owns pixel-heavy mask refinement; the Spirit Router receives only a small product crop for identity. Everything persists locally in IndexedDB first.

## Architecture

```mermaid
sequenceDiagram
  participant U as User
  participant P as SummonPage (src/rituals/summon)
  participant C as capture.ts / quality.ts
  participant S as segment.ts (MediaPipe | floodfill)
  participant W as vision.worker.ts -> process.ts
  participant R as Spirit Router /identify
  participant D as Dexie (src/services/db.ts)
  U->>P: open Summon, grant camera or upload
  P->>C: frames, assessFrame, selectSharpest
  U->>P: tap product
  P->>S: segment(prompt) -> raw mask
  P->>W: process(refine, extract, anchor)
  W-->>P: cutout, polygon, anchor, colours
  P->>R: crop <= 512px (cache by key)
  R-->>P: ProductIdentity (validated) or error
  P->>P: fallback to offlineIdentify (labelled)
  P->>D: put blobs + Product
  P-->>U: smoke lift-off -> /possess/:creatureId
```

## Components and interfaces

| Component | Path | Responsibility |
|---|---|---|
| Capture state machine, upload limits | `src/engine/vision/capture.ts` | camera status/failures, `MAX_UPLOAD_BYTES`, `fitWithin` |
| Frame quality | `src/engine/vision/quality.ts` | `assessFrame`, `selectSharpest`, `QUALITY_HINTS` |
| Segmentation | `src/engine/vision/segment.ts` | `createSegmenter('auto' | 'mediapipe' | 'floodfill')` |
| Mask utilities | `src/engine/vision/{mask,floodfill,polygon}.ts` | refine, outline, polygon |
| Pipeline | `src/engine/vision/process.ts` | `processMask` (refine -> extract -> anchor), `IDENTIFY_DEFAULT_PX` |
| Orchestration API | `src/engine/vision/pipeline.ts`, `index.ts` | `runSummonPipeline`, `preloadSegmenter`, `releaseSegmenter`, `SUMMON_STAGES`, `VisionError`; documented in `docs/_handoff/VISION.md` |
| Refinement model | `src/engine/vision/prompts.ts` | `addTap`, `undoTap`, `resetTaps`, `MAX_PROMPTS` |
| Camera hook, upload sniffing | `src/engine/vision/useCamera.ts`, `imageMeta.ts` | permission state machine; magic-byte sniffing, never trusts the extension |
| Identify request and client | `src/engine/vision/identify.ts`, `src/services/spirit.ts` | `toIdentifyRequest`, `spirit.identify` (result carries `mode: live / cache / offline`) |
| Face anchor | `src/engine/vision/anchor.ts` | `computeFaceAnchor`, `anchorInsideMask` |
| Colours | `src/engine/vision/{color,colors}.ts` | dominant colours as hex |
| Worker | `src/workers/vision.worker.ts` | `VisionWorkerRequest/Response`, transfers buffers |
| Offline identity | `shared/offline/identify.ts` | deterministic, labelled fallback |
| Persistence | `src/services/db.ts` | products, blobs via `putBlob`/`newId` |
| Page | `src/rituals/summon/SummonPage.tsx` | stages, states, ritual visuals |

## Data models

`Product`, `ProductIdentity`, `ProductFact`, `FaceAnchor`, `IdentifyRequest` in `shared/schemas.ts` (additive changes only). Images are `ImageRef` (`url` for demo assets, `blob` for IndexedDB). `Product.isDemo` is true for the seeded Demo Crypt only.

## Error handling

| Failure | Behaviour |
|---|---|
| Camera denied/unavailable/insecure | specific message, upload alternative, no repeated prompting |
| Upload invalid/oversized | reject with reason, stay on screen |
| MediaPipe load/run failure | fall back to flood-fill, report backend |
| Empty/unusable mask | keep original, offer retry/refine |
| `/identify` failure or invalid JSON | one bounded repair, then labelled offline identity or manual form |
| IndexedDB write failure | visible error, no "saved" claim |

## Privacy and security

Camera frames stay on device. Only the crop (<= 512px, cap 768px) is sent; it is deleted after processing where possible. Validate content, dimensions and size on every upload; strip metadata where practical; never execute embedded content; never trust image metadata as configuration. No secrets in client code.

## Testing strategy

- Unit/property (vitest, node): `quality.ts` thresholds, `capture.ts` state transitions and `classifyCameraError` mapping, `mask`/`polygon`/`floodfill` invariants, `anchor` (anchor always inside foreground and in [0,1]), `process.ts` outputs.
- Contract: worker request/response typing; `ProductIdentity` parse with invalid inputs.
- Not unit-testable in node: MediaPipe GPU path, camera, ritual visuals. Verify in a browser via `scripts/shot.mjs` and, once the dev server is free, Playwright MCP; record what was actually observed.

## Open design decisions

- OPEN-001 segmentation fallback chain beyond flood-fill.
- Exact quality thresholds (`QUALITY_THRESHOLDS`) need tuning on real photos.
