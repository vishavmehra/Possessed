# Requirements Document - Collab Matchmaker (F22)

## Introduction

Collab Matchmaker looks at the user's creatures and proposes exactly three fusion pairings, each with a specific reason, so the user knows what to put on the Stitch operating table. It is a pure, deterministic function in `shared/matchmaker/`; it makes no network calls and uses no AI. Authority: `CLAUDE.md`, `docs/06_FEATURE_SPECIFICATIONS.md` section 6 (F22), `.kiro/steering/*.md`. Stretch tier: build only on top of a stable Stitch.

**Implementation baseline (2026-11-25, re-audited 2026-11-25 (reconciliation pass)):** the logic and tests are written by a Kiro CLI session in this repository. Built: `shared/matchmaker/index.ts` (`suggestPairings` and the scoring helpers) and `shared/matchmaker/matchmaker.test.ts` (26 tests, all passing on 2026-11-25). Absent: any UI (nothing under `src/` imports the matchmaker; wiring into `src/rituals/stitch/` is out of scope for this spec), a recorded typecheck/lint run, a `docs/kirojournal.md` entry and a `docs/14` note. Nothing here is a claim about live AI output: the reasons are generated from product and creature data by templates, and the UI must not present them as AI-written.

## Glossary

- **Candidate**: a creature, not already excluded by options, whose `productId` resolves to a product in the supplied product list.
- **Pairing**: an unordered pair of two distinct candidates plus a score and a reason.
- **Signal**: one scored dimension (use case, buyer, colour, material, personality chemistry).

## Requirements

### Requirement 1: Exactly three pairings

**User Story:** As a user, I want three clear suggestions, so that I can choose a fusion without comparing every combination.

**Priority:** P1

#### Acceptance Criteria

1. WHEN there are at least 3 candidates THE SYSTEM SHALL return exactly 3 pairings.
2. THE SYSTEM SHALL return 3 pairings that are distinct as unordered pairs (`{A,B}` equals `{B,A}`).
3. THE SYSTEM SHALL NOT pair a creature with itself, and SHALL treat two creatures with the same `id` as one candidate.
4. IF there are fewer than 3 candidates THEN THE SYSTEM SHALL return every possible pairing (0 or 1) and set `insufficient` to true, and SHALL NOT invent pairings.
5. WHERE enough candidates exist THE SYSTEM SHALL limit any one creature to 2 of the 3 pairings, and SHALL relax this limit only when it would make 3 distinct pairings impossible.

**Verification:** example tests on the 12 demo creatures; property tests for count, distinctness, no self-pair.

### Requirement 2: Ranking is not category-only

**User Story:** As a brand or shopper, I want pairings that make commercial and creative sense, so that a fusion feels like a real collaboration.

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL score each pair from five signals: complementary use cases, target buyer overlap, colour harmony, material contrast and personality chemistry.
2. THE SYSTEM SHALL NOT use equal category as a positive signal; WHEN two products share a category THE SYSTEM SHALL reduce the score.
3. WHEN a product field needed for a signal is missing or malformed (no material, no buyer, invalid hex) THE SYSTEM SHALL use a neutral value for that signal and SHALL NOT throw.
4. THE SYSTEM SHALL expose each signal score (0..1) on every pairing so the UI and tests can inspect them.

**Verification:** unit tests per scoring helper; test that two same-category products score lower than an otherwise equal cross-category pair.

### Requirement 3: Specific reasons

**User Story:** As a user, I want to know why a pairing was suggested, so that I trust it.

**Priority:** P1

#### Acceptance Criteria

1. THE SYSTEM SHALL attach a non-empty `reason` to every pairing.
2. THE SYSTEM SHALL name both creatures and cite at least one concrete signal detail (for example both use-case domains, both colours, both materials or both personalities).
3. THE SYSTEM SHALL build reasons only from supplied data; it SHALL NOT state health, safety, price or competitor claims, and SHALL NOT invent brand facts.
4. THE SYSTEM SHALL keep each reason at or below 280 characters.

**Verification:** property test that every reason is non-empty, names both creatures and is within the length cap.

### Requirement 4: Purity, determinism and immutability

**User Story:** As a developer, I want a pure function, so that results are reproducible and parents stay untouched.

**Priority:** P0

#### Acceptance Criteria

1. THE SYSTEM SHALL return identical output for identical input, with no use of `Math.random`, `Date` or other ambient state.
2. THE SYSTEM SHALL return the same output regardless of the order of the input arrays; ties SHALL be broken by creature id.
3. THE SYSTEM SHALL NOT mutate the creatures, products or options it receives (verified with deep-frozen inputs).
4. THE SYSTEM SHALL live in `shared/matchmaker/`, use only relative imports and no DOM API, so the Worker may import it.
5. THE SYSTEM SHALL ignore fusion creatures (`isFusion: true`) unless `options.includeFusions` is true.
6. WHERE `options.excludePairs` lists creature id pairs THE SYSTEM SHALL omit those pairs (for example fusions the user already made).

**Verification:** property tests for determinism, order independence and frozen inputs.
