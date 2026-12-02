<div align="center">

<img src="public/favicon.svg" alt="Possessed logo: a lime ring around an open bone-white eye" width="72" height="72">

# Possessed

### Every product on Earth just got a soul.

Possessed turns a photo of a physical product into a living character. It cuts the product out on your device, names it with a vision model, gives it a face, one of twelve personalities and a voice, and lets you talk to it. Fuse two products into a third. Write a marketing reel and export it as an MP4. Put the creature back on the real packaging, where shoppers ask it questions and the brand reads what they asked. Built for **Kiroween 2026**, Frankenstein category: computer vision, a 3D creature rig, speech, language models, video encoding, AR and realtime multiplayer, stitched into one browser app on **Cloudflare Workers**.

[![Live app](https://img.shields.io/badge/live-app.possessed.workers.dev-B6FF3B?logo=cloudflare&logoColor=0B0A10)](https://app.possessed.workers.dev) [![Kiroween 2026](https://img.shields.io/badge/Kiroween-2026%20%C2%B7%20Frankenstein-8B5CF6)](#how-kiro-was-used) [![Built with Kiro](https://img.shields.io/badge/built%20with-Kiro-1C1917)](#how-kiro-was-used) [![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](#architecture) [![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json) [![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](package.json) [![Three.js](https://img.shields.io/badge/Three.js-r187-000000?logo=threedotjs&logoColor=white)](package.json) [![MCP server](https://img.shields.io/badge/MCP-possessed--mcp-1C1917?logo=modelcontextprotocol&logoColor=white)](#model-context-protocol-server) [![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

[**Live app**](https://app.possessed.workers.dev) · [**Try it now**](#try-it-now) · [**How it works**](#how-it-works) · [**Architecture**](#architecture) · [**Kiro**](#how-kiro-was-used) · [Verification](#verification) · [Set it up](#set-it-up) · [Privacy and security](#privacy-and-security)

<img src=".github/readme/hero.jpg" alt="The Possessed entrance: the line 'Your products are not dead. Just waiting.' beside a stone doorway with a ketchup bottle called Madame Squeez, a speech bubble and a specimen label" width="900">

</div>

<!--
## Watch

The two YouTube links are added by the owner once the videos are uploaded. Uncomment this block then and fill in the cells.

| Video | Link |
|---|---|
| **Demo film** (length): the story of Possessed, from a photographed product to a talking creature on real packaging | (YouTube link) |
| **Full walkthrough** (length): every ritual end to end, plus the architecture explained | (YouTube link) |
-->

## Try it now

**Live app:** <https://app.possessed.workers.dev>

No account, no install and no camera are needed. The **Demo Crypt** holds twelve demo creatures, each marked **DEMO**, and works without a camera, without a network call to an AI provider, and without any quota.

| What | Where |
|---|---|
| Live app | <https://app.possessed.workers.dev> |
| Demo Crypt (no camera needed) | <https://app.possessed.workers.dev/crypt> |
| Android app | [`/downloads/possessed.apk`](https://app.possessed.workers.dev/downloads/possessed.apk) (1.4 MB), see [Download](#download) |
| Shopper page for the demo ketchup bottle | <https://app.possessed.workers.dev/h/demo_creature_sauce-boss>, or scan the code on the right |

<img src=".github/readme/shopper-qr.png" alt="QR code for app.possessed.workers.dev/h/demo_creature_sauce-boss" width="160" align="right">

**A five-minute route through the five rituals**

1. **Crypt.** Open the Demo Crypt, switch **Lights on**, sweep the shelf and press **Wake** on Madame Squeez. Open her in the Possession Studio.
2. **Possess.** Press **Who are you?**. The reply comes from the live spirit and says so (a **LIVE** chip), and the studio tells you how the mouth is being driven.
3. **Summon.** Press **Try the example**, **Use this photo**, then tap the bottle. The cut-out is made on your device by a neural segmenter. Press **Looks right**, then **Confirm face position**: the product crop (512 px) goes to the Spirit Router and the identity comes back labelled **Spirit: live**.
4. **Stitch.** Press **Load this pair** on a suggested pair, then **Stitch them together**. Lightning, a seam, and a fictional product concept written by the live spirit.
5. **Unleash.** Press **Write the reel**, pick one of three hooks, and **Export MP4**. The preview and the file come from the same renderer.
6. **Haunt.** Open the shopper page on a phone (the QR above), press **Just talk**, and ask the bottle about its label. Or press **Show me on the package** to try the AR view with a camera.
7. **Whispers and Arena.** Open **Whispers** for what shoppers asked (the sample data is labelled as hand-written samples). Open **Arena**, scan its QR with two phones and vote.

The entrance also has **Take the two-minute possession**, a guided path whose steps tick only when the real event happens (a summon, a personality, a fusion, a reel export, a haunt).

> **State of the build (2026-12-02).** The site is deployed and the live AI path works: the Spirit Router reports `anthropic` and `nebius` configured, and the identify, fuse, script, speak and ask routes answered live during the screenshot run for this page. AR anchoring has been tried with a fake camera only, and the Android app has been built and signed but not installed. [Verification](#verification) lists every claim with its evidence and its gaps.

---

## What Possessed is

Possessed is for two kinds of people.

- **Shoppers and fans** scan a product and get a character: a face, a voice, a personality they can change, a collectible card.
- **Brands, D2C sellers and agencies** get a marketing channel: reels with the product as the star, packaging that answers questions, and a dashboard of the questions shoppers actually asked.

Every product becomes a **creature**: its cut-out photo, a face placed on it, one of twelve **personalities**, sliders for Drama, Sass, Energy and Spookiness, a catchphrase, a language (English, Hindi or Hinglish) and a voice. Everything you make is stored on your device (IndexedDB) unless you choose to publish it: a shared reel, or a creature you **Publish to the shelf** so a shopper's phone can open it. The AI cloud piece is the **Spirit Router**, a Cloudflare Worker that holds the provider keys.

The product has five rituals, and every screen belongs to one of them.

| Ritual | Route | What happens |
|---|---|---|
| **I. Summon** | `/summon` | Camera or upload (JPEG, PNG or WebP, up to 15 MB). Tap the product and a MediaPipe interactive segmenter cuts it out in a Web Worker, with a colour flood-fill fallback. Add or remove parts with taps. The 512 px product crop is identified (name, category, brand guess, colours, material, use, buyer, facts), and a face anchor is placed on the cut-out. Every guessed field is marked **GUESS**. An **Autopsy** scrub shows six layers from the living creature back to the photo. You can also summon by clap or shout (microphone, opt in) or press the button. |
| **II. Possess** | `/possess/:creatureId` | The cut-out becomes a deformable creature with eyes, brows, nine mouth shapes (`rest`, `closed`, `open`, `wide`, `round`, `narrow`, `teeth`, `smile`, `frown`), blinking, breathing and cursor-following eyes. Pick one of twelve holographic personality cards, tune it, choose accessories, and talk to it by text or by voice. Ten **Cursed** variants unlock after you make ten creatures. |
| **III. Stitch** | `/stitch` | Two creatures go on the operating table. The Spirit Router writes a fusion concept (name, pitch, three features, target buyer, price band, tagline, blended personality) and a cut plan is validated before the halves are joined along a stitched seam. Parents are never modified. The result is labelled a **fictional proposal**, and the price band as generated, not a quote. A matchmaker suggests three pairs by fixed rules. |
| **IV. Unleash** | `/unleash` | Five reel formats (Roast Battle, Fusion Birth, Product Confession, Launch Teaser, Customer Q&A), three hook styles each (Question, Shock, Joke) shown side by side before anything renders. One deterministic 9:16 renderer (1080 x 1920, 30 fps) drives the preview and the in-browser MP4 export. Captions, music and effects are burned in. A brand kit adds a logo, colour and end card. Shared reels get a public page at `/r/:id`. |
| **V. Haunt** | `/haunt/:creatureId`, `/h/:creatureId` | A printable QR seal and a printable **haunted label** with an embedded MindAR tracking target. A shopper scans it and the creature stands on the real label (MindAR image tracking), or they just talk to it. Answers come only from the product's facts, pass the brand guardrails, and show fact receipts. Questions can be shared anonymously with the brand. |

---

## How it works

1. **Summon on the device.** The photo never leaves the browser. A segmenter (`public/models/magic_touch.tflite`, MediaPipe interactive segmenter, vendored) runs in a Web Worker and returns a mask. Coverage, colours and a polygon outline come from the mask. Only a product-only crop (512 px by default, hard cap 768 px) is sent to `POST /identify`.
2. **Identify through the Spirit Router.** The Worker checks the request against a Zod schema, calls a vision model, parses and validates the JSON, allows one repair attempt, runs the brand guardrails, and returns the result with a `meta` block that says whether it was live, cached or the offline spirit.
3. **Possess in 3D.** The creature is the cut-out textured onto a deformable mesh in React Three Fiber, driven by a pose state (emotion, viseme, gaze, breathing). Voice is the browser's Web Speech voice, or the optional Kokoro HD voice (about 92 MB, downloaded on request, runs in a worker). The studio labels the lip-sync quality it is using: audio-aligned, word-anchored, or paced by the text.
4. **Stitch with geometry that is checked.** `src/engine/fusion` builds a cut plan, traces both outlines, validates the seam, and composes a new cut-out. Property tests assert closed, non-empty, in-range, clockwise polygons for any mask.
5. **Unleash deterministically.** A reel frame is a pure function of time and inputs, so the preview and the exported MP4 match. Export uses WebCodecs and Mediabunny. A 22.6 s reel is 678 frames at 30 fps.
6. **Haunt on real packaging.** The label kit embeds a MindAR target compiled from the label. The shopper page asks for the camera only after a button press, shows a **NOT tracking** badge on devices that cannot track, and always offers a camera-free page.
7. **Listen.** Shopper questions that the shopper chooses to share are scrubbed of personal data, stored without identity, and grouped on the Whispers page into topics, repeated questions and information gaps.

### The Spirit Router

The Spirit Router is the only place AI keys live (`worker/src/`). The browser calls it at `/api/*` on the same origin; the site Worker forwards to it.

| Route | Purpose | Default provider order (providers without a key are skipped) |
|---|---|---|
| `POST /identify` | name and describe a product from a crop | Gemini flash, Anthropic Sonnet-class, Nebius flash (vision) |
| `POST /speak` | one in-character line | Gemini lite, Gemini flash, Anthropic Haiku-class, Nebius lite |
| `POST /ask` | answer a shopper from verified facts | Gemini lite, Anthropic Haiku-class, Nebius lite |
| `POST /fuse` | fusion concept and cut plan | Anthropic Sonnet-class, Gemini flash, Nebius flash |
| `POST /script` | reel script with three hooks | Anthropic Sonnet-class, Gemini flash, Nebius flash |
| `POST` and `GET /whispers` | store and read shopper questions | no model |
| `GET /health` | booleans for configured providers, storage kinds, prompt versions | no model |
| `/arena/*`, `/auth/*`, `/reels/*`, `/publish/*` | Arena rooms, optional Google sign-in, shared reels, published creatures | no model |

**Provider chain on the live site.** `GET /api/health` on 2026-12-02 reported `anthropic: true`, `nebius: true`, `gemini: false`. So live requests go to **Anthropic first** (a Sonnet-class model for identify, fuse and script, a Haiku-class model for speak and ask; the ids are in `worker/src/config.ts`), then to **Nebius** (`google/gemma-3-27b-it`, which accepts images, and `Qwen/Qwen3-30B-A3B-Instruct-2507`, text only), and when both fail, quota runs out or the daily budget is spent, to the **labelled offline spirit**. Gemini (`gemini-3.5-flash`, `gemini-3.5-flash-lite`) is supported by the same code and is used first for the tasks listed above whenever a key is set. Model ids and routes can be overridden per task with environment variables (`worker/.dev.vars.example`).

**What the router guarantees**

- Every structured response is checked against Zod schemas in [`shared/schemas.ts`](shared/schemas.ts) before it reaches app state. Invalid output gets one repair attempt, then the offline spirit.
- **The offline spirit** ([`shared/offline`](shared/offline)) is deterministic and needs no key. Its answers carry `x-spirit-mode: offline` and the UI labels them as offline. A reply is never shown as live AI when it is not.
- **Guardrails** ([`shared/guardrails`](shared/guardrails)) are deterministic. They look for 12 families of unsupported claim (medical, health, nutrition, safety, price, competitor, eco, awards, guarantee, performance, origin, puffery), catch look-alike and accented spellings of banned words, apply a brand profile, and rewrite or block. Product and brand facts sent in a request body are treated as unverified (a forged `verified: true` cannot unlock a claim), and Demo Crypt facts are hedged in live mode.
- **Prompt injection fence.** Product, creature and brand text goes into prompts inside `<untrusted_data>` fences, and prompts are versioned (`/health` lists them).
- **Cost and abuse limits.** Per-address token buckets on every route (a burst over the limit gets a `429` with `Retry-After`), at most 100 live provider calls per address per day, and a global daily budget of 1,500 provider calls (`worker/wrangler.toml`). Past the daily limits the answer is the labelled offline spirit, not an error. Cache keys are deterministic, and answers are cached in KV.

### AR, reels, Whispers and the Arena

- **AR.** [`src/engine/ar`](src/engine/ar) wraps MindAR (vendored in `public/mindar`) and Three.js. A label kit is a printable A6 or US 4 x 6 page with the product's verified facts, a QR code and a stitched texture band the tracker locks onto. Ready-made kits for three demo products are in `public/assets/labels`.
- **Reels and MP4.** [`src/engine/reel`](src/engine/reel) holds the deterministic renderer, caption timing, a generated music bed, and the export path. With the HD voice on, the creature's recorded lines are mixed into the file under the music. Without it, the file has captions and music only, and the page says so ("No voice in the file").
- **Whispers.** [`shared/whispers`](shared/whispers) clusters questions into topics, repeated questions and gaps (a topic that no verified fact answers), and exports CSV. **Draft the fix** writes label and product-page copy with a "needs a verified fact" placeholder instead of inventing one. Demo data is kept apart from live data and is labelled: the 135 sample questions are hand-written and the page says "Nobody asked them." Questions are kept 90 days by default (`WHISPER_RETENTION_DAYS`).
- **Haunted Arena.** [`shared/arena`](shared/arena) is a transport-agnostic room state machine. In the cloud it runs inside the `ArenaRoom` Durable Object over WebSockets; in the browser it runs as a local host over BroadcastChannel. Phones join with a room code or QR and get one vote per round per device. The host can **Strike Midnight**, which turns the host screen and every phone Cursed together for about a second.

---

## Features

- **Twelve personalities**, each a collectible holographic card with stats (Drama, Sass, Energy, Spookiness), a voice configuration, eye and mouth styles and a writing style: Dramatic Diva, Sleepy Grandpa, Hype Monster, Savage Critic, Gym Bro, Royal Snob, Bollywood Hero, Conspiracy Uncle, Cosmic Oracle, Shy Ghost, Grumpy Pirate and Nervous Intern. Ten more **Cursed** variants wake after ten creatures.
- **Three languages** for speech and replies: English, Hindi and Hinglish. The HD voice is English only; Hindi and Hinglish use the browser voice.
- **Twelve demo creatures** in the Demo Crypt, built from Blender-rendered product images in `public/assets/demo`. All are marked DEMO everywhere they appear.
- **Séance Room.** Up to four creatures at one table argue, roast and flirt in character while you moderate (interject, mute, reorder, set a topic). Transcript copy and save.
- **Codex.** A card shelf of every creature, a **pitch pack** (one A4 PNG per creature, fusion content stamped "FICTIONAL PROPOSAL"), and the **Exorcism** rite: salt circle, the creature's plea, and a five-second window to resurrect.
- **Brand.** A brand profile (tone, rules, banned words, product facts, logo and colour) that the guardrails apply to every line. A review step can hold marketing content for approval.
- **Possession meter** (0 to 100, never decreases, each threshold at 50, 80 and 100 fires once), **Midnight Mode** (manual toggle, not time dependent), **Ouija prompt**, **Ghost Light** flashlight on the Crypt shelf, a ghost cursor, **Summon by scream**.
- **Shelf Séance.** One shelf photo, up to four products wake together.
- **Product Graveyard.** Eight invented, discontinued products rest as ghosts and tell their stories. Every stone is labelled "Fictional".
- **Whisper Back.** A returning shopper's last question is remembered on their own device only.
- **Website widget** ([`widget/`](widget)): one script tag, Shadow DOM, a sandboxed iframe, lazy loading. 9,632 bytes minified (4,137 gzipped) when it was measured, and served at `/widget/possessed-widget.js`.
- **Reels that learn.** A Thompson-sampling tracker over the 15 format and hook pairs, with a "clicks, not sales" note; it ranks nothing until a pair has 100 impressions.
- **Installable.** A web app manifest and an offline-capable service worker that never touches `/api/`.
- **Accessibility and comfort.** Keyboard navigation, text captions for spoken lines, a mute control, reduced-motion fallbacks, and camera and microphone permission states with a text alternative. Playwright specs for keyboard, focus and reduced motion exist (`tests/e2e/a11y.spec.ts`).

### Model Context Protocol server

[`mcp/`](mcp) is `possessed-mcp`, a stdio MCP server over the real engines, registered for Kiro in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json). It has 11 tools. Eight are offline, read-only and deterministic (`list_creatures`, `creature_config`, `run_fusion`, `write_script`, `check_claims`, `list_whispers`, `whisper_insights`, `viseme_timeline`). Three drive a headless browser against a running dev server (`render_creature`, `inspect_scene`, `get_golden_frame`). `node mcp/tests/smoke.mjs` calls every tool through the MCP SDK client (14 of 14 checks passed on 2026-12-02).

## Platforms

| Platform | What you get | State |
|---|---|---|
| **Web** | <https://app.possessed.workers.dev>, installable, with an offline service worker | **Exercised in desktop Chromium** at 1440 x 960 and at phone size (390 x 844) for this page's screenshots. Chrome and Edge 158 were used for the MP4 checks. Firefox and Safari have not been tested |
| **Android** | [`possessed.apk`](https://app.possessed.workers.dev/downloads/possessed.apk), a signed Trusted Web Activity (package `dev.workers.possessed.app`) that opens the live site | **Built and signature-checked. Not installed on a device or emulator** in anything recorded in this repository |
| **Website widget** | `widget/`, one script tag | 48 unit tests pass; checked in headless Chromium on a page with hostile CSS |
| **MCP server** | `mcp/`, for Kiro | 14 of 14 smoke checks pass |

## Download

| | |
|---|---|
| **Web app, no install** | <https://app.possessed.workers.dev> |
| **Android** | <https://app.possessed.workers.dev/downloads/possessed.apk> (1,378,013 bytes). Open the file on the phone and allow installs from that source. The app is a thin wrapper: it needs the network to load the site, and after the first load the service worker serves the shell and the Demo Crypt offline |

## Screenshots

These were captured from the live site on 2026-12-02 in desktop Chromium (1440 x 960) and at phone size (390 x 844). The creature, product and fusion text shown were produced by the live Spirit Router during the capture.

<table>
  <tr>
    <td width="50%"><img src=".github/readme/summon-isolate.jpg" alt="Summon: a tapped ketchup bottle cut out by the on-device segmenter, with the mask, 12% frame coverage and extracted colours" width="100%"></td>
    <td width="50%"><img src=".github/readme/summon-identify.jpg" alt="Summon: the identity panel filled in by the live spirit, with every field marked GUESS" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Summon: the cut-out is made on the device</sub></td>
    <td align="center"><sub>Summon: identity from the Spirit Router, marked GUESS</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/possess.jpg" alt="Possess: Madame Squeez speaking, the Dramatic Diva card selected, temperament sliders, and the lip-sync quality label" width="100%"></td>
    <td width="50%"><img src=".github/readme/crypt.jpg" alt="The Crypt: two shelves of twelve demo creatures lit by the Ghost Light, with Madame Squeez awake" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Possess: personality, sliders, live reply</sub></td>
    <td align="center"><sub>The Crypt: the Demo Crypt, works with no camera</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/stitch-lightning.jpg" alt="Stitch: lightning over the operating table as a sneaker and a perfume bottle are fused" width="100%"></td>
    <td width="50%"><img src=".github/readme/stitch-result.jpg" alt="Stitch: the fused creature Spritz Hopper with a concept card labelled fictional proposal" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Stitch: the lightning beat</sub></td>
    <td align="center"><sub>Stitch: the result, labelled a fictional proposal</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/unleash.jpg" alt="Unleash: a 9:16 reel preview, three hook choices side by side, and the Export MP4 button" width="100%"></td>
    <td width="50%"><img src=".github/readme/haunt.jpg" alt="Haunt: the QR seal for the package and the shopper preview with Show me on the package and Just talk" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Unleash: three hooks, one renderer for preview and MP4</sub></td>
    <td align="center"><sub>Haunt: the seal for the package and the shopper view</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/whispers.jpg" alt="Whispers: the headline '6 shoppers asked if this product is vegan or vegetarian' marked as demo data, with topics and a live wall" width="100%"></td>
    <td width="50%"><img src=".github/readme/arena.jpg" alt="Haunted Arena: two creatures facing off with a room code, QR ticket and live vote bar" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Whispers: demo data is labelled as demo</sub></td>
    <td align="center"><sub>Haunted Arena: room code, QR and live votes</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="20%"><img src=".github/readme/phone-entrance.jpg" alt="The entrance on a phone" width="100%"></td>
    <td align="center" width="20%"><img src=".github/readme/phone-crypt.jpg" alt="The Crypt on a phone" width="100%"></td>
    <td align="center" width="20%"><img src=".github/readme/phone-possess.jpg" alt="The Possession Studio on a phone" width="100%"></td>
    <td align="center" width="20%"><img src=".github/readme/phone-shopper.jpg" alt="The shopper page on a phone, after asking the creature a question" width="100%"></td>
    <td align="center" width="20%"><img src=".github/readme/phone-arena.jpg" alt="The Arena voting page on a phone" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><sub>Entrance</sub></td>
    <td align="center"><sub>Crypt</sub></td>
    <td align="center"><sub>Possess</sub></td>
    <td align="center"><sub>Shopper page</sub></td>
    <td align="center"><sub>Arena vote</sub></td>
  </tr>
</table>

<p align="center"><img src=".github/readme/seance.jpg" alt="Séance Room: Madame Squeez speaking at a table with Crispin Cruel and Raj Seeti, a transcript on the right" width="720"></p>

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser: React 19, Vite 8, Three.js"]
    UI["Ritual screens<br/>src/rituals"]
    Vision["Vision worker<br/>MediaPipe interactive segmenter,<br/>flood-fill fallback"]
    Rig["Creature rig and stage<br/>React Three Fiber"]
    Voice["Voice and visemes<br/>Web Speech, optional<br/>Kokoro HD worker"]
    Fusion["Fusion<br/>cut plan, seams, compose"]
    Reel["Reel renderer<br/>WebCodecs + Mediabunny MP4"]
    AR["AR<br/>MindAR image tracking"]
    Offline["Offline spirit<br/>shared/offline"]
    DB[("IndexedDB via Dexie<br/>products, creatures, fusions,<br/>reels, brands")]
  end

  subgraph CF["Cloudflare"]
    Site["Site Worker 'app'<br/>static assets, forwards /api/*"]
    Router["Spirit Router Worker<br/>'possessed-spirit'<br/>identify speak ask fuse script<br/>whispers health"]
    Arena["ArenaRoom<br/>Durable Object, WebSocket"]
    D1[("D1<br/>optional Google sign-in")]
    KV[("KV<br/>cache, rate limits,<br/>whispers")]
    R2[("R2<br/>shared reels,<br/>published creatures")]
  end

  Providers["AI providers<br/>Anthropic, then Nebius<br/>(Gemini supported, no key set live)"]

  UI --> Vision & Rig & Voice & Fusion & Reel & AR
  UI <--> DB
  Vision -- "product crop only<br/>(512 px, cap 768 px)" --> Site
  UI -- "/api" --> Site
  Site -- "service binding" --> Router
  UI -. "Worker unreachable" .-> Offline
  Router --> Providers
  Router -. "no key, quota or failure" .-> Offline
  Router --- KV & D1 & R2
  UI <-- "/api/arena (WebSocket)" --> Arena
```

`shared/` is plain TypeScript with no DOM, imported by both the app and the Worker: Zod schemas, the twelve personalities and their prompts, guardrails, the offline spirit, Whispers analytics and the Arena room logic.

```
src/
  rituals/        one folder per screen: entrance, crypt, summon, possess, stitch, unleash, haunt, whispers,
                  seance, codex, brand, arena, shelf, graveyard, share (lab/ sandboxes exist in dev builds only)
  engine/         vision, rig, creature, voice, fusion, reel, ar, arena, shelf, pitch, autopsy, audio,
                  particles, possession, critters, interactions
  components/     UI kit, app shell, creature stage, 3D effects, sign-in, entrance spider
  workers/        vision and Kokoro voice Web Workers
  services/       Dexie database, Spirit Router client
  state/          zustand stores (crypt, possession meter, judge's path, session)
shared/           Zod schemas, personalities, guardrails, offline spirit, whispers, arena, matchmaker, receipts
worker/           Spirit Router: routing, providers, prompts, cache, rate limits, auth, reels, publish, ArenaRoom
edge/             the site Worker: serves dist/ and forwards /api/* to the Spirit Router
mcp/              possessed-mcp server        widget/   the website widget
.kiro/            steering, specs, hooks, agents, skills, MCP settings, JOURNAL.md
public/           vendored MindAR and MediaPipe runtimes, segmenter model, demo renders, labels, APK, manifest
tests/            Playwright journeys and approved golden frames
scripts/          screenshots, golden frames, bundle budget, secret scan, Blender build scripts
```

## How Kiro was used

Kiro was used for spec-first features, review and polish passes, security fixes and checks, run as headless CLI jobs against steering and specs kept in the repository. This section is taken from [`.kiro/JOURNAL.md`](.kiro/JOURNAL.md), which records each job with its files, its commands and its real test results. Only the work listed there is claimed as Kiro's. A configuration file in `.kiro/` is not evidence that Kiro ran it.

| Kiro feature | What exists | What the record shows |
|---|---|---|
| **Steering** ([`.kiro/steering/`](.kiro/steering)) | 10 files: product, tech, structure, design direction, design system, quality bar, guardrails, personality voice, testing, working agreement | The shared rules at the top of every job prompt from job 04 on tell Kiro to read them first |
| **Specs** ([`.kiro/specs/`](.kiro/specs)) | 12 specs, each with `requirements.md` (EARS: WHEN / IF ... THE SYSTEM SHALL), `design.md` and `tasks.md`: summon, possess, stitch, unleash, haunt, spirit-router, seance-room, haunted-arena, nebius-provider, collab-matchmaker, shelf-seance, website-widget | Kiro wrote four of them spec-first (nebius-provider, collab-matchmaker, shelf-seance, website-widget) and then built from them. One job audited all 12 `tasks.md` files against code and tests; a box is ticked only with an evidence line, and one false tick was unticked. 134 of 212 task boxes were ticked on 2026-12-02 |
| **Hooks** ([`.kiro/hooks/`](.kiro/hooks)) | 6 files, 9 hooks: property tests for the engine file you save (`pbt-on-save`), a personality lint (tests plus an agent review), a pre-tool secret guard for writes and shell commands, a journal draft after each task, and two disabled by default (golden-frame diff, bundle budget) | The hook format was checked against the Kiro docs, and the helper scripts pass `npm run kiro:selftest` (14 checks). **No job log shows a hook firing**, and the stdin key for a saved file path is marked UNVERIFIED in the hook |
| **Custom agents** ([`.kiro/agents/`](.kiro/agents)) | `animator`, `copywriter`, `fusion-scientist`, `qa-exorcist`, each with owned paths, rules and steering resources | The job files name `qa-exorcist` for 11 jobs (tests, coverage gaps, the security review, the five security fixes, the end-to-end journeys) and `copywriter` for 2 (graveyard copy, personality copy). No job file names the other two |
| **Skills** ([`.kiro/skills/`](.kiro/skills)) | 5: feature builder, UI reviewer, 3D reviewer, AI reviewer, release checker (it lists the real deploy order and smoke URLs) | Written in job 171; each points at real paths in the repo |
| **MCP** ([`.kiro/settings/mcp.json`](.kiro/settings/mcp.json)) | `possessed-mcp` (11 tools, see above), plus `context7` and `playwright` entries that ship disabled | One job called its `check_claims` tool |
| **Headless CLI jobs** | `kiro-cli chat --no-interactive`, a few jobs at a time, each log kept | 104 distinct jobs in 110 run logs over 2026-11-25, 11-26 and 12-02, on three different models chosen per job. 52 of the 104 needed a retry first (sign-in required, network errors, a permission block, killed processes). The last run of every job exited 0 |

**What the jobs did** (job numbers are in the journal)

- **Features written spec-first:** the Nebius provider adapter (`worker/src/providers/nebius.ts`, now the last step of every route), the collab matchmaker (26 tests), the Shelf Séance engine (37 tests) and the website widget (48 tests).
- **Screen passes and an award-jury loop** for all 12 screens: judge subagents scored each screen from screenshots and a scripted walk, Kiro fixed the ranked list, and fresh judges re-scored. **No screen reached the 8.5 target.** The last recorded scores run from 7.92 (Haunt) to 8.46 (Crypt), and the journal says which came from a stricter judge.
- **A security review with 15 findings** and five fix jobs, each with tests that failed before the fix: forged `verified: true` product facts, a development default for `ENVIRONMENT`, Arena vote and socket limits, Whispers poisoning and provider cost, and untrusted text outside the prompt fence. Two findings were left open and the journal says which.
- **End-to-end checks:** 51 Playwright tests passed (five journeys, Demo Crypt, Summon to Possess, Stitch, Unleash with MP4 export and Haunt, plus route, reduced-motion and keyboard checks), and 14 of 14 MP4 files exported through the real Export button in Chrome and Edge passed ffprobe and ffmpeg checks.
- **Licences checked online.** Kiro found that eSpeak NG (GPL-3.0-or-later) is bundled into the Kokoro voice chunk, which is why that chunk ships with a GPL notice (see [Licence](#licence)).

**Bugs Kiro's tests caught** (examples from the journal): a provider key echoed through an error label (found by a failing test in the Nebius adapter), a banned-word check that accents on look-alike letters got past, a reels-learn merge that could lower a counter (property seed 1314451469), a production deployment that would have defaulted to development mode (seed 1080617662), and a startup bundle that pulled in three.js (caught by measurement, then fixed).

**What Kiro did not do.** The journal lists no hook firing, no use of the `animator` or `fusion-scientist` agents by a job file, and no use of the disabled `context7` and `playwright` MCP entries.

## Verification

Only real runs count as verified. Dates are 2026-12-02 unless stated, and local runs were made on the working tree of that day. Mocked tests check Possessed's own logic around the providers and are never counted as proof that a model ran.

| Claim | State | Evidence |
|---|---|---|
| Unit and property tests | **Verified** | `node node_modules/vitest/vitest.mjs run`: **219 files, 3,397 tests, all passed**, in 173.6 s. Property tests use fast-check. Also: widget 48 passed, tooling tests (`npm run test:scripts`) 17 passed, Kiro hook helpers 14 checks, MCP smoke 14 of 14 |
| Typecheck | **Verified** | `npm run typecheck` and `npm run typecheck:worker` both exit 0 |
| Lint | **Verified** | `npm run lint`: 0 errors, 29 warnings |
| CI | **Verified** | The latest CI run on `main` (commit `ef854f2`) finished with status success. CI runs typecheck, lint, secret scan, unit tests, tooling tests and a build, plus an advisory bundle budget and an advisory Playwright smoke test |
| Live AI through the Spirit Router | **Verified on the live site** | `/api/health` shows `anthropic` and `nebius` configured. During the screenshot run, identify (labelled **Spirit: live**), speak, ask, fuse (**Live spirit**) and script (**Live spirit**) all answered live |
| Nebius answering a request | **Not recorded** | The adapter is covered by mocked tests, and its default model ids were checked against Nebius's model list on 2026-12-02. No live request that fell through to Nebius is recorded |
| On-device segmentation | **Verified in Chromium** | In the Summon run the segmenter reported "neural, GPU" and a mask covering 12% of the frame for the example photo |
| MP4 export | **Verified in Chrome and Edge 158** (2026-11-25, journal job 65) | 14 of 14 exported files were h264 1080 x 1920 at 30 fps with an AAC track, frame count matching duration, and a clean full decode. Firefox, Safari and phones were not tested |
| End-to-end journeys | **Passed on 2026-11-25, not re-run for this page** | 51 Playwright tests (journey job 40) against a local build with the Spirit Router down, so every reply was the offline fallback. Chromium only. An axe-core accessibility spec exists in `tests/e2e/a11y.spec.ts`; no run of it is recorded here |
| Haunted Arena | **Verified on the live Worker with phone-sized browser contexts** | A room was opened on the live Durable Object, three phone-sized browser contexts joined by room code, a round ran, and the host screen showed all three votes. Real phones, a venue network and the Midnight Strike clock offset over a real network have not been tested |
| AR anchoring on a package | **Fake camera only** | Verified end to end in headless Chromium with a fake camera feed. Not verified on a real phone, on printed packaging, on curved or glossy bottles, or for tracking quality |
| Android app | **Built and signature-checked only** | `apksigner` reported valid v2 and v3 signatures. The app has not been installed or launched, so full-screen mode through `/.well-known/assetlinks.json` is unverified |

### Known limits

- **Browsers.** Built and checked in Chromium. Camera, microphone, WebGPU, WebCodecs and the Web Speech voice differ by browser; the app shows a permission or unsupported state with a text alternative. Firefox and Safari are untested.
- **Voice.** The browser voice cannot be recorded, so an exported MP4 has captions and music but no spoken lines unless the optional HD voice (about 92 MB, English only) is on. Lip-sync is word-anchored with the browser voice and audio-aligned only with the HD voice. The studio shows which one is in use. Hindi and Hinglish speech depends on a `hi-IN` voice existing in the browser.
- **Fusion** is a 2D cut-out composite along a validated seam, not a merged 3D mesh. The concept text is generated and labelled fictional.
- **Quotas.** The live site spends a daily budget of 1,500 provider calls and 100 per address. After that, answers come from the offline spirit, which is plainer. It is labelled each time. Whether the Cloudflare account is on the free plan, with its KV write limits, is not recorded; the rate limiter and the Whispers store fall back to memory if KV errors.
- **Whispers** shows demo data (135 hand-written sample questions) until real shoppers share questions. Reading a non-demo product's Whispers needs the read token.
- **Design score.** No screen reached the 8.5 jury target in the Kiro review loop.
- **Licences.** The Kokoro HD voice chunk includes GPL-3.0 code, and GSAP is under its own no-charge licence. See [Licence](#licence).
- **Local secret scan.** `npm run secret-scan` passes in CI. On a machine that holds a generated production vars file it flags that git-ignored file, which is never committed.

## Set it up

### Prerequisites

| Need | For |
|---|---|
| Node.js 22.22 or newer and npm (CI uses Node 24) | everything |
| A Cloudflare account and `wrangler` 4 (run with `npx wrangler@4`) | deploying; not needed to run locally |
| An Anthropic, Gemini or Nebius key | live AI. One is enough. With none, the labelled offline spirit answers |

### Run locally

```bash
git clone https://github.com/vishavmehra/Possessed.git
cd Possessed
npm install
npm run dev        # http://localhost:5173
```

The app runs without the Worker: it falls back to the labelled offline spirit, and the Demo Crypt works without a camera.

### Live AI locally (optional)

```bash
cd worker
cp .dev.vars.example .dev.vars    # git-ignored; add one provider key, and set ENVIRONMENT=development
npx wrangler dev                  # http://127.0.0.1:8787, proxied by Vite at /api
curl http://127.0.0.1:8787/health # booleans only, never a key
```

`.dev.vars` needs `ENVIRONMENT=development`; any other value is treated as production, with strict CORS and `GET /whispers` closed. Provider keys are read from `.dev.vars` locally and are Worker secrets in production. They are never in browser code, client environment variables or the repository. Google sign-in is optional and needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`; without them every other feature works.

### Deploy on Cloudflare

Two Workers, deployed in this order:

```bash
npm run build                                    # 1. build the site into dist/
cd worker
npx wrangler@4 deploy --config wrangler.toml     # 2. the Spirit Router "possessed-spirit"
cd ..
npx wrangler@4 deploy                            # 3. the site Worker "app" (wrangler.jsonc), serving dist/
```

Always pass `--config wrangler.toml` from `worker/`, or wrangler picks up the site config at the root. These three commands are the ones used for the live site.

The first time, create the resources that `worker/wrangler.toml` names and put their ids in. These are standard Wrangler commands for the resources the live deployment uses; they were not re-run for this page:

```bash
cd worker
npx wrangler@4 d1 create possessed                                   # then: d1 migrations apply possessed --remote
npx wrangler@4 kv namespace create SPIRIT_KV
npx wrangler@4 r2 bucket create possessed-reels
npx wrangler@4 secret put ANTHROPIC_API_KEY --config wrangler.toml  # likewise NEBIUS_API_KEY, GEMINI_API_KEY, WHISPERS_READ_TOKEN, RATE_LIMIT_SALT as needed
```

Set `ALLOWED_ORIGINS` and `APP_ORIGIN` in `worker/wrangler.toml` to your site's origin. The site Worker forwards `/api/*` to the Spirit Router through the `SPIRIT` service binding, which keeps one origin for the sign-in cookie. Smoke-test with `/` and `/api/health` afterwards.

## Testing

```bash
npm test                 # Vitest + fast-check, run through node (npx vitest can hang on some machines)
npm run typecheck        # app and shared
npm run typecheck:worker
npm run typecheck:tests  # Playwright specs
npm run lint
npm run secret-scan      # repo-wide scan for key-shaped strings
npm run test:scripts     # node:test for the tooling scripts
npm run e2e              # Playwright journeys (Chromium)
npm run golden:diff      # compare against the approved golden frames
npm run budget           # bundle budget, after npm run build
npm run kiro:selftest    # hook helper scripts and .kiro config files
npm run verify           # typecheck x3, lint, secret scan, tests, script tests
```

Tests sit next to the code. Properties that are checked include mesh and polygon validity, viseme timelines that are ordered and gap-free, cache keys that are deterministic, guardrails that block unsupported claims, a possession meter that never decreases and fires each threshold once, Arena votes that stay consistent, and reel frame counts that match duration and fps. Provider traffic in the Worker tests is mocked.

## Privacy and security

- **Camera frames stay on the device.** Only the product crop (512 px, hard cap 768 px) is sent to be identified. The shopper camera is requested only after a button press, with a camera-free page always available.
- **Local-first storage.** Products, creatures, fusions, reels and brand profiles live in IndexedDB. The Demo Crypt works without any network call to an AI provider.
- **Publishing is opt-in.** A creature you make opens on another phone only after you press **Publish to the shelf**: its public fields and cut-out go to R2 behind a 128-bit random id, and you can unpublish with a delete token that is stored only as a SHA-256 hash. A shared reel gets an unguessable public link the same way. Anyone holding a link can read it until it is removed (`worker/src/publish`, `worker/src/reels`).
- **Anonymous shopper questions.** A question is shared only if the shopper chooses to, after a plain-words notice. It is scrubbed of personal data and stored with no identity, no IP address and no device id, and kept 90 days by default. The Whispers `answer` field is never stored. Reading a non-demo product's Whispers needs a bearer token in production.
- **No keys in the client.** Provider keys are Worker secrets. `npm run secret-scan` checks the repository and CI runs it.
- **Validation everywhere.** Request bodies are size-limited and checked with Zod, uploads are checked for type and size, and model output is validated before it is used. Output that fails is repaired once, then replaced by the offline spirit.
- **Rate limits and budgets** on every route, a per-address and a global daily cap on provider calls, and Arena limits on votes and sockets per address.
- **Honest labels.** Demo data, guessed identity fields, generated price bands, fictional fusion proposals, live versus offline spirit and the lip-sync quality are each marked in the interface.
- **Microphone** is used only for speech input and Summon by scream, after an explicit permission request. A button is always available instead.
- Sign-in with Google is optional and only needed for features that tie to an account.

## Licence

The project's own code is released under the [MIT licence](LICENSE).

Third-party packages and vendored files keep their own licences, listed in [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt), which every deployment also serves at `/third-party-notices.txt`. Two points matter if you deploy or fork:

- The optional HD voice uses `kokoro-js`, whose phonemiser bundles **eSpeak NG under GPL-3.0-or-later**. That code is built into the separate Kokoro worker chunk, which loads only when the HD voice is switched on. That chunk is distributed under GPL-3.0-or-later terms: the licence text is at <https://www.gnu.org/licenses/gpl-3.0.txt>, and the Corresponding Source is the upstream code at <https://github.com/espeak-ng/espeak-ng> and <https://github.com/xenova/phonemizer.js> (phonemizer 1.2.1, the build bundled by kokoro-js 1.2.1). The Kokoro-82M model weights are Apache-2.0. See RISK 1 in the notices.
- GSAP is used under Webflow's no-charge GSAP Standard License, which is not an open-source licence. See RISK 2 in the notices.
- The vendored segmenter model `magic_touch.tflite` has no licence file of its own; its provenance is recorded in the notices (RISK 3).
