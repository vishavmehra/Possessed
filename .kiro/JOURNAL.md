# Kiro development journal: Possessed

This journal records the work Kiro did on Possessed for Kiroween 2026. Every entry was checked against the full run log in `scratch/kiro-runs/<job>.log`
(Kiro's final report and the `exit=<code> model=<model> seconds=<n>` footer) and the job prompt in `scratch/kiro-jobs/*.json`. Test numbers are copied from
the final reports. Where a report says something was not run or not verified, the entry says so. Jobs ran on 2026-11-25 and 2026-11-26 (IST), and jobs 160
and 170 on 2026-12-02. Dates come from log modification times and from the dates of the `Kiro:` commits (33 commits: 25 on 11-25, 7 on 11-26, 1 on 12-02).

## How the jobs ran

- **Surface:** Kiro CLI, headless. `scratch/kiro-jobs/run.mjs` starts one `kiro-cli chat --no-interactive --model <model>` process per job, a few at a time, and
  appends the output to `scratch/kiro-runs/<job>.log`. A log can hold several attempts, each ending in its own footer. The seconds in a footer cover that run only.
- **Trust mode (from the job files):** jobs 04 to 17, 19, 21 to 23 and the first attempts of jobs 25 to 31 ran with `--trust-tools=fs_read,fs_write,execute_bash`.
  Everything else ran with `--trust-all-tools` (job 20, the reruns of 18 and 40 to 42, the retries of 25, 26, 29, 30 and 31, and every job from 50 on). Jobs 01 to 03 are not in the job files.
  The permission difference shows in the logs: job 15 could not fetch a web page, and the first attempts of jobs 25, 26, 29, 30 and 31 were refused shell or write access
  (the logs of 26, 29, 30 and 31 quote "tool permission approval is not supported in non-interactive mode") and changed nothing.
- **Models (footer of the run that finished the job):** `claude-opus-5.5`, `glm-5` and `claude-sonnet-5.5`, chosen per job with `--model`. Jobs 01 to 03 have no model or seconds footer
  and no entry in the job files, so their model is not recorded. Where a rerun used a different model than the failed first attempt, the entry says so.
- **Custom agents (from the job files):** `qa-exorcist` for jobs 25, 26, 30, 40, 65, 90 to 94 and 130; `copywriter` for jobs 29 and 31. The first attempts of jobs 41 and 42 named an agent
  `kiro_default`, which Kiro could not find (exit 4); the reruns used no agent.
- **Rules (jobs 04 onward):** every prompt starts with the shared rules from `jobs.json`: read `.kiro/steering/*.md` first, edit only the listed files, run no git commands, never read
  `worker/.dev.vars` or `.env`, run tests with `node node_modules/vitest/vitest.mjs run <paths>`, and finish with files changed, commands run with real results, and what could not be done.
  The shared rules forbid `tsc`; later job prompts allowed a few `tsc` runs under a `.tsc.lock` directory lock. Reported slips: job 62 ran `git diff --stat`, job 122 ran
  `git status --short`, and job 150 used `git show` to restore a file after a bad edit.
- **Commits:** jobs were told to run no git commands (slips above). Their changes landed in `Kiro:` commits (`git log --grep=^Kiro:`), some covering several jobs.

## Summary

| Item | Count |
|---|---|
| Distinct jobs | 104, in 110 run logs (jobs 25, 26, 29, 30, 31 and 111 each have a second log for the retry) |
| Final run of every job | exit 0 in the log that finished the job; non-zero exits appear only in earlier attempts (`111-haptics.log`, and the first footer inside 43 other logs) |
| Jobs with at least one earlier failed or cut-off attempt | 52 |
| Causes of those earlier attempts | sign-in required 20, network error 18, permission-blocked (exit 0, no work) 5, agent not found 2, killed with exit 4294967295 2, cut off with no footer 3, internal error 1, rate-limit error 1 |
| Models of the run that finished each job | claude-opus-5.5 76, claude-sonnet-5.5 16, glm-5 9, not recorded 3 |
| Jury and polish scores | no jury-scored screen reached the 8.5 target; see the jury and polish tables |

## Jobs 01 to 31 (all 2026-11-25)
### 01 Nebius provider (spec-driven)
- **Files:** new `.kiro/specs/nebius-provider/{requirements,design,tasks}.md`, `worker/src/providers/nebius.ts`, `worker/src/providers/nebius.test.ts`. No existing file edited.
- **What:** optional provider adapter behind the Spirit Router `Provider` interface, EARS requirements, and an Integration section in `design.md`. Tasks 1 to 4 ticked, task 5 (wiring) not.
- **Result:** `npx.cmd vitest run worker/src/providers/nebius.test.ts` passed, 1 file, 8 tests, against a mocked `fetch` only. The first run failed the secret-leakage test (see bugs). Default model ids are guesses and nothing ran against the live API. **Run:** model not recorded, exit 0.
### 02 Collab Matchmaker, F22 (spec-driven)
- **Files:** new `.kiro/specs/collab-matchmaker/{requirements,design,tasks}.md`, `shared/matchmaker/index.ts`, `shared/matchmaker/matchmaker.test.ts`. No existing file edited.
- **What:** `suggestPairings` returns exactly 3 distinct pairs when there are at least 3 candidates, scored on use-case complement, shared buyer words, colour harmony, material contrast and personality chemistry. Reasons are templates, not AI.
- **Result:** `npx.cmd vitest run shared/matchmaker`: 1 file, 26 of 26 passed. No typecheck or lint was run, so task 5.1 was left unticked. **Run:** model not recorded, exit 0.
### 03 Matchmaker typecheck fix
- **Files:** `shared/matchmaker/matchmaker.test.ts`, `.kiro/specs/collab-matchmaker/tasks.md`.
- **What:** fixed TS6133 (unused variable): one test now asserts each pairing's creatures resolve to the listed products. Ticked task 5.1, although lint was not run.
- **Result:** vitest 26 of 26 passed. `npx.cmd tsc -p tsconfig.json --noEmit` still reported errors, none in `shared/matchmaker`. **Run:** model not recorded, exit 0.
### 04 Vite WebSocket proxy and chunk splitting
- **Files:** `vite.config.ts`.
- **What:** added `ws: true` to the `/api` proxy (untested, no `wrangler dev` was running). Configured `build.rolldownOptions.output.codeSplitting.groups` with one vendor chunk per heavy library (Vite 8.3.8, Rolldown 1.2.19).
- **Result:** entry chunk 470.20 kB to 163.91 kB; startup total unchanged (867.77 kB to 869.07 kB). Three `npx.cmd vite build` runs, and a Playwright smoke run over 6 routes with 0 page or console errors. Reported import problems in files it could not edit (see bugs). **Run:** opus-5.5, exit 0, 1252 s.
### 05 Cloudflare Pages headers and redirects
- **Files:** new `public/_headers`, `public/_redirects` (no longer in the repo), `src/cloudflare-pages.test.ts`.
- **What:** SPA fallback (`/* /index.html 200`), `max-age=604800` for demo assets, models and vendored folders, `max-age=31536000, immutable` for `/assets/*.js` and `/assets/*.css`, and security headers.
- **Result:** `node node_modules/vitest/vitest.mjs run src/cloudflare-pages.test.ts`: 7 passed. The hashed-output rules were reworked in job 15. **Run:** glm-5, exit 0, 233 s.
### 06 LICENSE and third-party notices
- **Files:** new `LICENSE`, `THIRD_PARTY_NOTICES.txt`.
- **What:** MIT licence, 27 dependency rows, the vendored MindAR, MediaPipe wasm and `magic_touch.tflite`. Flagged GSAP and @gsap/react (proprietary no-charge), mediabunny (MPL-2.0), three @fontsource fonts (OFL-1.1), postprocessing (Zlib), phonemizer (README mentions eSpeak NG, believed GPL-3.0 but not confirmed) and `magic_touch.tflite` (licence UNKNOWN).
- **Result:** no tests (no code). Nothing was looked up online; job 20 did that. **Run:** opus-5.5, exit 0, 205 s.
### 07 MCP configuration
- **Files:** new `.mcp.json`, `.kiro/settings/mcp.json`.
- **What:** registered the `possessed-mcp` server with `autoApprove` for 8 offline tools (not the 3 browser tools).
- **Result:** `node mcp/tests/smoke.mjs`: all 14 checks passed. Job 14's prompt says this job replaced the existing file and dropped two server entries. **Run:** glm-5, exit 0, 298 s.
### 08 Possession store typing and threshold property test
- **Files:** `src/state/possession.ts`, `src/state/possession.test.ts`.
- **What:** fixed TS2322 (event map now creates all three listener sets up front, no `any` or casts). Added a fast-check test with up to 120 random interactions per case. Did not add the sound call (task 2): `AppShell.tsx` already plays it once per threshold, and a second call would double it.
- **Result:** `node node_modules/vitest/vitest.mjs run src/state`: 1 file, 6 tests passed. `tsc` not run. **Run:** opus-5.5, exit 0, 103 s.
### 09 Crypt store: removeProduct and created-creature counter
- **Files:** `src/state/crypt.ts`, new `src/state/crypt.test.ts`.
- **What:** `removeProduct(id, { cascade })` refuses while creatures reference the product, or deletes them in one transaction. `createdCreatureCount` is saved in `db.settings`, only goes up, and ignores demo creatures. Storage moved behind a small `CryptStorage` adapter because `fake-indexeddb` is not installed.
- **Result:** `node node_modules/vitest/vitest.mjs run src/state`: 2 files, 17 tests passed (11 new). The Dexie adapter has no direct test. **Run:** opus-5.5, exit 0, 175 s.
### 10 Arena local host: clear timers on dispose
- **Files:** `src/engine/arena/localHost.ts`, new `src/engine/arena/localHost.test.ts`.
- **What:** a scheduled tally flush could still fire after `dispose()` and post to a closed BroadcastChannel. Timers are now tracked in a set and cleared on dispose, and `send`, `broadcast` and `schedule` check the disposed flag.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/arena`: 2 files, 9 tests passed (3 new). **Run:** glm-5, exit 0, 179 s.
### 11 Duck ambience while creatures speak
- **Files:** `src/engine/voice/speak.ts`, `src/engine/voice/engines.test.ts`.
- **What:** `createSpeech` calls `audio.duck(key, { maxMs })` on the first change to `playing` and releases it exactly once on ended, stopped, error or dispose (and from `stopAllSpeech()`). Each handle has its own key; `maxMs` is the larger of 20 s and 3 times the estimated speech length.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/voice`: 4 files, 106 tests passed (a block of 7 new tests with a fake audio engine). `tsc` not run; nothing was heard in a browser. **Run:** opus-5.5, exit 0, 171 s.
### 12 Property-test audit of the 13 invariants
- **Files:** new `src/engine/fusion/cutPlan.invariants.test.ts`, `src/engine/possession/meter.invariants.test.ts`, `src/engine/reel/timing.invariants.test.ts`, `shared/guardrails/guardrails.invariants.test.ts`, `docs/_handoff/INVARIANT-AUDIT.md`.
- **What:** audited the 13 invariants in CLAUDE.md section 15.2. Nine already had a fast-check property; wrote new properties for four gaps (fusion cut plan, reel frame count, guardrails, possession meter).
- **Result:** 4 files, 9 new tests passed. No bugs found. The existing tests it cites were read but not re-run; `tsc` not run. **Run:** opus-5.5, exit 0, 299 s.
### 13 Package scripts
- **Files:** `package.json` (scripts only).
- **What:** added `typecheck:worker`, `typecheck:tests`, `test:scripts`, `lint:summary`, `secret-scan`, `budget`, `e2e`, `golden:diff`, `golden:update`, `verify`, `worker:dev`, `worker:deploy`, `kiro:selftest`; changed `test` and `test:watch` to run vitest through node.
- **Result:** `npm.cmd run kiro:selftest`: 14 checks passed. No dependencies added. **Run:** glm-5, exit 0, 104 s.
### 14 Review fix: MCP merge
- **Files:** `.kiro/settings/mcp.json`.
- **What:** kept the `possessed-mcp` entry as it was and added `context7` and `playwright`, both `"disabled": true`.
- **Result:** `node .kiro/scripts/hooks.selftest.mjs`: 14 checks passed. **Run:** glm-5, exit 0, 54 s.
### 15 Review fix: hashed build output to `/_app`
- **Files:** `vite.config.ts`, `public/_headers`, `src/cloudflare-pages.test.ts`.
- **What:** set `build.assetsDir: '_app'` and replaced the two `/assets/*.(js|css)` rules with one immutable `/_app/*` rule. The job's prompt says the review doubted the splat rules and that hashed output shared `/assets/` with public files.
- **Result:** vitest on `src/cloudflare-pages.test.ts`: 9 of 9 passed. `npx.cmd vite build` built; `dist/_app` holds the hashed files and `dist/assets` only the copied public files. The Cloudflare docs fetch was refused (no approval in non-interactive mode). **Run:** opus-5.5, exit 0, 117 s.
### 16 Startup path: zod, schemas and personalities
- **Files:** new `shared/cursed.ts`; `shared/personalities.ts`, `src/state/crypt.ts`, `src/state/crypt.test.ts`.
- **What:** moved the cursed-unlock helpers into an import-free module and made the crypt store load the database on first use.
- **Result:** startup JS 868,800 B to 692,870 B (about 176 kB less). `node node_modules/vitest/vitest.mjs run src/state shared/personalities.test.ts`: 3 files, 65 tests passed; two `vite build` runs succeeded. Dexie still loads at startup through `src/services/images.ts`, which was outside its files. **Run:** opus-5.5, exit 0, 394 s.
### 17 Demo product PNGs
- **Files:** the 12 PNGs in `public/assets/demo/`. Originals were backed up to `scratch/demo-png-originals/`.
- **What:** rounded visible RGB values to multiples of 4, left alpha untouched, removed Blender metadata chunks.
- **Result:** 6,021,287 B to 3,322,343 B (45% smaller). PSNR 46.36 to 46.78 dB on visible pixels. `src/data/demoCrypt.test.ts`: 6 of 6 passed. Images were not compared side by side. **Run:** opus-5.5, exit 0, 472 s.
### 18 GLB optimisation
- **Files:** the 10 `public/assets/models/lab/*.glb` files and the `bytes` fields of `public/assets/models/lab/manifest.json`.
- **What:** `@gltf-transform/cli` 4.5.1 through npx (prune, dedup, weld, dedup), with name-preserving options. No texture work was possible: the files have no images.
- **Result:** total 3,624,148 B to 3,520,608 B (about 2.3%). Before and after comparison of nodes, meshes, materials and animations was identical; `python scripts/blender/lab/validate_lab.py`: 10 files, 0 failing. Not checked in a browser. **Run:** opus-5.5, exit 0, 508 s. The first attempt ended with an internal "dispatch failure" error (exit 1, 7515 s). The files landed in commit `e156d49`.
### 19 CI workflow check
- **Files:** none changed.
- **What:** checked `.github/workflows/ci.yml` against `package.json`: all 10 `npm run` steps name existing scripts.
- **Result:** three read-only node checks; no tests. **Run:** glm-5, exit 0, 202 s.
### 20 Licences checked online
- **Files:** `THIRD_PARTY_NOTICES.txt`.
- **What:** fetched the official sources and added a RISK section: eSpeak NG is GPL-3.0-or-later and sits in the built `kokoro.worker` file; GSAP is under the Webflow GSAP Standard License; `magic_touch.tflite` v1 is unconfirmed (the model card found is for v2); Kokoro-82M weights are Apache-2.0.
- **Result:** no tests (text only); a byte check confirmed the file is still valid UTF-8. **Run:** opus-5.5, exit 0, 361 s, with `--trust-all-tools`.
### 21 Lab gating
- **Files:** `src/app/routes.tsx`, `src/components/layout/nav.ts`.
- **What:** the 11 `lab*` routes are only added when `import.meta.env.DEV` is true; `nav.ts` gets `LabNav` and `LAB_NAV` (`null` in production). When this job finished, the Lab link was still in the production shell because `RitualRail.tsx` and `RitualDock.tsx` hard-code it and were not in the job's files.
- **Result:** production build files 200 to 167 (37 removed, 4 added); no `LabPage` string in the output. In dev, `/lab`, `/lab/creature` and `/lab/critters` returned 200. No browser check, no test, no `tsc`. **Run:** opus-5.5, exit 0, 245 s.
### 22 README
- **Files:** `README.md`.
- **What:** rewrote the README: pitch, ritual and screen tables, a mermaid architecture diagram, a "what is verified and what is not" section, "Built with Kiro", privacy, run locally, deploy steps, layout, and licence.
- **Result:** no em or en dashes, all 19 relative links resolve. The mermaid diagram was not rendered and no deploy was run. **Run:** opus-5.5, exit 0, 233 s.
### 23 Kiro journal (first version)
- **Files:** `.kiro/JOURNAL.md` (new).
- **What:** wrote the journal for jobs 01 to 20 plus "How we use Kiro". It listed jobs 18, 21, 22, 25 to 31 and 40 to 42 as unfinished. Models for jobs 01 to 03 were marked not recorded.
- **Result:** the report says `git log --grep=^Kiro:` returned 19 commits, all dated 2026-11-25. No tests (one markdown file). **Run:** opus-5.5, exit 0, 235 s.
### 25 Lint fix (retry)
- **Files:** `mcp/src/browser.ts` (line 78), `mcp/src/server.ts` (line 470).
- **What:** fixed 2 ESLint errors: added `{ cause: e }` to a rethrown error, and turned a comma expression into a block.
- **Result:** `npx.cmd eslint shared src/engine src/state scripts mcp --max-warnings=100000`: before 2 errors, 17 warnings; after 0 errors, 17 warnings. `npm.cmd run typecheck` showed errors only in files it does not own. **Run:** glm-5, `qa-exorcist`, exit 0, 293 s. First attempt (70 s, exit 0) could not run shell commands and changed nothing.
### 26 Coverage gaps (retry)
- **Files:** new `shared/guardrails/text.coverage.test.ts`, `facts.coverage.test.ts`, `brand.coverage.test.ts`, `shared/cacheKey.coverage.test.ts`, `shared/arena/throttle.coverage.test.ts`, `shared/whispers/lang.coverage.test.ts`. No source changed.
- **What:** coverage tests found by reading code (`@vitest/coverage-v8` is not installed). One test confirmed a guardrail bug (see bugs), kept as `it.fails`.
- **Result:** first run 5 of 107 failed (four wrong guesses corrected, one real bug; one property failed with seed -620323705 because `JSON.stringify` is not a valid reference). Second run: 6 files, 106 tests passed, 2 expected `it.fails`. `personalityPrompts.ts` was not checked. **Run:** opus-5.5, `qa-exorcist`, exit 0, 335 s. First attempt (429 s, exit 0) was refused every shell command and write, and changed nothing.
### 27 Reels learn (F53)
- **Files:** new `shared/reelsLearn/index.ts`, `shared/reelsLearn/reelsLearn.test.ts`.
- **What:** Thompson sampling over the 15 format and hook-style pairs, a Beta posterior per pair, JSON state with per-device counts and an order-independent merge, and a "clicks, not sales" note.
- **Result:** `node node_modules/vitest/vitest.mjs run shared/reelsLearn`: first run 16 passed, 1 failed (merge could lower beta, seed 1314451469), fixed in the same job; second run 17 of 17. `tsc` and lint not run. **Run:** opus-5.5, exit 0, 173 s.
### 28 Whisper back (F51)
- **Files:** new `shared/whispers/whisperBack.ts`, `shared/whispers/whisperBack.test.ts`. Not exported from `shared/whispers/index.ts` (not in its files).
- **What:** `rememberQuestion`, `recallQuestion` and `forgetAll` over an adapter, with scrubbed questions, eviction of the oldest entries, and expiry by age. `InMemoryAdapter` and a `LocalStorageAdapter` that fails safely.
- **Result:** `node node_modules/vitest/vitest.mjs run shared/whispers/whisperBack.test.ts`: 31 tests passed. **Run:** glm-5, exit 0, 247 s.
### 29 Graveyard data (retry)
- **Files:** new `shared/graveyard/index.ts`, `shared/graveyard/graveyard.test.ts`.
- **What:** 8 invented ghost products (six with Hinglish memoirs), a Zod schema, `GRAVEYARD_NOTICE`, `getGhost` and `memoirFor`. It reused the content its first attempt had printed in the log.
- **Result:** `node node_modules/vitest/vitest.mjs run shared/graveyard`: 1 file, 15 tests passed, including every string through `checkText` and a fast-check property for `memoirFor`. `tsc` not run. **Run:** opus-5.5, `copywriter`, exit 0, 122 s. First attempt (269 s, exit 0) was refused writes and shell, so it only printed both files in the log.
### 30 Security review (retry)
- **Files:** new `docs/_handoff/SECURITY-REVIEW.md`. No source touched.
- **What:** 15 findings with severity, `file:line`, exploit scenario and fix. The high one: `/ask` and `/speak` trust `verified: true` facts and the brand profile from the request body. It ran `check_claims` twice: "This tea cures migraines." is blocked with no facts and passes with the fact marked verified.
- **Result:** every other finding comes from reading code; none had a failing test. Cloudflare KV limits are quoted from memory. **Run:** opus-5.5, `qa-exorcist`, exit 0, 125 s. First attempt (500 s, exit 0) was refused the write and printed the review in the log.
### 31 Copy review (retry)
- **Files:** `shared/personalities.ts` (copy strings only). `shared/personalityPrompts.ts` was left unchanged.
- **What:** changed 50 strings across the 12 personalities. Skipped five of the first attempt's proposals because the lines are quoted in the story bible or voice steering.
- **Result:** `node node_modules/vitest/vitest.mjs run shared/personalities.test.ts shared/personalityPrompts.test.ts shared/personalityBlend.test.ts`: 3 files, 85 tests passed before and after. It asks the router owner to bump `PERSONALITY_PROMPT_VERSION`. **Run:** opus-5.5, `copywriter`, exit 0, 209 s. First attempt (332 s, exit 0) was refused all 51 writes and the test run, and changed nothing.

## Jobs 40 to 65 (2026-11-25)
### 40 E2E journeys
- **Files:** `playwright.config.ts`; new `tests/e2e/helpers.ts`, `journey-a-demo-crypt.spec.ts`, `journey-b-summon-possess.spec.ts`, `journey-c-stitch.spec.ts`, `journey-d-unleash.spec.ts`, `journey-e-haunt.spec.ts`, `routes.spec.ts`, `tests/e2e/fixtures/syntheticProduct.ts`.
- **What:** five journeys (Demo Crypt, Summon to Possess, Stitch, Unleash with MP4 export, Haunt) plus route, reduced-motion and keyboard checks.
- **Result:** `npx.cmd playwright test`: 51 passed, 0 failed, 0 skipped, 22.6 minutes. The Spirit Router was down, so every reply was the labelled offline fallback. Chromium only. One early Stitch failure was not reproduced in three later runs. **Run:** opus-5.5, `qa-exorcist`, exit 0, 3593 s. First attempt ended with a network error (exit 1, 1881 s).
### 41 Shelf Seance engine, F50 (spec-driven)
- **Files:** new `.kiro/specs/shelf-seance/{requirements,design,tasks}.md`; new in `src/engine/shelf/`: `types.ts`, `seeds.ts`, `score.ts`, `nms.ts`, `assemble.ts`, `review.ts`, `detect.ts`, `fakes.ts`, `index.ts` and six `*.test.ts` files.
- **What:** finds up to four products in a shelf photo using tapped or grid seed points on the existing segmenter, scores and de-duplicates the masks, and prepares each product; a pure function handles confirm, reject and reset. Departs from docs/06 section 12.2 (object detection) on purpose. No UI or persistence.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/shelf`: 6 files, 37 tests passed (first run 2 failures, fixed). `npx.cmd eslint src/engine/shelf` clean. `tsc` not run; nothing measured on a real shelf photo. **Run:** opus-5.5, exit 0, 971 s. First attempt failed: agent `kiro_default` not found (exit 4, 30 s).
### 42 Website widget, F57 (spec-driven)
- **Files:** new `.kiro/specs/website-widget/{requirements,design,tasks}.md`; new `widget/` with `package.json`, `tsconfig.json`, `vitest.config.ts`, `README.md`, `example.html`, `scripts/build.mjs` and `src/` (`config.ts`, `styles.ts`, `schedule.ts`, `mount.ts`, `index.ts`, three `*.test.ts`).
- **What:** one script tag, Shadow DOM, sandboxed iframe, lazy loading. Build fails over its own budget (12 KB minified, 5 KB gzip).
- **Result:** `node node_modules/vitest/vitest.mjs run --config widget/vitest.config.ts`: 48 tests passed. Built bundle 9,632 B minified, 4,137 B gzip. Checked in headless Chromium on a page with hostile CSS and on the real shopper page; not checked with a screen reader, real phone, Firefox or Safari. `tsc` not run on `widget/`. **Run:** opus-5.5, exit 0, 699 s. First attempt failed: agent `kiro_default` not found (exit 4, 30 s).
### 50 Possess screen pass
- **Files:** `src/rituals/possess/Panels.tsx`, `Stage.tsx`, `logic.ts`, `logic.test.ts`; `docs/_screens/possess.md` ("Kiro pass").
- **What:** could not reproduce an empty-stage blocker, so no stage fix. Added an engine label under the stage (Browser voice, HD voice, Silent engine) and a Hindi-voice check before the Hindi toggle is picked.
- **Result:** vitest `src/rituals/possess`: 1 file, 9 tests passed. `tsc` exit 2 with no errors in possess. A Playwright flow ran at 1440x900; reduced-motion, tablet and full mobile re-runs were skipped (screenshot lock held by other jobs). **Run:** opus-5.5, exit 0, 3917 s. First attempt ended with a network error (exit 1, 1672 s).
### 51 Entrance screen pass
- **Files:** `src/rituals/entrance/EntrancePage.tsx`, `docs/_screens/entrance.md`, `scratch/flows/entrance-spider.mjs`.
- **What:** found most of the brief already built. Fixed one defect: with reduced motion the still spider sat on the bottle's cap and face, so it now sits in a small box of its own. Lighthouse was not run.
- **Result:** vitest `src/rituals/entrance`: 5 of 5 passed. Browser flows for desktop, mobile, reduced, reduced-mobile and skip. `tsc` not run. **Run:** opus-5.5, exit 0, 3166 s. First attempt ended with a network error (exit 1, 1621 s).
### 52 Stitch screen pass
- **Files:** `src/rituals/stitch/StitchPage.tsx`, `docs/_screens/stitch.md`, `scratch/flows/stitch-kiro-main.mjs` (lock wait raised).
- **What:** verified the screen end to end with the real engines, and fixed three small things: a false "Not on the shelf" message when both slots hold the same creature, an unreadable line on phones, and refusal messages cut to one line.
- **Result:** vitest `src/rituals/stitch`: 2 files, 11 tests passed. `tsc` exit 2, none in stitch. Not run: rename dialog, tablet layout, no-WebGL path. **Run:** opus-5.5, exit 0, 3665 s. First attempt ended with a network error (exit 1, 1645 s).
### 53 Crypt screen pass
- **Files:** `src/rituals/crypt/CryptShelf.tsx`, `CryptPage.tsx`, `docs/_screens/crypt.md`.
- **What:** both shelf rows and all 12 name plates now fit above the fold at 1440x900, and the resting darkness was lowered (0.80 to 0.74 with a mouse) so sleeping creatures can be found.
- **Result:** vitest `src/rituals/crypt`: 6 of 6 passed. `scratch/flows/crypt-kiro.mjs`: all 14 checks passed. `tsc` not run. **Run:** opus-5.5, exit 0, 3639 s. First attempt ended with a network error (exit 1, 1696 s).
### 54 Summon screen pass
- **Files:** edited `src/rituals/summon/state/useSummon.ts`, `components/SpecimenLabel.tsx`, `SummonStage.tsx`, `StageActions.tsx`, `lib/copy.ts`, `lib/draft.ts`, `lib/draft.test.ts`; new `lib/protocol.ts`, `lib/trackingTarget.ts` and a test file for each; `docs/_screens/summon.md`; `scratch/flows/summon-kiro.mjs`.
- **What:** ritual-protocol list in the right panel, model preload on page open, creature wakes on the stage after "Confirm face position", "Adjust face" button, and a background AR tracking target after save.
- **Result:** vitest `src/rituals/summon`: 4 files, 28 tests passed. `tsc` filtered to summon: no errors. Three browser flows passed except one timing check (reduced-motion lift 2.9 s on a loaded machine). **Run:** opus-5.5, exit 0, 3432 s. First attempt ended with a network error (exit 1, 140 s).
### 55 Unleash screen pass
- **Files:** `src/rituals/unleash/reelOps.ts`, `reelOps.test.ts`, `useUnleash.ts`, `components/ReelStage.tsx`, `components/OutputPanels.tsx`, `docs/_screens/unleash.md`, `scratch/flows/unleash-kiro.mjs`.
- **What:** the preview now shows a sample reel with a real caption before a script exists; added an honest "No spoken voice yet" line under Export and a shared `scriptRequestFor` helper.
- **Result:** vitest `src/rituals/unleash`: 10 of 10 passed. A flow exported a validated MP4 (720x1280, 678 of 678 frames, 10.3 MB). `tsc`: no errors in unleash. Reported the em dash in the guardrail replacement line. **Run:** opus-5.5, exit 0, 1200 s. First attempt ended with a network error (exit 1, 140 s).
### 56 Haunt screen pass
- **Files:** `src/rituals/haunt/ArStage.tsx`, `ShopperExperience.tsx`, `lib.ts`, `lib.test.ts`, `HauntPage.tsx`, `docs/_screens/haunt.md`, `scratch/flows/haunt-kiro.mjs`.
- **What:** added the engine's living creature in the AR stage, label-fit sizing, and a camera overlay labelled NOT tracking for devices that cannot track.
- **Result:** vitest `src/rituals/haunt`: 1 file, 10 of 10 passed (includes a property test, seed 20261126). `tsc`: no errors in haunt. A fake-camera flow passed on phone and desktop. No real phone or iOS. **Run:** opus-5.5, exit 0, 1031 s. First attempt ended with a network error (exit 1, 138 s).
### 60 Whispers screen pass
- **Files:** `src/rituals/whispers/view.ts`, `view.test.ts`, `Lists.tsx`, `copy.ts`, `WhispersPage.tsx`, `GapList.tsx`, `docs/_screens/whispers.md`; new `scratch/flows/whispers-kiro.mjs`.
- **What:** added a "Worries and hesitations" section (the engine computed concerns but the page never showed them), plain gap-card counts instead of "04", and 44 px mobile export buttons.
- **Result:** vitest `src/rituals/whispers`: 20 of 20 passed. `whispers-main.mjs` 59/59, `whispers-kiro.mjs` 12/12. ESLint clean; `tsc` errors only in other owners' files. **Run:** opus-5.5, exit 0, 1522 s. First attempt ended with a network error (exit 1, 1755 s).
### 61 Codex screen pass
- **Files:** no source changed. `docs/_screens/codex.md` ("Kiro pass"), `scratch/flows/codex-kiro.mjs` (flow fix); deleted `scratch/flows/codex-debug.mjs`.
- **What:** the known problems were already fixed in the code, so this pass checked them with tests, a flow and screenshots.
- **Result:** vitest `src/rituals/codex`: 16 of 16 passed. Shelf flow 13 of 13 checks. One reduced-motion check failed (3.97 s measured against a 3.8 s limit, includes screenshot time). `tsc` not run. **Run:** opus-5.5, exit 0, 1770 s. First attempt ended with a network error (exit 1, 1684 s).
### 62 Seance screen pass
- **Files:** `src/rituals/seance/TableStage.tsx`, `Seat.tsx`, `MobileStage.tsx`, `docs/_screens/seance.md`, `scratch/flows/kiro-seance-pass.mjs`.
- **What:** fixed a clipped speaker card at about 1024 px, a seat menu button too small to tap, and a cut-off DEMO tag on the mobile seat card. Ran `git diff --stat` once by mistake (reported).
- **Result:** vitest `src/rituals/seance`: 2 files, 25 tests passed. The flow passed all checks (one speaker at a time, End in 335 to 344 ms). `tsc`: 4 errors, all in other owners' files. No voice was heard. **Run:** opus-5.5, exit 0, 1296 s. First attempt ended with a network error (exit 1, 1623 s).
### 63 Brand screen pass
- **Files:** `src/rituals/brand/BrandPage.tsx`, `BrandChrome.tsx`, `fields/FactRows.tsx`, `ChipListInput.tsx`, `LogoField.tsx`, `RuleListInput.tsx`, `sections/BrandSections.tsx`; `docs/_screens/brand.md`; `scratch/flows/brand-kiro.mjs`.
- **What:** found the screen already built. Rewrote the page description, added a "BINDING FOR <brand>" signature line, and linked error and status messages to their controls with `aria-describedby`.
- **Result:** vitest `src/rituals/brand`: 4 files, 32 tests passed. `brand-kiro.mjs` passed in desktop, mobile and tablet (the `aria-describedby` edits may not have been in the run). `tsc` exit 2, none in brand. No axe audit. **Run:** opus-5.5, exit 0, 2757 s. First attempt ended with a network error (exit 1, 145 s).
### 64 Shell fixes
- **Files:** `src/components/layout/AppShell.tsx`, `UtilityCluster.tsx`, `RitualDock.tsx`, `src/services/images.ts`, new `src/services/images.test.ts`, `docs/_screens/shell.md`, `scratch/flows/shell-dock.mjs`, `shell-shots.mjs`.
- **What:** compact account button on phones, Dexie loaded lazily by `images.ts`, exact dock clearance, and a solid HUD band on mobile scroll.
- **Result:** `node node_modules/vitest/vitest.mjs run src/styles src/state src/services/images.test.ts`: 5 files, 35 tests passed. Startup files 19 to 17, raw 989,483 B to 893,143 B, gzip 288,770 B to 257,825 B. ESLint clean; `tsc` no errors in its files. **Run:** opus-5.5, exit 0, 3018 s. First attempt ended with a network error (exit 1, 154 s).
### 65 MP4 in real browsers
- **Files:** `docs/_handoff/REEL.md` only ("Real browser verification (Kiro pass)").
- **What:** exported MP4s through the real Export button in installed Chrome 158 and Edge 158 (Roast Battle and Product Confession, three hooks each, plus a cancel and retry), and checked them with ffprobe and ffmpeg. No bug found, no code changed.
- **Result:** 14 of 14 files passed validation (h264 1080x1920 30 fps, frame count 30 times duration, AAC track, full decode with 0 errors). `src/engine/reel`: 6 files, 70 tests passed. Not verified: Firefox, Safari, a real phone, or watching the files. **Run:** opus-5.5, `qa-exorcist`, exit 0, 2041 s. First attempt ended with a network error (exit 1, 106 s).

## Jobs 70 to 79 (2026-11-25)
### 70 Award jury reviews (12 screens)
- **What:** each job ran three judge subagents (visual, UX and accessibility, story and technology) against the screen with `node scripts/shot.mjs` screenshots and a Playwright walk, and wrote `docs/_screens/<screen>-jury.md` with scorecards and a ranked fix list. No source files were edited. The walks ran with `--mute-audio`. Eleven of the twelve reports mention 502 responses from `/api` because the AI backend was not running; the whispers report does not. **Run:** opus-5.5, exit 0, 1949 to 3192 s each. Each had one earlier failed attempt: sign-in required (arena, brand, codex, haunt, seance, stitch, unleash, whispers; 2 to 3 s) or a network error (crypt, entrance, possess, summon; 90 to 101 s).

| Screen | Consolidated score | Evidence files |
|---|---|---|
| Arena | 7.2 (judges 6.75, 7.65, 7.25) | 98 screenshots |
| Brand | 7.07 (7.15, 7.25, 6.80) | 88 screenshots |
| Codex | 7.62 | 70 `jury-*` files |
| Crypt | 7.42 (7.20, 7.77, 7.30) | 44 screenshots |
| Entrance | 7.99 (7.35, 8.32, 8.29) | 63 screenshots and 1 text file |
| Haunt | 6.95 | 86 PNGs and 2 text dumps (the signature AR lock was never seen with the fake camera) |
| Possess | 7.35 | 51 PNGs |
| Seance | 7.27 | 87 screenshots |
| Stitch | 7.6 | 68 screenshots |
| Summon | 7.1 | 91 screenshots |
| Unleash | 7.52 | 93 PNGs |
| Whispers | 7.47 | 87 screenshots |
### 79 Feature proposals
- **Files:** new `docs/_handoff/FEATURE-PROPOSALS.md` (415 lines). No code changed.
- **What:** audit of missing and partial features with evidence, 10 new ideas, a build order to Dec 4, and 8 ready-to-run Kiro job prompts. Findings include: exported reels have no voice, no public URL yet, the demo's riskiest moments had never run for real, and seven of nine specs had no tasks ticked.
- **Result:** read-only PowerShell checks and one node command; statuses come from code on disk and handoff notes, not runtime checks. **Run:** opus-5.5, exit 0, 683 s.

## Polish round 1 (jobs 80, 2026-11-25 and 2026-11-26)

Each job fixed the jury's list, then had fresh judge subagents re-score the screen (at most two re-scores). None reached the 8.5 target; each report says so. Every job's first attempt failed with
"Sign in to Kiro" (exit 1, 3 s), and the brand, codex and seance jobs also had a second attempt cut off with no footer. The failed first attempts all used opus-5.5. Final runs, all exit 0: sonnet-5.5 for arena, brand, codex, seance and whispers; opus-5.5 for the rest.
Arena, brand, codex, haunt, seance and whispers finished on 2026-11-26; the other six on 2026-11-25.

| Screen | Score before to last | Tests (`node node_modules/vitest/vitest.mjs run ...`) | Model, seconds |
|---|---|---|---|
| Arena | 7.22 to 8.14 | `src/rituals/arena src/engine/arena shared/arena`: 11 files, 153 passed | sonnet, 5314 |
| Brand | 7.07 to 7.90 | `src/rituals/brand`: 5 files, 39 passed | sonnet, 3577 |
| Codex | 7.62 to 8.30 | `src/rituals/codex`: 5 files, 37 passed | sonnet, 3671 |
| Crypt | 7.42 to 8.46 | `src/rituals/crypt`: 9 passed | opus, 3516 |
| Entrance | 7.99 to 8.47 | `src/rituals/entrance`: 2 files, 10 passed | opus, 4764 |
| Haunt | 6.95 to 7.84 | `src/rituals/haunt`: 2 files, 20 passed | opus, 2506 |
| Possess | 7.35 to 7.82 | `src/rituals/possess`: 13 of 13 passed | opus, 4749 |
| Seance | 7.27 to 8.03 | `src/rituals/seance`: 4 files, 46 passed | sonnet, 4165 |
| Stitch | 7.63 to 8.36 | `src/rituals/stitch`: 3 files, 25 passed | opus, 2318 |
| Summon | 7.1 to 8.0 (8.2 after the first re-score) | `src/rituals/summon`: 6 files, 36 passed | opus, 3350 |
| Unleash | 7.52 to 8.24 | `src/rituals/unleash`: 25 passed | opus, 3264 |
| Whispers | 7.47 to 8.03 | `src/rituals/whispers`: 43 passed, ESLint clean | sonnet, 2497 |

Files each job reports changing (all under `src/rituals/<screen>/` unless noted; each also appended scores and changes to `docs/_screens/<screen>-jury.md` and `docs/_screens/<screen>.md`):
- **Arena:** `ArenaPage.tsx`, `ArenaStage.tsx`, `ArenaTicket.tsx`, `ArenaVotePage.tsx`, `VoteBar.tsx`, `ContestantPicker.tsx`, `arenaState.ts`, `arenaApi.ts`, `useArenaHost.ts`, `useArenaVoter.ts`, `arena.test.ts`; new `arenaMoods.ts`, `arenaPersonalityLines.ts`, `useMoodLine.ts`, `arenaPolish.test.ts`, `arenaPersonalityLines.test.ts`. Zero-vote rounds read as silence, phones are told when a local arena closes.
- **Brand:** `BrandPage.tsx`, `BrandChrome.tsx`, `brandDraft.ts`, `copy.ts`, `sections/BrandSections.tsx`, `fields/` (ChipListInput, RuleListInput, FactRows, LogoField), `preview/` (PreviewStage, usePreview, AskCreature, EmptyDemo, EndCardPreview), `brandDraft.test.ts`, new `copy.test.ts`. The judges ran in Midnight Mode with the router returning 502.
- **Codex:** `rites/ExorcismRite.tsx`, `rites/ExorcismHost.tsx`, `CodexDetail.tsx`. Most of the jury list was already in the code; three judges scored 8.21 to 8.38.
- **Crypt:** `CryptShelf.tsx`, `CryptPage.tsx`, `Register.tsx`, new `cryptModel.ts` and `cryptModel.test.ts`. Light starts only after a real gesture; 8.46 is the last real score (two later fixes were not re-scored).
- **Entrance:** `EntrancePage.tsx`, `hero/HeroLive.tsx`, `hero/HeroStatic.tsx`, `entrance.css`, `copy.ts`, `heroSpecimen.ts`, `entrance.test.ts`, the `story/` beat files, `RiteStory`, `RiteRail`, `FinalBand`, `BeatFrame`, new `story/story.css`, `stepPacer.ts`, `stepPacer.test.ts`.
- **Haunt:** new `sampleFeed.ts`, `sampleFeed.test.ts`; `ShopperExperience.tsx`, `ArStage.tsx`, `TalkPanel.tsx`, `OwnerView.tsx`, `OwnerPanels.tsx`, `LabelKitPanel.tsx`, `lib.ts`, `lib.test.ts`.
- **Possess:** `PossessStudio.tsx`, `Stage.tsx`, `Talk.tsx`, `Deck.tsx`, `Panels.tsx`, `hooks.ts`, `logic.ts`, `logic.test.ts`; new `scratch/flows/possess-polish.mjs`. Usability stayed below 7.5 in both re-scores.
- **Seance:** `TableStage`, `Seat`, `seatLayout`, `MobileStage`, `SeanceRoom`, `ModeratorBar`, `copy`, `seance.css`, `pure.test.ts`; new `spotlight.ts`, `spotlight.test.ts`, `seatLayout.test.ts`. Content stayed at 6.5; the report names `shared/offline/speak.ts` (outside its files) as the largest remaining lever.
- **Stitch:** `StitchPage.tsx`, `Panels.tsx`, `Shelf.tsx`, `Suggestions.tsx`, `TableScene.tsx`, `timeline.ts`, `timeline.test.ts`, `data.ts`, `model.ts`. Content stayed at 6.5 (offline concept copy in `shared/offline/fuse.ts`, outside its files).
- **Summon:** files under `src/rituals/summon/**`; the report does not list them one by one.
- **Unleash:** `UnleashPage.tsx`, `useUnleash.ts`, `reelOps.ts`, `reelOps.test.ts`, `components/OutputPanels.tsx`, `ReelStage.tsx`, `ReelDeck.tsx`, `ScriptPanel.tsx`, `SetupPanels.tsx`.
- **Whispers:** `FocalBand`, `WhispersPage`, `SuggestionBoard`, `GapList`, `Lists`, `MethodNotes`, `LiveWall`, `useLiveWall`, `view.ts`, `view.test.ts`, `copy.ts`, `SummaryLedger`, `TopicBars`, `RouterSync`, `ScopePanel`, `VolumeChart`, `parts.tsx`; new `fixTarget.ts`, `fixTarget.test.ts`, `WhisperTicker.tsx`.

## Security fixes (jobs 90 to 94, 2026-11-25)

All five ran as opus-5.5 with the `qa-exorcist` agent, exit 0, with no earlier failed attempt. Each fixes findings from job 30's review and records which new tests failed before the fix.
### 90 Guardrails
- **Files:** `shared/guardrails/text.ts`, `shared/guardrails/text.coverage.test.ts`, `worker/src/tasks.ts`, `worker/src/pipeline.ts`, new `worker/src/trust.test.ts`.
- **What:** (1) look-alike letters plus an accent no longer bypass the banned-word check (look-alikes are converted before accents are stripped; the two `it.fails` pins from job 26 became plain tests). (2) Finding 1: product and brand facts from the request body are now made `verified: false` before use, in `speak`, `ask`, `fuse` and `script`.
- **Result:** text tests failed 2 and passed 33 before; `run shared/guardrails` then passed (6 files, 387 tests). `trust.test.ts` failed 6 and passed 1 before; the worker run passed (6 files, 140 tests). Full `worker/src` still failed 16 tests in three files it does not own. Demo Crypt facts marked verified are now hedged in live mode. **Run:** 520 s.
### 91 Config and KV
- **Files:** `worker/wrangler.toml`, `worker/src/config.ts`, `env.ts`, `cache.ts`; new `worker/src/config.test.ts`, `worker/src/cache.test.ts`.
- **What:** finding 2: `ENVIRONMENT` now fails closed (any non-blank value except development, dev or local means production; the toml sets `production`). Finding 4: `KvCache.get` and `put` no longer throw, so a KV failure in the daily budget no longer causes a 500. The rate limiter's KV path (finding 4, in `ratelimit.ts`) and findings 13 and 15 were left open.
- **Result:** 6 of 7 new tests failed before; after, 5 files, 117 tests passed; `cd worker && npx.cmd tsc` exit 0. Local `wrangler dev` now needs `ENVIRONMENT=development` in `worker/.dev.vars`. **Run:** 488 s.
### 92 Arena room limits
- **Files:** `shared/arena/engine.ts`, `room.ts`, `protocol.ts`, new `shared/arena/sha256.ts`, `shared/arena/security.test.ts`; `worker/src/arena/ArenaRoom.ts`, `router.ts`, `cf.ts`, `arena.test.ts` (new tests appended). `src/engine/arena` needed no change.
- **What:** findings 3, 8, 9, 10 and 12: 32 accepted votes per network address per round and 32 sockets per address, the socket's device binding survives hibernation, the closed-socket set stays bounded, per-address token buckets for room creation, view and upgrade, and a real SHA-256 host key.
- **Result:** before, 5 of 9 and 9 of 25 tests failed; after, 18 files, 286 tests passed across worker, arena and arena UI; worker `tsc` exit 0. Not tested against workerd. A big venue on one Wi-Fi network could hit the 32-vote cap. **Run:** 802 s.
### 93 Whispers cost
- **Files:** `worker/src/config.ts`, `ratelimit.ts`, `whispers.ts`, `index.ts`; new `worker/src/abuse.test.ts`, `worker/src/ratelimit.test.ts`.
- **What:** findings 5, 6 and 11: `POST /whispers` ignores the caller's `answer`, a per-product write limit and caps in the memory store, a production default of 2,000 provider calls per day and 300 per address, calls counted per provider call, IPv6 bucketed per /64, and a non-public rate-limit salt in production.
- **Result:** `abuse.test.ts` failed 11 of 12 before and passed 12 of 12 after; `ratelimit.test.ts` 8 of 8; worker run 206 tests with 4 failures in an unrelated untracked test file; worker `tsc` exit 0. No real Cloudflare or KV run. **Run:** 496 s.
### 94 Prompt fence
- **Files:** `worker/src/prompts/common.ts`, `fuse.ts`, `script.ts`; new `worker/src/prompts/fence.test.ts` and `liveAnswers.test.ts`; documentation in `worker/src/prompts/README.md`.
- **What:** finding 7: product, creature and brand text in the fuse and script prompts is now inside `<untrusted_data>` fences, and both prompt versions went from 1.0.0 to 1.1.0. Finding 14: it could not fix three gaps in files outside its list, and left 4 failing tests on purpose.
- **Result:** `fence.test.ts` failed 5 and passed 1 before, 6 of 6 after (a property failed with seed 72026, counterexample `[" "]`). The worker suite was red on the 4 `liveAnswers.test.ts` tests. Worker `tsc` exit 0 (test files excluded). **Run:** 478 s.

## Feature engines (jobs 101 to 111, 2026-11-25)

All are logic-only; no screen called them when each finished.
### 101 Voiced reels engine
- **Files:** new in `src/engine/voice/`: `offlineRender.ts`, `renderToBuffer.ts`, `renderToBuffer.test.ts`, `__fixtures__/kokoroFakes.ts`; edited `kokoro.ts`, `speak.ts`, `index.ts`. New in `src/engine/reel/`: `dialogue.ts`, `dialogue.test.ts`; edited `types.ts`, `timing.ts`, `plan.ts`, `index.ts`. New `docs/_handoff/feature-91-voiced-reels.md`.
- **What:** `renderToBuffer` records a line through Kiro's Kokoro engine into an `AudioBuffer`, and `renderReelDialogue` builds a dialogue track that ducks the music. When Kokoro cannot record, no audio is substituted.
- **Result:** 8 tests and 6 tests passed in the two new files; `src/engine/voice src/engine/reel`: 12 files, 190 tests passed. `tsc` exit 2, none in its files. Tests use a fake worker: Kokoro never ran, no voiced MP4 was made. **Run:** opus-5.5, exit 0, 927 s.
### 102 Label kit engine
- **Files:** new `src/engine/ar/labelKit.ts`, `labelKit.test.ts`, `renderLabel.ts`, `renderLabel.test.ts`; `public/assets/labels/` (6 PNGs, 6 `.mind` files, `manifest.json`); `docs/_handoff/feature-92-haunted-label-kit.md`.
- **What:** printable A6 and US 4x6 labels with a QR and an embedded MindAR target (three hero props, six baked labels); the MindAR compile ran headless. The baked QR codes point at `http://127.0.0.1:5173`, so a phone cannot open them.
- **Result:** labelKit and renderLabel tests: 28 passed; `src/engine/ar`: 16 files, 172 tests passed. `tsc` exit 2, none in its files. **Run:** opus-5.5, exit 0, 1032 s.
### 103 Fact receipts logic
- **Files:** new `shared/receipts/index.ts`, `shared/receipts/receipts.test.ts`, `docs/_handoff/feature-93-fact-receipts.md`.
- **What:** `receiptFor` and `receiptLines` derive which verified facts grounded an answer, whether the guardrail rewrote it, and the spirit mode. A blocked line cites no facts.
- **Result:** `node node_modules/vitest/vitest.mjs run shared/receipts`: 1 file, 17 tests passed. `tsc` exit 2, none in `shared/receipts`. Screen wiring not done. **Run:** opus-5.5, exit 0, 311 s.
### 104 Live Whispers logic
- **Files:** new `shared/whispers/live.ts`, `shared/whispers/live.test.ts`, `docs/_handoff/feature-live-whispers.md`.
- **What:** cleaning and merging of router rows (demo and live never mixed), detection of new questions, and a poller (every 5 s while the tab is visible, backing off to 30 s after failures).
- **Result:** `node node_modules/vitest/vitest.mjs run shared/whispers/live.test.ts`: 19 tests passed. `tsc` exit 2, none in its files. Not tested against the real router. **Run:** opus-5.5, exit 0, 443 s.
### 105 Spec reconciliation
- **Files:** the 12 `tasks.md` files under `.kiro/specs/`, the "Implementation baseline" paragraph in 9 specs' `requirements.md`, new `docs/_handoff/feature-96-spec-reconciliation.md`. It did not touch `FEATURE-PROPOSALS.md` or `KIRO.md` (not in its files).
- **What:** audited all 12 specs against code and tests. A box is ticked only with an Evidence line naming code, test and a pass count. One false tick (collab-matchmaker 5.1) was unticked. Tick counts changed, for example possess 0/17 to 12/17, stitch 0/14 to 9/14, haunt 0/12 to 5/12.
- **Result:** groups of vitest runs passed (for example 896/896 AR, whispers, offline and guardrails; shelf 37/37; widget 48/48). Failing: `worker/src/prompts/liveAnswers.test.ts` 4 of 8. Not run: typecheck, lint, browser checks. **Run:** opus-5.5, exit 0, 980 s.
### 106 Judge's path state
- **Files:** new `src/state/journey.ts`, `src/state/journey.test.ts`, `docs/_handoff/feature-97-judges-path.md`; `src/state/possession.ts` (additive) and `possession.test.ts` (2 new tests).
- **What:** step model for five rites that tick only on real events (`summon`, `personality`, `fusion`, `reelExport`, `haunt`), never untick, skipping is not done, and saved in sessionStorage. The possession store now emits a per-bump event.
- **Result:** `node node_modules/vitest/vitest.mjs run src/state`: 4 files, 46 tests passed. `tsc` exit 2, none in its files. No UI built. **Run:** opus-5.5, exit 0, 424 s.
### 107 Whisper-to-fix logic
- **Files:** new `shared/whispers/fix.ts`, `shared/whispers/fix.test.ts`, `docs/_handoff/feature-whisper-to-fix.md`.
- **What:** `draftWhisperFix` drafts label and product-page copy with a "needs a verified fact" placeholder, plus a `customer_qa` reel brief. Every line is checked and rejected, never rewritten. The guardrail rejects "Is it vegan?" and "warranty", left for its owner.
- **Result:** 17 tests passed (the report's command is `node node_modules/vitest/vitest.mjs run shared/whispers/fix.test.ts`). No UI wiring; English only. **Run:** opus-5.5, exit 0, 481 s.
### 108 Pitch pack renderer
- **Files:** new `src/engine/pitch/pitchPack.ts`, `renderPitchPack.ts`, `pitchPack.test.ts`, `docs/_handoff/feature-pitch-pack.md`.
- **What:** a layout model plus a canvas renderer for a one-page A4 PNG (1240x1754, 150 dpi) per creature. Only verified facts are printed; fusion content is stamped "FICTIONAL PROPOSAL"; demo data is stamped.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/pitch`: 14 tests passed (first run had one test bug). `tsc` exit 2, none in `src/engine/pitch/**`. The renderer has not run in a browser. **Run:** opus-5.5, exit 0, 660 s.
### 109 Autopsy engine
- **Files:** new `src/engine/rig/meshOutline.ts`, `meshOutline.test.ts`, `src/engine/autopsy/layers.ts`, `layers.test.ts`, `index.ts`, `docs/_handoff/feature-product-autopsy.md`.
- **What:** `meshOutline` reads the creature's real rig mesh, and `buildAutopsy` returns six layers from the living creature back to the photo, each available (with provenance) or missing (with a reason).
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/rig/meshOutline.test.ts src/engine/autopsy`: 2 files, 17 tests passed. `tsc` showed no errors in its files. No screen work. **Run:** opus-5.5, exit 0, 467 s.
### 110 Hold-it-up engine
- **Files:** `src/engine/ar/camera.ts`, `fallback.ts`, `camera.test.ts`, `fallback.test.ts`; new `docs/_handoff/feature-hold-it-up.md`.
- **What:** `decideArMode` knows desktop vs phone (new `desktop-webcam` reason), mirrored-preview pose helpers, and a guide state machine (`show-label`, `too-far`, `glare`, `locked`). Thresholds are its own judgement, uncalibrated; nothing ran on a real webcam.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/ar`: 16 files, 211 tests passed (an earlier run had two failures, fixed). `tsc`: no errors in `src/engine/ar`. A read-only validation subagent passed it. **Run:** opus-5.5, exit 0, 579 s.
### 111 Haptics (retry)
- **Files:** new `src/engine/audio/haptics.ts`, `haptics.test.ts`, `docs/_handoff/feature-haptics.md`. Not exported from `audio/index.ts`.
- **What:** `haptics.buzz('wake' | 'vote' | 'strike')` that respects mute and reduced motion and reports `played`, `muted`, `reduced`, `unsupported` or `blocked`.
- **Result:** `node node_modules/vitest/vitest.mjs run src/engine/audio/haptics.test.ts`: 25 tests passed. `tsc` exit 2, none mentioning haptics. No real vibration test. **Run:** sonnet-5.5, exit 0, 336 s. First attempt (glm-5, 37 s, exit 1) hit a rate-limit error.

## Feature wiring (jobs 121 to 130)
### 121 Haunt features (2026-11-25)
- **Files:** edited `src/rituals/haunt/lib.ts`, `lib.test.ts`, `target.ts`, `useAsk.ts`, `TalkPanel.tsx`, `ArStage.tsx`, `ShopperExperience.tsx`, `OwnerView.tsx`; new `LabelKitPanel.tsx`, `HoldUpGuide.tsx`; `docs/_screens/haunt.md`; `scratch/flows/haunt-kiro2.mjs`.
- **What:** label kit panel, fact receipts under each answer, webcam "Hold it up" with a guide, and haptics. Two gaps remain: the webcam picture is not mirrored and the "bring it closer" hint never fires (both need `session.ts`).
- **Result:** `src/rituals/haunt` and `shared/receipts`: 2 files, 31 tests passed. A fake-webcam flow passed. No real webcam or phone. **Run:** opus-5.5, exit 0, 2456 s.
### 122 Unleash features (2026-11-26)
- **Files:** `src/rituals/unleash/useUnleash.ts` (one line), `docs/_screens/unleash.md` ("Kiro pass 3"), `scratch/flows/unleash-kiro2.mjs`.
- **What:** the voiced-reels status, reel fan-out and Whisper-to-Fix brief were already in the code; this pass verified them and fixed the `blockedReason` text. No voiced export was run (needs the 92 MB Kokoro model). Ran `git status --short` once, against the rules.
- **Result:** vitest `src/rituals/unleash`: 25 of 25 passed. Flow passed (6 of 6 on desktop). `tsc`: no errors in unleash. **Run:** sonnet-5.5, exit 0, 3738 s. The first attempt (opus-5.5) ended with exit 4294967295 after 2515 s and no error line.
### 123 Whispers features (2026-11-25)
- **Files:** all in `src/rituals/whispers/`: new `useLiveWall.ts`, `LiveWall.tsx`, `FixSheet.tsx`; edited `WhispersPage.tsx`, `GapList.tsx`, `FocalBand.tsx`, `TopicBars.tsx`, `view.ts`, `view.test.ts`, `copy.ts`; `docs/_screens/whispers.md`; `scratch/flows/whispers-live-fix.mjs`.
- **What:** the Live wall (5 s polling, tested against a mocked router) and a "Draft the fix" sheet on every gap card. Unleash opens with the right creature but does not fill the brief, because no Unleash code reads it.
- **Result:** vitest `src/rituals/whispers`: 26 of 26 passed (8 new). ESLint clean; `tsc` no errors in its files. One check in the new flow failed and was changed without a re-run. **Run:** opus-5.5, exit 0, 2423 s.
### 124 Stitch matchmaker (2026-11-25)
- **Files:** new `src/rituals/stitch/matches.ts`, `matches.test.ts`, `Suggestions.tsx`; edited `StitchPage.tsx`, `model.ts`, `Panels.tsx`; `docs/_screens/stitch.md`; `scratch/flows/stitch-matchmaker.mjs`.
- **What:** a "Suggested pairs" panel on `/stitch` showing three pairs from `suggestPairings`, labelled "Suggested by Possessed rules", loaded with one tap or Enter.
- **Result:** vitest `src/rituals/stitch`: 3 files, 21 tests passed. The flow passed all checks. Tablet, reduced-motion and Midnight were not checked. **Run:** opus-5.5, exit 0, 2138 s.
### 125 Codex features (2026-11-26)
- **Files:** `src/rituals/codex/rites/PitchPackDialog.tsx`, `pitchSources.ts`, `pitchSources.test.ts`, `pitchPrint.ts`, `rites/index.ts`, `CodexDetail.tsx`; `docs/_screens/codex.md`; `scratch/flows/codex-pitch.mjs`.
- **What:** a "Press a pitch pack" button and dialog (A4 preview, Download PNG, Print). The Autopsy scrub was already mounted; this pass only checked it. Only a Demo Crypt creature was tested.
- **Result:** vitest `src/rituals/codex src/engine/pitch src/engine/autopsy`: 8 files, 74 tests passed. `tsc` reported an unused import it then removed (not re-run). **Run:** sonnet-5.5, exit 0, 415 s. The log shows an earlier attempt with no exit footer.
### 126 Summon autopsy (2026-11-26)
- **Files:** new `src/rituals/summon/lib/autopsy.ts`, `autopsy.test.ts`, `hooks/useAutopsy.ts`, `components/AutopsyScrub.tsx`; edited `components/SpecimenLabel.tsx`; `docs/_screens/summon.md`; `scratch/flows/summon-autopsy.mjs`.
- **What:** an Autopsy scrub on the specimen label, six layers from the living creature back to the photo; the mesh layer is labelled "Derived" because the rig is not exposed.
- **Result:** vitest `src/rituals/summon src/engine/autopsy`: 8 files, 56 tests passed. The flow passed 14 checks in each of four modes. `tsc`: no errors for summon or autopsy paths. **Run:** sonnet-5.5, exit 0, 907 s. The first attempt (opus-5.5) ended with exit 4294967295 after 92 s.
### 127 Shell journey (2026-11-26)
- **Files:** new `src/components/layout/JourneyTicket.tsx`, `ticketModel.ts`, `ticketModel.test.ts`, `journey.css`, `src/rituals/entrance/JudgesPathLink.tsx`; edited `AppShell.tsx`, `src/rituals/entrance/copy.ts`, `hero/HeroStatic.tsx`, `story/FinalBand.tsx`; docs `shell.md` and `entrance.md`; `scratch/flows/journey-main.mjs`.
- **What:** the Judge's Path ticket in the HUD and an opt-in "Take the two-minute possession" link on the Entrance. The flow sends rite events through the real possession store; it did not drive Summon or Unleash end to end.
- **Result:** vitest `src/components/layout src/rituals/entrance src/state`: 7 files, 63 tests passed. `tsc` no errors; ESLint 0 errors. The last flow run was desktop only. **Run:** sonnet-5.5, exit 0, 1363 s. The log shows an earlier attempt with no exit footer.
### 128 Arena midnight (2026-11-26)
- **Files:** new `shared/arena/midnight.ts` (and test), `src/engine/arena/strikeScheduler.ts` (and test), `src/rituals/arena/useMidnightStrike.ts`, `MidnightVeil.tsx`, `midnightState.test.ts`; edited `shared/arena/protocol.ts`, `engine.ts`, `worker/src/arena/arena.test.ts`, `src/engine/arena/localHost.test.ts`, `src/rituals/arena/` (arenaState, useArenaHost, useArenaVoter, ArenaPage, ArenaStage, ArenaVotePage); `docs/_screens/arena.md`.
- **What:** Midnight Strike: a host-only message makes the host screen and every connected phone turn Cursed at the same server time for about one second, with a clock offset from pings. Checked in local mode only (host plus two phone tabs).
- **Result:** vitest `shared/arena src/engine/arena src/rituals/arena worker/src/arena`: 15 files, 222 tests passed. `tsc` exit 0 twice; ESLint clean. The three screens flipped within 11 to 16 ms. Clock skew over a real network and real phones are untested. **Run:** sonnet-5.5, exit 0, 959 s. The log shows an earlier attempt with no exit footer.
### 130 Fix tests and types (2026-11-25)
- **Files:** `worker/src/config.ts`, `worker/src/tasks.ts`, `shared/reelsLearn/index.ts`.
- **What:** lowered the per-address `ai_call` allowance from 300 to 100 a day so a test could trip it; wrapped the speak and ask guards in `guardSpeakLive` and `guardAskLive` (cut to the 600-character limit, offline fallback when still flagged); fixed the `recordOutcome` type guard narrowing to `never`.
- **Result:** `node node_modules/vitest/vitest.mjs run worker/src shared/reelsLearn`: 14 files, 223 tests passed; worker `tsc` exit 0. The root `tsc` for the reelsLearn fix did not run because `.tsc.lock` stayed held. The root cause is in `shared/offline/guarded.ts` (not its file). **Run:** sonnet-5.5, `qa-exorcist`, exit 0, 316 s.

## Polish round 2 and Graveyard (jobs 150 to 155, 2026-11-26)
### 150 to 154 Second polish pass
- **What:** the same fix-and-re-score loop as round 1, again with judge subagents. None reached 8.5. Scores listed as before to final.
- **Files and results (all in `src/rituals/<screen>/` unless noted):**
  - **150 Possess** (opus, 4374 s): 7.82 to 8.02. Files under `src/rituals/possess/` (the report names `Talk.tsx`), `scratch/flows/possess-r2.mjs`. vitest 13 of 13. A bad PowerShell edit corrupted Hindi text in `Talk.tsx`; restored with `git show`.
  - **151 Haunt** (opus, 4057 s): 7.84 to 7.92. `OwnerView.tsx`, `ShopperExperience.tsx`, `TalkPanel.tsx`, `sampleFeed.ts`, `sampleFeed.test.ts`. vitest 21 of 21; `tsc` exit 0 on the second run.
  - **152 Brand** (opus, 3000 s): 7.90 to 8.16. New `preview/temptations.ts`, `temptations.test.ts`, `TemptationLedger.tsx`, `StageStrip.tsx`; edited `preview/PreviewStage.tsx`, `BrandPage.tsx`, `BrandChrome.tsx`, `sections/BrandSections.tsx`. vitest 6 files, 45 tests (property seed 20261125). The temptation test runs eight risky lines through `checkText`; one ("Way better than the big brand.") gets through.
  - **153 Entrance** (sonnet, 1901 s): last judge 7.97 (the 8.47 at the end of round 1 came from a different, more lenient judge). `entrance.css`, `copy.ts`, `JudgesPathLink.tsx`, `hero/` (HeroStatic, HeroLive, SoundChip), `story/` (BeatFrame, RiteStory, UnleashBeat, PossessBeat, SummonBeat, HauntBeat, FinalBand, story.css). vitest 10 passed. It ran `tsc` three times, one more than allowed.
  - **154 Stitch** (sonnet, 3938 s): 7.63 to 8.35 last scored. `shared/offline/fuse.ts`, new `shared/offline/fuseNames.test.ts`, `StitchPage.tsx`, `Shelf.tsx`. Offline fusion copy rewritten with seeded pools; `portmanteau` now rejects crude blends (logic change beyond copy). vitest `shared/offline src/rituals/stitch worker/src src/engine/fusion`: 27 files, 398 tests.
- **Docs:** each appended a "Round 2" section to its `docs/_screens/<screen>-jury.md`; jobs 150, 151, 152 and 154 also updated `docs/_screens/<screen>.md`.
### 155 Graveyard screen, F49
- **Files:** new files in `src/rituals/graveyard/` (the report names `memoirController.ts` and `useMemoir.ts`, not the rest); `docs/_screens/graveyard.md`; edited `src/app/routes.tsx` (one lazy route) and `src/components/layout/nav.ts` (the room entry).
- **What:** a moonlit scene with the 8 ghosts from `shared/graveyard`; choosing a grave opens its eyes and tells its memoir line by line through the voice engine. Every stone is labelled "Fictional". Self-scored 8.2 of 10 with no independent jury.
- **Result:** vitest `src/rituals/graveyard shared/graveyard`: 4 files, 49 tests passed (3 files, 34 tests after the last edit). `tsc` exit 0 twice; ESLint exit 0. No audible output or Hindi check. Open: the shared Tabs are 36 px high on phones, and the sixth room widens the HUD pill by about 100 px. **Run:** sonnet-5.5, exit 0, 2125 s.

## Installable web app, Android wrapper and journal (2026-12-02)
### 160 PWA and Android
- **Files:** new `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` (192, 512, maskable, `apple-touch-icon.png`, two SVGs), `public/.well-known/assetlinks.json`, `android/twa-manifest.json`, `android/.gitignore`, `docs/_handoff/PWA-ANDROID.md`; `index.html` (manifest and icon links) and `src/main.tsx` (service worker only in production). Built, git-ignored: `android/app-release-signed.apk` (1.38 MB) and `android/app-release-bundle.aab`.
- **What:** installable manifest with shortcuts, an offline-capable service worker (never touches `/api/`), and a signed APK and AAB built with Bubblewrap 1.28.1. A local keystore was created outside the repo and `build-tools;36.1.0` was installed into the Android SDK.
- **Result:** `vite build` passed; vitest `src/cloudflare-pages.test.ts`: 10 of 10 passed. Headless Chromium against `vite preview`: manifest and icons load, the worker controls the page, `/` and `/crypt` (22 demo images) render with the network off. `apksigner verify`: v2 and v3 valid. The APK was not installed or launched and nothing was deployed. The report notes that `public/favicon.svg`, linked from `index.html`, did not exist then, and that `public/_headers` has no rule for `/sw.js`. **Run:** sonnet-5.5, exit 0, 1270 s.
### 170 Journal rewrite
- **Files:** `.kiro/JOURNAL.md`.
- **What:** rewrote this file from a short digest of the log tails. Its output (379 lines, 77 entries) contained errors against the full logs, which this version corrects. **Run:** glm-5, exit 0, 299 s.

## Bugs and risks Kiro found

- **Provider key leak through an echoed error label (job 01):** found by a failing test and fixed in `nebius.ts`; the report says `anthropic.ts` and `gemini.ts` may have the same gap and were not touched.
- **Startup bundle (jobs 04, 16, 64):** job 04's own first chunk config pulled three.js (743 kB) and r3f into startup, caught by measurement and fixed. It also reported that `crypt.ts` pulled in dexie, zod and `shared/personalities.ts`; job 16 fixed the zod part and job 64 the dexie part.
- **Arena timer after dispose (job 10):** a scheduled flush could post to a closed channel; fixed and tested.
- **Counters and demo data (job 09):** parallel created-creature counters in the Possess, Stitch and Codex screens, and deleted demo products reappearing after a reload; reported, not changed.
- **eSpeak NG (jobs 06 and 20):** job 20 confirmed from the official source that eSpeak NG is GPL-3.0-or-later and sits in the built `kokoro.worker` file; documented in `THIRD_PARTY_NOTICES.txt`.
- **Lab link in production (job 21):** `RitualRail.tsx` and `RitualDock.tsx` hard-code `/lab`, so the link ships and opens the Lost page; reported, not fixed.
- **Accent on a look-alike letter bypassed the banned-word check (jobs 26 and 90):** found by an example test in 26 and fixed in 90.
- **Reels learn merge (job 27):** beta could decrease when states merged; property failure seed 1314451469, fixed in the same job.
- **Security review (job 30):** 15 findings. These were fixed with tests that failed first: forged `verified: true` facts (job 90); `ENVIRONMENT` defaulting to development, with property seed 1080617662, and a KV failure in the cache path causing a 500 (job 91; the rate limiter's KV path was left open); Arena vote and socket limits, hibernation and a weak host-key hash, with property seed 1683528748 (job 92); Whispers poisoning, provider cost and a public salt (job 93); prompt data outside the fence, with property seed 72026 (job 94). Findings 13 and 15 were not fixed.
- **Guardrail fallback (jobs 94 and 130):** `text || res.text` in `shared/offline/guarded.ts` returns the original claim when a brand bans every hedge, and rewritten text can exceed the 600-character limit. Job 94 left 4 failing tests; job 130 added a wrapper in `worker/src/tasks.ts`; the root cause and the `guardFuse` and `guardScript` paths were not changed.
- **Em dash in the guardrail replacement line (jobs 30, 55, 63):** breaks the UI copy rule; reported for the guardrails owner. Job 80 (brand) hides it for display only.
- **Spec tick and flaky property (job 105):** one false tick (collab-matchmaker 5.1) unticked; a guardrails property test failed once with seed 1973234353 (a Hindi cure claim survived the rewrite) and passed on rerun.
- **Fusion rollback and counter (job 52):** when a failed save rolls a fusion back, `createdCreatureCount` still goes up by 1; reported.
- **Shipped label QR codes (jobs 102 and 121):** point at `127.0.0.1`, so phones cannot open them; reported.
- **Shelf seance (job 41):** a tap on the wall was accepted as a product; fixed with a "reaches three or more photo edges" rule.
- **Offline fusion names (job 154):** `portmanteau` produced crude blends (a judge flagged one as reading like a slur); fixed by a logic change in `shared/offline/fuse.ts`, and the report offers to back it out.
- **Unreproduced failure (job 40):** one early Stitch failure did not recur in three runs; the report does not call it a bug.

## How we use Kiro

- **Steering** (`.kiro/steering/`): ten files: `product`, `tech`, `structure`, `design-direction`, `design-system`, `quality-bar`, `guardrails`, `personality-voice`, `testing` and `working-agreement`. The shared rules in every job prompt from job 04 tell Kiro to read them first.
- **Specs** (`.kiro/specs/`): 12 folders. Kiro wrote `nebius-provider`, `collab-matchmaker`, `shelf-seance` and `website-widget` with `requirements.md`, `design.md` and `tasks.md`; job 105 reconciled the tasks of all 12 against code and tests.
- **Custom agents** (`.kiro/agents/`): `animator`, `copywriter`, `fusion-scientist` and `qa-exorcist`. Each has a prompt with owned paths and rules, tool access, and steering resources. The job files name `qa-exorcist` and `copywriter` for the jobs listed above; no job file names the other two.
- **MCP** (`.kiro/settings/mcp.json`): the project's `possessed-mcp` server (`mcp/`, 11 tools, smoke test 14 of 14), plus `context7` and `playwright`, both disabled. Job 30's retry called its `check_claims` tool.
- **Hooks** (`.kiro/hooks/`): `pbt-on-save`, `personality-lint`, `pre-tool-guard`, `writeup-log`, `bundle-budget` and `golden-frames`. Helper scripts in `.kiro/scripts/` pass `hooks.selftest.mjs` (14 checks). No job log shows a hook firing during a Kiro run.

### 171 Kiro skills

- **Files:** new `.kiro/skills/possessed-feature-builder/SKILL.md`, `possessed-ui-reviewer/SKILL.md`, `possessed-3d-reviewer/SKILL.md`, `possessed-ai-reviewer/SKILL.md`, `possessed-release-checker/SKILL.md`.
- **What:** created five Kiro Agent Skills from docs/08 section 12. Each has YAML frontmatter with `name`, `description`, and `version: "1.0.0"`, plus repo-specific checklists pointing at real paths. The feature-builder guides spec-driven implementation; the ui-reviewer checks design-system compliance; the 3d-reviewer covers Three.js rendering, materials, and performance; the ai-reviewer covers prompts, guardrails, and provider abstraction; the release-checker lists the real deploy order (`npm run build` → `wrangler deploy` from worker/ → `wrangler deploy` from root) and smoke URLs (`https://app.possessed.workers.dev/` and `/api/health`).
- **Commands:** `kiro-cli --help` (failed: kiro-cli not in PATH); verified all referenced paths exist with `Test-Path` in PowerShell.
- **Run:** glm-5, exit 0.
