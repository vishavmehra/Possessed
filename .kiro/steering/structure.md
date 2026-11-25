---
inclusion: always
---

# Possessed - Structure Steering

Inspect the actual tree before any structural change; this file describes intent, the repository is the truth. Do not restructure existing code blindly.

```
shared/                  Zod contracts + logic shared by app AND worker (no DOM, relative imports only)
  schemas.ts             Product, Creature, ProductIdentity, FaceAnchor, FusionCutPlan, ReelScript, AskResponse,
                         BrandProfile, Whisper, request bodies. ADDITIVE changes only.
  personalities.ts       the 12 presets (voice, rig params, card visuals, offline lines)
  personalityPrompts.ts  prompt builder + lintPersonalityPrompt (versioned)
  guardrails/            deterministic brand-safety layer (checkText, sanitizeUserInput, requiresHumanApproval)
  offline/               deterministic offline fallbacks for identify/speak/fuse/script/ask (must be labelled as offline)
  whispers/              anonymisation (scrubPII), topics, insights, CSV
  arena/                 Haunted Arena protocol, room state machine, RoomEngine, tally, throttle (pure; the Durable Object and the local host both wrap it)
  matchmaker/            Collab Matchmaker pairing logic (see .kiro/specs/collab-matchmaker)
  cacheKey.ts            deterministic cache keys (canonicalJson + sha256)
src/
  app/                   App.tsx, routes.tsx (lazy routes)
  components/{ui,layout,creatures,effects,fx3d,interactions,possession}   design-system primitives, shell and 3D effect parts
  cards/                 HoloCard, PersonalityCard, glyphs
  rituals/<name>/<Name>Page.tsx   one folder per ritual/screen, default-exported page; lab/<name> = sandbox routes
  engine/                renderer-agnostic, DOM-light, unit-testable logic
    vision/              capture, quality, segment (MediaPipe + flood-fill), mask, anchor, process, pipeline (runSummonPipeline)
    rig/                 mesh deformation + face geometry (Three.js side)
    creature/            WebGL creature renderer, materials, frame renderer
    voice/               visemes, voices, webspeech, kokoro, silent, midnight, handle, calibration, listen
    fusion/              cutPlan, geometry, seams, compose, analysis, outline, runFusion, persist, table
    reel/                plan, timing, renderer, captions, audio, export, useReelExport, ReelPreview (deterministic frame math)
    ar/                  tracking, pose smoothing, mindar, placement, qr, fallback
    arena/               localHost, links, deviceId, mood (Haunted Arena client side)
    seance/              turn manager, intents, moderation, runner, controller (pure, injected deps)
    interactions/        ghostLight, ouija, planchette, scream
    particles/ shaders/  seam, bolt, trail; holoFoil, midnightGrade, glitchPulse
    audio/               SFX/ambience/music engine (honours mute)
    possession/          meter + exorcise reducers
    contracts.ts         shared engine types
  services/              db.ts (Dexie), images.ts
  state/                 zustand stores (session, crypt, possession)
  workers/               Web Worker entry points (vision.worker.ts)
  data/demoCrypt.ts      seeded Demo Crypt (everything isDemo: true)
  styles/                tokens.css (Tailwind v4 @theme), index.css
worker/                  Spirit Router (Cloudflare Worker): index, pipeline, tasks, providers/, prompts/, whispers, arena/ (Durable Object), wrangler.toml
mcp/                     possessed-mcp: stdio MCP server over the deterministic engines (see mcp/README.md; registered in .kiro/settings/mcp.json)
tests/golden/            approved golden-frame baselines (written only by a human via scripts/golden-frames.mjs --update)
scripts/                 shot.mjs (screenshots), golden-frames.mjs, bundle-budget.mjs + budgets.json, secret-scan.mjs, copy-mediapipe.mjs, blender/
docs/                    numbered project docs, _digest/, _handoff/, kirojournal.md
.kiro/                   steering, specs, hooks, agents, settings (mcp.json), scripts (hook helpers). Hook, agent and MCP files were authored by Claude Code and are not Kiro evidence until run inside Kiro (docs/kirojournal.md)
```

## Conventions

- Tests sit next to code: `foo.ts` + `foo.test.ts`. Vitest runs in `node` (no jsdom), so keep logic DOM-free.
- Pages: `src/rituals/<name>/<Name>Page.tsx`, default export, registered in `src/app/routes.tsx`.
- Engine modules are pure functions of inputs and time; no global singletons that tests cannot reset (see `__resetPaceForTests` pattern).
- New feature location: ritual UI in `src/rituals/<name>/`, reusable logic in `src/engine/<domain>/`, anything the Worker also needs in `shared/`, persistence through `src/services/db.ts`.
- Naming: components PascalCase, hooks `useX`, files for logic camelCase, constants SCREAMING_SNAKE for tuned tunables, personality ids kebab-case (`dramatic-diva`).
- Ownership during the overnight build is tracked in `docs/_handoff/AGENT_BRIEF.md`; do not edit another area without a recorded request.

#[[file:src/app/routes.tsx]]
