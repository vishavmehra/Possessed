---
inclusion: always
---

# How Kiro works in this repository

## Roles
- Kiro receives small, well-scoped jobs. Each job lists YOUR FILES; edit only those files.
- A reviewer checks every change (diff, tests, type-check) before it is committed. Rejected changes come back to
  Kiro as a review-fix job with the reviewer's notes.
- Several engineers work in parallel on other folders (for example the screen builders in src/rituals/). Never touch
  files outside your job, even to fix something you notice: report it under "requests" instead.

## Commands on this machine (Windows)
- Tests: `node node_modules/vitest/vitest.mjs run <paths>` (plain `npx vitest` hangs here).
- npm tools from PowerShell: use `npx.cmd` and `npm.cmd` (script execution policy blocks `npx.ps1`).
- Do not run `tsc` or a full test suite unless the job says so; the reviewer runs them.
- Never run git commands that change state (commit, reset, checkout, restore, stash, clean, push). Read-only
  `git log` / `git diff` are fine when a job needs history.
- Never read or write `worker/.dev.vars`, `.env` or any other secrets file. Secrets live only on the server side.
- The shared dev server runs at http://127.0.0.1:5173; never start a second one on that port or kill it.

## Engineering rules
- TypeScript strict, no `any` or casts that hide real errors. Validate external data with Zod (shared/schemas.ts).
- Contracts in shared/schemas.ts and src/engine/contracts.ts change additively only.
- Pure logic gets property tests (fast-check) for its invariants; keep tests deterministic.
- Keep changes minimal and readable; no new dependencies unless the job allows it.
- Performance and accessibility are part of done (see quality-bar.md).

## Report format (end of every job)
Files changed; commands run with their real results; what you could not do or verify; requests for other owners.
