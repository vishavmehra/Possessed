# Possessed

**Every product on Earth just got a soul.**

Possessed turns an ordinary physical product into a living character. Point a camera at a bottle, a mug or a snack
packet: the app cuts it out, works out what it is, gives it a face, a personality and a voice, and lets you talk to it.
Two products can be fused into a new one, creatures can star in short marketing reels, and the creature can go back onto
the real packaging in AR, where shoppers ask it questions and brands learn from what they ask.

Built for **Kiroween 2026**, Frankenstein category: computer vision, a 3D creature rig, speech, AI text generation, video
encoding, AR and realtime multiplayer stitched into one browser app.

> Status: work in progress. The engines (vision, creature rig, voice, fusion, reels, AR, Spirit Router) are written and
> unit-tested, with local-only sandbox pages under `/lab/*` (development builds only). Every screen in the tables below has a page in `src/rituals/`, and some
> are further along than others. See [What is verified and what is not](#what-is-verified-and-what-is-not) before
> relying on any feature.

## What it does

### The five rituals

| Ritual | Route | What happens |
|---|---|---|
| **Summon** | `/summon` | Camera or upload. Tap the product and MediaPipe's interactive segmenter cuts it out (with a colour flood-fill fallback). The product crop is identified, and a face anchor is placed on the cutout. |
| **Possess** | `/possess/:creatureId` | The cutout becomes a deformable creature with eyes, brows and nine mouth shapes. Pick one of twelve collectible personality cards (Dramatic Diva, Sleepy Grandpa, Hype Monster, Savage Critic, Gym Bro, Royal Snob, Bollywood Hero, Conspiracy Uncle, Cosmic Oracle, Shy Ghost, Grumpy Pirate, Nervous Intern), tune it with sliders, and talk to it in English, Hindi or Hinglish. |
| **Stitch** | `/stitch` | Two creatures go on the operating table. A fusion concept (name, pitch, features, tagline, blended personality) and a validated cut plan produce a new creature. The parents are never modified. The result is labelled as a fictional proposal. |
| **Unleash** | `/unleash` | A script, voice, kinetic captions and music, rendered by one deterministic 9:16 renderer that drives both the preview and the MP4 export in the browser. |
| **Haunt** | `/haunt/:creatureId`, `/h/:creatureId` | A QR code for the pack. Shoppers who scan it see the creature anchored to the real packaging with MindAR (or a non-AR fallback page) and can ask it questions. Answers are grounded in the product's facts and pass the brand-safety guardrails. |

### Supporting screens

| Screen | Route | What happens |
|---|---|---|
| **Entrance** | `/` | The landing page: a living creature, a procedural spider that follows the pointer, and one way in. |
| **Crypt** | `/crypt` | Your shelf of creatures, plus the seeded Demo Crypt, which works with no camera, no network and no AI quota. Demo data is always labelled as demo. |
| **Codex** | `/codex` | Collectible card view of every creature and personality. |
| **Seance** | `/seance` | Up to four creatures at one table talk to each other while you moderate (interject, mute, reorder, cue). |
| **Whispers** | `/whispers` | Shopper questions from Haunt, anonymised, grouped into topics, repeated questions and information gaps, with CSV export. The seeded sample set is labelled as demo data. |
| **Brand** | `/brand` | A brand profile (banned words, rules, restrictions) that the guardrails apply to every line a creature says. |
| **Arena** | `/arena`, `/arena/:room` | A roast battle between two creatures. Phones join with a room code or QR and vote, and the tally updates live on the host screen. |
| **Labs** (local only) | `/lab`, `/lab/*` | Developer test benches for each engine (creature, voice, vision, fusion, reel, AR, effects, interactions, sound, critters). Available only with `npm run dev`; production builds do not include them. |

## How it works

Possessed is browser-first and local-first. The heavy work (segmentation, rigging, speech timing, fusion geometry, video
encoding, AR tracking) runs on the device. The only cloud piece is the **Spirit Router**, a Cloudflare Worker that holds
the AI provider keys and turns requests into validated, guardrailed JSON.

```mermaid
flowchart LR
  subgraph Browser["Browser (React 19 + Vite)"]
    UI["Ritual screens<br/>src/rituals"]
    Vision["Vision<br/>MediaPipe segmenter<br/>in a Web Worker"]
    Rig["Creature rig + renderer<br/>Three.js / React Three Fiber"]
    Voice["Voice + visemes<br/>Web Speech, optional<br/>Kokoro HD voice worker"]
    Fusion["Fusion<br/>cut plan, seams, compose"]
    Reel["Reel renderer<br/>WebCodecs + Mediabunny MP4"]
    AR["AR<br/>MindAR image tracking"]
    Offline["Offline spirit<br/>shared/offline"]
    DB[("IndexedDB via Dexie<br/>products, creatures,<br/>fusions, reels, brands")]
  end

  subgraph CF["Cloudflare"]
    Router["Spirit Router Worker<br/>/identify /speak /fuse<br/>/script /ask /whispers"]
    Arena["ArenaRoom<br/>Durable Object (WebSocket)"]
    D1[("D1: optional<br/>Google sign-in")]
    KV[("KV: optional cache,<br/>rate limits, whispers")]
  end

  Providers["AI providers<br/>Anthropic Claude / Google Gemini"]

  UI --> Vision & Rig & Voice & Fusion & Reel & AR
  UI <--> DB
  Vision -- "product crop only<br/>(max 768 px)" --> Router
  UI -- "/api" --> Router
  UI -. "no Worker or quota" .-> Offline
  Router --> Providers
  Router -. "no key or provider failure" .-> Offline
  Router --- KV
  Router --- D1
  UI <-- "/api/arena (WebSocket)" --> Arena
```

- **Contracts.** Every structured AI response is checked against the Zod schemas in [`shared/schemas.ts`](shared/schemas.ts)
  before it reaches app state. Invalid output gets one repair attempt, then a labelled fallback.
- **Offline spirit.** [`shared/offline`](shared/offline) holds deterministic fallbacks for identify, speak, fuse, script and
  ask. The Worker uses them when no provider key is set (responses carry `x-spirit-mode: offline`), and the browser uses
  them when the Worker is unreachable. Offline answers are labelled as offline in the UI, never shown as live AI.
- **Guardrails.** [`shared/guardrails`](shared/guardrails) is a deterministic brand-safety layer: no medical, nutrition,
  safety, price or competitor claims, and no invented product facts.
- **Lip-sync.** Mouth shapes come from a viseme timeline built from the spoken text
  ([`src/engine/voice/visemes.ts`](src/engine/voice/visemes.ts)). With the optional Kokoro HD voice the timeline is aligned
  to the audio per sentence, not per phoneme.
- **Deterministic rendering.** Creature poses and reel frames are pure functions of time and inputs, so the preview and
  the exported MP4 match.
- **Haunted Arena.** The room logic in [`shared/arena`](shared/arena) is transport-agnostic. It runs inside the
  `ArenaRoom` Durable Object for cloud rooms and inside the browser for a local host.
- **Providers.** The Worker routes each task to Anthropic Claude or Google Gemini, with fall-through on failure. A
  Nebius adapter exists in `worker/src/providers/nebius.ts` with mocked tests, but it is not wired into routing yet
  ([spec](.kiro/specs/nebius-provider)).

## What is verified and what is not

Taken from the implementation baselines at the top of each `.kiro/specs/*/requirements.md` and from CI
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

- **Tested:** engine logic has Vitest unit tests and fast-check property tests next to the code (for example mesh
  invariants in `src/engine/rig`, cut plans in `src/engine/fusion`, the arena room state machine in `shared/arena`).
  CI runs typecheck, lint, secret scan, unit tests, a production build, an advisory bundle budget and an advisory
  Playwright smoke test of Entrance and Crypt.
- **Mocked only:** all AI provider traffic in the Worker tests is mocked. The Spirit Router has not been recorded
  running against a live Anthropic or Gemini endpoint, and the default model ids are unverified.
- **Not yet verified on real hardware:** AR anchoring on a printed package with a phone, the Arena WebSocket against a
  deployed Worker with real phones, and an MP4 export checked end to end in a browser.
- **Voice limits:** Kokoro lip-sync is aligned per sentence, not per phoneme. kokoro-js cannot speak Hindi, so Hindi
  uses the browser's Web Speech `hi-IN` voice when one exists, or captions.
- **Fusion:** the result is a 2D cutout composite along a validated seam, not a mesh fusion.

## Built with Kiro

The repository carries a full Kiro project setup. Everything below exists on disk and can be opened in Kiro.

| Kiro feature | Where | What it contains |
|---|---|---|
| Steering | [`.kiro/steering/`](.kiro/steering) | Product, tech, structure, design direction, design system, quality bar, personality voice, guardrails, testing and a working agreement. Some load on every request; others load only for matching files. |
| Spec-driven features | [`.kiro/specs/`](.kiro/specs) | Ten specs, each with `requirements.md` (EARS: WHEN / IF ... THE SYSTEM SHALL), `design.md` and `tasks.md`: summon, possess, stitch, unleash, haunt, spirit-router, seance-room, haunted-arena, nebius-provider and collab-matchmaker. Each requirements file opens with an honest implementation baseline (what is built, which tests exist, what is unverified). |
| Hooks | [`.kiro/hooks/`](.kiro/hooks) | Property tests for the files a save touches (`pbt-on-save`), personality lint (tests plus an agent review of sample lines), a pre-tool secret guard for writes and shell commands, a journal draft after each spec task, and two hooks disabled by default (golden-frame diff, bundle budget). Helper scripts and a self-test live in [`.kiro/scripts/`](.kiro/scripts) (`npm run kiro:selftest`). |
| Custom agents | [`.kiro/agents/`](.kiro/agents) | `animator` (rig, shaders, particles), `copywriter` (personalities, dialogue, prompts), `fusion-scientist` (fusion concepts and cut-plan geometry) and `qa-exorcist` (tests and regressions, no production edits). Each has owned paths, rules, verification commands and steering resources. |
| MCP server | [`mcp/`](mcp), registered in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json) | `possessed-mcp`, a stdio server over the real engines. Eight read-only, deterministic tools (Demo Crypt, personality config, offline fusion, reel scripts, claim checks, Whispers, viseme timelines) and three browser-backed tools that screenshot the live creature stage, inspect a route and compare golden frames. See [`mcp/README.md`](mcp/README.md). |

