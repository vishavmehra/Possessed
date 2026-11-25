---
inclusion: fileMatch
fileMatchPattern: ["**/*.test.ts", "**/*.test.tsx", "**/*.property.test.ts", "tests/**/*", "vitest.config.ts", "e2e/**/*"]
---

# Possessed - Testing Steering

Authority: `CLAUDE.md` section 15, `docs/09_TESTING_AND_QUALITY.md`, `docs/18_TESTING_AND_QA_STRATEGY.md`. Never report a test as passing unless it was executed and its output observed. Never hide or delete a failing test; never weaken a test or edit production code just to turn a result green (the QA Exorcist agent may not touch production source).

## Setup (verified in repo)

- Vitest 5, environment `node` (no jsdom), `include`: `src/**/*.test.ts`, `shared/**/*.test.ts`, `worker/**/*.test.ts`. Pool `threads`, `maxWorkers: 2`. Aliases `@` and `@shared`. No named projects exist yet: `vitest --project pbt` does NOT work today.
- fast-check 4 for property tests. Tests live beside code: `foo.ts` + `foo.test.ts`; property-focused files may use `*.property.test.ts`.
- Run the smallest relevant set: `npx vitest run <paths>`, or `npx vitest related <changed-file> --run`. Type check: `npm run typecheck`. Lint: `npm run lint`. `playwright` exists in `node_modules` and is imported by `scripts/shot.mjs`, but it is NOT declared in `package.json` (open item for the owner); browser checks use `scripts/shot.mjs` or the Playwright MCP server, and there are no Playwright E2E specs yet.
- Visual regression is `node scripts/golden-frames.mjs` (local only, needs the shared dev server; baselines in `tests/golden/`; a hook or agent must never run it with `--update`). `tests/e2e/` is empty: there are no Playwright E2E specs yet.
- Keep logic DOM-free so it is testable in node. React components are verified in a browser, not by node tests.

## Required properties (CLAUDE.md section 15.2) and where they live

| Property | Invariant | Existing tests |
|---|---|---|
| Mesh deformation | no triangle flips, area within +-15% (`AREA_TOLERANCE`), no NaN | `src/engine/rig/mesh.test.ts` |
| Viseme timeline | ordered, gap-free, covers [0,duration], ends within 50 ms of audio | `src/engine/voice/visemes.test.ts` |
| Voice config | every preset x slider combo valid | `shared/personalities.test.ts` |
| Fusion cut plan | closed, non-empty, finite polygon, parents untouched | `src/engine/fusion/{cutPlan,geometry,seams,analysis,outline,runFusion,persist,table}.test.ts` |
| Reel export | frames = FPS x duration (exact), 15-30 s | `src/engine/reel/{timing,export,renderer,audioPlan}.test.ts` |
| Cache key | same input same key, different input different key | `shared/cacheKey.test.ts` |
| Guardrail filter | blocks banned claims, injection cannot override | `shared/guardrails/guardrails*.test.ts` |
| Possession meter | never decreases, thresholds 50/80/100 fire once | `src/engine/possession/meter.test.ts`, `src/state/possession.test.ts` |
| Arena tally | tally equals accepted votes, one vote per device per round | `shared/arena/{tally,engine,room,protocol}.test.ts`, `src/engine/arena/mood.test.ts`, `worker/src/arena/arena.test.ts` |

Property failures must print seed and input; record real failing seeds in `docs/kirojournal.md` only when they actually occurred. A passing run is evidence, not proof, and a property test that merely passes once is not a "caught bug".

## Conventions

- Arrange deterministic inputs: inject clocks/RNG (see `shared/offline/rng.ts`, `exorcise.ts` time injection); never depend on wall-clock or `Math.random` in logic under test.
- Test failure and fallback paths (camera denied, segmentation fails, provider down, invalid model JSON, IndexedDB write failure) as first-class cases, with fallbacks labelled rather than faking success.
- Demo/seeded fixtures carry `isDemo: true`. Use synthetic or licensed fixtures only.
- Mock providers in unit tests; keep real-provider tests separate and clearly marked.
- Test output reporting: state the exact command, number of files and tests, and any failures. If something could not be run, say so.
