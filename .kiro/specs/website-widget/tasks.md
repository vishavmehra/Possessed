# Implementation Plan - Website Widget (F57)

Boxes are ticked only for work that exists in the repository and was verified. Verification on 2026-11-25:
`node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts` (3 files, 48 tests passed),
`node widget/scripts/build.mjs` (9632 B raw, 4137 B gzip, 3568 B brotli; within budget; no secret patterns), and a
one-off headless Chromium check (Playwright from the root `node_modules`) of `widget/example.html` served on
127.0.0.1:5180 against the shared dev server on 127.0.0.1:5173. This work was done in a Kiro session; it is not yet
recorded in `docs/kirojournal.md` (append-only, owner to add). Reconciled 2026-11-25 in a Kiro IDE session: every box was re-checked against the tree and the cited test files were run with `node node_modules/vitest/vitest.mjs run <file>`; typecheck and lint were not run in this job. Before: 18/26 ticked. After: 18/26 ticked.

- [x] 1. Spec
  - Evidence (reconciled 2026-11-25): documents `.kiro/specs/website-widget/requirements.md`, `.kiro/specs/website-widget/design.md`, `.kiro/specs/website-widget/tasks.md`.
  - [x] 1.1 `requirements.md` (EARS)
  - [x] 1.2 `design.md` (modules, sandbox decision, isolation, states, budget)
  - [x] 1.3 `tasks.md`

- [x] 2. Package scaffold in `widget/` (own `package.json`, `tsconfig.json`, `vitest.config.ts`; no dependencies)
  - _Requirements: 7.1_
  - Evidence (reconciled 2026-11-25): code `widget/package.json` (no `dependencies` field), `widget/tsconfig.json`, `widget/vitest.config.ts`; test run `node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts` picks up `widget/src/config.test.ts` ("builds a full config from a minimal tag"), 3 files, 48/48 passed.

- [x] 3. Pure modules
  - Evidence (reconciled 2026-11-25): code `widget/src/config.ts`, `widget/src/styles.ts`, `widget/src/schedule.ts`; tests `widget/src/config.test.ts` ("grants exactly scripts, same-origin and forms", "encodes the id and adds no host data"), file passes 29/29; `widget/src/styles.test.ts` ("stays under the z-index ceiling"), file passes 10/10; `widget/src/schedule.test.ts` ("runs exactly once even when idle and interactions race"), file passes 9/9.
  - [x] 3.1 `src/config.ts`: `parseConfig`, `parseAccent`, `parseHex`, `contrastRatio`, `inkFor`, `isAllowedOrigin`, `frameUrl`, `SANDBOX`, `ALLOW`
  - [x] 3.2 `src/styles.ts`: `buildCss`, `corner`
  - [x] 3.3 `src/schedule.ts`: `scheduleOnce`
  - _Requirements: 1.1-1.8, 2.2, 2.3, 3.2, 3.5, 4.1-4.3, 6.1_

- [x] 4. DOM modules
  - Evidence (reconciled 2026-11-25): code `widget/src/mount.ts` (host element + open shadow root, bubble with `aria-expanded`, `role="dialog"` `aria-modal="false"` panel, iframe created on first open with `SANDBOX`/`ALLOW`/`referrerpolicy`, `aria-live` status, `SLOW_MS` 15 s message, Escape closes and refocuses the bubble), `widget/src/index.ts` (`document.currentScript` boot, `scheduleOnce`, `DOMContentLoaded` wait, try/catch containment). No node test covers the DOM modules (by design, no jsdom); behaviour rests on the dated 2026-11-25 headless Chromium check recorded in this preamble and in task 7.
  - [x] 4.1 `src/mount.ts`: host element, shadow root, bubble, non-modal dialog panel, lazy iframe, status region, Escape and focus return
  - [x] 4.2 `src/index.ts`: `document.currentScript` boot, idle scheduling, body wait, error containment
  - _Requirements: 2.1, 2.4, 2.5, 3.1, 3.3, 3.4, 4.4, 5.1-5.6, 6.2-6.4_

