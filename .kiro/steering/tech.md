---
inclusion: always
---

# Possessed - Tech Steering

Authority: `CLAUDE.md` sections 9-11, `docs/05_TECHNICAL_ARCHITECTURE.md`, `docs/16_SECURITY_PRIVACY_AND_DATA.md`. Inspect `package.json` before assuming a dependency exists; installed versions are NEWER than most model training data, so read `node_modules/<pkg>` types/README before using an API you are unsure of.

## Stack (installed, from package.json)

Vite 8, React 19.3, react-router 8.5 (lazy routes in `src/app/routes.tsx`), TypeScript 6 strict, Tailwind v4 (`@tailwindcss/vite`), zustand 5, three 0.187 + @react-three/fiber 9.8 + drei 10.7 + @react-three/postprocessing 3, gsap 3.15 + @gsap/react, motion 14, dexie 4, zod 4.6, @mediapipe/tasks-vision, mediabunny, qrcode, vitest 5 + fast-check 4, eslint 10. MindAR is vendored under `public/mindar/v1.2.5/`.

Prefer zero new dependencies; a few lines of code beat a package. Never edit `package.json` by hand; use the package manager.

## Architecture rules

- Browser-first, local-first. Camera frames never leave the device; only a product crop (<= 512px default, hard cap 768px, see `src/engine/vision/process.ts`) may be sent to the Spirit Router. Products, creatures, fusions, reels, whispers, brands persist in IndexedDB via Dexie (`src/services/db.ts`).
- Spirit Router (Cloudflare Worker in `worker/`, Vite proxies `/api` to `:8787`) is the ONLY cloud AI boundary. Logical endpoints: `/identify /speak /fuse /script /ask`. Provider keys exist only in Worker env (`.dev.vars`, gitignored). Provider/model IDs are configuration, not code.
- Cloudflare: Workers, KV (cache, rate counters), D1, R2, Pages; Durable Objects + WebSockets for Haunted Arena. Verify current service limits before deployment.
- One 3D renderer: Three.js / React Three Fiber. Everything time-driven (pure function of `tMs` + pose) so preview and MP4 export match. PixiJS only with a documented reason.
- Motion: GSAP for cinematic timelines, Motion for component-level interaction; never both on one property. Respect `useReducedMotion()`.
- Heavy work in Web Workers (`src/workers/`). Keep `shared/**` free of DOM APIs and `@/` aliases (relative imports only) because the Worker imports it.
- Contracts: `shared/schemas.ts` (Zod, ADDITIVE changes only) and `src/engine/contracts.ts` (`VisemeId`, `CreaturePose`, `SpeechHandle`, `VoiceEngine`, `CreatureFrameRenderer`). Coordinates are normalised 0..1 relative to the cutout bounds, origin top-left, y down.

## Prohibited

- API keys or provider secrets in browser code, committed files, or client env vars.
- Network requests inside render loops.
- Unvalidated AI responses entering state: every structured response passes the Zod schema in `shared/schemas.ts` first; invalid output gets a bounded repair/retry, then a labelled fallback.
- Moving heavy work to the server without a documented reason.
- Silent loss of local user work (a failed IndexedDB write must show an error, never claim a save).
- A second state library, second animation system, or second design system without an ADR in `docs/14_DECISIONS_AND_CHANGELOG.md`.
- Guessed brand/attribute marked as verified.

## Aliases and commands

`@/` = `src/`, `@shared/` = `shared/`. npm scripts that exist: `dev`, `build` (tsc + vite build), `preview`, `typecheck`, `test` (vitest run), `test:watch`, `lint`. There are no npm scripts for `golden:diff`, `test:pbt` or the budget check (do not call them). The equivalent standalone scripts are run with node: `node scripts/golden-frames.mjs` (needs the shared dev server; `--update` rewrites baselines and is a human decision), `node scripts/bundle-budget.mjs` (reads an existing `dist/`, never builds), `node scripts/secret-scan.mjs`, `node scripts/shot.mjs <route> <out.png>`. The worker has `worker/README.md` and `wrangler.toml`; `wrangler` is not a project dependency (`npx wrangler`).

## Performance and compatibility

Target ~60 FPS on mid-range devices. Lazy-load routes and heavy modules, dispose GPU resources, pause inactive scenes. The project docs define no numeric bundle budget: `scripts/budgets.json` holds PROPOSED values (engineering judgement, labelled as such); baseline after a real build, then record the decision in `docs/14`. Provide fallbacks for missing WebGL/WebGPU, camera/mic denial, unsupported codecs, slow networks.
