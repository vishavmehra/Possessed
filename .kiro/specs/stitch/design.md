# Design Document - Stitch

## Overview

Stitch has a data half and a visual half. The data half is pure and testable: concept (Spirit Router or offline), cut plan, geometry validation, personality blend. The visual half is the Operating Table scene (React Three Fiber) plus a canvas composition of the two parent cutouts along the seam. A GSAP timeline orchestrates the ritual; lightning/seam particles are decorative and never gate success.

## Architecture

```mermaid
sequenceDiagram
  participant U as User
  participant S as StitchPage (src/rituals/stitch)
  participant R as Spirit Router /fuse
  participant G as fusion/cutPlan.ts + geometry.ts
  participant C as fusion/compose.ts
  participant D as Dexie
  U->>S: drop creature A and B, pull lever
  S->>R: FuseRequest (identities + personalities + brand)
  R-->>S: FuseResponse or error
  S->>S: on error: offlineFuse (labelled)
  S->>G: validateCutPlan / analysePlan
  G-->>S: ok, or errors -> default split plan
  S->>C: composeFusion(imgA, imgB, plan)
  C-->>S: fused canvas + seam geometry
  S->>S: GSAP timeline (lightning, merge, seams, reveal)
  S->>D: put Creature(isFusion) + Fusion
```

## Components

| Concern | Path |
|---|---|
| Cut plan + validation | `src/engine/fusion/cutPlan.ts` (`validateCutPlan`, `analysePlan`, `buildGeometry`, `FusionGeometryError`, `LIMITS`) |
| Polygon math | `src/engine/fusion/geometry.ts` (`isClosedPolygon`, `signedArea`, `withWinding`, `dedupe`) |
| Seam stitches | `src/engine/fusion/seams.ts` (`stitchMarks`, `stitchProgress`, `threadPath`) |
| Composition | `src/engine/fusion/compose.ts` (`composeFusion`, `paintStitches`, `FusionError`) |
| Image analysis | `src/engine/fusion/analysis.ts` (face anchor, dominant colours) |
| Orchestrator | `src/engine/fusion/runFusion.ts` (`runFusion`, `checkFusionPair`, `FusionRunError`, progress events concept, cutPlan, validate, combine, creature) |
| Persistence | `src/engine/fusion/persist.ts` (`persistFusion`, rolls back on failure) |
| Table placement | `src/engine/fusion/table.ts` (`TABLE_NODES`, `parentPlacement`, `fusedPlacement`) |
| Silhouette | `src/engine/fusion/outline.ts` (`traceOutline`, `convexHull`) |
| Personality blend | `shared/personalityBlend.ts` (`blendCreatureConfig`) |
| Offline fallback | `shared/offline/fuse.ts` (`offlineFuse`, `buildCutPlan`, `fuseSeed`) |
| Seam/lightning particles | `src/engine/particles/{seam,bolt}.ts` |
| Seam and lightning visuals | `src/components/fx3d/{StitchSeam,Lightning}.tsx` |
| Page + table scene | `src/rituals/stitch/StitchPage.tsx` (placeholder), `src/rituals/lab/fusion/` (lab sandbox, working) |
| Contracts | `shared/schemas.ts`: `FusionConcept`, `FusionCutPlan`, `FuseRequest`, `FuseResponse`, `Fusion` |

## Data model

`FusionCutPlan` is versioned (`version: 1`) with `sourceA`/`sourceB` regions, proportions (0.1..0.9), transforms and a `seamPath` of 2..64 normalised points. Coordinates are normalised to the cutout bounds, origin top-left, y down. A `Fusion` row links `creatureAId`, `creatureBId` and `resultingCreatureId`.

## Error handling

| Failure | Behaviour |
|---|---|
| Missing parent asset | block with explanation |
| `/fuse` failure/invalid | one repair, then labelled `offlineFuse` |
| Invalid cut plan | default split plan, fallback reported |
| `composeFusion` throws | parents untouched, retry offered |
| Particles/WebGL failure | skip decoration, still reveal result |

## Testing strategy

- Property: every plan from `buildCutPlan` validates; random malformed plans never throw (they return errors); polygon closed/finite/>=3 distinct vertices; `stitchProgress` monotonic and in [0,1]; same seed -> same plan; parent creature objects deep-equal before and after.
- Unit: `offlineFuse` output parses as `FuseResponse` with exactly three features; guardrails reject unsupported claims in concept fields.
- Visual: operating-table scene and animation cannot be unit-tested; verify in browser at desktop/mobile/reduced-motion and record what was observed. Golden frames: `scripts/golden-frames.mjs` exists but its route list has no Stitch or fusion frame yet.
