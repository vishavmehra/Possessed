# Design Document - Haunt

## Overview

Haunt has three loosely coupled parts: an AR session (camera + MindAR tracker + Three.js anchor), a public creature page with grounded Q&A that works without AR, and the Whispers pipeline that anonymises and aggregates questions. The AR session is a small state machine; Q&A goes through the Spirit Router and the deterministic guardrails.

## Architecture

```mermaid
flowchart TD
  QR["QR code -> /haunt/:creatureId"] --> Page["HauntPage"]
  Page -->|AR supported + permitted| AR["ar/session.ts: camera video + three canvas"]
  Page -->|else| Plain["Public creature page (non-AR)"]
  AR --> Track["mindar.ts Controller -> pose"]
  Track --> Smooth["pose.smoothPoseToward"]
  Smooth --> Anchor["creature child of tracked anchor group"]
  AR --> State["tracking.stepTrack: searching / tracking / lost"]
  Page --> Ask["Question input (text or speech)"]
  Plain --> Ask
  Ask --> Clean["sanitizeUserInput"]
  Clean --> Router["POST /ask via Spirit Router"]
  Router --> Guard["guardrails.checkText"]
  Router -. failure .-> Offline["offlineAsk (labelled)"]
  Guard --> Speak["voice + captions"]
  Guard --> Scrub["whispers/scrub.scrubForStorage"]
  Scrub --> Store["Whisper store (local Dexie / worker KV or memory)"]
  Store --> Insights["whispers/insights.summarizeWhispers"]
  Insights --> Dash["WhispersPage (+ CSV)"]
```

## Components

| Concern | Path |
|---|---|
| AR session | `src/engine/ar/session.ts`, `useArSession.ts`, `index.ts` |
| Camera and permission handling | `src/engine/ar/camera.ts`, `quality.ts` |
| MindAR loader and target compile | `src/engine/ar/mindar.ts`, `target.ts`, `public/mindar/v1.2.5/` |
| Tracking state, hints | `src/engine/ar/tracking.ts`, `types.ts` |
| Pose and placement | `src/engine/ar/pose.ts`, `placement.ts`, `viewport.ts`, `creaturePlane.ts` |
| QR | `src/engine/ar/qr.ts` |
| Non-AR fallback | `src/engine/ar/fallback.ts` |
| Q&A offline path | `shared/offline/ask.ts` |
| Guardrails | `shared/guardrails/*` |
| Whispers | `shared/whispers/{scrub,normalize,topics,lexicon,insights,csv,lang}.ts`, `api.ts` (`createWhisperReader`, `whisperFacts`) |
| Spirit client and demo data | `src/services/spirit.ts` (`ask`, `logWhisper`, `listWhispers`), `src/data/demoWhispers.ts` (labelled demo) |
| Pages | `src/rituals/haunt/HauntPage.tsx`, `src/rituals/whispers/WhispersPage.tsx`, `src/rituals/lab/ar/ArLabPage.tsx` |
| Contracts | `shared/schemas.ts`: `AskRequest`, `AskResponse`, `Whisper`, `BrandProfile`, `ProductFact` |

## Data models

`Whisper { id, productId, question, answer?, language, topicId?, isDemo, createdAt }` has no identity fields. Insights are derived, never stored as truth. The `ShopperQuestion` entity in docs/16 (planned as D1) has no identity fields either; today the Worker keeps scrubbed whispers in KV or memory and `SPIRIT_DB` is reserved and unused.

## Error handling

| Failure | Behaviour |
|---|---|
| Camera denied/unavailable | explain cause, non-AR page |
| MindAR load failure / target compile failure | explicit `ArError`, non-AR page |
| Target not recognised for 8 s (`notRecognisedAfterMs`) | `not-recognised` hint |
| `/ask` failure/invalid | one repair, labelled `offlineAsk` |
| Guardrail trip | `safeText` + `AskResponse.guardrail` |
| Whisper store failure | question still answered; storage error logged without PII |

## Privacy

Camera frames never leave the device. Questions are scrubbed (`scrubPII`) before storage; no IP/user agent/account stored with the question. Public pages never expose brand-private config or other shoppers' questions.

## Testing strategy

- Unit/property: `stepTrack` transitions (lost fades, reacquire emerges, never NaN); `smoothPoseToward` converges and never overshoots wildly; placement math; QR matrix generation; `scrubPII` fuzz (no email/phone/URL/handle survives); topic clustering counts equal records; CSV escaping.
- Not node-testable: real AR tracking and anchoring. Verify with a real printed label on a device; record device, browser, lighting and the actual outcome. Do not claim anchoring works from compile success.
