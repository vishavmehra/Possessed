# Implementation Plan - Website Widget (F57)

Boxes are ticked only for work that exists in the repository and was verified. Verification on 2026-11-25:
`node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts` (3 files, 48 tests passed),
`node widget/scripts/build.mjs` (9632 B raw, 4137 B gzip, 3568 B brotli; within budget; no secret patterns), and a
one-off headless Chromium check (Playwright from the root `node_modules`) of `widget/example.html` served on
127.0.0.1:5180 against the shared dev server on 127.0.0.1:5173. This work was done in a Kiro session; it is not yet
recorded in `docs/kirojournal.md` (append-only, owner to add).

- [x] 1. Spec
  - [x] 1.1 `requirements.md` (EARS)
  - [x] 1.2 `design.md` (modules, sandbox decision, isolation, states, budget)
  - [x] 1.3 `tasks.md`

- [x] 2. Package scaffold in `widget/` (own `package.json`, `tsconfig.json`, `vitest.config.ts`; no dependencies)
  - _Requirements: 7.1_

- [x] 3. Pure modules
  - [x] 3.1 `src/config.ts`: `parseConfig`, `parseAccent`, `parseHex`, `contrastRatio`, `inkFor`, `isAllowedOrigin`, `frameUrl`, `SANDBOX`, `ALLOW`
  - [x] 3.2 `src/styles.ts`: `buildCss`, `corner`
  - [x] 3.3 `src/schedule.ts`: `scheduleOnce`
  - _Requirements: 1.1-1.8, 2.2, 2.3, 3.2, 3.5, 4.1-4.3, 6.1_

- [x] 4. DOM modules
  - [x] 4.1 `src/mount.ts`: host element, shadow root, bubble, non-modal dialog panel, lazy iframe, status region, Escape and focus return
  - [x] 4.2 `src/index.ts`: `document.currentScript` boot, idle scheduling, body wait, error containment
  - _Requirements: 2.1, 2.4, 2.5, 3.1, 3.3, 3.4, 4.4, 5.1-5.6, 6.2-6.4_

- [x] 5. Build and budget: `scripts/build.mjs` (Rolldown IIFE, size report, budget and secret-pattern gate)
  - _Requirements: 4.5, 7.1-7.3_

- [x] 6. Tests (node, no jsdom)
  - [x] 6.1 `config.test.ts`: examples, rejection cases, origin rules, sandbox flags, fast-check properties, parity with `isValidCreatureId` and `tokens.css`
  - [x] 6.2 `styles.test.ts`: important reset, corners, z-index, reduced motion, rest-frame keyframes, property: only `#rrggbb` reaches the CSS
  - [x] 6.3 `schedule.test.ts`: idle, timeout fallback, each interaction, exactly once, cleanup, cancel

- [x] 7. `example.html` with hostile host CSS; browser check (desktop 1280x800 normal and reduced motion, mobile 375x700):
  no DOM before idle, nothing added to `<head>`, no `window` globals, host button keeps its style, no request to
  5173 before opening, Tab reaches the bubble, Enter opens and focuses Close, iframe attributes as specified, shopper
  page renders inside, status clears on load, Escape closes and refocuses the bubble, face animation `none` under
  reduced motion, mobile panel 359x600 at 8,8.

- [ ] 8. Not done
  - [ ] 8.1 Type check of `widget/` (`node node_modules/typescript/bin/tsc -p widget/tsconfig.json`): left to the reviewer
  - [ ] 8.2 Screen reader pass (NVDA/VoiceOver) and real phone check; only headless Chromium was used
  - [ ] 8.3 Firefox and Safari check (`adoptedStyleSheets` fallback path not exercised)
  - [ ] 8.4 The 15 s "did not answer" state was not triggered in the browser check
  - [ ] 8.5 Serving the built file from the Possessed origin (copy into the app's `public/widget/` or a Pages rule): needs the app owner
  - [ ] 8.6 Published creatures outside the Demo Crypt (partitioned iframe storage): needs the publish flow
  - [ ] 8.7 `docs/kirojournal.md` entry and `docs/14` decision record for the budget