The table lists what exists; a file in `.kiro/` is not by itself evidence that Kiro ran it. Hook payload details that the
Kiro docs do not specify (for example the stdin key for a saved file path) are marked UNVERIFIED in each hook's
`description`. The work Kiro did is recorded job by job in [`.kiro/JOURNAL.md`](.kiro/JOURNAL.md) (model, files changed,
real test results and review outcome), and only the work listed there is claimed as Kiro's.

## Privacy

- Camera frames never leave the device. Only the product crop (512 px by default, hard cap 768 px) is sent to the Spirit
  Router for identification.
- Products, creatures, fusions, reels and brand profiles are stored locally in the browser (IndexedDB).
- Shopper questions are scrubbed of personal data before they are stored, and are stored without identity.
  `GET /whispers` requires a bearer token in production.
- AI provider keys exist only as Worker secrets. They are never in browser code, client env vars or the repository
  (`npm run secret-scan` checks this, and CI runs it).
- Google sign-in is optional. Without it everything except sign-in works.

## Run locally

Requires Node.js 22.22 or newer (CI uses Node 24).

```bash
npm install
npm run dev        # http://localhost:5173
```

The app runs without the AI worker: it falls back to the labelled offline spirit, and the Demo Crypt works without a
camera.

Other scripts: `npm run build`, `npm run typecheck`, `npm run lint`, `npm test` (Vitest and fast-check property tests,
which sit next to the code), `npm run e2e` (Playwright smoke test), `npm run verify` (app, worker and test typechecks,
lint, secret scan, unit tests and script tests), `npm run kiro:selftest` (checks the hook helper scripts and the
`.kiro/` config files).

