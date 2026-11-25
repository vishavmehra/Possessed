# Possessed

**Every product on Earth just got a soul.**

Possessed turns ordinary physical products into living digital characters. Photograph a product and the app cuts it out,
works out what it is, gives it a face, a personality and a voice, and lets you talk to it. You can fuse two products into a
new one, turn creatures into short marketing reels, and put the creature back on the real packaging in AR, where shoppers
can ask it questions.

Built for **Kiroween 2026** (Frankenstein category).

> Status: work in progress. The engines (vision, creature rig, voice, fusion, reels, AR, AI router) are largely written;
> the main ritual screens are being built now. This README is updated as features land.

## The five rituals

| Ritual | What happens |
|---|---|
| **Summon** | Camera or upload, tap-to-segment cutout, product identity and facts, face placement |
| **Possess** | Live creature with eyes, brows and lip-synced speech; 12 collectible personality cards |
| **Stitch** | Two creatures on the operating table become one new product and character |
| **Unleash** | Script, voice, captions and music rendered to a 9:16 MP4 in the browser |
| **Haunt** | QR on the packaging, creature anchored in AR, shopper Q&A, anonymous question insights |

## Stack

Vite, React 19, TypeScript, Tailwind CSS v4, React Three Fiber, GSAP, Motion, Zustand, Dexie (local-first storage),
Zod, MediaPipe, MindAR, WebCodecs + Mediabunny, Web Audio, and a Cloudflare Worker ("Spirit Router") that keeps all AI
provider keys server-side. Tests use Vitest and fast-check.

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
```

The app works without the AI worker: it falls back to clearly labelled offline responses, and the Demo Crypt works
without a camera.

Other scripts: `npm run build`, `npm run typecheck`, `npm run lint`, `npm test`.

### AI worker (optional)

```bash
cd worker
cp .dev.vars.example .dev.vars   # add your own provider keys; never commit this file
npx wrangler dev                 # serves on 127.0.0.1:8787, proxied by Vite at /api
```

## Project layout

```
src/rituals/   screens (Summon, Possess, Stitch, Unleash, Haunt, Crypt, Codex, Seance, Whispers, Brand, Arena)
src/engine/    vision, creature rig, voice, fusion, reel, AR, audio, seance, interactions
src/components UI kit and 3D effects
shared/        schemas, personalities, guardrails, offline fallbacks, whispers, arena logic
worker/        Cloudflare Worker: AI routing, caching, rate limits, Haunted Arena room
mcp/           possessed-mcp server
public/assets/ Blender-made models and original demo product renders
```

## Privacy

Camera frames stay on the device; only the product crop is sent for identification. Shopper questions are stored
anonymously. Product data is stored locally in the browser first.
