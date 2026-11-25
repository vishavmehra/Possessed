# Kiro development journal: Possessed

This journal records the work Kiro did on Possessed for Kiroween 2026. Every entry is taken from a Kiro run log in
`scratch/kiro-runs/`, the job prompt in `scratch/kiro-jobs/*.json`, and the git commit that landed the change
(`git log --grep=^Kiro:`). Test numbers are copied from the logs. Where a log does not show something, the entry says so.

## How the jobs ran

- **Surface:** Kiro CLI, headless. `scratch/kiro-jobs/run.mjs` starts one `kiro-cli chat --no-interactive --model <model>`
  process per job, a few at a time, and writes the full output to `scratch/kiro-runs/<job>.log` with an
  `exit=<code> model=<model> seconds=<n>` footer.
- **Tool trust:** most jobs ran with `--trust-tools=fs_read,fs_write,execute_bash`. Job 20 ran with `--trust-all-tools`
  so it could fetch web pages. Job 15 shows the difference: its web fetch was refused ("tool permission approval is not
  supported in non-interactive mode").
- **Models:** `claude-opus-5.5` and `glm-5`, chosen per job with `--model`. Jobs 01 to 03 have no model footer in their
  logs and no entry in the job files, so their model is not recorded.
- **Rules:** every prompt starts with the same shared rules (from `jobs.json`): read `.kiro/steering/*.md` first, edit
  only the listed files, no git commands, never read secrets files, run vitest through `node node_modules/vitest/vitest.mjs`,
  and end with files changed, commands run with real results, and what could not be done.
- **Review:** a reviewer checked each result before it was committed. Two jobs were sent back as review-fix jobs (14 and
  15) and both fixes were committed.
- **Date:** all jobs below ran on 2026-11-25 (IST).

## Summary

| Job | Model | Surface | Result | Commit |
|---|---|---|---|---|
| 01 Nebius provider | not recorded | CLI, spec-driven | 8/8 tests after a first failing run | `0ae0611` |
| 02 Collab Matchmaker | not recorded | CLI, spec-driven | 26/26 tests | `ae714e8` |
| 03 Matchmaker typecheck | not recorded | CLI | 26/26 tests, no tsc errors in `shared/matchmaker` | `e717c63` |
| 04 Vite proxy and chunks | claude-opus-5.5 | CLI | entry chunk 470.20 kB to 163.91 kB | `f02da1f` |
| 05 Cloudflare headers and redirects | glm-5 | CLI | 7/7 tests; sent back in review | `451060f` |
| 06 Licence notices | claude-opus-5.5 | CLI | no code; 5 licences flagged | `a2a1eb8` |
| 07 MCP config | glm-5 | CLI | smoke test 14/14; sent back in review | `69afd48` |
| 08 Possession store | claude-opus-5.5 | CLI | 6 tests; one subtask declined with reason | `ee634db` |
| 09 Crypt store | claude-opus-5.5 | CLI | 17 tests (11 new) | `7e9fa47` |
| 10 Arena local host dispose | glm-5 | CLI | 9 tests (3 new) | `ca18f9e` |
| 11 Voice duck | claude-opus-5.5 | CLI | 106 tests | `3b7b890` |
| 12 Property-test audit | claude-opus-5.5 | CLI | 9 new property tests pass | `e8d6890` |
| 13 Package scripts | glm-5 | CLI | selftest 14/14 | `0a5dd20` |
| 14 Review fix: MCP merge | glm-5 | CLI | selftest 14/14 | `3d003a1` |
| 15 Review fix: `/_app` assets dir | claude-opus-5.5 | CLI | 9/9 tests, build passes | `144428a` |
| 16 Startup path | claude-opus-5.5 | CLI | 65 tests; startup JS -176 kB | `fba719d` |
| 17 Demo PNGs | claude-opus-5.5 | CLI | 6/6 tests; 6.0 MB to 3.3 MB | `59c6185` |
| 18 GLB optimisation | claude-opus-5.5 | CLI | log ends mid-command; no report | none |
| 19 CI workflow check | glm-5 | CLI | no changes needed | `7a0afc8` |
| 20 Licences checked online | claude-opus-5.5 | CLI, all tools trusted | no code; GPL risk confirmed | `5c92949` |

## Jobs

### 01 Nebius Token Factory provider (spec-driven)
- **Files:** created `.kiro/specs/nebius-provider/{requirements,design,tasks}.md`, `worker/src/providers/nebius.ts`,
  `worker/src/providers/nebius.test.ts`. No existing file edited.
- **What:** an optional last-resort provider adapter behind the Spirit Router `Provider` interface, with EARS
  requirements, a design with an Integration section for the owner of the routing files, and a task list. Tasks 1 to 4
  are ticked; wiring, live verification and docs are left unticked.
- **Tests:** `npx.cmd vitest run worker/src/providers/nebius.test.ts` (plain `npx` was blocked by PowerShell). The first
  run failed the secret-leakage test; after the fix the file passed, 1 file, 8 tests. All tests use a mocked `fetch`;
  nothing was run against the live API.
- **Bug found and fixed (key leak):** the shared `safeLabel` helper let a key-like token through when the provider echoed
  it in `error.type`. `nebius.ts` now drops any error label containing the first 8 characters of the key. Kiro reported
  that `anthropic.ts` and `gemini.ts` use `safeLabel` the same way and may have the same gap, and did not touch them.
- **Also reported:** `Provider.id` only allows `'gemini' | 'anthropic'`, so the adapter returns
  `Omit<Provider,'id'> & { id: 'nebius' }` until the union is widened; the default model ids are unverified.

### 02 Collab Matchmaker, F22 (spec-driven)
- **Files:** created `.kiro/specs/collab-matchmaker/{requirements,design,tasks}.md`, `shared/matchmaker/index.ts`,
  `shared/matchmaker/matchmaker.test.ts`.
- **What:** `suggestPairings` returns exactly 3 distinct fusion pairs from at least 3 candidates, scored on use case,
  shared buyer words, colour harmony, material contrast and personality chemistry, with same-category pairs scored lower,
  ties broken by id, and each creature in at most 2 pairs unless that makes 3 pairs impossible. Kiro wrote `tasks.md`
  after the test run so the ticks match real results, and noted that the reasons come from templates, so the UI must not
  call them AI.
- **Tests:** `npx.cmd vitest run shared/matchmaker`: 1 file, 26 of 26 passed (examples on the 12 demo creatures, helper
  unit tests, fast-check properties).

### 03 Matchmaker typecheck fix
- **Files:** `shared/matchmaker/matchmaker.test.ts`, `.kiro/specs/collab-matchmaker/tasks.md`.
- **What:** fixed TS6133 (unused variable) by making the test assert that each pairing's creatures resolve to the listed
  products. No test removed. Ticked task 5.1 and noted that lint was not run, so the tick covers the typecheck only.
- **Tests:** vitest 26 of 26 passed. `npx.cmd tsc -p tsconfig.json --noEmit` showed no errors in `shared/matchmaker`;
  it still reported errors in five other places owned by other engineers, which Kiro listed.

### 04 Vite WebSocket proxy and chunk splitting
- **Files:** `vite.config.ts`.
- **What:** added `ws: true` to the `/api` proxy for the Arena socket (untested, wrangler dev was not running). Kiro read
  the installed Vite 8.3.8 / Rolldown 1.2.19 types, found `manualChunks` deprecated, and configured
  `build.rolldownOptions.output.codeSplitting.groups` with one vendor chunk per heavy library.
- **Result:** entry chunk 470.20 kB (gzip 147.39) to 163.91 kB (gzip 52.23). Total startup bytes stayed about the same
  (867.77 kB to 869.07 kB); the gain is caching, since library chunks no longer change with app code.
- **Self-caught regression:** the first config preloaded three.js and r3f on every page because r3f's chunk absorbed
  zustand. Moving zustand into `vendor-react` fixed it.
- **Verification:** three `npx.cmd vite build` runs, a sourcemap byte breakdown, and a Playwright smoke run over
  `vite preview` on six routes with 0 page or console errors.
- **Findings reported, not fixed (outside its files):** dexie, zod and `shared/personalities.ts` reach startup through
  `src/state/crypt.ts`; this became job 16.

### 05 Cloudflare Pages headers and redirects
- **Files:** created `public/_headers`, `public/_redirects`, `src/cloudflare-pages.test.ts`.
- **What:** SPA fallback `/* /index.html 200`; week-long caching for demo assets, models, MediaPipe and MindAR; immutable
  caching for hashed `/assets/*.js` and `/assets/*.css`; `nosniff`, `Referrer-Policy` and a `Permissions-Policy` limiting
  camera and microphone to self. Kiro first put the test under `public/`, saw vitest does not include that folder, and
  moved it to `src/`.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/cloudflare-pages.test.ts`: 7 passed.
- **Review outcome:** sent back. The `/assets/*.js` splat form may not be valid Pages syntax, and hashed output shared
  `/assets/` with non-hashed public files. Fixed in job 15.

### 06 LICENSE and third-party notices
- **Files:** created `LICENSE` (MIT) and `THIRD_PARTY_NOTICES.txt` (27 dependency rows plus vendored MindAR, MediaPipe
  wasm and `magic_touch.tflite`).
- **What:** read every licence from `node_modules` and `public/`, wrote UNKNOWN where the files do not say, and flagged
  GSAP (proprietary no-charge licence), mediabunny (MPL-2.0), the fonts (OFL-1.1), postprocessing (Zlib), phonemizer
  (labelled Apache-2.0 but uses eSpeak NG) and the unlicensed model file.
- **Verification:** read-only node scripts (deleted afterwards); a SHA-256 check showed the MediaPipe wasm in `public/`
  matches `node_modules`. No tests (no code).

### 07 MCP configuration
- **Files:** `.kiro/settings/mcp.json` and `.mcp.json`.
- **What:** registered the project's `possessed-mcp` server, with `autoApprove` for the 8 offline tools and not for the
  browser tools.
- **Tests:** `node mcp/tests/smoke.mjs`: 14 checks passed, exit 0.
- **Review outcome:** sent back. The job replaced `.kiro/settings/mcp.json` and dropped two existing server entries
  (the commit shows 25 lines removed). Fixed in job 14.

### 08 Possession store typing and threshold property test
- **Files:** `src/state/possession.ts`, `src/state/possession.test.ts`.
- **What:** fixed TS2322 in the generic event map without `any` or casts, by creating all three listener sets up front.
  Added a fast-check test with up to 120 random interactions per case: the value never goes down and each threshold fires
  once, in order.
- **Declined with a reason:** the task also asked the store to play the threshold sound. Kiro found `AppShell.tsx` line
  57 already plays it on the store's `threshold` event, so a second call would fire twice per threshold. It left the
  decision to the owners instead of adding the call.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/state`: 1 file, 6 tests passed.

### 09 Crypt store: removeProduct and created-creature counter
- **Files:** `src/state/crypt.ts`, `src/state/crypt.test.ts` (new).
- **What:** `removeProduct(id, { cascade })` refuses while creatures reference the product, or deletes them and the
  product in one transaction. `createdCreatureCount` is persisted in `db.settings`, only goes up, ignores demo creatures
  and edits, and on load takes the highest of its own value, the current user creatures and two older counters.
  `fake-indexeddb` is not installed, so Kiro put storage behind a small `CryptStorage` adapter and tested with an
  in-memory version.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/state`: 2 files, 17 tests passed (11 new).
- **Findings reported:** Possess, Stitch and Codex each keep their own counter in `db.settings`; deleted demo products
  come back on reload because `load()` re-saves them; image blobs and fusion children stay after a cascade.

### 10 Arena local host: clear timers on dispose
- **Files:** `src/engine/arena/localHost.ts`, `src/engine/arena/localHost.test.ts` (new).
- **Bug fixed (timer bug):** the job prompt described a late throttled-tally timer throwing "BroadcastChannel is
  closed". Kiro traced it to `schedule()` creating timers that were never tracked, so a tally flush (200 ms throttle)
  could run after `dispose()` closed the channel. It now tracks the timers in a set, clears them on dispose, and skips
  `schedule`, `send` and `broadcast` once disposed.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/engine/arena`: 2 files, 9 tests passed (3 new dispose tests).

### 11 Duck ambience while creatures speak
- **Files:** `src/engine/voice/speak.ts`, `src/engine/voice/engines.test.ts`.
- **What:** `createSpeech` ducks the ambience on the first change to `playing` and releases it exactly once on ended,
  stopped, error, dispose or `stopAllSpeech()`. Each handle gets its own duck key, because the shared `'speech'` key
  already used by three screens would make handles replace each other's duck. `maxMs` is the larger of 20 s and 3 times
  the estimated speech length, so long replies stay ducked. A throwing audio engine does not stop speech.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/engine/voice`: 4 files, 106 tests passed, including 7 new ones
  with a fake audio engine. Not checked by ear in a browser.

### 12 Property-test audit of the 13 invariants
- **Files (all new):** `src/engine/fusion/cutPlan.invariants.test.ts`, `src/engine/possession/meter.invariants.test.ts`,
  `src/engine/reel/timing.invariants.test.ts`, `shared/guardrails/guardrails.invariants.test.ts`,
  `docs/_handoff/INVARIANT-AUDIT.md`.
- **What:** mapped each invariant to its existing test. Nine were already covered. For the four gaps it wrote fast-check
  properties: the offline cut-plan generator always gives a valid closed plan without fallback; reel frame counts hold for
  fractional durations and 23.976/29.97/59.94 fps; guardrails still block a claim surrounded by unrelated verified facts,
  a mismatched language or persona chatter; the meter survives random reloads and garbage amounts.
- **Tests:** the four new files: 4 files, 9 tests passed, 13.7 s. No property failed, so Kiro reported no bug.

### 13 Package scripts
- **Files:** `package.json` (scripts only).
- **What:** added the scripts listed in the handoff docs, including `typecheck:worker`, `typecheck:tests`,
  `test:scripts`, `secret-scan`, `budget`, `e2e`, `golden:diff`, `golden:update`, `verify`, `worker:dev`,
  `worker:deploy` and `kiro:selftest`, and pointed `test` at `node node_modules/vitest/vitest.mjs`. The prompt also
  named `bundle:budget`; the result has `budget` instead.
- **Tests:** JSON parse check passed; `npm.cmd run kiro:selftest`: 14 checks passed.

### 14 Review fix: MCP merge
- **Files:** `.kiro/settings/mcp.json`.
- **What:** kept the `possessed-mcp` entry unchanged and restored the `context7` and `playwright` entries, both
  `"disabled": true`.
- **Tests:** `node .kiro/scripts/hooks.selftest.mjs`: 14 checks passed.

### 15 Review fix: hashed build output to `/_app`
- **Files:** `vite.config.ts`, `public/_headers`, `src/cloudflare-pages.test.ts`.
- **What:** set `build.assetsDir: '_app'` and replaced the two `/assets/*.ext` rules with one `/_app/*` immutable rule.
  The test now checks the rule contents, the absence of any blanket `/assets/*` rule, the `assetsDir` setting, and that
  `public/_app/` does not exist. Kiro dropped the ordering tests, noting that Pages applies every matching rule; it could
  not confirm this in the docs because the web fetch was refused.
- **Tests:** 9 of 9 passed. `npx.cmd vite build` printed "built in 12.18s". `dist/_app` held only hashed files and
  `dist/assets` matched `public/assets` exactly. A grep of `src` found no hard-coded path to hashed output.

### 16 Startup path: zod, schemas and personalities
- **Files:** `shared/cursed.ts` (new), `shared/personalities.ts` (re-exports), `src/state/crypt.ts`,
  `src/state/crypt.test.ts`.
- **What:** moved the cursed-unlock helpers into an import-free `shared/cursed.ts` and made the crypt store load the
  database on first use, while keeping calls inside `db.transaction` free of an extra `await`. A new test checks the
  store import does not load the database and the first call loads it once.
- **Result:** startup JS 868,800 B (279,805 gzip) to 692,870 B (224,077 gzip); `vendor-zod`, `schemas` and
  `personalities` are no longer preloaded.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/state shared/personalities.test.ts`: 3 files, 65 tests passed.
- **Finding reported:** dexie stays on the startup path through `src/services/images.ts`, which another engineer owns.

### 17 Demo product PNGs
- **Files:** the 12 PNGs in `public/assets/demo/`; originals backed up in `scratch/demo-png-originals/`.
- **What:** lossless recompression saved only about 3.5%, and a 256-colour palette fell to 30 to 34 dB, so Kiro rounded
  visible RGB values to multiples of 4, left alpha and hidden pixels untouched, and removed render metadata.
- **Result:** 6,021,287 B to 3,322,343 B (45% smaller). PSNR 46.36 to 46.78 dB on visible pixels against a 42 dB floor;
  0 alpha pixels changed in every file.
- **Tests:** `node node_modules/vitest/vitest.mjs run src/data/demoCrypt.test.ts`: 6 of 6 passed. Not compared by eye.

### 18 GLB optimisation (incomplete)
- The log stops partway through a `gltf-transform` command and has no exit footer or report. No commit exists for this
  job. Nothing from it is claimed here.

### 19 CI workflow check
- **Files:** none changed.
- **What:** checked `.github/workflows/ci.yml`, written by another engineer, against `package.json`: all 10 `npm run`
  steps name existing scripts, it uses `npm ci` with cache, Node 24 and no secrets. Kiro's check was manual plus node
  scripts, because no YAML parser is installed. Commit `7a0afc8` carries the workflow file itself, which Kiro reviewed
  but did not write.
- **Finding:** `.kiro/steering/tech.md` says no npm script exists for the budget check, which is out of date since job 13.

### 20 Licences checked online
- **Files:** `THIRD_PARTY_NOTICES.txt`.
- **What:** with all tools trusted, Kiro fetched the official sources and added a RISK section with URLs:
  - eSpeak NG is GPL-3.0-or-later, and it is bundled: `phonemizer` contains a compiled copy, and the built
    `kokoro.worker` chunk contains `espeak-ng-data`. The repo can stay MIT, but the deployed HD-voice worker must follow
    GPL-3. The choice of fix is left to the owner.
  - GSAP is under the Webflow GSAP Standard License: free and commercial use allowed, not relicensable as MIT, and the
    notice survives the build.
  - `magic_touch.tflite` is probably Apache-2.0, but not confirmed for the v1 file in the repo.
  - The Kokoro-82M weights are Apache-2.0.
- **Verification:** read-only checks of `node_modules` and the existing `dist/`, and a UTF-8 byte check. No tests.

## Bugs and risks Kiro found

- Provider key could leak through an echoed error label (job 01): fixed in `nebius.ts`; same pattern reported in the
  other two adapters.
- Arena local host timers outlived `dispose()` (job 10): fixed and covered by tests.
- Duplicate threshold sound if the store also played it (job 08): avoided and reported.
- Shared duck key and a 20 s duck cap that would cut off long replies (job 11): avoided in the design.
- Its own first chunk config pulled three.js into startup (job 04): caught by measurement and fixed in the same job.
- Parallel creature counters in three screens and demo products reappearing after deletion (job 09): reported.
- eSpeak NG GPL-3.0 code shipped in the HD-voice worker (jobs 06 and 20): confirmed and documented.
- Stale statement in `tech.md` steering (job 19): reported.

## Not finished at the time of writing

Jobs 21, 22, 25 and 40 to 42 were running while this journal was written, and their logs were still empty. Jobs 26 to 31
had no log yet. Several of them are set to run as the `qa-exorcist` or `copywriter` custom agents, and jobs 41 and 42
are spec-first. None of the completed jobs above used a custom agent, and no results from the unfinished jobs are claimed.
This journal is job 23.

## How we use Kiro

- **Steering** (`.kiro/steering/`): ten files: `product`, `tech`, `structure`, `design-direction`, `design-system`,
  `quality-bar`, `guardrails`, `personality-voice`, `testing` and `working-agreement`. Every job prompt tells Kiro to
  read them first, and the logs show them being read (for example `guardrails.md` and `testing.md` in job 01, `tech.md`
  in job 19).
- **Specs** (`.kiro/specs/`): ten spec folders exist, each with `requirements.md`, `design.md` and `tasks.md`. Kiro
  wrote two of them, `nebius-provider` and `collab-matchmaker`, with EARS acceptance criteria, and ticked tasks only
  after the tests ran.
- **Custom agents** (`.kiro/agents/`): `animator`, `copywriter`, `fusion-scientist` and `qa-exorcist`. Each one lists
  the paths it owns, its rules, its own test commands, the steering files it loads and the MCP servers it may use.
- **MCP** (`.kiro/settings/mcp.json`): the project's own `possessed-mcp` server (`mcp/`), which wraps the deterministic
  engines (Demo Crypt, fusion, scripts, guardrails, visemes, Whispers, screenshots), plus `context7` and `playwright`,
  both disabled. Kiro wrote this file in jobs 07 and 14 and ran `node mcp/tests/smoke.mjs` (14 of 14). The
  `possessed-mcp` tools are loaded in the session that wrote this journal.
- **Hooks** (`.kiro/hooks/`): `pbt-on-save` (related property tests on save), `personality-lint` (personality and
  guardrail tests plus a report-only review), `pre-tool-guard` (blocks writing secrets), `writeup-log` (drafts a journal
  entry after a spec task), and `bundle-budget` and `golden-frames`, both disabled by default. Their helper scripts in
  `.kiro/scripts/` pass `hooks.selftest.mjs` (14 checks, run by Kiro in jobs 13 and 14). None of the job logs show a
  hook firing during a Kiro run.