### Spirit Router (optional, for live AI)

```bash
cd worker
cp .dev.vars.example .dev.vars   # add ANTHROPIC_API_KEY or GEMINI_API_KEY; this file is git-ignored
npx wrangler dev                 # http://127.0.0.1:8787, proxied by Vite at /api
```

One provider key is enough. Without a key every route answers from the offline spirit. Details: [`worker/README.md`](worker/README.md).

## Deploy on Cloudflare

The front end is a static Vite build for Cloudflare Pages (`public/_headers` sets caching and security headers,
`public/_redirects` handles client-side routes). The Spirit Router and the Arena Durable Object deploy as one Worker.
`wrangler` is not a project dependency, so the commands use `npx`.

1. **Worker.** In [`worker/wrangler.toml`](worker/wrangler.toml) set `ENVIRONMENT = "production"` and
   `ALLOWED_ORIGINS` to your site's origin, then:

   ```bash
   cd worker
   npx wrangler secret put ANTHROPIC_API_KEY     # and/or GEMINI_API_KEY
   npx wrangler secret put WHISPERS_READ_TOKEN
   npx wrangler d1 create possessed              # paste the id into wrangler.toml
   npx wrangler d1 migrations apply possessed --remote
   npx wrangler deploy
   ```

   The `ArenaRoom` Durable Object (SQLite-backed) and its migration are already declared. KV is optional: without
   `SPIRIT_KV`, cache, rate limits and Whispers live in per-isolate memory, which is fine for a demo.