- [x] 5. Build and budget: `scripts/build.mjs` (Rolldown IIFE, size report, budget and secret-pattern gate)
  - _Requirements: 4.5, 7.1-7.3_
  - Evidence (reconciled 2026-11-25): code `widget/scripts/build.mjs` (Rolldown `format: 'iife'`, raw/gzip/brotli report, `BUDGET` 12 KB raw / 5 KB gzip, `SECRET_PATTERNS` gate, exit 1 on failure); output `widget/dist/possessed-widget.js` exists (9632 B, matching the preamble). Build result is the dated 2026-11-25 run recorded in this preamble; the build was not re-run in this job because it rewrites `widget/dist/`.

- [x] 6. Tests (node, no jsdom)
  - Evidence (reconciled 2026-11-25): `node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts`: 3 files, 48/48 passed; `widget/src/config.test.ts` 29/29 ("ID_RE agrees with isValidCreatureId in src/engine/ar/qr.ts", "PALETTE matches src/styles/tokens.css"), `widget/src/styles.test.ts` 10/10 ("resets host styles with important declarations", "property: only validated #rrggbb colours reach the stylesheet"), `widget/src/schedule.test.ts` 9/9 ("falls back to a timeout when requestIdleCallback is missing", "cancel() removes everything and run never fires").
  - [x] 6.1 `config.test.ts`: examples, rejection cases, origin rules, sandbox flags, fast-check properties, parity with `isValidCreatureId` and `tokens.css`
  - [x] 6.2 `styles.test.ts`: important reset, corners, z-index, reduced motion, rest-frame keyframes, property: only `#rrggbb` reaches the CSS
  - [x] 6.3 `schedule.test.ts`: idle, timeout fallback, each interaction, exactly once, cleanup, cancel

- [x] 7. `example.html` with hostile host CSS; browser check (desktop 1280x800 normal and reduced motion, mobile 375x700):
  no DOM before idle, nothing added to `<head>`, no `window` globals, host button keeps its style, no request to
  5173 before opening, Tab reaches the bubble, Enter opens and focuses Close, iframe attributes as specified, shopper
  page renders inside, status clears on load, Escape closes and refocuses the bubble, face animation `none` under
  reduced motion, mobile panel 359x600 at 8,8.
  - Evidence (reconciled 2026-11-25): code `widget/example.html` (hostile `!important` resets on `*`, `button`, `svg`, `div`); result is the dated 2026-11-25 headless Chromium check recorded in this preamble. Not re-run in this job (no browser or dev-server use allowed).

- [ ] 8. Not done
  - [ ] 8.1 Type check of `widget/` (`node node_modules/typescript/bin/tsc -p widget/tsconfig.json`): left to the reviewer
    - Not done (2026-11-25): no dated tsc result for `widget/` in `docs/kirojournal.md`, `docs/_handoff/*.md` or this preamble.
  - [ ] 8.2 Screen reader pass (NVDA/VoiceOver) and real phone check; only headless Chromium was used
    - Not done (2026-11-25): no recorded screen reader or real-device result.
  - [ ] 8.3 Firefox and Safari check (`adoptedStyleSheets` fallback path not exercised)
    - Not done (2026-11-25): fallback exists in `widget/src/mount.ts` (`applyCss` appends a `<style>` on failure) but no Firefox/Safari run is recorded.
  - [ ] 8.4 The 15 s "did not answer" state was not triggered in the browser check
    - Not done (2026-11-25): code exists (`SLOW_MS = 15000`, "The creature did not answer." in `widget/src/mount.ts`), but no recorded run triggered it.
  - [ ] 8.5 Serving the built file from the Possessed origin (copy into the app's `public/widget/` or a Pages rule): needs the app owner
    - Not done (2026-11-25): `public/widget/` does not exist and no Pages rule serves `possessed-widget.js`.
  - [ ] 8.6 Published creatures outside the Demo Crypt (partitioned iframe storage): needs the publish flow
    - Not done (2026-11-25): no publish flow exists; requirements.md "Known limitation" still applies.
  - [ ] 8.7 `docs/kirojournal.md` entry and `docs/14` decision record for the budget
    - Not done (2026-11-25): `docs/kirojournal.md` has no widget entry; `docs/14` only lists "Website widget." in the original stretch list (line 633).
