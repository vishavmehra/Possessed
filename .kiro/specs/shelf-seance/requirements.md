# Requirements Document - Shelf Seance (F50)

## Introduction

Shelf Seance takes one photo of a shelf, finds up to four products in it and prepares each one to be awakened in a shared scene: its own cutout, silhouette polygon and face anchor, exactly as Summon prepares a single product. The user confirms or rejects each detection before anything is awakened. Authority: `CLAUDE.md` section 4.13, `docs/06_FEATURE_SPECIFICATIONS.md` section 12.2, `.kiro/steering/*.md`. Stretch tier (Tier 2): build only on top of a stable Summon.

**Scope of this spec:** the engine in `src/engine/shelf/` (pure logic plus interfaces for the browser-only parts). No UI, no network calls, no persistence, no creature creation and no shared multi-creature scene; those are later work for their owners.

**Deviation from docs/06 §12.2:** the doc proposes "MediaPipe object detection". This spec instead reuses the Summon interactive segmenter (MediaPipe magic touch, colour flood-fill fallback) driven by seed points, so no new model asset is needed and every product gets a real mask, not only a box. An object detector can be added later as another seed source.

## Glossary

- **Shelf image**: the decoded working-size photo (`PixelImage`) the user took or uploaded.
- **Seed**: a normalised point the segmenter is aimed at. Either a user **tap** or an automatic **grid** seed.
- **Candidate**: a seed whose mask passed the quality score.
- **Product**: a kept candidate after duplicate suppression, prepared by the Summon pixel pipeline. Status `ready` or `failed`.
- **Review**: the per-product decision `pending`, `confirmed` or `rejected`.

## Requirements

### Requirement 1: Seeds

**User Story:** As a user, I want to either tap the products I care about or let Possessed look for them, so that I can awaken a shelf quickly.

#### Acceptance Criteria

1. WHEN the mode is `taps` THE SYSTEM SHALL use the user's taps, in order, as seeds.
2. IF a tap lies outside the image or has a non-finite coordinate THEN THE SYSTEM SHALL drop it.
3. IF a tap lies within the minimum distance (default 0.03, normalised) of an earlier kept tap THEN THE SYSTEM SHALL drop it as a double tap.
4. THE SYSTEM SHALL keep at most four taps.
5. WHEN the mode is `auto` THE SYSTEM SHALL generate a deterministic row-major grid of seeds (default 8 columns x 3 rows) inside a margin (default 0.06), and SHALL clamp invalid grid options instead of failing.
6. THE SYSTEM SHALL give every seed a stable id (`t<i>` for the i-th tap, `g<row>-<col>` for grid seeds).

### Requirement 2: Candidate scoring

**User Story:** As a user, I want only plausible products to be offered, so that I do not have to reject the wall and the shelf edge.

#### Acceptance Criteria

1. THE SYSTEM SHALL run exactly one segmentation per seed.
2. IF the mask is empty THEN THE SYSTEM SHALL reject the seed with reason `empty`.
3. IF the mask covers less than 0.4% of the image THEN THE SYSTEM SHALL reject the seed with reason `too-small`.
4. IF the mask covers more than 45% of the image (grid seed) or 80% (tap) THEN THE SYSTEM SHALL reject the seed with reason `too-large`.
5. IF the mask reaches three or more image edges THEN THE SYSTEM SHALL reject the seed with reason `background`.
6. IF no mask pixel lies within 1% of the long side of the seed THEN THE SYSTEM SHALL reject the seed with reason `seed-outside`.
7. THE SYSTEM SHALL score every accepted mask in [0, 1] as solidity x edge factor x size factor x segmenter confidence.
8. Every rejection SHALL carry a user-facing message.

### Requirement 3: Duplicate suppression

**User Story:** As a user, I want each product to appear once, so that two seeds on the same bottle do not create twin creatures.

#### Acceptance Criteria

1. THE SYSTEM SHALL rank candidates by score, then top-to-bottom, left-to-right, then id.
2. WHILE walking candidates in rank order THE SYSTEM SHALL suppress a candidate whose mask IoU with an already kept candidate is at least 0.5, or whose intersection over the smaller area is at least 0.85.
3. THE SYSTEM SHALL keep at most four products and SHALL report further distinct products as `overCap`.
4. Every candidate SHALL end in exactly one of kept, suppressed or overCap, and every suppressed candidate SHALL name the better-ranked candidate that suppressed it.
5. The result SHALL NOT depend on the order of the input candidates.

### Requirement 4: Per-product preparation

**User Story:** As a user, I want each product to get its own cutout and face, so that each creature keeps its own identity.

#### Acceptance Criteria

1. FOR each kept candidate THE SYSTEM SHALL run the Summon pixel pipeline (`processMask`) with the candidate mask and its seed.
2. WHEN preparation succeeds THE SYSTEM SHALL produce a `ready` product with cutout, aligned cutout mask, cutout box, colours, accent, identify crop, a `FaceAnchor` that passes the shared Zod schema, and a polygon of at least 3 `NormPoint`s that passes the shared Zod schema.
3. IF the mask fails Summon validation, the anchor or polygon fails its schema, or preparation throws THEN THE SYSTEM SHALL produce a `failed` product with a failure code and message.
4. THE SYSTEM SHALL order products left to right by bounding-box centre and assign slots 0..n-1.

### Requirement 5: Fault isolation

**User Story:** As a user, I want one bad product not to ruin the seance, so that the other products still awaken (docs/06 §12.2).

#### Acceptance Criteria

1. IF segmentation throws, or returns a mask of the wrong size, for one seed THEN THE SYSTEM SHALL reject that seed with reason `segment-failed` and SHALL continue with the other seeds.
2. IF preparation fails for one product THEN THE SYSTEM SHALL mark only that product `failed` and SHALL leave the other products unchanged.
3. THE SYSTEM SHALL reject the whole run only when it is aborted (`VisionError('aborted')`) or the image buffer is malformed (`VisionError('bad-image')`).
4. THE SYSTEM SHALL NOT modify the shelf image.

### Requirement 6: Review

**User Story:** As a user, I want to confirm or reject each detection, so that only the right products are awakened.

#### Acceptance Criteria

1. Every product SHALL start with review `pending`.
2. WHEN the user confirms a `ready` product THE SYSTEM SHALL set it to `confirmed`; WHEN the user rejects or resets a product THE SYSTEM SHALL set it to `rejected` or `pending`.
3. IF the user confirms a `failed` product THEN THE SYSTEM SHALL refuse with reason `not-ready` and a message.
4. IF a confirmation would make more than four products confirmed THEN THE SYSTEM SHALL refuse with reason `limit-reached`.
5. IF the product id is unknown THEN THE SYSTEM SHALL refuse with reason `unknown-product`.
6. THE SYSTEM SHALL never mutate the products it is given.
7. THE SYSTEM SHALL return as awakenable only confirmed `ready` products, in slot order, at most four.

### Requirement 7: Boundaries

#### Acceptance Criteria

1. THE SYSTEM SHALL make no network calls; nothing in this engine sends pixels anywhere.
2. THE SYSTEM SHALL reach the browser-only segmenter and the optional worker runner only through injected interfaces (`ShelfSegmenter`, `ShelfDeps.process`), so the full flow runs in node with fakes.
3. Progress events SHALL report real counts (seeds scanned, products prepared), never estimated percentages.