2. **Site.** `npm run build`, then deploy `dist/` to Cloudflare Pages (for example `npx wrangler pages deploy dist`).
3. **Connect them.** Either route `your-site/api/*` to the Worker (it strips the `/api` prefix), or build the site with
   `VITE_SPIRIT_URL=https://possessed-spirit.<account>.workers.dev`. Google sign-in only works with the same-origin `/api` route.

## Project layout

```
src/
  rituals/        one folder per screen (summon, possess, stitch, unleash, haunt, crypt, codex, seance,
                  whispers, brand, arena, entrance) plus lab/ sandboxes
  engine/         vision, rig, creature, voice, fusion, reel, ar, arena, seance, audio, interactions,
                  particles, shaders, possession, critters
  components/     UI kit, app shell, creature stage, 3D effects, sign-in, Entrance spider
  cards/          HoloCard and personality cards
  services/       Dexie database, Spirit Router client
  state/          zustand stores
  workers/        vision and Kokoro voice Web Workers
  data/           seeded Demo Crypt and demo Whispers (all marked isDemo)
shared/           Zod schemas, 12 personalities, prompts, guardrails, offline spirit, whispers, arena,
                  matchmaker (no DOM; imported by the app and the Worker)
worker/           Spirit Router: routing, providers, prompts, cache, rate limits, auth, ArenaRoom Durable Object
mcp/              possessed-mcp server
.kiro/            steering, specs, hooks, agents, MCP settings
public/           vendored MindAR and MediaPipe runtimes, segmenter model, demo product renders, Blender-made lab models
scripts/          screenshots, golden frames, bundle budget, secret scan, Blender build scripts
tests/            Playwright smoke test and approved golden frames
```

## Licence

The project's own code is released under the [MIT licence](LICENSE).

Third-party packages and vendored files keep their own licences, listed in
[`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt). Two points matter when you deploy or fork:

- The optional HD voice uses `kokoro-js`, whose phonemiser bundles **eSpeak NG under GPL-3.0-or-later**. That code is
  built into the separate Kokoro worker chunk, which loads only when the HD voice is switched on. We keep the HD voice
  and comply with GPL-3.0 for that chunk: the licence text is at <https://www.gnu.org/licenses/gpl-3.0.txt>, and the
  Corresponding Source is the upstream code at <https://github.com/espeak-ng/espeak-ng> and
  <https://github.com/xenova/phonemizer.js> (phonemizer 1.2.1, the exact build bundled by kokoro-js 1.2.1). Every
  deployment serves these notices at `/third-party-notices.txt`. See RISK 1 in the notices.
- GSAP is used under Webflow's no-charge GSAP Standard License, which is not an open-source licence. See RISK 2 in the notices.
