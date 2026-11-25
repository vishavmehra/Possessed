# Design Document - Seance Room

## Overview

An engine with no DOM, React, or network: the session is an immutable snapshot; pure reducers change it; a pure seeded function picks the next speaker; an async generator runs the conversation; a thin controller exposes moderator actions and a subscribable snapshot for React. Spirit calls, guardrails and the clock are injected (`SeanceDeps`), so everything is reproducible from a seed.

## Architecture

```mermaid
flowchart TD
  UI["SeancePage (src/rituals/seance)"] -->|moderator actions| Ctrl["controller.SeanceController"]
  UI -->|for await| Run["runner.runSeance(ctrl, deps, opts)"]
  Ctrl --> Sess["session.ts reducers (immutable)"]
  Run --> Turns["turns.decideNextTurn (pure, seeded)"]
  Turns --> Intent["intents.chooseIntent / buildSpeakRequest"]
  Run -->|deps.speak| Spirit["Spirit Router /speak (src/services/spirit.ts)"]
  Spirit --> Run
  Run --> Guard["guardrails.checkText + moderation.playfulCheck"]
  Guard --> Line["commit TranscriptEntry (source tag)"]
  Line --> React["reactions.pickReactions"]
  Line --> UI
  Ctrl -->|interject, mute, remove, cue| Epoch["epoch bump invalidates in-flight line"]
```

Event order per turn: `[user-line] speaking-start [line-discarded | (error)(moderation) line reaction* turn-end]`. The generator is pull-based, so the UI that awaits voice playback before pulling past `turn-end` gets perfect turn-taking.

## Components

| Concern | Path |
|---|---|
| Types, limits, config | `src/engine/seance/types.ts` |
| Session model and reducers | `src/engine/seance/session.ts` (`createSeance`, `addCreature`, `toSeanceCreature`, `canConverse`) |
| Turn manager | `src/engine/seance/turns.ts` (`decideNextTurn`, rules 0-N in the file header) |
| Intents | `src/engine/seance/intents.ts` (`PAIR_BOOSTS`, `chooseIntent`, `buildSpeakRequest`) |
| Moderation | `src/engine/seance/moderation.ts` (`moderateUserText`, `playfulCheck`, `REFUSALS`) |
| Reactions | `src/engine/seance/reactions.ts` |
| Runner and controller | `src/engine/seance/runner.ts`, `controller.ts`, `index.ts` |
| Test kit | `src/engine/seance/testkit.ts` (fake speak/check/clock) |
| Page | `src/rituals/seance/SeancePage.tsx` |
| Shared | `shared/schemas.ts` (`SpeakRequest`, `SpeakResponse`, `Emotion`, `PersonalityId`), `shared/guardrails`, `shared/offline/rng.ts` |

## Data model

`SeanceSession` (id, seed, topic, creatures[], transcript[], status, round counters, epoch, pendingUser, cue, config, moderation counters, speakTimes, consecutiveErrors). `TranscriptEntry` records speaker, text, emotion, intent, target, interrupt `cutAt`, reactions, `source`, `moderation`. Sessions are in-memory only; persistence of transcripts is not specified (do not add without a decision).

## Error handling

| Failure | Behaviour |
|---|---|
| Spirit call throws | canned persona line, `source: 'fallback'`, `error` event; three in a row end the round |
| Spirit offline mode | line tagged `offline` |
| Guardrail/playful violation | rewrite or in-character refusal, counters updated |
| Moderator interjects mid-generation | prefetched line discarded, user line answered next |
| End/pause/navigate | abort signal races the in-flight call |

## Testing strategy

- Property (fast-check, node): across random seats, sliders, seeds and transcripts: no creature takes a third consecutive turn; every unmuted creature speaks within 2N turns; `decideNextTurn` determinism (call twice, equal); muted creatures never speak; `cutAt` within the interrupted text; runner emits events in the documented order; end/abort stops promptly with no further lines.
- Moderation: unsafe user text never reaches a prompt; every refusal line passes `checkText`; sanitised output length caps hold.
- Not node-testable: voice playback sync, bubble animation, 3D table. Verify in a browser and record what was observed.
